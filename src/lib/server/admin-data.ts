import { FieldValue, type DocumentSnapshot, type Query } from "firebase-admin/firestore";
import { LISTING_PLANS, PHONE_RE } from "@/lib/constants";
import { adminAuth, adminBucket, adminDb } from "@/lib/firebase/admin";
import { fmtDate } from "@/lib/format";
import type { Booking, ListingPlan, PlanId, PlanPayment, Role, Trip, UserProfile, Vehicle, VehicleDocument } from "@/lib/types";
import { deleteAccount } from "./account-deletion";
import { MAIN_ADMIN_PHONES, isAdminPhone, logAdmin, type AdminLogEntry, type AdminSession } from "./admin";
import { clearDriverMode } from "./driver-mode";
import { ApiError } from "./http";
import { forgetMapProvider, parseMapProvider, type MapProvider } from "./maps";
import { bookingStatus, loadBooking, shortPlace } from "./market";
import { sendPush } from "./push";
import { addNotification, loadTrip, syncTrackingToken, syncTripAccess, type NotificationInput } from "./trips";

// Everything the admin panel (app) reads and does. Every caller has already passed requireAdmin().
// Lists return the newest records first, up to LIST_LIMIT; the app searches and filters them.
// The app translates the bell messages written here by matching their English words
// (lib/core/notices.dart in the app), so a change of wording needs the app changed too.

const DAY_MS = 86_400_000;
const SITE = "https://www.ruveco.com";
const LIST_LIMIT = 1000;

async function count(query: Query) {
  return (await query.count().get()).data().count;
}

/** "Sai Patil · 9876543210", for the activity log. */
function who(name: string | null | undefined, phone: string | null | undefined) {
  return [name || "No name", phone].filter(Boolean).join(" · ");
}

interface Person {
  name: string;
  company: string;
  phone: string;
}

/** Name, company and phone of each account, for lists that show who a record belongs to. */
async function people(uids: string[]): Promise<Map<string, Person>> {
  const db = adminDb();
  const unique = [...new Set(uids.filter(Boolean))];
  const map = new Map<string, Person>();
  for (let i = 0; i < unique.length; i += 300) {
    const refs = unique.slice(i, i + 300).map((id) => db.doc(`users/${id}`));
    const snaps = await db.getAll(...refs, { fieldMask: ["displayName", "companyName", "phone"] });
    for (const s of snaps) {
      if (s.exists) map.set(s.id, { name: s.get("displayName") ?? "", company: s.get("companyName") ?? "", phone: s.get("phone") ?? "" });
    }
  }
  return map;
}

/** Main admins and the ones added in the panel. */
async function adminPhones() {
  const snap = await adminDb().collection("admins").get();
  return new Set([...MAIN_ADMIN_PHONES, ...snap.docs.map((d) => d.id)]);
}

// ---------------------------------------------------------------- accounts

export interface AdminUserRow {
  uid: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  role: Role | null;
  companyName: string | null;
  companyId: string | null;
  address: string | null;
  createdAt: number;
  blocked: boolean;
  profileComplete: boolean;
  plan: ListingPlan | null;
  freeBookingsUsed: number;
  /** Vehicles the account owns. */
  vehicles: number;
  /** Number of the vehicle they have Driver Mode on with. */
  driverMode: string | null;
  admin: boolean;
}

const USER_FIELDS = ["displayName", "phone", "email", "role", "companyName", "companyId", "address", "createdAt", "blocked", "profileComplete", "listingPlan", "freeBookingsUsed", "driverMode"];

function toUserRow(d: DocumentSnapshot, vehicles: number, admins: Set<string>): AdminUserRow {
  const phone = (d.get("phone") as string | null | undefined) ?? null;
  return {
    uid: d.id,
    name: d.get("displayName") ?? null,
    phone,
    email: d.get("email") ?? null,
    role: d.get("role") ?? null,
    companyName: d.get("companyName") ?? null,
    companyId: d.get("companyId") ?? null,
    address: d.get("address") ?? null,
    createdAt: d.get("createdAt") ?? 0,
    blocked: d.get("blocked") === true,
    profileComplete: d.get("profileComplete") === true,
    plan: d.get("listingPlan") ?? null,
    freeBookingsUsed: d.get("freeBookingsUsed") ?? 0,
    vehicles,
    driverMode: d.get("driverMode.vehicleNumber") ?? null,
    admin: phone !== null && admins.has(phone),
  };
}

