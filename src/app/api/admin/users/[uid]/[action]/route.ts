import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/server/admin";
import { userAction, type UserAction } from "@/lib/server/admin-data";
import { ApiError, handle } from "@/lib/server/http";

type Ctx = { params: Promise<{ uid: string; action: string }> };

const ACTIONS: UserAction[] = ["block", "unblock", "reset-role", "delete", "grant-plan"];
const planSchema = z.object({ planId: z.enum(["weekly", "monthly", "yearly"], "Choose a plan.") });

/** Admin panel: block, unblock, reset role, delete, or give a free plan. Each is logged. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin(req);
  const { uid, action } = await ctx.params;
  if (!ACTIONS.includes(action as UserAction)) throw new ApiError(404, "Unknown action.");
  const planId = action === "grant-plan" ? planSchema.parse(await req.json()).planId : undefined;
  return userAction(admin, uid, action as UserAction, planId);
});
