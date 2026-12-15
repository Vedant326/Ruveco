import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server/admin";
import { cancelBooking } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string }> };

/** Admin panel: cancels a request still waiting for the owner's answer. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const admin = await requireAdmin(req);
  const { id } = await ctx.params;
  return cancelBooking(admin, id);
});
