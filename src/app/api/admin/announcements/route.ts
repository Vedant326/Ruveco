import { z } from "zod";
import { requireAdmin } from "@/lib/server/admin";
import { listAnnouncements, sendAnnouncement } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

const schema = z.object({
  audience: z.enum(["all", "owner", "driver", "customer"], "Choose who gets it"),
  title: z.string().trim().min(3, "Enter a title").max(60, "Keep the title under 60 characters"),
  message: z.string().trim().min(3, "Enter the message").max(400, "Keep the message under 400 characters"),
});

/** Admin panel: announcements sent so far. */
export const GET = handle(async (req) => {
  await requireAdmin(req);
  return { announcements: await listAnnouncements() };
});

/** Admin panel: sends an announcement (bell list and phone notification). */
export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  return sendAnnouncement(admin, schema.parse(await req.json()));
});
