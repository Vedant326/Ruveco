import { FieldValue } from "firebase-admin/firestore";
import { DRIVER_MODE_FRESH_MS } from "@/lib/constants";
import { adminDb, adminRtdb } from "@/lib/firebase/admin";
import type { UserProfile, Vehicle } from "@/lib/types";

// Driver Mode: a driver (or an owner who drives) shares where they are about once a minute from the
// app, so customers searching near a pickup find their vehicle where it really is.
// - users/{uid}.driverMode     { vehicleId, vehicleNumber, since }  the vehicle they are with
// - vehicles/{id}.driverMode   { uid, name, since }                 who is with this vehicle
// - RTDB driverMode/{uid}      { lat, lng, t }                      latest point, written by the phone
// The server writes the first two; a phone can only write its own point (database.rules.json), and
// that point is only used for the vehicle the server linked it to.

type Point = { lat: number; lng: number };

/** Vehicles this person can turn Driver Mode on with: listed for customers, and theirs to drive. */
export async function driverModeVehicles(uid: string, profile: UserProfile): Promise<Vehicle[]> {
  const db = adminDb();
  let ownerId: string | null = null;
  if (profile.role === "owner") ownerId = uid;
  else if (profile.role === "driver") ownerId = ((await db.doc(`drivers/${uid}`).get()).get("ownerId") as string | undefined) ?? null;
  if (!ownerId) return [];

  const snap = await db.collection("vehicles").where("ownerId", "==", ownerId).get();
  return snap.docs
    .map((d) => ({ ...d.data(), id: d.id }) as Vehicle)
    .filter((v) => v.listing?.enabled && (profile.role === "driver" || v.ownerDrives === true))
    .sort((a, b) => a.number.localeCompare(b.number));
}

/**
 * Turns Driver Mode on with [vehicle]. One person per vehicle: if someone else had it on with this
 * vehicle, theirs is turned off (their app sees it and stops sharing).
 */
export async function startDriverMode(uid: string, name: string, vehicle: Vehicle) {
  const db = adminDb();
  const now = Date.now();
  const userRef = db.doc(`users/${uid}`);
  const vehicleRef = db.doc(`vehicles/${vehicle.id}`);

  const replaced = await db.runTransaction(async (tx) => {
    const [user, current] = await tx.getAll(userRef, vehicleRef);
    const previousId = user.get("driverMode.vehicleId") as string | undefined;
    const previous = previousId && previousId !== vehicle.id ? await tx.get(db.doc(`vehicles/${previousId}`)) : null;
    const otherId = current.get("driverMode.uid") as string | undefined;
    const other = otherId && otherId !== uid ? await tx.get(db.doc(`users/${otherId}`)) : null;

    if (previous?.exists && previous.get("driverMode.uid") === uid) tx.update(previous.ref, { driverMode: FieldValue.delete() });
    if (other?.exists && other.get("driverMode.vehicleId") === vehicle.id) tx.update(other.ref, { driverMode: FieldValue.delete() });
    tx.update(vehicleRef, { driverMode: { uid, name, since: now } });
    tx.update(userRef, { driverMode: { vehicleId: vehicle.id, vehicleNumber: vehicle.number, since: now } });
    return other ? other.id : null;
  });
  if (replaced) await adminRtdb().ref(`driverMode/${replaced}`).remove();
  return { vehicleId: vehicle.id, vehicleNumber: vehicle.number, since: now };
}

/** Turns Driver Mode off: the person's profile, their vehicle (if still theirs) and their last point. */
export async function clearDriverMode(uid: string) {
  const db = adminDb();
  const userRef = db.doc(`users/${uid}`);
  await db.runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    const vehicleId = user.get("driverMode.vehicleId") as string | undefined;
    const vehicle = vehicleId ? await tx.get(db.doc(`vehicles/${vehicleId}`)) : null;
    if (vehicle?.exists && vehicle.get("driverMode.uid") === uid) tx.update(vehicle.ref, { driverMode: FieldValue.delete() });
    if (user.exists && user.get("driverMode") != null) tx.update(userRef, { driverMode: FieldValue.delete() });
  });
  await adminRtdb().ref(`driverMode/${uid}`).remove();
}

/**
 * Where vehicles with Driver Mode on are now, for search. Left out (so they show at their base, as
 * without Driver Mode): points older than DRIVER_MODE_FRESH_MS, and drivers or vehicles on a trip
 * in progress, which are busy.
 */
export async function livePositions(vehicles: Vehicle[], now = Date.now()): Promise<Map<string, Point>> {
  const live = new Map<string, Point>();
  const driven = vehicles.filter((v) => v.driverMode?.uid);
  if (!driven.length) return live;

  const rtdb = adminRtdb();
  const points = await Promise.all(
    driven.map((v) =>
      rtdb
        .ref(`driverMode/${v.driverMode!.uid}`)
        .get()
        .then((s) => s.val() as { lat?: unknown; lng?: unknown; t?: unknown } | null)
        .catch(() => null),
    ),
  );
  const fresh = driven.flatMap((vehicle, i) => {
    const p = points[i];
    const ok = p && typeof p.lat === "number" && typeof p.lng === "number" && typeof p.t === "number" && now - p.t <= DRIVER_MODE_FRESH_MS;
    return ok ? [{ vehicle, at: { lat: p.lat as number, lng: p.lng as number } }] : [];
  });
  if (!fresh.length) return live;

  const running = await adminDb().collection("trips").where("status", "==", "in_progress").select("driverId", "vehicleId").get();
  const busy = new Set(running.docs.flatMap((d) => [d.get("driverId") as string, d.get("vehicleId") as string]));
  for (const { vehicle, at } of fresh) {
    if (!busy.has(vehicle.driverMode!.uid) && !busy.has(vehicle.id)) live.set(vehicle.id, at);
  }
  return live;
}
