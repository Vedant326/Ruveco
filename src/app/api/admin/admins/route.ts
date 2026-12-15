import { z } from "zod";
import { PHONE_RE } from "@/lib/constants";
import { requireAdmin } from "@/lib/server/admin";
import { addAdmin, listAdmins, removeAdmin } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

const addSchema = z.object({
  phone: z.string().trim().regex(PHONE_RE, "Enter a valid 10-digit mobile number"),
  name: z.string().trim().min(2, "Enter their name").max(60),
});
const removeSchema = z.object({ phone: z.string().trim().regex(PHONE_RE, "Enter a valid 10-digit mobile number") });

/** Admin panel: who can open it. Only main admins can add or remove admins. */
export const GET = handle(async (req) => {
  const admin = await requireAdmin(req);
  return listAdmins(admin);
});

export const POST = handle(async (req) => {
  const admin = await requireAdmin(req);
  return addAdmin(admin, addSchema.parse(await req.json()));
});

export const DELETE = handle(async (req) => {
  const admin = await requireAdmin(req);
  return removeAdmin(admin, removeSchema.parse(await req.json()).phone);
});
