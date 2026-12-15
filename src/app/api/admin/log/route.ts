import { requireAdmin } from "@/lib/server/admin";
import { listLog } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: the latest admin actions, newest first. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { entries: await listLog() };
});
