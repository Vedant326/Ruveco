import type { NextRequest } from "next/server";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { clearDriverMode } from "@/lib/server/driver-mode";
import { ApiError, handle, requireRole } from "@/lib/server/http";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({ ownerDrives: z.boolean() });

/**
 * Whether the owner drives this vehicle. Only changes who new trips are assigned to by default;
 * trips already created keep their driver.
 */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { session } = await requireRole(req, "owner");
  const { ownerDrives } = schema.parse(await req.json());

  const ref = adminDb().doc(`vehicles/${id}`);
  const snap = await ref.get();
  // Same answer as "not found" so vehicle IDs cannot be probed.
  if (!snap.exists || snap.get("ownerId") !== session.uid) throw new ApiError(404, "Vehicle not found.");
  await ref.update({ ownerDrives });
  // No longer driving it: the owner's Driver Mode with this vehicle ends.
  if (!ownerDrives && snap.get("driverMode.uid") === session.uid) await clearDriverMode(session.uid);
  return { ownerDrives };
});
