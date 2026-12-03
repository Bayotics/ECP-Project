import { NextRequest, NextResponse } from "next/server";
import type { UpdateDonationInput } from "@/lib/models";
import { ensureCoreIndexes, getCollection, serializeDocument } from "@/lib/server/collections";
import { getSessionUser } from "@/lib/server/session";
import { notifyDonation } from "@/lib/server/payment-notifications";

/* Changing or deleting a donation is an administrator's job.
 *
 * It was open to anyone: a PATCH setting `status` to "successful" would
 * have added money to the club's published totals without a payment, and
 * a DELETE would have removed a real gift from them. */
async function requireAdmin(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

export async function GET(_: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await ensureCoreIndexes();
    const { id } = await context.params;
    const collection = await getCollection("donations");
    const donation = serializeDocument(await collection.findOne({ $or: [{ id }, { referenceNumber: id }] }));

    if (!donation) {
      return NextResponse.json({ ok: false, error: "Donation not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true, data: donation });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch donation";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await ensureCoreIndexes();
    const denied = await requireAdmin(request);
    if (denied) return denied;

    const { id } = await context.params;
    const payload = (await request.json()) as UpdateDonationInput;
    const collection = await getCollection("donations");
    const query = { $or: [{ id }, { referenceNumber: id }] };

    /* Read first, so the write can be compared against what was there.
       Only a gift crossing into "successful" earns a receipt; an
       administrator fixing a typo must not post one. */
    const before = await collection.findOne(query);
    const result = await collection.findOneAndUpdate(
      query,
      { $set: { ...payload, updatedAt: new Date().toISOString() } },
      { returnDocument: "after" }
    );

    const donation = serializeDocument(result);
    if (!donation) {
      return NextResponse.json({ ok: false, error: "Donation not found" }, { status: 404 });
    }

    const nowSuccessful = donation.status === "successful" && before?.status !== "successful";
    if (nowSuccessful) {
      /* The treasurer has confirmed a transfer the site could not see.
         The donor gets the same receipt a card payer gets, and the
         committee the same notice. Awaited so `receiptSentAt` records a
         send that actually happened. */
      const notice = await notifyDonation(donation);
      if (notice.receiptSent) {
        const sentAt = new Date().toISOString();
        await collection.updateOne({ id: donation.id }, { $set: { receiptSentAt: sentAt } });
        donation.receiptSentAt = sentAt;
      }
      return NextResponse.json({
        ok: true,
        data: donation,
        receiptSent: notice.receiptSent,
        adminsNotified: notice.adminsNotified,
      });
    }

    return NextResponse.json({ ok: true, data: donation });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update donation";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await ensureCoreIndexes();
    const denied = await requireAdmin(request);
    if (denied) return denied;

    const { id } = await context.params;
    const collection = await getCollection("donations");
    const result = await collection.deleteOne({ $or: [{ id }, { referenceNumber: id }] });

    if (result.deletedCount === 0) {
      return NextResponse.json({ ok: false, error: "Donation not found" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete donation";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
