import { requireAdmin } from "@/lib/server/admin";
import { listUsers } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: every account, newest first. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { users: await listUsers() };
});
