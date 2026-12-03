// PayPal REST API server-side utilities

/* Configuration, all server side except the client id:
 *
 *   PAYPAL_CLIENT_ID      from the PayPal developer dashboard.
 *   PAYPAL_CLIENT_SECRET  the matching secret. Never reaches the browser.
 *   PAYPAL_BASE_URL       https://api-m.sandbox.paypal.com while testing,
 *                         https://api-m.paypal.com once live. The default
 *                         is the sandbox, so an unset variable cannot
 *                         quietly start taking real money.
 *
 * NEXT_PUBLIC_PAYPAL_CLIENT_ID carries the same client id to the browser
 * for the buttons. It must match PAYPAL_CLIENT_ID, and it must come from
 * the same PayPal environment as PAYPAL_BASE_URL: a live client id with
 * the sandbox API, or the reverse, fails at capture with an opaque error
 * after the buyer has already approved the payment.
 */

const CLIENT_ID = process.env.PAYPAL_CLIENT_ID ?? "";
const CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET ?? "";
const SANDBOX_BASE = "https://api-m.sandbox.paypal.com";
const BASE = (process.env.PAYPAL_BASE_URL ?? SANDBOX_BASE).replace(/\/$/, "");

/** "live" or "sandbox", for logs and the admin-facing health check. */
export function paypalMode(): "live" | "sandbox" {
  return BASE.includes("sandbox") ? "sandbox" : "live";
}

/* An access token lasts about nine hours. Fetching one per API call cost a
   round trip on every create and every capture, and counted against the
   rate limit for nothing. It is cached until a minute before it expires,
   in this process only, so a restart simply fetches a new one. */
let cached: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });

  /* Checked explicitly: without this a rejected key returned undefined and
     the failure surfaced later as "Cannot read properties of undefined",
     which says nothing about the real problem. */
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 401) {
      throw new Error(
        `PayPal rejected the credentials (${paypalMode()}). Check PAYPAL_CLIENT_ID and ` +
          "PAYPAL_CLIENT_SECRET, and that they belong to the same environment as PAYPAL_BASE_URL.",
      );
    }
    throw new Error(`PayPal could not issue a token: ${res.status} ${detail.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("PayPal returned no access token.");

  cached = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max((data.expires_in ?? 3600) - 60, 60) * 1000,
  };
  return cached.token;
}

async function paypalFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
  });
  if (!res.ok) {
    /* PayPal puts the useful part in `details`, not `message`: "Invalid
       request - see details" on its own sends you hunting. */
    const err = (await res.json().catch(() => ({}))) as {
      message?: string;
      details?: { issue?: string; description?: string }[];
      debug_id?: string;
    };
    const issues = (err.details ?? [])
      .map((d) => [d.issue, d.description].filter(Boolean).join(": "))
      .filter(Boolean)
      .join("; ");
    const parts = [err.message ?? `PayPal error ${res.status}`, issues, err.debug_id && `debug_id ${err.debug_id}`];
    throw new Error(parts.filter(Boolean).join(" — "));
  }
  return res.json() as Promise<T>;
}

// ─── Create order ─────────────────────────────────────────────────────────────

export interface PayPalOrderResult {
  id: string;
  status: string;
  links: { href: string; rel: string; method: string }[];
}

export async function paypalCreateOrder(params: {
  amountUSD: string; // e.g. "10.00"
  description: string;
  invoiceId?: string;
  requestId?: string;
}): Promise<PayPalOrderResult> {
  return paypalFetch<PayPalOrderResult>("/v2/checkout/orders", {
    method: "POST",
    ...(params.requestId ? { headers: { "PayPal-Request-Id": params.requestId } } : {}),
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: { currency_code: "USD", value: params.amountUSD },
          description: params.description,
          invoice_id: params.invoiceId,
        },
      ],
    }),
  });
}

// ─── Capture order ────────────────────────────────────────────────────────────

export interface PayPalCaptureResult {
  id: string;
  status: string; // "COMPLETED" | "DECLINED" | ...
  payer: { email_address: string; name: { given_name: string; surname: string } };
  purchase_units: {
    invoice_id?: string;
    payments: {
      captures: {
        id: string;
        status: string;
        amount: { value: string; currency_code: string };
      }[];
    };
  }[];
}

export async function paypalCaptureOrder(orderId: string): Promise<PayPalCaptureResult> {
  return paypalFetch<PayPalCaptureResult>(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: "POST",
    headers: { "PayPal-Request-Id": `capture-${orderId}` },
    body: "{}",
  });
}

/** Recover a completed capture after a network failure or an expired idempotency window. */
export async function paypalGetOrder(orderId: string): Promise<PayPalCaptureResult> {
  return paypalFetch<PayPalCaptureResult>(`/v2/checkout/orders/${encodeURIComponent(orderId)}`);
}

// ─── Check if configured ──────────────────────────────────────────────────────

export function isPayPalConfigured(): boolean {
  return Boolean(CLIENT_ID && CLIENT_SECRET);
}

/** The totals PayPal actually settled, in cents, with the currencies seen. */
export function capturedTotals(result: PayPalCaptureResult): {
  cents: number;
  currencies: string[];
  captureIds: string[];
  allCompleted: boolean;
} {
  const captures = result.purchase_units.flatMap((unit) => unit.payments?.captures ?? []);
  return {
    /* Rounded per capture before summing: 0.1 + 0.2 in floating point is
       not 0.3, and money compared with a tolerance is money lost. */
    cents: captures.reduce((sum, c) => sum + Math.round(Number(c.amount.value) * 100), 0),
    currencies: [...new Set(captures.map((c) => c.amount.currency_code))],
    captureIds: captures.map((c) => c.id),
    allCompleted: captures.length > 0 && captures.every((c) => c.status === "COMPLETED"),
  };
}
