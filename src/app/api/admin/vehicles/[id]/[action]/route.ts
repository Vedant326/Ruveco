import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server/admin";
import { vehicleAction, type VehicleAction } from "@/lib/server/admin-data";
import { ApiError, handle } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string; action: string }> };

const ACTIONS: VehicleAction[] = ["verify", "unverify", "hide", "unhide"];

/** Admin panel: mark a vehicle verified (customers see it), or hide it from customer search. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin(req);
  const { id, action } = await ctx.params;
  if (!ACTIONS.includes(action as VehicleAction)) throw new ApiError(404, "Unknown action.");
  return vehicleAction(admin, id, action as VehicleAction);
});
