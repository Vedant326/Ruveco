import { adminBucket, adminDb, adminRtdb } from "@/lib/firebase/admin";
import type { Trip, Vehicle } from "@/lib/types";
import { deleteDocs } from "./account-deletion";
import { clearDriverMode } from "./driver-mode";
import { ApiError } from "./http";

/**
 * "Delete trip" in the app: a completed or cancelled trip and everything hanging off it (documents and
 * fuel bills, the planned route, GPS points, tracking links, and notifications that would open it).
 * It goes for the driver too. Notifications about a customer's booking stay: they open the booking,
 * which stays (it then shows no trip).
 *
 * The trip record is removed last, so if a step fails the request can simply be sent again.
 */
export async function deleteTrip(trip: Trip) {
  if (trip.status !== "completed" && trip.status !== "cancelled") {
    throw new ApiError(409, "Only a completed or cancelled trip can be deleted.");
  }
  const db = adminDb();
  const rtdb = adminRtdb();

  const notes = await db.collection("notifications").where("tripId", "==", trip.id).get();
  await Promise.all([
    adminBucket().deleteFiles({ prefix: `trips/${trip.id}/` }),
    rtdb.ref(`tracking/${trip.id}`).remove(),
    rtdb.ref(`tripAccess/${trip.id}`).remove(),
    trip.trackingToken ? rtdb.ref(`tokens/${trip.trackingToken}`).remove() : null,
  ]);
  await deleteDocs([...notes.docs.filter((d) => !d.get("bookingId")).map((d) => d.ref), db.doc(`tripRoutes/${trip.id}`)]);
  await db.doc(`trips/${trip.id}`).delete();
  console.info(`[trip] deleted ${trip.id} (${trip.tripCode})`);
}

/**
 * "Delete vehicle" in the app: the vehicle and its documents. Past trips keep the vehicle's number,
 * company and type. Refused while it has a trip that is scheduled or in progress, or booking requests
 * waiting for an answer. Driver Mode with this vehicle ends, so that phone stops sharing.
 */
export async function deleteVehicle(vehicle: Vehicle) {
  const db = adminDb();
  const [trips, bookings] = await Promise.all([
    db.collection("trips").where("vehicleId", "==", vehicle.id).select("status").get(),
    db.collection("bookings").where("vehicleId", "==", vehicle.id).select("status").get(),
  ]);
  if (trips.docs.some((d) => d.get("status") === "scheduled" || d.get("status") === "in_progress")) {
    throw new ApiError(409, "This vehicle has a scheduled trip or a trip in progress. Cancel or end it before deleting the vehicle.");
  }
  if (bookings.docs.some((d) => d.get("status") === "requested")) {
    throw new ApiError(409, "This vehicle has booking requests waiting. Accept or decline them before deleting the vehicle.");
  }

  if (vehicle.driverMode?.uid) await clearDriverMode(vehicle.driverMode.uid);
  await adminBucket().deleteFiles({ prefix: `vehicles/${vehicle.ownerId}/${vehicle.id}/` });
  await db.doc(`vehicles/${vehicle.id}`).delete();
  console.info(`[vehicle] deleted ${vehicle.id} (${vehicle.number})`);
}
