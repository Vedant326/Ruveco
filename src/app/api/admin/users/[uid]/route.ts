import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server/admin";
import { userDetail } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

type Ctx = { params: Promise<{ uid: string }> };

/** Admin panel: one account with its counts and sign-in details. */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await requireAdmin(req);
  const { uid } = await ctx.params;
  return userDetail(uid);
});
