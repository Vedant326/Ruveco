import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ALLOWED_FILE_TYPES, DOC_TYPES, PHONE_RE } from "@/lib/constants";
import { adminBucket, adminDb } from "@/lib/firebase/admin";
import { ApiError, handle, loadProfile, requireSession, type Session } from "@/lib/server/http";
import { goodsList, toStoredGoods } from "@/lib/server/goods";
import { sendPush } from "@/lib/server/push";
import {
  addNotification,
  loadTrip,
  newTrackingToken,
  syncTrackingToken,
  syncTripAccess,
  type NotificationInput,
} from "@/lib/server/trips";
import type { FuelEntry, Trip, TripDocument, TripFeedback } from "@/lib/types";

type Ctx = { params: Promise<{ id: string; action: string }> };

const cancelSchema = z.object({
  reason: z.string().trim().min(1, "Enter a reason for cancelling").max(200),
});

const goodsSchema = z.object({ goods: goodsList });

// Payment received: the owner's figure.
const figuresSchema = z.object({
  paymentReceived: z.number().min(0).max(100_000_000).nullable(),
});

// One fuel fill by the driver: litres, cost, the bill, and where it happened. Shown to the owner.
const fuelSchema = z.object({
  litres: z.number().positive("Enter the litres filled").max(5_000, "Litres look too high"),
  cost: z.number().positive("Enter the fuel cost").max(1_000_000, "Cost looks too high"),
  billPath: z.string().min(1, "Add a photo of the fuel bill"),
  billFileName: z.string().trim().min(1).max(200),
  location: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).nullable().default(null) })
    .nullable()
    .default(null),
});

const fuelRemoveSchema = z.object({ entryId: z.string().min(1) });

// Phone numbers allowed to open the private tracking link.
const privateLinkSchema = z.object({
  phones: z
    .array(z.string().regex(PHONE_RE, "Enter a valid 10-digit mobile number"))
    .max(20, "A private link can have up to 20 phone numbers")
    .transform((phones) => [...new Set(phones)]),
});

const documentSchema = z.object({
  type: z.enum(["eway", "gst", "other"]),
  name: z.string().trim().max(60).default(""),
  fileName: z.string().trim().min(1).max(200),
  path: z.string().min(1),
});

const feedbackSchema = z.object({
  rating: z.number().int().min(1, "Choose a rating").max(5),
  comment: z.string().trim().max(500, "Feedback is too long").default(""),
});

/** Status only ever changes here, never from a form. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id, action } = await ctx.params;
  const session = await requireSession(req);
  const trip = await loadTrip(id);

  const isOwner = trip.ownerId === session.uid;
  const isDriver = trip.driverId === session.uid;
  // Same answer as "not found" so trip IDs cannot be probed.
  if (!isOwner && !isDriver) throw new ApiError(404, "Trip not found.");

  switch (action) {
    case "start":
      if (!isDriver) throw new ApiError(403, "Only the assigned driver can start this trip.");
      return startTrip(trip);
    case "end":
      if (!isDriver) throw new ApiError(403, "Only the assigned driver can end this trip.");
      return endTrip(trip);
    case "cancel":
      if (!isOwner) throw new ApiError(403, "Only the owner can cancel this trip.");
      return cancelTrip(trip, cancelSchema.parse(await req.json()).reason);
    case "goods":
      if (!isOwner) throw new ApiError(403, "Only the owner can change the goods.");
      return saveGoods(trip, goodsSchema.parse(await req.json()).goods);
    case "figures":
      if (!isOwner) throw new ApiError(403, "Only the owner can edit the payment received.");
      await adminDb().doc(`trips/${id}`).update(figuresSchema.parse(await req.json()));
      return;
    case "fuel":
      if (!isDriver) throw new ApiError(403, "Only the assigned driver can add fuel.");
      return addFuel(trip, fuelSchema.parse(await req.json()));
    case "fuel-remove":
      if (!isDriver) throw new ApiError(403, "Only the assigned driver can remove fuel.");
      return removeFuel(trip, fuelRemoveSchema.parse(await req.json()).entryId);
    case "document":
      return addDocument(trip, session, documentSchema.parse(await req.json()));
    case "private-link":
      if (!isOwner) throw new ApiError(403, "Only the owner can share a private link.");
      return savePrivateLink(trip, privateLinkSchema.parse(await req.json()).phones);
    case "feedback":
      return addFeedback(trip, session, isOwner ? "owner" : "driver", feedbackSchema.parse(await req.json()));
    default:
      throw new ApiError(404, "Unknown action.");
  }
});

/** The owner drives this trip themselves (a vehicle they drive), so nobody else is told about their own actions. */
function ownerDrives(trip: Trip) {
  return trip.driverId === trip.ownerId;
}

