import { sendEmail } from "@/lib/server/email";
import { adminRecipients } from "@/lib/server/admin-notifications";
import {
  donationAdminEmail,
  donationReceiptEmail,
  orderAdminEmail,
  orderReceiptEmail,
} from "@/lib/server/payment-emails";
import type { Donation } from "@/lib/models/donation";
import type { Order } from "@/lib/models/order";

/* Telling the donor (or buyer) and the club that money has arrived.
 *
 * Through Sendridge, like every other email the site sends, and to the
 * administrators the database actually holds rather than whatever address
 * happens to be in ADMIN_EMAIL — which was unset, so the old path fell
 * back to SMTP_USER and mailed a placeholder.
 *
 * Neither function throws. They run after the payment is captured and
 * recorded, and a mail failure must not turn a completed payment into an
 * error for somebody whose money has already moved. What they do instead
 * is report whether the send worked, so the caller can record that
 * honestly rather than stamping `receiptSentAt` on an attempt.
 */

export interface PaymentNotice {
  receiptSent: boolean;
  adminsNotified: number;
}

async function notifyAdmins(
  subject: string,
  html: string,
  tags: Record<string, string>,
): Promise<number> {
  const admins = await adminRecipients();
  if (admins.length === 0) {
    console.warn("[payment-notify] No administrator has an email address; nobody was told.");
    return 0;
  }
  /* One message each rather than one with everybody in `to`, so the
     club's internal addresses are not shown to each other. */
  const results = await Promise.all(
    admins.map((a) => sendEmail({ to: a.email, subject, html, tags })),
  );
  const sent = results.filter((r) => r.ok).length;
  if (sent < results.length) {
    const why = results.find((r) => !r.ok);
    console.error(
      `[payment-notify] ${results.length - sent} of ${results.length} admin emails failed:`,
      why && !why.ok ? why.error : "unknown",
    );
  }
  return sent;
}

/** The donor's receipt, and the committee's copy. */
export async function notifyDonation(donation: Donation): Promise<PaymentNotice> {
  let receiptSent = false;
  let adminsNotified = 0;

  try {
    /* An anonymous gift given without an address has nobody to receipt. */
    if (donation.donorEmail?.trim()) {
      const { subject, html } = donationReceiptEmail(donation);
      const result = await sendEmail({
        to: donation.donorEmail,
        subject,
        html,
        tags: { type: "donation-receipt", donationId: donation.id },
      });
      receiptSent = result.ok;
      if (!result.ok) {
        console.error(`[payment-notify] Donation receipt to ${donation.donorEmail} failed: ${result.error}`);
      }
    }
  } catch (caught) {
    console.error("[payment-notify] Could not send the donation receipt", caught);
  }

  try {
    const { subject, html } = donationAdminEmail(donation);
    adminsNotified = await notifyAdmins(subject, html, {
      type: "donation-admin",
      donationId: donation.id,
    });
  } catch (caught) {
    console.error("[payment-notify] Could not notify administrators of the donation", caught);
  }

  return { receiptSent, adminsNotified };
}

/** The buyer's confirmation, and the club's copy to fulfil from. */
export async function notifyOrder(order: Order): Promise<PaymentNotice> {
  let receiptSent = false;
  let adminsNotified = 0;

  try {
    if (order.customerEmail?.trim()) {
      const { subject, html } = orderReceiptEmail(order);
      const result = await sendEmail({
        to: order.customerEmail,
        subject,
        html,
        tags: { type: "order-receipt", orderId: order.id },
      });
      receiptSent = result.ok;
      if (!result.ok) {
        console.error(`[payment-notify] Order receipt to ${order.customerEmail} failed: ${result.error}`);
      }
    }
  } catch (caught) {
    console.error("[payment-notify] Could not send the order receipt", caught);
  }

  try {
    const { subject, html } = orderAdminEmail(order);
    adminsNotified = await notifyAdmins(subject, html, {
      type: "order-admin",
      orderId: order.id,
    });
  } catch (caught) {
    console.error("[payment-notify] Could not notify administrators of the order", caught);
  }

  return { receiptSent, adminsNotified };
}
