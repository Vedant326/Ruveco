import { ApiError, handle } from "@/lib/server/http";
import { activatePlan, markPaymentFailed } from "@/lib/server/plans";
import { validWebhookSignature } from "@/lib/server/razorpay";

interface WebhookEvent {
  event: string;
  payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string } } };
}

/**
 * Razorpay calls this when a payment is captured or fails (set up in the Razorpay dashboard,
 * see SETUP.md). It makes a paid plan start even if the owner closed the page before the
 * browser could confirm it. Only requests signed with the webhook secret are accepted.
 */
export const POST = handle(async (req) => {
  // The signature covers the exact bytes Razorpay sent, so the body is read as text first.
  const raw = await req.text();
  if (!validWebhookSignature(raw, req.headers.get("x-razorpay-signature"))) throw new ApiError(400, "Invalid signature.");

  const body = JSON.parse(raw) as WebhookEvent;
  const payment = body.payload?.payment?.entity;
  if (!payment?.order_id || !payment.id) return { ok: true };

  if (body.event === "order.paid" || body.event === "payment.captured") {
    const result = await activatePlan(payment.order_id, payment.id);
    // Orders made elsewhere in the same Razorpay account are not ours: acknowledged and ignored.
    if (!result) console.info(`[razorpay] webhook ${body.event} for unknown order ${payment.order_id}`);
  } else if (body.event === "payment.failed") {
    await markPaymentFailed(payment.order_id);
  }
  return { ok: true };
});
