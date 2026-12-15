import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/server/admin";
import { vehicleDocumentUrl } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string; docId: string }> };

/** Admin panel: a 10-minute link to open one of a vehicle's documents. */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  await requireAdmin(req);
  const { id, docId } = await ctx.params;
  return vehicleDocumentUrl(id, docId);
});
