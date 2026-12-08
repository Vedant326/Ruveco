import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { ApiError, handle, requireRole } from "@/lib/server/http";
import { deleteVehicle } from "@/lib/server/record-deletion";
import type { Vehicle } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** The owner deletes one of their vehicles (see deleteVehicle). */
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { session } = await requireRole(req, "owner");

  const snap = await adminDb().doc(`vehicles/${id}`).get();
  // Same answer as "not found" so vehicle IDs cannot be probed.
  if (!snap.exists || snap.get("ownerId") !== session.uid) throw new ApiError(404, "Vehicle not found.");
  await deleteVehicle({ ...snap.data(), id } as Vehicle);
});
