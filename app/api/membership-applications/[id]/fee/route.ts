import { NextRequest, NextResponse } from "next/server";
import { ensureCoreIndexes } from "@/lib/server/collections";
import { recordApplicationFee } from "@/lib/server/application-fee";

/* Records the non-refundable application fee against an application.
 *
 * Zelle only. The applicant is telling the club they have sent a transfer
 * nobody has seen yet, so it is recorded as `pending-confirmation` until
 * the treasurer finds it in the club account.
 *
 * PayPal used to be accepted here too, on the same terms, which meant a
 * request saying `{"method":"paypal"}` marked the fee paid and emailed
 * the administrators that the money had been captured — without any
 * payment at all. A PayPal fee is now settled only by the capture
 * endpoint, after PayPal confirms what it actually took.
 */

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await ensureCoreIndexes();
    const { id } = await context.params;

    const body = (await request.json().catch(() => ({}))) as {
      method?: "paypal" | "zelle";
      reference?: string;
    };

    if (body.method === "paypal") {
      return NextResponse.json(
        {
          ok: false,
          error: "A PayPal fee is recorded when the payment is captured, not from here.",
        },
        { status: 400 },
      );
    }
    if (body.method !== "zelle") {
      return NextResponse.json({ ok: false, error: "Choose PayPal or Zelle." }, { status: 400 });
    }

    const settled = await recordApplicationFee({
      applicationId: id,
      method: "zelle",
      reference: body.reference,
    });

    if (!settled) {
      return NextResponse.json({ ok: false, error: "Application not found" }, { status: 404 });
    }
    if (settled.alreadyPaid) {
      return NextResponse.json({ ok: true, data: settled.application, alreadyPaid: true });
    }

    return NextResponse.json({
      ok: true,
      data: settled.application,
      adminsNotified: settled.adminsNotified,
      applicantNotified: settled.applicantNotified,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not record the fee";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