export async function listUsers(): Promise<AdminUserRow[]> {
  const db = adminDb();
  const [users, vehicles, admins] = await Promise.all([
    db.collection("users").select(...USER_FIELDS).get(),
    db.collection("vehicles").select("ownerId").get(),
    adminPhones(),
  ]);
  const fleet = new Map<string, number>();
  for (const v of vehicles.docs) fleet.set(v.get("ownerId"), (fleet.get(v.get("ownerId")) ?? 0) + 1);
  return users.docs.map((d) => toUserRow(d, fleet.get(d.id) ?? 0, admins)).sort((a, b) => b.createdAt - a.createdAt);
}

interface UserCounts {
  vehicles: number;
  tripsOwned: number;
  tripsDriven: number;
  bookingsMade: number;
  bookingsReceived: number;
  paymentsPaid: number;
}

async function userCounts(uid: string): Promise<UserCounts> {
  const db = adminDb();
  const [vehicles, tripsOwned, tripsDriven, bookingsMade, bookingsReceived, payments] = await Promise.all([
    count(db.collection("vehicles").where("ownerId", "==", uid)),
    count(db.collection("trips").where("ownerId", "==", uid)),
    count(db.collection("trips").where("driverId", "==", uid)),
    count(db.collection("bookings").where("customerId", "==", uid)),
    count(db.collection("bookings").where("ownerId", "==", uid)),
    db.collection("planPayments").where("ownerId", "==", uid).select("status").get(),
  ]);
  const paymentsPaid = payments.docs.filter((d) => d.get("status") === "paid").length;
  return { vehicles, tripsOwned, tripsDriven, bookingsMade, bookingsReceived, paymentsPaid };
}

/**
 * Why the account's role cannot go back to "not chosen", or null when it can. Only for accounts that
 * started owner or driver sign-up and never finished it: no company, vehicles, trips or bookings.
 */
function resetRoleProblem(user: AdminUserRow, counts: UserCounts) {
  if (user.role !== "owner" && user.role !== "driver") return "Only owner or driver accounts can be reset.";
  const used = user.companyId || counts.vehicles || counts.tripsOwned || counts.tripsDriven || counts.bookingsReceived;
  if (used) return "This account is already in use (company, vehicles or trips), so its role cannot be reset.";
  return null;
}

export async function userDetail(uid: string) {
  const snap = await adminDb().doc(`users/${uid}`).get();
  if (!snap.exists) throw new ApiError(404, "Account not found.");
  const [counts, admins, authUser] = await Promise.all([userCounts(uid), adminPhones(), adminAuth().getUser(uid).catch(() => null)]);
  const user = toUserRow(snap, counts.vehicles, admins);
  const lastSignIn = authUser?.metadata.lastSignInTime ? Date.parse(authUser.metadata.lastSignInTime) : NaN;
  return {
    user,
    counts,
    signInMethods: authUser?.providerData.map((p) => (p.providerId === "phone" ? "Phone" : p.providerId === "google.com" ? "Google" : p.providerId)) ?? [],
    lastSignInAt: Number.isNaN(lastSignIn) ? null : lastSignIn,
    canResetRole: resetRoleProblem(user, counts) === null,
  };
}

export type UserAction = "block" | "unblock" | "reset-role" | "delete" | "grant-plan";