/** The same news for the customer of a trip made from their booking. Opens their booking. */
function customerNotes(trip: Trip, title: string, message: string): NotificationInput[] {
  if (!trip.customerId || !trip.bookingId) return [];
  return [{ userId: trip.customerId, tripId: trip.id, tripCode: trip.tripCode, bookingId: trip.bookingId, title, message }];
}

async function startTrip(trip: Trip) {
  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);

  // Safe to call twice: a retry after a dropped connection just re-syncs.
  const notes: NotificationInput[] = [];
  if (trip.status !== "in_progress") {
    if (trip.status !== "scheduled") throw new ApiError(409, "Only a scheduled trip can be started.");

    const others = await db.collection("trips").where("driverId", "==", trip.driverId).get();
    if (others.docs.some((doc) => doc.id !== trip.id && doc.get("status") === "in_progress")) {
      throw new ApiError(409, "You already have a trip in progress. End it before starting another.");
    }

    const started = { status: "in_progress" as const, startedAt: Date.now(), trackingToken: newTrackingToken() };
    const note: NotificationInput = {
      userId: trip.ownerId,
      tripId: trip.id,
      tripCode: trip.tripCode,
      title: "Trip started",
      message: `Trip ${trip.tripCode} has started. Driver ${trip.driverName}, vehicle ${trip.vehicleNumber}`,
    };
    const tripNotes = [
      ...(ownerDrives(trip) ? [] : [note]),
      ...customerNotes(trip, "Your vehicle is on the way", `Trip ${trip.tripCode} has started. Driver ${trip.driverName}, vehicle ${trip.vehicleNumber}.`),
    ];
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (fresh.get("status") !== "scheduled") throw new ApiError(409, "Only a scheduled trip can be started.");
      tx.update(ref, started);
      for (const n of tripNotes) addNotification(tx, n);
    });
    Object.assign(trip, started);
    notes.push(...tripNotes);
  }

  await Promise.all([syncTripAccess(trip), syncTrackingToken(trip), sendPush(notes)]);
  return { status: trip.status };
}

async function endTrip(trip: Trip) {
  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);

  const notes: NotificationInput[] = [];
  if (trip.status !== "completed") {
    if (trip.status !== "in_progress") throw new ApiError(409, "Only a trip in progress can be ended.");

    const ended = { status: "completed" as const, completedAt: Date.now() };
    const note: NotificationInput = {
      userId: trip.ownerId,
      tripId: trip.id,
      tripCode: trip.tripCode,
      title: "Trip completed",
      message: `Trip ${trip.tripCode} is completed. Driver ${trip.driverName}, vehicle ${trip.vehicleNumber}`,
    };
    const tripNotes = [
      ...(ownerDrives(trip) ? [] : [note]),
      ...customerNotes(trip, "Delivery completed", `Trip ${trip.tripCode} is completed. Thank you for booking with Ruveco.`),
    ];
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (fresh.get("status") !== "in_progress") throw new ApiError(409, "Only a trip in progress can be ended.");
      tx.update(ref, ended);
      for (const n of tripNotes) addNotification(tx, n);
    });
    Object.assign(trip, ended);
    notes.push(...tripNotes);
  }

  // Closing access stops any further GPS writes for this trip.
  await Promise.all([syncTripAccess(trip), syncTrackingToken(trip), sendPush(notes)]);
  return { status: trip.status };
}

