import { handle, requireRole } from "@/lib/server/http";
import { paidPlans } from "@/lib/server/plans";

/**
 * The owner's paid plans, for the payment history in the app. Only what was bought, never plan
 * prices: the app does not sell plans (Google Play rule).
 */
export const GET = handle(async (req) => {
  const { session } = await requireRole(req, "owner");
  return { payments: await paidPlans(session.uid) };
});