export async function userAction(admin: AdminSession, uid: string, action: UserAction, planId?: PlanId) {
  const db = adminDb();
  const ref = db.doc(`users/${uid}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, "Account not found.");
  const profile = { ...snap.data(), uid } as UserProfile;
  const target = who(profile.displayName, profile.phone);
  // Admins (and the admin themselves) are never blocked or deleted from the panel.
  const isProtected = uid === admin.uid || (await isAdminPhone(profile.phone));

  switch (action) {
    case "block": {
      if (isProtected) throw new ApiError(409, "Admins cannot be blocked. Remove them from the admins first.");
      await adminAuth()
        .updateUser(uid, { disabled: true })
        .catch((err) => {
          if (err?.code !== "auth/user-not-found") throw err;
        });
      await adminAuth()
        .revokeRefreshTokens(uid)
        .catch(() => undefined);
      // Off the customer map at once.
      if (profile.driverMode) await clearDriverMode(uid);
      await ref.update({ blocked: true });
      await logAdmin(admin, "Blocked account", target);
      return { blocked: true };
    }
    case "unblock": {
      await adminAuth()
        .updateUser(uid, { disabled: false })
        .catch((err) => {
          if (err?.code !== "auth/user-not-found") throw err;
        });
      await ref.update({ blocked: FieldValue.delete() });
      await logAdmin(admin, "Unblocked account", target);
      return { blocked: false };
    }
    case "reset-role": {
      const counts = await userCounts(uid);
      const problem = resetRoleProblem(toUserRow(snap, counts.vehicles, new Set()), counts);
      if (problem) throw new ApiError(409, problem);
      await ref.update({ role: null, profileComplete: false, companyId: FieldValue.delete(), companyName: null, driverMode: FieldValue.delete() });
      await logAdmin(admin, "Reset role", target, `Was ${profile.role}; now chooses again`);
      return { role: null };
    }
    case "delete": {
      if (isProtected) throw new ApiError(409, "Admins cannot be deleted from the panel. Remove them from the admins first.");
      await deleteAccount(uid);
      await logAdmin(admin, "Deleted account", target, profile.role ? `Role: ${profile.role}` : null);
      return { deleted: true };
    }
    case "grant-plan": {
      const plan = LISTING_PLANS.find((p) => p.id === planId);
      if (!plan) throw new ApiError(400, "Choose a plan.");
      if (profile.role !== "owner") throw new ApiError(409, "Plans are only for owners.");
      // Like a paid plan, it starts when the current one ends, so no days are lost.
      const note: NotificationInput = { userId: uid, tripId: "", tripCode: "", title: "Plan added", message: "" };
      const activeUntil = await db.runTransaction(async (tx) => {
        const current = (await tx.get(ref)).get("listingPlan") as ListingPlan | undefined;
        const until = Math.max(Date.now(), current?.activeUntil ?? 0) + plan.days * DAY_MS;
        tx.update(ref, { listingPlan: { id: plan.id, activeUntil: until } });
        note.message = `Ruveco gave you a free ${plan.label} plan. Customers can find your vehicles until ${fmtDate(until)}.`;
        addNotification(tx, note);
        return until;
      });
      await sendPush([note]);
      await logAdmin(admin, "Gave free plan", target, `${plan.label}, active until ${fmtDate(activeUntil)}`);
      return { plan: { id: plan.id, activeUntil } };
    }
  }
}

// ---------------------------------------------------------------- trips

export async function listTrips() {
  const snap = await adminDb()
    .collection("trips")
    .orderBy("createdAt", "desc")
    .limit(LIST_LIMIT)
    .select(
      "tripCode", "status", "vehicleNumber", "vehicleType", "vehicleCompany", "companyName", "ownerId", "driverId", "driverName", "driverPhone",
      "source", "destination", "date", "pickupAt", "deliveryAt", "createdAt", "startedAt", "completedAt", "cancelledAt", "cancelReason",
      "distanceKm", "receiverName", "receiverPhone", "goodsDescription", "paymentReceived", "fuelCost", "trackingToken", "bookingId",
    )
    .get();
  return snap.docs.map((d) => {
    const t = { ...d.data(), id: d.id } as Trip;
    return {
      id: t.id,
      tripCode: t.tripCode,
      status: t.status,
      vehicleNumber: t.vehicleNumber,
      vehicleType: t.vehicleType,
      vehicleCompany: t.vehicleCompany ?? "",
      companyName: t.companyName ?? "",
      ownerId: t.ownerId,
      driverName: t.driverName ?? "",
      driverPhone: t.driverPhone ?? "",
      ownerDrives: t.driverId === t.ownerId,
      from: t.source?.address ?? "",
      to: t.destination?.address ?? "",
      date: t.date,
      pickupAt: t.pickupAt ?? null,
      deliveryAt: t.deliveryAt ?? null,
      createdAt: t.createdAt,
      startedAt: t.startedAt ?? null,
      completedAt: t.completedAt ?? null,
      cancelledAt: t.cancelledAt ?? null,
      cancelReason: t.cancelReason ?? null,
      distanceKm: t.distanceKm ?? null,
      receiverName: t.receiverName ?? "",
      receiverPhone: t.receiverPhone ?? "",
      goods: t.goodsDescription ?? "",
      paymentReceived: t.paymentReceived ?? null,
      fuelCost: t.fuelCost ?? null,
      // The public live link, while the trip runs.
      trackUrl: t.status === "in_progress" && t.trackingToken ? `${SITE}/t/${t.trackingToken}` : null,
      fromBooking: Boolean(t.bookingId),
    };
  });
}

/** Ends a trip stuck "in progress" (for example the driver's phone was lost). Everyone on it is told. */
export async function closeTrip(admin: AdminSession, id: string) {
  const db = adminDb();
  const trip = await loadTrip(id);
  if (trip.status !== "in_progress") throw new ApiError(409, "Only a trip in progress can be closed.");

  const ended = { status: "completed" as const, completedAt: Date.now(), closedBy: "ruveco" as const };
  const message = `Trip ${trip.tripCode} was closed by Ruveco support.`;
  const notes: NotificationInput[] = [{ userId: trip.ownerId, tripId: trip.id, tripCode: trip.tripCode, title: "Trip closed", message }];
  if (trip.driverId !== trip.ownerId) notes.push({ userId: trip.driverId, tripId: trip.id, tripCode: trip.tripCode, title: "Trip closed", message });
  if (trip.customerId && trip.bookingId) {
    notes.push({
      userId: trip.customerId,
      tripId: trip.id,
      tripCode: trip.tripCode,
      bookingId: trip.bookingId,
      title: "Delivery completed",
      message: `Trip ${trip.tripCode} is completed. Thank you for booking with Ruveco.`,
    });
  }
  const ref = db.doc(`trips/${trip.id}`);
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.get("status") !== "in_progress") throw new ApiError(409, "Only a trip in progress can be closed.");
    tx.update(ref, ended);
    for (const n of notes) addNotification(tx, n);
  });
  const closed = { ...trip, ...ended };
  // Closing access stops any further GPS from the driver's phone.
  await Promise.all([syncTripAccess(closed), syncTrackingToken(closed), sendPush(notes)]);
  await logAdmin(admin, "Closed trip", `${trip.tripCode} · ${trip.vehicleNumber}`, `Driver ${trip.driverName}`);
  return { status: "completed" };
}

// ---------------------------------------------------------------- bookings

export async function listBookings() {
  const snap = await adminDb().collection("bookings").orderBy("createdAt", "desc").limit(LIST_LIMIT).get();
  const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Booking);
  const owners = await people(rows.map((b) => b.ownerId));
  return rows.map((b) => {
    const owner = owners.get(b.ownerId);
    return {
      id: b.id,
      status: bookingStatus(b),
      customerId: b.customerId,
      customerName: b.customerName,
      customerPhone: b.customerPhone,
      ownerId: b.ownerId,
      ownerName: owner?.name || b.contact?.ownerName || "",
      companyName: owner?.company || b.contact?.companyName || "",
      ownerPhone: owner?.phone || b.contact?.ownerPhone || "",
      vehicleNumber: b.vehicleNumber,
      vehicleType: b.vehicleType,
      from: b.pickup?.address ?? "",
      to: b.drop?.address ?? "",
      pickupAt: b.pickupAt,
      load: b.load ?? "",
      distanceKm: b.distanceKm ?? null,
      price: b.price ?? null,
      createdAt: b.createdAt,
      respondedAt: b.respondedAt ?? null,
      tripCode: b.tripCode ?? null,
      rejectReason: b.rejectReason ?? null,
      cancelledBy: b.cancelledBy ?? null,
    };
  });
}

/** Cancels a request still waiting for the owner's answer. The customer and the owner are told. */
export async function cancelBooking(admin: AdminSession, id: string) {
  const db = adminDb();
  const booking = await loadBooking(id);
  const ref = db.doc(`bookings/${id}`);
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (bookingStatus({ ...booking, ...(fresh.data() as Booking) }) !== "requested") {
      throw new ApiError(409, "Only a booking waiting for the owner's answer can be cancelled.");
    }
    tx.update(ref, { status: "cancelled", respondedAt: Date.now(), cancelledBy: "ruveco" });
  });
  const route = `${shortPlace(booking.pickup.address)} to ${shortPlace(booking.drop.address)}`;
  const notes: NotificationInput[] = [
    {
      userId: booking.customerId,
      tripId: "",
      tripCode: "",
      bookingId: booking.id,
      title: "Booking cancelled",
      message: `Your booking request for ${route} on ${fmtDate(booking.pickupAt)} was cancelled by Ruveco support.`,
    },
    {
      userId: booking.ownerId,
      tripId: "",
      tripCode: "",
      bookingId: booking.id,
      title: "Booking cancelled",
      message: `The booking request from ${booking.customerName} for ${booking.vehicleNumber} was cancelled by Ruveco support.`,
    },
  ];
  const batch = db.batch();
  for (const n of notes) addNotification(batch, n);
  await batch.commit();
  await sendPush(notes);
  await logAdmin(admin, "Cancelled booking", `${booking.customerName} · ${booking.vehicleNumber}`, `${route}, ${fmtDate(booking.pickupAt)}`);
  return { status: "cancelled" };
}

// ---------------------------------------------------------------- vehicles

export async function listVehicles() {
  const snap = await adminDb().collection("vehicles").get();
  const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Vehicle);
  const owners = await people(rows.map((v) => v.ownerId));
  return rows
    .map((v) => {
      const owner = owners.get(v.ownerId);
      return {
        id: v.id,
        number: v.number,
        type: v.type,
        company: v.company,
        ownerId: v.ownerId,
        ownerName: owner?.name ?? "",
        companyName: owner?.company ?? "",
        ownerPhone: owner?.phone ?? "",
        createdAt: v.createdAt ?? 0,
        listed: v.listing?.enabled === true,
        base: v.listing?.base?.address ?? null,
        ratePerKm: v.listing?.ratePerKm ?? null,
        minFare: v.listing?.minFare ?? null,
        verified: v.verified === true,
        hidden: v.hidden === true,
        ownerDrives: v.ownerDrives === true,
        driverMode: v.driverMode?.name ?? null,
        documents: (v.documents ?? []).map((d) => ({ id: d.id, type: d.type, name: d.name, fileName: d.fileName, uploadedAt: d.uploadedAt })),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export type VehicleAction = "verify" | "unverify" | "hide" | "unhide";

const VEHICLE_ACTIONS: Record<VehicleAction, { update: Record<string, unknown>; log: string }> = {
  verify: { update: { verified: true }, log: "Verified vehicle" },
  unverify: { update: { verified: FieldValue.delete() }, log: "Removed vehicle verification" },
  hide: { update: { hidden: true }, log: "Hid vehicle from customers" },
  unhide: { update: { hidden: FieldValue.delete() }, log: "Showed vehicle to customers again" },
};

export async function vehicleAction(admin: AdminSession, id: string, action: VehicleAction) {
  const ref = adminDb().doc(`vehicles/${id}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, "Vehicle not found.");
  const { update, log } = VEHICLE_ACTIONS[action];
  await ref.update(update);
  await logAdmin(admin, log, snap.get("number"));
  return { ok: true };
}

