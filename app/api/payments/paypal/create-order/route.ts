import { NextRequest, NextResponse } from "next/server";
import { paypalCreateOrder, isPayPalConfigured } from "@/lib/server/paypal";
import { getSessionUser } from "@/lib/server/session";
import { getCollection } from "@/lib/server/collections";
import { isPaymentContext, loadPayable } from "@/lib/server/payment-records";

/* The club charges in US dollars, so amounts go to PayPal unchanged. This
   used to take naira and divide by a hard-coded exchange rate, which meant
   the amount a donor was charged drifted with whatever USD_TO_NGN_RATE
   happened to be set to.

   The amount is no longer taken from the request either. The browser says
   which record is being paid; the server looks up what that record costs.
   `amountUSD` is still accepted and still ignored, so an older page that
   sends it does not break. */

export async function POST(request: NextRequest) {
  try {
    if (!isPayPalConfigured()) {
      return NextResponse.json({ ok: false, error: "PayPal is not configured on this server." }, { status: 503 });
    }

    /* `amountUSD` may still arrive from an older page. It is deliberately
       not destructured: the server prices the record, and reading the
       request's figure at all invites someone to start trusting it. */
    const { description, invoiceId, recordId, context } = (await request.json()) as {
      description?: string;
      invoiceId?: string;
      recordId?: string;
      context?: string;
    };

    // Detect dues by ID as well as context so omitting context cannot bypass validation.
    const duesCol = await getCollection("duesPayments");
    const dues = invoiceId ? await duesCol.findOne({ id: invoiceId }) : null;
    if (context === "dues" || dues) {
      const user = await getSessionUser(request);
      if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      if (!dues || dues.userId !== user.id) return NextResponse.json({ ok: false, error: "Payment not found" }, { status: 404 });
      if (dues.status !== "pending" || dues.schemaVersion !== 2 || dues.submittedAt) return NextResponse.json({ ok: false, error: "This invoice is not payable through PayPal" }, { status: 409 });
      const reservation = `creating:${dues.id}`;
      if (dues.paypalOrderId && dues.paypalOrderId !== reservation) return NextResponse.json({ ok: true, data: { orderId: dues.paypalOrderId, amountUSD: dues.amount.toFixed(2) } });
      const reserved = await duesCol.updateOne({ id: dues.id, status: "pending", submittedAt: { $exists: false }, $or: [{ paypalOrderId: { $exists: false } }, { paypalOrderId: reservation }] }, { $set: { paypalOrderId: reservation, paymentMethod: "paypal" } });
      if (!reserved.matchedCount) return NextResponse.json({ ok: false, error: "Payment changed. Refresh and try again." }, { status: 409 });
      const order = await paypalCreateOrder({ amountUSD: dues.amount.toFixed(2), description: `ECP dues ${dues.coverageStart} to ${dues.coverageEnd}`, invoiceId: dues.id, requestId: `dues-${dues.id}` });
      await duesCol.updateOne({ id: dues.id, paypalOrderId: reservation }, { $set: { paypalOrderId: order.id, updatedAt: new Date().toISOString() } });
      return NextResponse.json({ ok: true, data: { orderId: order.id, amountUSD: dues.amount.toFixed(2) } });
    }

    /* Everything else: donations, store orders and the application fee.
       Each names a record, and the record sets the price. */
    const id = (recordId ?? invoiceId ?? "").trim();
    if (!isPaymentContext(context)) {
      return NextResponse.json(
        { ok: false, error: "A payment context is required." },
        { status: 400 },
      );
    }
    if (!id) {
      return NextResponse.json({ ok: false, error: "A record id is required." }, { status: 400 });
    }

    const payable = await loadPayable(context, id);
    if (!payable) {
      return NextResponse.json({ ok: false, error: "There is nothing to pay here." }, { status: 404 });
    }
    if (payable.settled) {
      return NextResponse.json({ ok: false, error: "That has already been paid." }, { status: 409 });
    }
    if (payable.amountCents <= 0) {
      return NextResponse.json({ ok: false, error: "That amount cannot be charged." }, { status: 400 });
    }

    const amount = (payable.amountCents / 100).toFixed(2);
    const order = await paypalCreateOrder({
      amountUSD: amount,
      /* The caller's wording is allowed on the receipt, but never the
         amount, and never the record it is attached to. */
      description: description?.trim() || payable.description,
      invoiceId: payable.recordId,
    });

    return NextResponse.json({ ok: true, data: { orderId: order.id, amountUSD: amount } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create PayPal order";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
