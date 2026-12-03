import { NextRequest, NextResponse } from "next/server";
import {
  paypalCaptureOrder,
  paypalGetOrder,
  isPayPalConfigured,
  capturedTotals,
  type PayPalCaptureResult,
} from "@/lib/server/paypal";
import { ensureCoreIndexes, getCollection, serializeDocument } from "@/lib/server/collections";
import { notifyDonation, notifyOrder } from "@/lib/server/payment-notifications";
import { getSessionUser } from "@/lib/server/session";
import { settleDuesPayment } from "@/lib/server/dues";
import { isPaymentContext, loadPayable } from "@/lib/server/payment-records";
import { recordApplicationFee } from "@/lib/server/application-fee";

/* Capturing a PayPal order, and only then writing the record.
 *
 * Every context now checks the same three things before anything is
 * marked paid: that PayPal says COMPLETED, that the money is US dollars,
 * and that the amount matches what the server priced the record at. Until
 * recently only dues did this, so a donation or a store order could be
 * settled in full for whatever the browser had asked to be charged.
 */

export async function POST(request: NextRequest) {
  try {
    if (!isPayPalConfigured()) {
      return NextResponse.json({ ok: false, error: "PayPal is not configured." }, { status: 503 });
    }

    const { paypalOrderId, context, recordId } = (await request.json()) as {
      paypalOrderId: string;
      context: "donation" | "dues" | "order" | "application-fee";
      recordId: string;
    };

    if (!paypalOrderId || !context || !recordId) {
      return NextResponse.json({ ok: false, error: "paypalOrderId, context, and recordId are required" }, { status: 400 });
    }

    // Dues captures are bound to the authenticated owner and a server-priced invoice.
    const duesCol = await getCollection("duesPayments");
    const boundDues = await duesCol.findOne({ $or: [{ id: recordId }, { paypalOrderId }] });
    if (context === "dues" || boundDues) {
      const user = await getSessionUser(request);
      if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      if (!boundDues || context !== "dues" || boundDues.id !== recordId || boundDues.userId !== user.id || boundDues.paypalOrderId !== paypalOrderId || boundDues.schemaVersion !== 2) return NextResponse.json({ ok: false, error: "Payment does not match this invoice" }, { status: 403 });
      if (boundDues.status === "paid") return NextResponse.json({ ok: true, data: { captureId: boundDues.paypalCaptureId, status: "completed" } });
      if (boundDues.status !== "pending") return NextResponse.json({ ok: false, error: "Invoice is not pending" }, { status: 409 });
      let result: PayPalCaptureResult;
      try { result = await paypalCaptureOrder(paypalOrderId); }
      catch (error) {
        const recovered = await paypalGetOrder(paypalOrderId);
        if (recovered.status !== "COMPLETED") throw error;
        result = recovered;
      }
      const captures = result.purchase_units.flatMap(unit => unit.payments?.captures ?? []);
      const received = captures.reduce((sum, item) => sum + Math.round(Number(item.amount.value) * 100), 0);
      if (result.id !== paypalOrderId || result.status !== "COMPLETED" || !captures.length || captures.some(item => item.status !== "COMPLETED" || item.amount.currency_code !== "USD") || received !== Math.round(boundDues.amount * 100)) return NextResponse.json({ ok: false, error: "Payment amount or currency did not match the invoice. Contact the treasurer." }, { status: 402 });
      const paid = await settleDuesPayment(recordId, { paymentMethod: "paypal", reference: captures[0].id, paypalCaptureId: captures[0].id });
      if (!paid) throw new Error("Captured payment could not be settled");
      return NextResponse.json({ ok: true, data: { captureId: captures[0].id, status: "completed" } });
    }

    if (!isPaymentContext(context)) {
      return NextResponse.json({ ok: false, error: "Unknown payment context." }, { status: 400 });
    }

    await ensureCoreIndexes();

    /* What the server says this costs, looked up again rather than
       carried over from the create call, which the browser could have
       skipped entirely. */
    const payable = await loadPayable(context, recordId);
    if (!payable) {
      return NextResponse.json({ ok: false, error: "There is nothing to pay here." }, { status: 404 });
    }
    if (payable.settled) {
      /* Idempotent: the buyer refreshed, or the browser retried. Report
         the capture already on file instead of charging again. */
      return NextResponse.json({
        ok: true,
        data: { captureId: payable.settledCaptureId, status: "completed", alreadySettled: true },
      });
    }

    let capture: PayPalCaptureResult;
    try {
      capture = await paypalCaptureOrder(paypalOrderId);
    } catch (error) {
      /* The capture may well have succeeded and the reply been lost. Ask
         PayPal what actually happened before reporting a failure for
         money that has already moved. */
      const recovered = await paypalGetOrder(paypalOrderId).catch(() => null);
      if (!recovered || recovered.status !== "COMPLETED") throw error;
      capture = recovered;
    }

    if (capture.id !== paypalOrderId || capture.status !== "COMPLETED") {
      return NextResponse.json(
        { ok: false, error: `PayPal payment not completed: ${capture.status}` },
        { status: 402 },
      );
    }

    const totals = capturedTotals(capture);
    const currencyWrong = totals.currencies.some((code) => code !== "USD");
    if (!totals.allCompleted || currencyWrong || totals.cents !== payable.amountCents) {
      /* Money may genuinely have moved here, so this is logged loudly
         rather than only returned: somebody has to look at it. */
      console.error(
        `[paypal] Capture ${paypalOrderId} for ${context} ${recordId} does not match: ` +
          `expected ${payable.amountCents} cents USD, got ${totals.cents} ` +
          `${totals.currencies.join("/") || "none"}, completed=${totals.allCompleted}`,
      );
      return NextResponse.json(
        {
          ok: false,
          error:
            "The amount or currency PayPal took does not match what is owed. " +
            "Nothing has been marked paid. Please contact the treasurer.",
        },
        { status: 402 },
      );
    }

    const captureId = totals.captureIds[0] ?? paypalOrderId;
    const now = new Date().toISOString();

    if (context === "donation") {
      const col = await getCollection("donations");
      const result = await col.findOneAndUpdate(
        { id: recordId, status: { $ne: "successful" } },
        { $set: { status: "successful", paypalOrderId, paypalCaptureId: captureId, paymentMethod: "paypal", paymentReference: captureId, updatedAt: now } },
        { returnDocument: "after" }
      );
      const donation = serializeDocument(result);
      if (donation) {
        /* Awaited, not fired and forgotten: the donor is shown "thank
           you" on the strength of this response, and `receiptSentAt` is
           only written if a receipt genuinely went out. Stamping it
           alongside the capture, as this used to, made every record
           claim a receipt that Gmail had in fact refused. */
        const notice = await notifyDonation(donation);
        if (notice.receiptSent) {
          await col.updateOne({ id: recordId }, { $set: { receiptSentAt: new Date().toISOString() } });
        }
        return NextResponse.json({
          ok: true,
          data: {
            captureId,
            status: "completed",
            receiptSent: notice.receiptSent,
            adminsNotified: notice.adminsNotified,
          },
        });
      }
    }

    if (context === "order") {
      const col = await getCollection("orders");
      const result = await col.findOneAndUpdate(
        { id: recordId, paymentStatus: { $ne: "paid" } },
        { $set: { paymentStatus: "paid", paypalOrderId, paypalCaptureId: captureId, paymentMethod: "paypal", paymentReference: captureId, status: "confirmed", confirmedAt: now, updatedAt: now } },
        { returnDocument: "after" }
      );
      const order = serializeDocument(result);
      if (order) {
        const notice = await notifyOrder(order);
        return NextResponse.json({
          ok: true,
          data: {
            captureId,
            status: "completed",
            receiptSent: notice.receiptSent,
            adminsNotified: notice.adminsNotified,
          },
        });
      }
    }

    if (context === "application-fee") {
      /* The one place a fee becomes `paid`: after a verified capture, by
         the server. The applicant's own "I have paid" only ever reports
         a Zelle transfer, which stays pending until the treasurer sees it. */
      const settled = await recordApplicationFee({
        applicationId: recordId,
        method: "paypal",
        reference: captureId,
      });
      if (!settled) {
        return NextResponse.json(
          { ok: false, error: "That application no longer exists. Contact the club." },
          { status: 404 },
        );
      }
      return NextResponse.json({
        ok: true,
        data: {
          captureId,
          status: "completed",
          adminsNotified: settled.adminsNotified,
          applicantNotified: settled.applicantNotified,
        },
      });
    }

    return NextResponse.json({ ok: true, data: { captureId, status: "completed" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Capture failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
