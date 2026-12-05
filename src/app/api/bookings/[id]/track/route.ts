import type { NextRequest } from "next/server";
import { ApiError, handle, requireSession } from "@/lib/server/http";
import { loadBooking } from "@/lib/server/market";
import { tripTrackResponse } from "@/lib/server/track";
import { loadTrip } from "@/lib/server/trips";

type Ctx = { params: Promise<{ id: string }> };

/** Live tracking of an accepted booking's trip, for its customer. Same data as the tracking link. */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const full = req.nextUrl.searchParams.get("full") === "1";
  const session = await requireSession(req);
  const booking = await loadBooking(id);
  if (booking.customerId !== session.uid) throw new ApiError(404, "Booking not found.");
  if (booking.status !== "accepted" || !booking.tripId) throw new ApiError(404, "Tracking starts once the owner accepts.");

  const body = await tripTrackResponse(await loadTrip(booking.tripId), full);
  if (!body) throw new ApiError(404, "Tracking is not available for this trip any more.");
  return body;
});
