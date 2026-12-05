import type { Transaction } from "firebase-admin/firestore";
import { LISTING_PLANS } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import type { ListingPlan, PlanPayment, PlanReceipt } from "@/lib/types";
import { ApiError } from "./http";
import { paymentMethod } from "./razorpay";

const DAY_MS = 24 * 60 * 60_000;

/** Reads the receipt counter in [tx]; the caller saves `value` back with the payment it numbers. */
async function nextReceipt(tx: Transaction) {
  const ref = adminDb().doc("counters/planReceipts");
  const value = (((await tx.get(ref)).get("value") as number | undefined) ?? 0) + 1;
  return { ref, value, receiptNo: `RVP-${String(value).padStart(5, "0")}` };
}

/**
 * Marks a plan payment as paid and gives the owner the plan. A new plan starts when the current
 * one ends, so buying early never loses days. The payment gets the next receipt number.
 *
 * Both the browser (right after Checkout) and Razorpay's webhook call this, often both for the
 * same payment, so it runs in a transaction and only the first call extends the plan.
 * Returns null for an order Ruveco did not create.
 */
export async function activatePlan(orderId: string, paymentId: string): Promise<{ planId: string; activeUntil: number } | null> {
  const db = adminDb();
  const paymentRef = db.doc(`planPayments/${orderId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(paymentRef);
    if (!snap.exists) return null;
    const payment = snap.data() as Omit<PlanPayment, "id">;
    if (payment.status === "paid") return { planId: payment.planId, activeUntil: payment.activeUntil ?? 0 };

    const plan = LISTING_PLANS.find((p) => p.id === payment.planId);
    if (!plan) return null;
    const userRef = db.doc(`users/${payment.ownerId}`);
    const current = (await tx.get(userRef)).get("listingPlan") as ListingPlan | undefined;
    const receipt = await nextReceipt(tx);
    const now = Date.now();
    const startsAt = Math.max(now, current?.activeUntil ?? 0);
    const activeUntil = startsAt + plan.days * DAY_MS;

    tx.set(userRef, { listingPlan: { id: plan.id, activeUntil } }, { merge: true });
    tx.set(receipt.ref, { value: receipt.value });
    tx.update(paymentRef, { status: "paid", paymentId, paidAt: now, startsAt, activeUntil, receiptNo: receipt.receiptNo });
    return { planId: plan.id, activeUntil };
  });
}

/** Razorpay said the payment failed: noted on a payment that is not paid yet. */
export async function markPaymentFailed(orderId: string) {
  const ref = adminDb().doc(`planPayments/${orderId}`);
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.get("status") === "created") tx.update(ref, { status: "failed" });
  });
}

function toReceipt(p: PlanPayment): PlanReceipt {
  return {
    id: p.id,
    planId: p.planId,
    amount: p.amount,
    currency: p.currency,
    paymentId: p.paymentId,
    paidAt: p.paidAt,
    activeUntil: p.activeUntil,
    // Payments from before receipts existed: their start worked out from the plan length.
    startsAt: p.startsAt ?? (p.activeUntil ? p.activeUntil - (LISTING_PLANS.find((x) => x.id === p.planId)?.days ?? 0) * DAY_MS : undefined),
    receiptNo: p.receiptNo,
    method: p.method ?? null,
  };
}

/** The owner's paid plans, newest first (payment history on the website and in the app). */
export async function paidPlans(ownerId: string): Promise<PlanReceipt[]> {
  const snap = await adminDb().collection("planPayments").where("ownerId", "==", ownerId).get();
  return snap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as PlanPayment)
    .filter((p) => p.status === "paid")
    .sort((a, b) => (b.paidAt ?? 0) - (a.paidAt ?? 0))
    .slice(0, 100)
    .map(toReceipt);
}

/**
 * One paid plan of [ownerId] for its receipt. Fills in what older payments lack: a receipt number,
 * and how it was paid (asked from Razorpay once, then kept).
 */
export async function receiptFor(ownerId: string, orderId: string): Promise<PlanReceipt> {
  const db = adminDb();
  const ref = db.doc(`planPayments/${orderId}`);
  const snap = await ref.get();
  // Same answer for someone else's payment, so order IDs cannot be probed.
  if (!snap.exists || snap.get("ownerId") !== ownerId || snap.get("status") !== "paid") throw new ApiError(404, "Receipt not found.");
  let payment = { ...snap.data(), id: snap.id } as PlanPayment;

  if (!payment.receiptNo) {
    const receiptNo = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      const existing = fresh.get("receiptNo") as string | undefined;
      if (existing) return existing;
      const receipt = await nextReceipt(tx);
      tx.set(receipt.ref, { value: receipt.value });
      tx.update(ref, { receiptNo: receipt.receiptNo });
      return receipt.receiptNo;
    });
    payment = { ...payment, receiptNo };
  }

  if (payment.method === undefined && payment.paymentId) {
    const method = await paymentMethod(payment.paymentId);
    // Kept only when Razorpay answered, so a timeout is retried next time.
    if (method !== undefined) {
      await ref.update({ method });
      payment = { ...payment, method };
    }
  }
  return toReceipt(payment);
}
