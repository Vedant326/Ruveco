import { FieldValue } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { fmtDate, todayIST } from "@/lib/format";
import { createTrip } from "@/lib/server/create-trip";
import { ApiError, handle, loadProfile, requireSession } from "@/lib/server/http";
import { bookingStatus, canTakeBookings, loadBooking, shortPlace } from "@/lib/server/market";
import { sendPush } from "@/lib/server/push";
import { addNotification, type NotificationInput } from "@/lib/server/trips";
import type { Booking, BookingContact, BookingStatus, UserProfile } from "@/lib/types";

type Ctx = { params: Promise<{ id: string; action: string }> };

const acceptSchema = z
  .object({
    driverId: z.string().min(1, "Choose a driver"),
    pickupAt: z.number().int().positive(),
    deliveryAt: z.number().int().positive(),
  })
  .refine((v) => v.deliveryAt > v.pickupAt, "Delivery time must be after pickup time");

const rejectSchema = z.object({ reason: z.string().trim().max(200).default("") });

const ANSWERED: Record<Exclude<BookingStatus, "requested">, string> = {
  accepted: "This booking is already accepted.",
  rejected: "This booking was already declined.",
  cancelled: "The customer cancelled this booking.",
  expired: "This booking expired: its pickup time has passed.",
};

/** Owner: accept (creates the trip) or reject. Customer: cancel while it waits for an answer. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id, action } = await ctx.params;
  const session = await requireSession(req);
  const booking = await loadBooking(id);
  const isOwner = booking.ownerId === session.uid;
  const isCustomer = booking.customerId === session.uid;
  // Same answer as "not found" so booking IDs cannot be probed.
  if (!isOwner && !isCustomer) throw new ApiError(404, "Booking not found.");

  switch (action) {
    case "accept":
      if (!isOwner) throw new ApiError(403, "Only the vehicle owner can accept this booking.");
      return accept(booking, session.uid, acceptSchema.parse(await req.json()));
    case "reject":
      if (!isOwner) throw new ApiError(403, "Only the vehicle owner can decline this booking.");
      return reject(booking, rejectSchema.parse(await req.json()).reason);
    case "cancel":
      if (!isCustomer) throw new ApiError(403, "Only the customer can cancel this request.");
      return cancel(booking);
    default:
      throw new ApiError(404, "Unknown action.");
  }
});

/**
 * Moves a waiting booking to its answer inside a transaction, so two answers (two taps, two phones,
 * owner and customer at once) can never both win.
 */
async function claim(booking: Booking, update: Partial<Booking>) {
  const ref = adminDb().doc(`bookings/${booking.id}`);
  await adminDb().runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    const status = bookingStatus({ ...booking, ...(fresh.data() as Booking) });
    if (status !== "requested") throw new ApiError(409, ANSWERED[status]);
    tx.update(ref, update);
  });
}

async function accept(booking: Booking, ownerId: string, body: z.infer<typeof acceptSchema>) {
  const db = adminDb();
  const owner = (await loadProfile(ownerId)) as UserProfile;
  if (todayIST(body.pickupAt) < todayIST()) throw new ApiError(400, "Pickup time cannot be in the past");
  if (!canTakeBookings(owner)) {
    throw new ApiError(402, "Your free bookings are used up. A listing plan is needed to accept more bookings.");
  }
  const vehicle = await db.doc(`vehicles/${booking.vehicleId}`).get();
  if (!vehicle.exists) throw new ApiError(409, "This vehicle was removed, so the booking cannot be accepted.");

  await claim(booking, { status: "accepted", respondedAt: Date.now() });
  let trip: Awaited<ReturnType<typeof createTrip>>;
  try {
    trip = await createTrip(
      { uid: ownerId, companyName: owner.companyName },
      {
        vehicleId: booking.vehicleId,
        driverId: body.driverId,
        date: todayIST(body.pickupAt),
        source: booking.pickup,
        destination: booking.drop,
        pickupAt: body.pickupAt,
        deliveryAt: body.deliveryAt,
        // The customer receives the goods unless they tell the owner otherwise.
        receiverName: booking.customerName,
        receiverPhone: booking.customerPhone,
        goodsDescription: booking.load,
        goods: [],
        customerId: booking.customerId,
        bookingId: booking.id,
      },
    );
  } catch (err) {
    // No trip was made: put the request back so the owner can try again.
    await db.doc(`bookings/${booking.id}`).update({ status: "requested", respondedAt: null });
    throw err;
  }

  const contact: BookingContact = {
    companyName: owner.companyName ?? "",
    ownerName: owner.displayName ?? "",
    ownerPhone: owner.phone ?? "",
    vehicleNumber: vehicle.get("number"),
    vehicleCompany: vehicle.get("company"),
  };
  const note: NotificationInput = {
    userId: booking.customerId,
    tripId: trip.id,
    tripCode: trip.tripCode,
    bookingId: booking.id,
    title: "Booking accepted",
    message: `${contact.companyName || contact.ownerName || "The owner"} accepted your booking for ${fmtDate(body.pickupAt)}. You can now call them.`,
  };
  const paidPlan = owner.listingPlan && owner.listingPlan.activeUntil > Date.now();
  const batch = db.batch();
  batch.update(db.doc(`bookings/${booking.id}`), { tripId: trip.id, tripCode: trip.tripCode, contact });
  // Without a paid plan, this booking uses one of the free ones.
  if (!paidPlan) batch.update(db.doc(`users/${ownerId}`), { freeBookingsUsed: FieldValue.increment(1) });
  addNotification(batch, note);
  await batch.commit();
  await sendPush([note]);
  return { tripId: trip.id, tripCode: trip.tripCode };
}

async function reject(booking: Booking, reason: string) {
  await claim(booking, { status: "rejected", respondedAt: Date.now(), rejectReason: reason || null });
  const note: NotificationInput = {
    userId: booking.customerId,
    tripId: "",
    tripCode: "",
    bookingId: booking.id,
    title: "Booking not accepted",
    message: `Your booking for ${shortPlace(booking.pickup.address)} to ${shortPlace(booking.drop.address)} on ${fmtDate(booking.pickupAt)} was not accepted${reason ? `: ${reason}` : ""}. Try another vehicle.`,
  };
  await notify(note);
  return { status: "rejected" };
}

async function cancel(booking: Booking) {
  await claim(booking, { status: "cancelled", respondedAt: Date.now() });
  const note: NotificationInput = {
    userId: booking.ownerId,
    tripId: "",
    tripCode: "",
    bookingId: booking.id,
    title: "Booking cancelled",
    message: `${booking.customerName} cancelled their booking request for ${booking.vehicleNumber}.`,
  };
  await notify(note);
  return { status: "cancelled" };
}

async function notify(note: NotificationInput) {
  const batch = adminDb().batch();
  addNotification(batch, note);
  await batch.commit();
  await sendPush([note]);
}
