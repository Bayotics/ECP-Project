import { getCollection, serializeDocument } from "@/lib/server/collections";
import { notifyAdminsOfApplicationFee } from "@/lib/server/admin-notifications";
import { notifyApplicantOfApplicationFee } from "@/lib/server/applicant-notifications";
import { APPLICATION_FEE_USD, type MembershipApplication } from "@/lib/models/membership";

/* Recording the $100 application fee, once, wherever it was settled.
 *
 * Two routes arrive here and they are not equally trusted:
 *
 *   paypal  the capture endpoint, after PayPal has confirmed it took
 *           exactly the fee in US dollars. Money in hand, so `paid`.
 *   zelle   the applicant pressing "I have sent the transfer". Nothing is
 *           verified, so `pending-confirmation` until the treasurer finds
 *           it in the club account.
 *
 * The browser may only ever report the Zelle case. A PayPal fee is marked
 * paid by the server off the back of a real capture, never because a
 * request said so.
 */

export interface FeeSettlement {
  application: MembershipApplication | null;
  alreadyPaid: boolean;
  adminsNotified: number;
  applicantNotified: boolean;
}

export async function recordApplicationFee(options: {
  applicationId: string;
  method: "paypal" | "zelle";
  reference?: string;
}): Promise<FeeSettlement | null> {
  const collection = await getCollection("membershipApplications");
  const existing = await collection.findOne({ id: options.applicationId });
  if (!existing) return null;

  if (existing.feeStatus === "paid") {
    /* Already settled: a reload, a double click, or a capture retried
       after a dropped connection must not tell the administrators the
       same thing twice. */
    return {
      application: serializeDocument(existing),
      alreadyPaid: true,
      adminsNotified: 0,
      applicantNotified: false,
    };
  }

  const byPayPal = options.method === "paypal";
  const now = new Date().toISOString();
  const note = byPayPal
    ? `Application fee of $${APPLICATION_FEE_USD} paid by PayPal.`
    : `Applicant reported a Zelle transfer of $${APPLICATION_FEE_USD}. Awaiting confirmation by the treasurer.`;

  const result = await collection.findOneAndUpdate(
    { id: options.applicationId },
    {
      $set: {
        feeStatus: byPayPal ? ("paid" as const) : ("pending-confirmation" as const),
        feeMethod: options.method,
        feeReference: options.reference?.trim(),
        feePaidAt: now,
      },
      $push: { statusHistory: { status: existing.status, date: now, message: note } },
    },
    { returnDocument: "after" },
  );

  const application = serializeDocument(result);

  /* Both run after the record is written and neither can throw: a mail
     problem must not turn a settled payment into an error for someone
     whose money has already left their account. */
  const [admins, receipt] = application
    ? await Promise.all([
        notifyAdminsOfApplicationFee(application),
        notifyApplicantOfApplicationFee(application),
      ])
    : [{ sent: 0, failed: 0, recipients: 0 }, { sent: false }];

  return {
    application,
    alreadyPaid: false,
    adminsNotified: admins.sent,
    applicantNotified: receipt.sent,
  };
}
