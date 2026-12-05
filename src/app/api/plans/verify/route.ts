import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { ApiError, handle, requireRole } from "@/lib/server/http";
import { activatePlan } from "@/lib/server/plans";
import { validPaymentSignature } from "@/lib/server/razorpay";

const schema = z.object({
  orderId: z.string().regex(/^order_[A-Za-z0-9]{6,40}$/),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{6,40}$/),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
});

/**
 * Right after Checkout succeeds: checks Razorpay's signature (proof that this payment paid this
 * order) and gives the owner the plan. The webhook does the same if the browser never gets here.
 */
export const POST = handle(async (req) => {
  const { session } = await requireRole(req, "owner");
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) throw new ApiError(400, "Payment could not be verified. If money was taken, your plan starts within a few minutes.");
  const { orderId, paymentId, signature } = parsed.data;

  const payment = await adminDb().doc(`planPayments/${orderId}`).get();
  // Same answer as "not found" so order IDs cannot be probed.
  if (!payment.exists || payment.get("ownerId") !== session.uid) throw new ApiError(404, "Payment not found.");
  if (!validPaymentSignature(orderId, paymentId, signature)) {
    throw new ApiError(400, "Payment could not be verified. If money was taken, your plan starts within a few minutes.");
  }

  const result = await activatePlan(orderId, paymentId);
  if (!result) throw new ApiError(404, "Payment not found.");
  return result;
});
