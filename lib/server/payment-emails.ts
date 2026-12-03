import { escapeHtml } from "@/lib/server/email-templates";
import type { Donation } from "@/lib/models/donation";
import type { Order } from "@/lib/models/order";

/* Receipts for donations and store orders.
 *
 * These used to go out through nodemailer over Gmail SMTP, a path left
 * over from before the club moved to Sendridge. The credentials had long
 * since stopped working, so every donation receipt failed with EAUTH and
 * was swallowed, and the administrators' copy was addressed to
 * `your-email@gmail.com` — the placeholder still sitting in SMTP_USER,
 * because ADMIN_EMAIL was never set. The donor saw "thank you" and
 * nobody heard anything.
 *
 * They are written here in the same house style as the membership
 * emails, and sent through the same Sendridge wrapper, so there is one
 * mail path in the application rather than two with only one of them
 * working.
 */

const EKO = {
  green: "#059669",
  red: "#dc2626",
  blue: "#2563eb",
  yellow: "#d97706",
} as const;

const INK = "#0a0a0a";
const MUTED = "#525252";
const LINE = "#e5e5e5";

function layout(options: { title: string; body: string; preheader: string }): string {
  const quad = [EKO.green, EKO.red, EKO.blue, EKO.yellow]
    .map((c) => `<td width="25%" height="4" style="background:${c};font-size:0;line-height:4px;">&nbsp;</td>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(options.title)}</title>
</head>
<body style="margin:0;padding:0;background:#f5f5f5;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(options.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f5f5;">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;overflow:hidden;">
      <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${quad}</tr></table></td></tr>
      <tr><td style="padding:32px 32px 8px;">
        <p style="margin:0;font:400 11px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;letter-spacing:0.22em;text-transform:uppercase;color:${MUTED};">
          Eko Club Philadelphia
        </p>
      </td></tr>
      <tr><td style="padding:0 32px 32px;font:400 15px/1.7 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
        ${options.body}
      </td></tr>
      <tr><td style="padding:20px 32px;border-top:1px solid ${LINE};background:#fafafa;">
        <p style="margin:0;font:400 12px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${MUTED};">
          Eko Club Philadelphia, a Nigerian community association serving the Greater Philadelphia area.
        </p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function heading(text: string): string {
  return `<h1 style="margin:0 0 16px;font:500 26px/1.25 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;letter-spacing:-0.02em;color:${INK};">${escapeHtml(text)}</h1>`;
}

function row(label: string, value?: string): string {
  if (!value?.trim()) return "";
  return `<tr>
    <td style="padding:6px 12px 6px 0;font:400 13px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${MUTED};white-space:nowrap;">${escapeHtml(label)}</td>
    <td style="padding:6px 0;font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">${escapeHtml(value)}</td>
  </tr>`;
}

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const longDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
};

const titleCase = (value: string) =>
  value.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/* ── Donations ─────────────────────────────────────────────────────── */

/** The donor's receipt. Something they may need to keep. */
export function donationReceiptEmail(donation: Donation): { subject: string; html: string } {
  const first = donation.donorName.trim().split(/\s+/)[0] || "there";
  const recurring = donation.type !== "one-time";

  const body = `
${heading(`Thank you, ${escapeHtml(first)}`)}
<p style="margin:0 0 20px;">
  Your gift to Eko Club Philadelphia has been received. This is your receipt.
</p>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;">
  <tr><td style="border-left:3px solid ${EKO.green};background:#f0fdf4;padding:12px 16px;border-radius:0 8px 8px 0;">
    <p style="margin:0;font:500 20px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
      ${money(donation.amount)}${recurring ? ` / ${escapeHtml(donation.type)}` : ""}
    </p>
  </td></tr>
</table>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
  ${row("Reference", donation.referenceNumber)}
  ${row("Towards", titleCase(donation.cause))}
  ${row("Paid by", donation.paymentMethod ? titleCase(donation.paymentMethod) : undefined)}
  ${row("PayPal capture", donation.paypalCaptureId)}
  ${row("Date", longDate(donation.updatedAt))}
</table>

${
  donation.message?.trim()
    ? `<p style="margin:0 0 20px;padding:12px 16px;background:#fafafa;border-radius:8px;font-style:italic;color:${INK};">
         ${escapeHtml(donation.message.trim())}
       </p>`
    : ""
}

${
  recurring
    ? `<p style="margin:0 0 16px;color:${MUTED};font-size:14px;">
         This is the first of your ${escapeHtml(donation.type)} gifts. The club will be in touch about
         repeating it; nothing further is charged automatically.
       </p>`
    : ""
}

<p style="margin:0;color:${MUTED};font-size:14px;">
  Your gift funds scholarships, the medical mission, the winter coat and Thanksgiving drives, and the
  two miles of Big Oak Road the club keeps clear. Thank you.
</p>`;

  return {
    subject: `Your donation receipt — ${donation.referenceNumber}`,
    html: layout({
      title: "Your donation receipt",
      preheader: `${money(donation.amount)} received. Reference ${donation.referenceNumber}.`,
      body,
    }),
  };
}

/** What the committee needs to know about a gift that has landed. */
export function donationAdminEmail(donation: Donation): { subject: string; html: string } {
  const who = donation.isAnonymous ? "An anonymous donor" : donation.donorName;

  const body = `
${heading("A donation has come in")}

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;">
  <tr><td style="border-left:3px solid ${EKO.green};background:#f0fdf4;padding:12px 16px;border-radius:0 8px 8px 0;">
    <p style="margin:0;font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
      ${escapeHtml(who)} gave ${money(donation.amount)}. The money has been captured.
    </p>
  </td></tr>
</table>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
  ${row("Reference", donation.referenceNumber)}
  ${row("Donor", donation.isAnonymous ? "Anonymous" : donation.donorName)}
  ${row("Email", donation.isAnonymous ? undefined : donation.donorEmail)}
  ${row("Phone", donation.isAnonymous ? undefined : donation.donorPhone)}
  ${row("Towards", titleCase(donation.cause))}
  ${row("Kind", donation.type === "one-time" ? "One-off" : titleCase(donation.type))}
  ${row("Paid by", donation.paymentMethod ? titleCase(donation.paymentMethod) : undefined)}
  ${row("PayPal capture", donation.paypalCaptureId)}
  ${row("Date", longDate(donation.updatedAt))}
</table>

${
  donation.message?.trim()
    ? `<p style="margin:0 0 20px;padding:12px 16px;background:#fafafa;border-radius:8px;font-style:italic;color:${INK};">
         ${escapeHtml(donation.message.trim())}
       </p>`
    : ""
}

<p style="margin:0;color:${MUTED};font-size:14px;">
  You are receiving this because you are an administrator of Eko Club Philadelphia.
</p>`;

  return {
    subject: `Donation received: ${money(donation.amount)} from ${donation.isAnonymous ? "an anonymous donor" : donation.donorName}`,
    html: layout({
      title: "A donation has come in",
      preheader: `${money(donation.amount)} towards ${titleCase(donation.cause).toLowerCase()}.`,
      body,
    }),
  };
}

/* ── Store orders ──────────────────────────────────────────────────── */

function itemRows(order: Order): string {
  return order.items
    .map(
      (item) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid ${LINE};font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">${escapeHtml(item.productName)}</td>
        <td style="padding:8px 8px;border-bottom:1px solid ${LINE};text-align:center;font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${MUTED};">&times;${item.quantity}</td>
        <td style="padding:8px 0;border-bottom:1px solid ${LINE};text-align:right;font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">${money(item.subtotal)}</td>
      </tr>`,
    )
    .join("");
}

