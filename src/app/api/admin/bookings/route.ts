import { requireAdmin } from "@/lib/server/admin";
import { listBookings } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: customer bookings, newest first. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { bookings: await listBookings() };
});
