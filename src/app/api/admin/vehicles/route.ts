import { requireAdmin } from "@/lib/server/admin";
import { listVehicles } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: every vehicle with its owner and documents. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { vehicles: await listVehicles() };
});
