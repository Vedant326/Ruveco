import type { Query } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/server/admin";
import { handle } from "@/lib/server/http";

const DAY = 86_400_000;
const IST = 330 * 60_000;

async function count(query: Query) {
  return (await query.count().get()).data().count;
}

/**
 * Admin panel overview (app): counts of accounts, trips, bookings, vehicles and plan payments.
 * Count queries, so this stays cheap however many records there are. Admins only.
 */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  const db = adminDb();
  const now = Date.now();
  const ist = new Date(now + IST);
  const monthStart = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST;

  const users = db.collection("users");
  const trips = db.collection("trips");
  const bookings = db.collection("bookings");
  const vehicles = db.collection("vehicles");
  // paidAt is set only when a payment succeeds. Added up here: a sum query with this filter needs
  // an extra Firestore index, and a month's payments are few.
  const paidThisMonth = db.collection("planPayments").where("paidAt", ">=", monthStart).select("amount").get();

  const [usersTotal, owners, drivers, customers, newThisWeek, inProgress, scheduled, completed, requested, accepted, vehiclesTotal, inDriverMode, activePlans, failedPayments, month] =
    await Promise.all([
      count(users),
      count(users.where("role", "==", "owner")),
      count(users.where("role", "==", "driver")),
      count(users.where("role", "==", "customer")),
      count(users.where("createdAt", ">=", now - 7 * DAY)),
      count(trips.where("status", "==", "in_progress")),
      count(trips.where("status", "==", "scheduled")),
      count(trips.where("status", "==", "completed")),
      count(bookings.where("status", "==", "requested")),
      count(bookings.where("status", "==", "accepted")),
      count(vehicles),
      count(vehicles.where("driverMode", "!=", null)),
      count(users.where("listingPlan.activeUntil", ">", now)),
      count(db.collection("planPayments").where("status", "==", "failed")),
      paidThisMonth,
    ]);

  return {
    users: { total: usersTotal, owners, drivers, customers, noRole: Math.max(0, usersTotal - owners - drivers - customers), newThisWeek },
    trips: { inProgress, scheduled, completed },
    bookings: { requested, accepted },
    vehicles: { total: vehiclesTotal, inDriverMode },
    plans: {
      active: activePlans,
      paymentsThisMonth: month.size,
      failed: failedPayments,
      paidThisMonth: month.docs.reduce((paise, doc) => paise + (Number(doc.get("amount")) || 0), 0) / 100,
    },
  };
});
