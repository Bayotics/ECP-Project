import { getCollection } from "@/lib/server/collections";
import { APPLICATION_FEE_USD } from "@/lib/models/membership";

/* What a payment is actually worth, decided by the server.
 *
 * The amount used to travel from the browser to `create-order`, and
 * nothing afterwards compared it against the thing being paid for. A
 * donor with the developer tools open could put a $500 donation through
 * for a dollar, or settle the $100 application fee for one cent, and the
 * club's records would show it paid in full.
 *
 * So the amount is looked up here, from the record itself, and the same
 * figure is used twice: once to create the order, and again after the
 * capture to check PayPal took exactly that. The browser says only which
 * record is being paid.
 *
 * Dues are not here. They came with this discipline already, plus an
 * order reservation and a schema check of their own, and that path is
 * left exactly as it was rather than rewritten underneath working code.
 */

export type PaymentContext = "donation" | "order" | "application-fee";

export const PAYMENT_CONTEXTS: PaymentContext[] = ["donation", "order", "application-fee"];

export function isPaymentContext(value: unknown): value is PaymentContext {
  return typeof value === "string" && (PAYMENT_CONTEXTS as string[]).includes(value);
}

export interface Payable {
  context: PaymentContext;
  recordId: string;
  /** The authoritative price, in cents. Never from the browser. */
  amountCents: number;
  /** What the buyer sees on their PayPal receipt. */
  description: string;
  /** True when this has already been paid, so a capture must not repeat. */
  settled: boolean;
  /** The capture already recorded, for an idempotent second attempt. */
  settledCaptureId?: string;
}

/** Dollars to cents, without the floating-point drift of `* 100`. */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/**
 * Looks up what is being paid for. Returns null when the record does not
 * exist, so a made-up id cannot become a payable order.
 */
export async function loadPayable(
  context: PaymentContext,
  recordId: string,
): Promise<Payable | null> {
  if (!recordId?.trim()) return null;

  if (context === "donation") {
    const donations = await getCollection("donations");
    const donation = await donations.findOne({ id: recordId });
    if (!donation) return null;
    return {
      context,
      recordId,
      amountCents: toCents(donation.amount),
      description: `Donation to Eko Club Philadelphia (${donation.referenceNumber})`,
      settled: donation.status === "successful",
      settledCaptureId: donation.paypalCaptureId,
    };
  }

  if (context === "order") {
    const orders = await getCollection("orders");
    const order = await orders.findOne({ id: recordId });
    if (!order) return null;
    return {
      context,
      recordId,
      amountCents: toCents(order.total),
      description: `Eko Club Philadelphia store order ${order.orderNumber}`,
      settled: order.paymentStatus === "paid",
      settledCaptureId: order.paypalCaptureId,
    };
  }

  /* The application fee is a constant, not a stored figure: it is the same
     $100 for everyone, and reading it from the record would let a tampered
     application set its own price. */
  const applications = await getCollection("membershipApplications");
  const application = await applications.findOne({ id: recordId });
  if (!application) return null;
  return {
    context,
    recordId,
    amountCents: toCents(APPLICATION_FEE_USD),
    description: "ECP membership application fee",
    settled: application.feeStatus === "paid",
    settledCaptureId: application.feeMethod === "paypal" ? application.feeReference : undefined,
  };
}
