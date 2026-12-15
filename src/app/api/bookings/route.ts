import { z } from "zod";
import { MAX_OPEN_BOOKINGS, PHONE_RE } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import { fmtDate, fmtRupees } from "@/lib/format";
import { ApiError, handle, loadProfile, requireSession } from "@/lib/server/http";
import { bookingStatus, canTakeBookings, forCustomer, forOwner, placeSchema, priceFor, shortPlace } from "@/lib/server/market";
import { sendPush } from "@/lib/server/push";
import { getRoute } from "@/lib/server/routing";
import { addNotification, type NotificationInput } from "@/lib/server/trips";
import type { Booking, Trip, Vehicle, VehicleListing } from "@/lib/types";

const DAY_MS = 24 * 60 * 60_000;

const schema = z
  .object({
    listingId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "This vehicle is no longer available. Please search again."),
    pickup: placeSchema,
    drop: placeSchema,
    pickupAt: z.number().int().positive("Choose the pickup date and time"),
    load: z.string().trim().min(1, "Describe your load").max(200, "Keep the load description under 200 characters"),
    // Asked in the booking form; saved on the account so the next booking is prefilled.
    customer: z.object({
      name: z.string().trim().min(2, "Enter your name").max(60),
      // Only used when the account has no verified phone (signed in with Google).
      phone: z.string().regex(PHONE_RE, "Enter a valid 10-digit mobile number").optional(),
      email: z.union([z.literal(""), z.email("Enter a valid email address")]).default(""),
      address: z.string().trim().max(200, "Keep the address under 200 characters").default(""),
    }),
  })
  .refine((v) => v.pickup.lat !== v.drop.lat || v.pickup.lng !== v.drop.lng, "Drop must be different from pickup");

/** The signed-in person's bookings: requests they sent (customer) or received (owner). Newest first. */
export const GET = handle(async (req) => {
  const session = await requireSession(req);
  const profile = await loadProfile(session.uid);
  const db = adminDb();
  const byNewest = (a: Booking, b: Booking) => b.createdAt - a.createdAt;

  if (profile?.role === "owner") {
    const snap = await db.collection("bookings").where("ownerId", "==", session.uid).get();
    const bookings = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Booking).sort(byNewest).slice(0, 200);
    return { bookings: bookings.map(forOwner) };
  }

  const snap = await db.collection("bookings").where("customerId", "==", session.uid).get();
  const bookings = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Booking).sort(byNewest).slice(0, 100);
  const tripIds = bookings.filter((b) => b.status === "accepted" && b.tripId).map((b) => b.tripId!);
  const trips = new Map<string, Trip>();
  if (tripIds.length) {
    for (const t of await db.getAll(...tripIds.map((id) => db.doc(`trips/${id}`)))) {
      if (t.exists) trips.set(t.id, { ...t.data(), id: t.id } as Trip);
    }
  }
  return { bookings: bookings.map((b) => forCustomer(b, b.tripId ? (trips.get(b.tripId) ?? null) : null)) };
});

/**
 * Sends a booking request to a listed vehicle's owner. The first booking also registers the person
 * as a customer, with the details from the booking form. The price is worked out again here, so
 * it is always the owner's current rate.
 */
export const POST = handle(async (req) => {
  const session = await requireSession(req);
  const body = schema.parse(await req.json());
  const now = Date.now();
  if (body.pickupAt < now - 15 * 60_000) throw new ApiError(400, "Pickup time cannot be in the past");
  if (body.pickupAt > now + 90 * DAY_MS) throw new ApiError(400, "Choose a pickup within the next 90 days");
  // Signed in with Google: the number typed in the booking form, or the one saved with an earlier booking.
  const phone = session.phone ?? body.customer.phone ?? (await loadProfile(session.uid))?.phone ?? null;
  if (!phone) throw new ApiError(400, "Enter your mobile number");

  const db = adminDb();
  const found = (await db.collection("vehicles").where("listing.id", "==", body.listingId).limit(1).get()).docs[0];
  const vehicle = found ? ({ ...found.data(), id: found.id } as Vehicle & { listing: VehicleListing }) : null;
  const gone = "This vehicle is no longer available. Please search again.";
  if (!vehicle?.listing?.enabled || vehicle.hidden) throw new ApiError(404, gone);
  if (vehicle.ownerId === session.uid) throw new ApiError(400, "You cannot book your own vehicle.");
  if (!canTakeBookings(await loadProfile(vehicle.ownerId))) throw new ApiError(404, gone);

  const open = (await db.collection("bookings").where("customerId", "==", session.uid).where("status", "==", "requested").get()).docs
    .map((d) => ({ ...d.data(), id: d.id }) as Booking)
    .filter((b) => bookingStatus(b, now) === "requested");
  if (open.some((b) => b.listingId === body.listingId)) {
    throw new ApiError(409, "You already sent a request for this vehicle. Please wait for the owner's answer.");
  }
  if (open.length >= MAX_OPEN_BOOKINGS) {
    throw new ApiError(429, `You can have up to ${MAX_OPEN_BOOKINGS} requests waiting at once. Cancel one or wait for an answer.`);
  }

  const route = await getRoute(body.pickup, body.drop);
  const distanceKm = Math.round(route.distanceKm * 10) / 10;
  const { name, email, address } = body.customer;
  const ref = db.collection("bookings").doc();
  const booking: Omit<Booking, "id"> = {
    status: "requested",
    customerId: session.uid,
    customerName: name,
    customerPhone: phone,
    customerEmail: email || null,
    customerAddress: address || null,
    ownerId: vehicle.ownerId,
    vehicleId: vehicle.id,
    vehicleNumber: vehicle.number,
    vehicleType: vehicle.type,
    listingId: vehicle.listing.id,
    pickup: body.pickup,
    drop: body.drop,
    pickupAt: body.pickupAt,
    load: body.load,
    distanceKm,
    durationMin: Math.round(route.durationSec / 60),
    ratePerKm: vehicle.listing.ratePerKm,
    minFare: vehicle.listing.minFare,
    price: priceFor(distanceKm, vehicle.listing.ratePerKm, vehicle.listing.minFare),
    contact: null,
    rejectReason: null,
    tripId: null,
    tripCode: null,
    createdAt: now,
    respondedAt: null,
  };
  const note: NotificationInput = {
    userId: vehicle.ownerId,
    tripId: "",
    tripCode: "",
    bookingId: ref.id,
    title: "New booking request",
    message: `${name} wants ${vehicle.number} on ${fmtDate(body.pickupAt)}: ${shortPlace(body.pickup.address)} to ${shortPlace(body.drop.address)}, ${fmtRupees(booking.price)}.`,
  };

  const userRef = db.doc(`users/${session.uid}`);
  await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    if (!user.exists) throw new ApiError(404, "Account not found. Please sign in again.");
    const role = user.get("role") as string | null;
    if (role && role !== "customer") {
      throw new ApiError(409, `This account is registered as ${role === "owner" ? "an owner" : "a driver"}. Sign in with another number to book a vehicle.`);
    }
    tx.update(userRef, {
      role: "customer",
      displayName: name,
      email: email || user.get("email") || null,
      address: address || null,
      phone: user.get("phone") || phone,
      profileComplete: true,
    });
    tx.set(ref, booking);
    addNotification(tx, note);
  });
  await sendPush([note]);
  return { id: ref.id };
});
