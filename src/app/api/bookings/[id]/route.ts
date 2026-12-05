import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { ApiError, handle, requireSession } from "@/lib/server/http";
import { forCustomer, forOwner, loadBooking } from "@/lib/server/market";
import type { Trip } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** One booking, for its customer or its owner. */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const session = await requireSession(req);
  const booking = await loadBooking(id);

  if (booking.ownerId === session.uid) return { booking: forOwner(booking) };
  // Same answer as "not found" so booking IDs cannot be probed.
  if (booking.customerId !== session.uid) throw new ApiError(404, "Booking not found.");

  let trip: Trip | null = null;
  if (booking.status === "accepted" && booking.tripId) {
    const snap = await adminDb().doc(`trips/${booking.tripId}`).get();
    if (snap.exists) trip = { ...snap.data(), id: snap.id } as Trip;
  }
  return { booking: forCustomer(booking, trip) };
});
