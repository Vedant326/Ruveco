import { randomBytes } from "node:crypto";
import { z } from "zod";
import { FREE_BOOKINGS } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import type { Booking, CustomerBooking, Trip, UserProfile, VehicleListing } from "@/lib/types";
import { ApiError } from "./http";

export const placeSchema = z.object({
  address: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** What an owner fills in to show a vehicle to customers. */
export const listingSchema = z.object({
  enabled: z.boolean(),
  base: placeSchema,
  ratePerKm: z.number().positive("Enter the price per km").max(1000, "Price per km looks too high"),
  minFare: z.number().min(0, "Minimum fare cannot be negative").max(1_000_000).default(0),
});

/** The listing as saved on the vehicle. Its ID stays the same when the owner edits it. */
export function toListing(input: z.infer<typeof listingSchema>, existing?: VehicleListing | null): VehicleListing {
  return {
    enabled: input.enabled,
    id: existing?.id ?? randomBytes(16).toString("base64url"),
    base: input.base,
    ratePerKm: Math.round(input.ratePerKm * 100) / 100,
    minFare: Math.round(input.minFare),
    updatedAt: Date.now(),
  };
}

/**
 * Whether customers see the owner's vehicles: a plan that has not ended, or free bookings left.
 * Never for an owner a Ruveco admin blocked.
 */
export function canTakeBookings(owner: Pick<UserProfile, "listingPlan" | "freeBookingsUsed" | "blocked"> | null, now = Date.now()) {
  if (!owner || owner.blocked) return false;
  if (owner.listingPlan && owner.listingPlan.activeUntil > now) return true;
  return (owner.freeBookingsUsed ?? 0) < FREE_BOOKINGS;
}

/** ₹ for the trip: road km from pickup to drop × the owner's rate, never below their minimum fare. */
export function priceFor(distanceKm: number, ratePerKm: number, minFare: number) {
  return Math.max(Math.round(minFare), Math.round(distanceKm * ratePerKm));
}

/** A request the owner never answered expires at the pickup time. */
export function bookingStatus(b: Booking, now = Date.now()) {
  return b.status === "requested" && b.pickupAt < now ? "expired" : b.status;
}

export async function loadBooking(id: string): Promise<Booking> {
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) throw new ApiError(404, "Booking not found.");
  const snap = await adminDb().doc(`bookings/${id}`).get();
  if (!snap.exists) throw new ApiError(404, "Booking not found.");
  return { ...snap.data(), id } as Booking;
}

export function forOwner(b: Booking): Booking {
  return { ...b, status: bookingStatus(b) };
}

/**
 * The customer's view. Listed field by field so nothing that identifies the vehicle or owner
 * (vehicle number, owner ID) is sent before the owner accepts.
 */
export function forCustomer(b: Booking, trip: Trip | null): CustomerBooking {
  const accepted = b.status === "accepted";
  return {
    id: b.id,
    status: bookingStatus(b),
    customerId: b.customerId,
    customerName: b.customerName,
    customerPhone: b.customerPhone,
    customerEmail: b.customerEmail,
    customerAddress: b.customerAddress,
    vehicleType: b.vehicleType,
    pickup: b.pickup,
    drop: b.drop,
    pickupAt: b.pickupAt,
    load: b.load,
    distanceKm: b.distanceKm,
    durationMin: b.durationMin,
    ratePerKm: b.ratePerKm,
    minFare: b.minFare,
    price: b.price,
    contact: accepted ? b.contact : null,
    rejectReason: b.rejectReason,
    cancelledBy: b.cancelledBy,
    tripId: accepted ? b.tripId : null,
    tripCode: accepted ? b.tripCode : null,
    createdAt: b.createdAt,
    respondedAt: b.respondedAt,
    trip: accepted && trip ? { status: trip.status, driverName: trip.driverName, driverPhone: trip.driverPhone } : null,
  };
}

/** First part of an address ("Pune" from "Pune, Maharashtra, 411001"), for short messages. */
export function shortPlace(address: string) {
  return address.split(",")[0].trim() || address;
}
