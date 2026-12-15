import { requireAdmin } from "@/lib/server/admin";
import { listTrips } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: trips, newest first. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { trips: await listTrips() };
});