async function cancelTrip(trip: Trip, reason: string) {
  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);

  const note: NotificationInput = {
    userId: trip.driverId,
    tripId: trip.id,
    tripCode: trip.tripCode,
    title: "Trip cancelled",
    message: `Trip ${trip.tripCode} was cancelled by ${trip.companyName || "the owner"}.`,
  };
  const tripNotes = [
    ...(ownerDrives(trip) ? [] : [note]),
    ...customerNotes(trip, "Booking cancelled", `${trip.companyName || "The owner"} cancelled trip ${trip.tripCode}: ${reason}`),
  ];
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get("status") !== "scheduled") throw new ApiError(409, "Only a scheduled trip can be cancelled.");
    tx.update(ref, { status: "cancelled", cancelReason: reason, cancelledAt: Date.now() });
    for (const n of tripNotes) addNotification(tx, n);
  });

  await Promise.all([syncTripAccess({ ...trip, status: "cancelled" }), sendPush(tripNotes)]);
  return { status: "cancelled" };
}

async function saveGoods(trip: Trip, goods: z.infer<typeof goodsSchema>["goods"]) {
  if (trip.status === "completed" || trip.status === "cancelled") {
    throw new ApiError(409, "Goods cannot be changed after a trip is closed.");
  }
  await adminDb()
    .doc(`trips/${trip.id}`)
    .update({ goods: toStoredGoods(goods) });
}

/** Safe to call again for the same file (the apps retry it), so a file is never listed twice. */
async function addDocument(trip: Trip, session: Session, input: z.infer<typeof documentSchema>) {
  const already = trip.documents.find((d) => d.path === input.path);
  if (already) return { document: already };
  if (input.type === "other" && !input.name) throw new ApiError(400, "Enter a name for this document");
  if (!input.path.startsWith(`trips/${trip.id}/`)) throw new ApiError(400, "Invalid file. Please upload it again.");
  if (trip.documents.length >= 30) throw new ApiError(409, "A trip can have up to 30 documents.");

  const file = adminBucket().file(input.path);
  const [exists] = await file.exists();
  if (!exists) throw new ApiError(400, "Upload did not finish. Please try again.");
  const [meta] = await file.getMetadata();
  if (!ALLOWED_FILE_TYPES.includes(meta.contentType ?? "")) {
    throw new ApiError(400, "Only PDF, JPG or PNG files are allowed.");
  }

  const profile = await loadProfile(session.uid);
  const document: TripDocument = {
    id: randomUUID(),
    type: input.type,
    name: input.type === "other" ? input.name : DOC_TYPES.find((d) => d.value === input.type)!.label,
    fileName: input.fileName,
    path: input.path,
    uploadedBy: session.uid,
    uploadedByName:
      trip.ownerId === session.uid ? profile?.companyName || "Owner" : profile?.displayName || trip.driverName,
    uploadedAt: Date.now(),
  };
  await adminDb()
    .doc(`trips/${trip.id}`)
    .update({ documents: FieldValue.arrayUnion(document) });
  return { document };
}

/** Rating and comment after a completed trip. Each side gives it once, and the other side is told. */
async function addFeedback(trip: Trip, session: Session, side: "owner" | "driver", input: z.infer<typeof feedbackSchema>) {
  if (trip.status !== "completed") throw new ApiError(409, "Feedback can be given after the trip is completed.");
  if (ownerDrives(trip)) throw new ApiError(409, "There is no feedback for a trip you drove yourself.");

  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);
  const profile = await loadProfile(session.uid);
  const feedback: TripFeedback = {
    rating: input.rating,
    comment: input.comment,
    byName: side === "owner" ? profile?.displayName || trip.companyName || "Owner" : profile?.displayName || trip.driverName,
    at: Date.now(),
  };
  const note: NotificationInput = {
    userId: side === "owner" ? trip.driverId : trip.ownerId,
    tripId: trip.id,
    tripCode: trip.tripCode,
    title: "New trip feedback",
    message: `${feedback.byName} rated trip ${trip.tripCode} ${feedback.rating} out of 5.`,
  };

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get(`feedback.${side}`)) throw new ApiError(409, "You already gave feedback for this trip.");
    tx.update(ref, { [`feedback.${side}`]: feedback });
    addNotification(tx, note);
  });
  await sendPush([note]);
  return { feedback };
}

