import type { NextRequest } from "next/server";
import { ApiError, handle, requireSession } from "@/lib/server/http";
import { deleteTrip } from "@/lib/server/record-deletion";
import { loadTrip } from "@/lib/server/trips";

type Ctx = { params: Promise<{ id: string }> };

/** The owner deletes a completed or cancelled trip (see deleteTrip). */
export const DELETE = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const session = await requireSession(req);
  const trip = await loadTrip(id);

  if (trip.ownerId !== session.uid) {
    if (trip.driverId === session.uid) throw new ApiError(403, "Only the owner can delete this trip.");
    // Same answer as "not found" so trip IDs cannot be probed.
    throw new ApiError(404, "Trip not found.");
  }
  await deleteTrip(trip);
});