/** The buyer's order confirmation. */
export function orderReceiptEmail(order: Order): { subject: string; html: string } {
  const first = order.customerName.trim().split(/\s+/)[0] || "there";

  const body = `
${heading(`Thank you, ${escapeHtml(first)}`)}
<p style="margin:0 0 20px;">
  Your order is confirmed and being prepared. This is your receipt.
</p>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
  ${row("Order", order.orderNumber)}
  ${row("Paid by", order.paymentMethod ? titleCase(order.paymentMethod) : undefined)}
  ${row("PayPal capture", order.paypalCaptureId)}
  ${row("Date", longDate(order.createdAt))}
</table>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;">
  ${itemRows(order)}
  <tr>
    <td style="padding:10px 0;font:500 15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">Total</td>
    <td></td>
    <td style="padding:10px 0;text-align:right;font:500 15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">${money(order.total)}</td>
  </tr>
</table>

<p style="margin:0;color:${MUTED};font-size:14px;">
  Any questions about this order, reply to this message.
</p>`;

  return {
    subject: `Your order is confirmed — ${order.orderNumber}`,
    html: layout({
      title: "Your order is confirmed",
      preheader: `${money(order.total)} paid. Order ${order.orderNumber}.`,
      body,
    }),
  };
}

/** What the club needs in order to fulfil an order. */
export function orderAdminEmail(order: Order): { subject: string; html: string } {
  const address = order.shippingAddress
    ? [
        order.shippingAddress.address,
        order.shippingAddress.city,
        order.shippingAddress.state,
        order.shippingAddress.country,
      ]
        .filter(Boolean)
        .join(", ")
    : undefined;

  const body = `
${heading("A store order has been paid")}

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;">
  <tr><td style="border-left:3px solid ${EKO.green};background:#f0fdf4;padding:12px 16px;border-radius:0 8px 8px 0;">
    <p style="margin:0;font:400 14px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">
      ${escapeHtml(order.customerName)} paid ${money(order.total)}. It is ready to be fulfilled.
    </p>
  </td></tr>
</table>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
  ${row("Order", order.orderNumber)}
  ${row("Customer", order.customerName)}
  ${row("Email", order.customerEmail)}
  ${row("Ship to", address)}
  ${row("Paid by", order.paymentMethod ? titleCase(order.paymentMethod) : undefined)}
  ${row("PayPal capture", order.paypalCaptureId)}
</table>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;">
  ${itemRows(order)}
  <tr>
    <td style="padding:10px 0;font:500 15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">Total</td>
    <td></td>
    <td style="padding:10px 0;text-align:right;font:500 15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${INK};">${money(order.total)}</td>
  </tr>
</table>

<p style="margin:0;color:${MUTED};font-size:14px;">
  You are receiving this because you are an administrator of Eko Club Philadelphia.
</p>`;

  return {
    subject: `Order paid: ${order.orderNumber} — ${money(order.total)}`,
    html: layout({
      title: "A store order has been paid",
      preheader: `${order.customerName} paid ${money(order.total)}.`,
      body,
    }),
  };
}
