import { LISTING_PLANS } from "@/lib/constants";
import { handle, requireRole } from "@/lib/server/http";
import { paidPlans } from "@/lib/server/plans";
import { razorpayKeys } from "@/lib/server/razorpay";

/** The plans page: prices, whether payments are switched on yet, and the owner's paid plans. */
export const GET = handle(async (req) => {
  const { session } = await requireRole(req, "owner");
  return { configured: razorpayKeys() !== null, plans: LISTING_PLANS, payments: await paidPlans(session.uid) };
});
