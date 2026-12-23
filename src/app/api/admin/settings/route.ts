import { z } from "zod";
import { requireAdmin } from "@/lib/server/admin";
import { readSettings, saveSettings } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

const schema = z.object({
  minBuild: z.number().int().min(0, "Enter 0 or a build number").max(1_000_000),
  maintenance: z.string().trim().max(200, "Keep the message under 200 characters").nullable().default(null),
  // Left out by admin apps from before the Maps switch; the saved choice then stays.
  mapProvider: z.enum(["google", "osm"]).optional(),
});

/** Admin panel: minimum app build, the maintenance message and the Maps switch. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return readSettings();
});

export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  return saveSettings(admin, schema.parse(await req.json()));
});
