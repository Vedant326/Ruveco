import { z } from "zod";
import { SEARCH_RADIUS_KM } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import { handle, requireSession } from "@/lib/server/http";
import { livePositions } from "@/lib/server/driver-mode";
import { canTakeBookings, placeSchema, priceFor } from "@/lib/server/market";
import { getRoute, haversineKm } from "@/lib/server/routing";
import type { UserProfile, Vehicle, VehicleListing, VehicleOffer } from "@/lib/types";

const schema = z
  .object({
    pickup: placeSchema,
    drop: placeSchema,
    vehicleType: z.enum(["LCV", "MCV", "HCV"], "Choose a vehicle type"),
  })
  .refine((v) => v.pickup.lat !== v.drop.lat || v.pickup.lng !== v.drop.lng, "Drop must be different from pickup");

/** Rough minutes for a vehicle to drive the given straight-line km (roads are longer, trucks slower). */
function arrivalMinutes(awayKm: number) {
  return Math.max(10, Math.ceil(((awayKm * 1.3) / 35) * 60 / 5) * 5);
}

/**
 * Vehicles a customer can book: listed, of the chosen type, near the pickup, and owned by someone
 * with a plan or free bookings left. "Near" is from where the vehicle is now when its driver has
 * Driver Mode on, otherwise from its usual base. Only the price and a rounded distance are returned,
 * nothing that identifies or locates the vehicle or its owner; those are shared once the owner
 * accepts a booking.
 */
export const POST = handle(async (req) => {
  const session = await requireSession(req);
  const body = schema.parse(await req.json());
  const db = adminDb();

  // A few hundred listed vehicles per type at most for now, so distance is checked here.
  const snap = await db.collection("vehicles").where("listing.enabled", "==", true).where("type", "==", body.vehicleType).get();
  const listed = snap.docs
    .map((doc) => ({ ...doc.data(), id: doc.id }) as Vehicle & { listing: VehicleListing })
    // Hidden: taken off search by a Ruveco admin.
    .filter((v) => v.listing?.base && v.ownerId !== session.uid && !v.hidden);
  // Live positions only improve the results: if they cannot be read, vehicles show at their base.
  const live = await livePositions(listed).catch((err) => {
    console.error("[search] live positions", err);
    return new Map<string, { lat: number; lng: number }>();
  });
  const near = listed
    .map((v) => {
      const at = live.get(v.id);
      return { vehicle: v, live: Boolean(at), awayKm: haversineKm(at ?? v.listing.base, body.pickup) };
    })
    .filter((x) => x.awayKm <= SEARCH_RADIUS_KM);
  if (!near.length) return { distanceKm: null, durationMin: null, offers: [] };

  const ownerIds = [...new Set(near.map((x) => x.vehicle.ownerId))];
  const owners = await db.getAll(...ownerIds.map((id) => db.doc(`users/${id}`)));
  const active = new Set(owners.filter((o) => o.exists && canTakeBookings(o.data() as UserProfile)).map((o) => o.id));
  const bookable = near.filter((x) => active.has(x.vehicle.ownerId));
  if (!bookable.length) return { distanceKm: null, durationMin: null, offers: [] };

  const route = await getRoute(body.pickup, body.drop);
  const distanceKm = Math.round(route.distanceKm * 10) / 10;
  const offers: VehicleOffer[] = bookable
    .map(({ vehicle, awayKm, live }) => ({
      listingId: vehicle.listing.id,
      vehicleType: vehicle.type,
      // From a live position only whole km, so repeated searches cannot pin down where a driver is.
      awayKm: live ? Math.max(1, Math.round(awayKm)) : Math.round(awayKm * 10) / 10,
      live,
      verified: vehicle.verified === true,
      arrivesInMin: arrivalMinutes(awayKm),
      ratePerKm: vehicle.listing.ratePerKm,
      minFare: vehicle.listing.minFare,
      price: priceFor(distanceKm, vehicle.listing.ratePerKm, vehicle.listing.minFare),
    }))
    .sort((a, b) => a.price - b.price || a.awayKm - b.awayKm)
    .slice(0, 30);

  return { distanceKm, durationMin: Math.round(route.durationSec / 60), offers };
});