/** A link to one of the vehicle's documents, valid for 10 minutes (files are private). */
export async function vehicleDocumentUrl(vehicleId: string, documentId: string) {
  const snap = await adminDb().doc(`vehicles/${vehicleId}`).get();
  const document = ((snap.get("documents") as VehicleDocument[] | undefined) ?? []).find((d) => d.id === documentId);
  if (!snap.exists || !document) throw new ApiError(404, "Document not found.");
  const [url] = await adminBucket()
    .file(document.path)
    .getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 10 * 60_000 });
  return { url };
}

// ---------------------------------------------------------------- payments

export async function listPayments() {
  const snap = await adminDb().collection("planPayments").orderBy("createdAt", "desc").limit(LIST_LIMIT).get();
  const rows = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as PlanPayment);
  const owners = await people(rows.map((p) => p.ownerId));
  return rows.map((p) => {
    const owner = owners.get(p.ownerId);
    return {
      id: p.id,
      ownerId: p.ownerId,
      ownerName: owner?.name ?? "",
      companyName: owner?.company ?? "",
      ownerPhone: owner?.phone ?? "",
      planId: p.planId,
      // ₹ (stored in paise).
      amount: p.amount / 100,
      status: p.status,
      createdAt: p.createdAt,
      paidAt: p.paidAt ?? null,
      startsAt: p.startsAt ?? null,
      activeUntil: p.activeUntil ?? null,
      receiptNo: p.receiptNo ?? null,
      method: p.method ?? null,
      paymentId: p.paymentId ?? null,
    };
  });
}

