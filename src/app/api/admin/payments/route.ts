import { requireAdmin } from "@/lib/server/admin";
import { listPayments } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/** Admin panel: listing plan payments (paid, failed and unfinished), newest first. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { payments: await listPayments() };
});
