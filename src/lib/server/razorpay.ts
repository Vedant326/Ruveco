import { createHmac, timingSafeEqual } from "node:crypto";
import { ApiError } from "./http";

// Razorpay (payments for owner listing plans). Server only: the key secret and webhook secret
// never reach the browser. Keys come from the environment (see .env.example); until they are
// set, payments are simply switched off.

const API = "https://api.razorpay.com/v1";

/** The key ID and secret, or null while the Razorpay account is not set up yet. */
export function razorpayKeys() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  return keyId && keySecret ? { keyId, keySecret } : null;
}

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt: string;
}

/** Creates an order for [amount] paise. Checkout then takes the payment for exactly this order. */
export async function createOrder(input: { amount: number; receipt: string; notes: Record<string, string> }): Promise<RazorpayOrder> {
  const keys = razorpayKeys();
  if (!keys) throw new ApiError(503, "Online payments are not set up yet. Please try again later.");

  const res = await fetch(`${API}/orders`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: input.amount, currency: "INR", receipt: input.receipt, notes: input.notes }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) {
    // Razorpay's error text says what is wrong (for example wrong keys); it holds no secrets.
    console.error("[razorpay] create order failed", res?.status, await res?.text().catch(() => ""));
    throw new ApiError(502, "Could not start the payment. Please try again.");
  }
  return (await res.json()) as RazorpayOrder;
}

interface RazorpayPayment {
  method?: string;
  bank?: string | null;
  wallet?: string | null;
  card?: { last4?: string; network?: string } | null;
}

const METHOD_NAMES: Record<string, string> = { upi: "UPI", netbanking: "Netbanking", wallet: "Wallet", emi: "EMI", paylater: "Pay later", card: "Card" };

/**
 * How a payment was made, for its receipt: "Card ending 1111", "UPI", "Netbanking (HDFC)".
 * Null when Razorpay has no method for it; undefined when Razorpay could not be asked (try again later).
 */
export async function paymentMethod(paymentId: string): Promise<string | null | undefined> {
  const keys = razorpayKeys();
  if (!keys) return undefined;
  const res = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}?expand[]=card`, {
    headers: { Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString("base64")}` },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!res?.ok) return undefined;
  const p = (await res.json().catch(() => ({}))) as RazorpayPayment;
  if (!p.method) return null;
  const name = METHOD_NAMES[p.method] ?? p.method;
  if (p.method === "card" && p.card?.last4) return `${p.card.network ? `${p.card.network} card` : "Card"} ending ${p.card.last4}`;
  if (p.method === "netbanking" && p.bank) return `${name} (${p.bank})`;
  if (p.method === "wallet" && p.wallet) return `${name} (${p.wallet})`;
  return name;
}

function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Checkout's success signature: HMAC-SHA256 of "order_id|payment_id" with the key secret. */
export function validPaymentSignature(orderId: string, paymentId: string, signature: string) {
  const keys = razorpayKeys();
  if (!keys) return false;
  const expected = createHmac("sha256", keys.keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  return sameText(expected, signature);
}

/** A webhook's X-Razorpay-Signature: HMAC-SHA256 of the raw request body with the webhook secret. */
export function validWebhookSignature(rawBody: string, signature: string | null) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return sameText(expected, signature);
}