// ---------------------------------------------------------------- announcements

export const AUDIENCES = { all: "Everyone", owner: "Owners", driver: "Drivers", customer: "Customers" } as const;
export type Audience = keyof typeof AUDIENCES;

/**
 * A message to every account in [audience] (blocked ones left out): in the bell list and as a
 * phone notification. The bell keeps "title, new line, message"; the app shows the first line
 * as the heading.
 */
export async function sendAnnouncement(admin: AdminSession, input: { audience: Audience; title: string; message: string }) {
  const db = adminDb();
  const users = db.collection("users");
  const query = input.audience === "all" ? users : users.where("role", "==", input.audience);
  const recipients = (await query.select("blocked").get()).docs.filter((d) => d.get("blocked") !== true).map((d) => d.id);

  const at = Date.now();
  const writer = db.bulkWriter();
  const writes = recipients.map((userId) =>
    writer.create(db.collection("notifications").doc(), {
      userId,
      tripId: "",
      tripCode: "",
      title: input.title,
      message: `${input.title}\n${input.message}`,
      readAt: null,
      createdAt: at,
    }),
  );
  await writer.close();
  await Promise.all(writes);
  await sendPush(recipients.map((userId) => ({ userId, tripId: "", tripCode: "", title: input.title, message: input.message })));
  await db.collection("announcements").add({ ...input, at, byName: admin.name, byPhone: admin.phone, recipients: recipients.length });
  await logAdmin(admin, "Sent announcement", AUDIENCES[input.audience], `${input.title} (${recipients.length} accounts)`);
  return { recipients: recipients.length };
}

