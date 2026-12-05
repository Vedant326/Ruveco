import type { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import type { Place, Trip } from "@/lib/types";
import type { goodsList } from "./goods";
import { toStoredGoods } from "./goods";
import { ApiError } from "./http";
import { sendPush } from "./push";
import { downsample, getRoute } from "./routing";
import { addNotification, syncTripAccess, type NotificationInput } from "./trips";

export interface NewTrip {
  vehicleId: string;
  driverId: string;
  date: string;
  source: Place;
  destination: Place;
  pickupAt: number;
  deliveryAt: number;
  receiverName: string;
  receiverPhone: string;
  goodsDescription: string;
  goods: z.infer<typeof goodsList>;
  /** Trips made from a customer's booking. */
  customerId?: string;
  bookingId?: string;
}

/**
 * Creates a scheduled trip for one of the owner's vehicles and drivers, and tells the driver.
 * Used by Create Trip and by accepting a customer's booking.
 */
export async function createTrip(owner: { uid: string; companyName: string | null }, body: NewTrip) {
  const db = adminDb();
  const [vehicleSnap, driverSnap] = await Promise.all([
    db.doc(`vehicles/${body.vehicleId}`).get(),
    db.doc(`drivers/${body.driverId}`).get(),
  ]);
  if (!vehicleSnap.exists || vehicleSnap.get("ownerId") !== owner.uid) {
    throw new ApiError(400, "Choose one of your registered vehicles");
  }
  if (!driverSnap.exists || driverSnap.get("ownerId") !== owner.uid) {
    throw new ApiError(400, "Choose a driver registered under your company");
  }

  const route = await getRoute(body.source, body.destination);
  const tripRef = db.collection("trips").doc();
  const counterRef = db.doc("counters/trips");

  const trip: Omit<Trip, "id" | "tripCode"> = {
    ownerId: owner.uid,
    companyName: owner.companyName ?? "",
    vehicleId: vehicleSnap.id,
    vehicleNumber: vehicleSnap.get("number"),
    vehicleType: vehicleSnap.get("type"),
    vehicleCompany: vehicleSnap.get("company"),
    driverId: driverSnap.id,
    driverName: driverSnap.get("name"),
    driverPhone: driverSnap.get("phone"),
    date: body.date,
    source: body.source,
    destination: body.destination,
    pickupAt: body.pickupAt,
    deliveryAt: body.deliveryAt,
    receiverName: body.receiverName,
    receiverPhone: body.receiverPhone,
    goodsDescription: body.goodsDescription,
    goods: toStoredGoods(body.goods),
    documents: [],
    status: "scheduled",
    cancelReason: null,
    distanceKm: Math.round(route.distanceKm * 10) / 10,
    durationMin: Math.round(route.durationSec / 60),
    totalFuel: null,
    fuelCost: null,
    paymentReceived: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    trackingToken: null,
    ...(body.customerId ? { customerId: body.customerId, bookingId: body.bookingId ?? null } : {}),
    createdAt: Date.now(),
  };

  const tripCode = await db.runTransaction(async (tx) => {
    const counter = await tx.get(counterRef);
    const next = ((counter.get("value") as number | undefined) ?? 0) + 1;
    const code = `RV-${String(next).padStart(5, "0")}`;
    tx.set(counterRef, { value: next });
    tx.set(tripRef, { ...trip, tripCode: code });
    // Planned route line, kept apart from the trip so lists stay light.
    tx.set(db.doc(`tripRoutes/${tripRef.id}`), {
      ownerId: trip.ownerId,
      driverId: trip.driverId,
      coords: downsample(route.coords, 300).flat(),
    });
    addNotification(tx, assigned(code));
    return code;
  });

  await Promise.all([
    syncTripAccess({ id: tripRef.id, ownerId: trip.ownerId, driverId: trip.driverId, status: "scheduled" }),
    sendPush([assigned(tripCode)]),
  ]);
  return { id: tripRef.id, tripCode, driverName: trip.driverName, driverPhone: trip.driverPhone };

  function assigned(code: string): NotificationInput {
    return {
      userId: trip.driverId,
      tripId: tripRef.id,
      tripCode: code,
      title: "New trip assigned",
      message: `New trip ${code} assigned to you. Vehicle ${trip.vehicleNumber}.`,
    };
  }
}