/** The trip's fuel entries. A trip from before entries existed keeps its single total as one entry. */
function fuelEntriesOf(snap: FirebaseFirestore.DocumentSnapshot): FuelEntry[] {
  const entries = snap.get("fuelEntries") as FuelEntry[] | undefined;
  if (entries) return entries;
  const litres = snap.get("totalFuel") as number | null | undefined;
  const cost = snap.get("fuelCost") as number | null | undefined;
  if (litres == null && cost == null) return [];
  const at = (snap.get("startedAt") as number | null) ?? (snap.get("createdAt") as number);
  return [{ id: "earlier", litres: litres ?? 0, cost: cost ?? 0, billPath: null, billFileName: null, location: null, at }];
}

/** Totals kept on the trip, so lists and old screens show them without adding up entries. */
function fuelTotals(entries: FuelEntry[]) {
  if (!entries.length) return { totalFuel: null, fuelCost: null };
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    totalFuel: round(entries.reduce((sum, e) => sum + e.litres, 0)),
    fuelCost: round(entries.reduce((sum, e) => sum + e.cost, 0)),
  };
}

/** One fuel fill with its bill. Safe to call again for the same bill (the apps retry it). */
async function addFuel(trip: Trip, input: z.infer<typeof fuelSchema>) {
  if (trip.status !== "in_progress" && trip.status !== "completed") {
    throw new ApiError(409, "Fuel can be added once the trip has started.");
  }
  if (!input.billPath.startsWith(`trips/${trip.id}/`)) throw new ApiError(400, "Invalid bill file. Please add it again.");
  const file = adminBucket().file(input.billPath);
  const [exists] = await file.exists();
  if (!exists) throw new ApiError(400, "Bill upload did not finish. Please try again.");
  const [meta] = await file.getMetadata();
  if (!ALLOWED_FILE_TYPES.includes(meta.contentType ?? "")) throw new ApiError(400, "Only PDF, JPG or PNG files are allowed.");

  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);
  return db.runTransaction(async (tx) => {
    const entries = fuelEntriesOf(await tx.get(ref));
    const already = entries.find((e) => e.billPath === input.billPath);
    if (already) return { entry: already };
    if (entries.length >= 50) throw new ApiError(409, "A trip can have up to 50 fuel entries.");

    const entry: FuelEntry = { id: randomUUID(), ...input, at: Date.now() };
    const next = [...entries, entry];
    tx.update(ref, { fuelEntries: next, ...fuelTotals(next) });
    return { entry };
  });
}

/** Removes a wrong fuel entry. Its bill file stays in storage. */
async function removeFuel(trip: Trip, entryId: string) {
  const db = adminDb();
  const ref = db.doc(`trips/${trip.id}`);
  await db.runTransaction(async (tx) => {
    const entries = fuelEntriesOf(await tx.get(ref));
    const next = entries.filter((e) => e.id !== entryId);
    if (next.length === entries.length) return;
    tx.update(ref, { fuelEntries: next, ...fuelTotals(next) });
  });
}

/** Saves who may open the private link; the link itself is made the first time. */
async function savePrivateLink(trip: Trip, phones: string[]) {
  const privateToken = trip.privateToken || newTrackingToken();
  await adminDb().doc(`trips/${trip.id}`).update({ privateToken, privateViewers: phones });
  return { token: privateToken, phones };
}