export async function listAnnouncements() {
  const snap = await adminDb().collection("announcements").orderBy("at", "desc").limit(50).get();
  return snap.docs.map((d) => ({
    id: d.id,
    audience: d.get("audience") as Audience,
    title: d.get("title") as string,
    message: d.get("message") as string,
    at: d.get("at") as number,
    byName: (d.get("byName") as string) ?? "",
    recipients: (d.get("recipients") as number) ?? 0,
  }));
}

// ---------------------------------------------------------------- app settings

/**
 * App-wide settings read by every app at start (GET /api/app-config):
 * - minBuild: apps with a lower build number (the number after "+" in the version) must update.
 *   0 turns it off.
 * - maintenance: a message shown at the top of every screen, or null.
 * - mapProvider: Google Maps or OpenStreetMap for maps, address search and routes (lib/server/maps.ts).
 */
export interface AppSettings {
  minBuild: number;
  maintenance: string | null;
  mapProvider: MapProvider;
  updatedAt: number | null;
  updatedBy: string | null;
}

export async function readSettings(): Promise<AppSettings> {
  const snap = await adminDb().doc("config/app").get();
  return {
    minBuild: (snap.get("minBuild") as number | undefined) ?? 0,
    maintenance: (snap.get("maintenance") as string | undefined) || null,
    mapProvider: parseMapProvider(snap.get("mapProvider")),
    updatedAt: (snap.get("updatedAt") as number | undefined) ?? null,
    updatedBy: (snap.get("updatedBy") as string | undefined) ?? null,
  };
}

