import { randomBytes } from "node:crypto";
import { z } from "zod";
import { LISTING_PLANS } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import { handle, requireRole } from "@/lib/server/http";
import { createOrder, razorpayKeys } from "@/lib/server/razorpay";
import type { PlanPayment } from "@/lib/types";

const schema = z.object({ planId: z.enum(["weekly", "monthly", "yearly"], "Choose a plan") });

/**
 * Starts buying a plan: a Razorpay order for the plan's price (worked out here, never taken from
 * the browser), recorded so the payment can be matched to the owner and plan afterwards.
 */
export const POST = handle(async (req) => {
  const { session, profile } = await requireRole(req, "owner");
  const { planId } = schema.parse(await req.json());
  const plan = LISTING_PLANS.find((p) => p.id === planId)!;
  const amount = plan.price * 100;

  // Receipt: Razorpay allows 40 characters; this one is unique and readable in the dashboard.
  const receipt = `plan_${planId}_${Date.now()}_${randomBytes(3).toString("hex")}`;
  const order = await createOrder({ amount, receipt, notes: { ownerId: session.uid, planId, company: (profile.companyName ?? "").slice(0, 200) } });

  const payment: Omit<PlanPayment, "id"> = {
    ownerId: session.uid,
    planId,
    amount,
    currency: "INR",
    status: "created",
    paymentId: null,
    createdAt: Date.now(),
    paidAt: null,
    activeUntil: null,
  };
  await adminDb().doc(`planPayments/${order.id}`).set(payment);

  return {
    orderId: order.id,
    amount,
    currency: "INR",
    keyId: razorpayKeys()!.keyId,
    plan: { id: plan.id, label: plan.label, days: plan.days },
    prefill: { name: profile.displayName ?? profile.companyName ?? "", email: profile.email ?? "", contact: profile.phone ? `+91${profile.phone}` : "" },
  };
});
