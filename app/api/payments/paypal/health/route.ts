import { NextRequest, NextResponse } from "next/server";
import { isPayPalConfigured, paypalMode } from "@/lib/server/paypal";
import { getSessionUser } from "@/lib/server/session";

/* "Is this deployment on live PayPal or the sandbox?"
 *
 * Worth being able to answer without guessing. The two environments look
 * identical from the outside, and the failure they produce when mixed —
 * a live client id in the browser against the sandbox API, or the
 * reverse — only shows up after a buyer has approved a payment.
 *
 * Administrators only, and it reports no secret: the mode, whether the
 * server has credentials at all, and whether the id the browser gets
 * matches the one the server signs with.
 */

export async function GET(request: NextRequest) {
  const user = await getSessionUser(request);
  if (!user || (user.role !== "admin" && user.role !== "super-admin")) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const serverId = process.env.PAYPAL_CLIENT_ID ?? "";
  const browserId = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID ?? "";
  const mode = paypalMode();

  return NextResponse.json({
    ok: true,
    data: {
      mode,
      configured: isPayPalConfigured(),
      browserClientIdSet: Boolean(browserId),
      /* The ids must be the same account, or the buttons create orders
         one key cannot capture. Compared, never printed. */
      clientIdsMatch: Boolean(serverId) && serverId === browserId,
      /* The last four characters only, so two deployments can be told
         apart in a screenshot without exposing the id. */
      clientIdEndsWith: serverId ? serverId.slice(-4) : null,
      baseUrl: process.env.PAYPAL_BASE_URL ?? "https://api-m.sandbox.paypal.com (default)",
      takingRealMoney: mode === "live" && isPayPalConfigured(),
    },
  });
}