const MAP_NAMES: Record<MapProvider, string> = { google: "Google Maps", osm: "OpenStreetMap" };

/** [input.mapProvider] is left out by admin apps from before the Maps switch: then the saved choice stays. */
export async function saveSettings(admin: AdminSession, input: { minBuild: number; maintenance: string | null; mapProvider?: MapProvider }) {
  const before = await readSettings();
  const next = {
    minBuild: input.minBuild,
    maintenance: input.maintenance || null,
    mapProvider: input.mapProvider ?? before.mapProvider,
    updatedAt: Date.now(),
    updatedBy: admin.name,
  };
  await adminDb().doc("config/app").set(next);
  forgetMapProvider();
  const changes = [
    before.minBuild !== next.minBuild ? `Minimum build ${next.minBuild || "off"}` : null,
    before.maintenance !== next.maintenance ? (next.maintenance ? `Message: ${next.maintenance}` : "Message removed") : null,
    before.mapProvider !== next.mapProvider ? `Maps: ${MAP_NAMES[next.mapProvider]}` : null,
  ].filter(Boolean);
  if (changes.length) await logAdmin(admin, "Changed app settings", "All apps", changes.join("; "));
  return next;
}

// ---------------------------------------------------------------- admins and activity

/** Names of the accounts with these phone numbers (users store the 10 digits). */
async function namesByPhone(phones: string[]) {
  const db = adminDb();
  const names = new Map<string, string>();
  for (let i = 0; i < phones.length; i += 30) {
    const snap = await db.collection("users").where("phone", "in", phones.slice(i, i + 30)).select("phone", "displayName").get();
    for (const d of snap.docs) if (d.get("displayName")) names.set(d.get("phone"), d.get("displayName"));
  }
  return names;
}

export async function listAdmins(viewer: AdminSession) {
  const snap = await adminDb().collection("admins").get();
  const main = [...MAIN_ADMIN_PHONES];
  const names = await namesByPhone([...main, ...snap.docs.map((d) => d.id)]);
  return {
    canManage: viewer.main,
    admins: [
      ...main.map((phone) => ({ phone, name: names.get(phone) ?? null, main: true, addedAt: null as number | null, addedBy: null as string | null })),
      ...snap.docs
        .map((d) => ({
          phone: d.id,
          name: (d.get("name") as string | undefined) || names.get(d.id) || null,
          main: false,
          addedAt: (d.get("addedAt") as number | undefined) ?? null,
          addedBy: (d.get("addedByName") as string | undefined) ?? null,
        }))
        .sort((a, b) => (a.addedAt ?? 0) - (b.addedAt ?? 0)),
    ],
  };
}

function requireMain(admin: AdminSession) {
  if (!admin.main) throw new ApiError(403, "Only main admins can add or remove admins.");
}

export async function addAdmin(admin: AdminSession, input: { phone: string; name: string }) {
  requireMain(admin);
  if (!PHONE_RE.test(input.phone)) throw new ApiError(400, "Enter a valid 10-digit mobile number");
  if (await isAdminPhone(input.phone)) throw new ApiError(409, "This number is already an admin.");
  await adminDb().doc(`admins/${input.phone}`).set({ name: input.name, addedAt: Date.now(), addedByName: admin.name, addedByPhone: admin.phone });
  await logAdmin(admin, "Added admin", who(input.name, input.phone));
  return { ok: true };
}

export async function removeAdmin(admin: AdminSession, phone: string) {
  requireMain(admin);
  if (MAIN_ADMIN_PHONES.has(phone)) throw new ApiError(409, "Main admins are set in the website code and cannot be removed here.");
  const ref = adminDb().doc(`admins/${phone}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, "This number is not an admin.");
  await ref.delete();
  await logAdmin(admin, "Removed admin", who(snap.get("name"), phone));
  return { ok: true };
}

export async function listLog(): Promise<AdminLogEntry[]> {
  const snap = await adminDb().collection("adminLog").orderBy("at", "desc").limit(200).get();
  return snap.docs.map((d) => ({ ...(d.data() as Omit<AdminLogEntry, "id">), id: d.id }));
}
