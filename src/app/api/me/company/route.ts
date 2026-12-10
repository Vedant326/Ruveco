import { z } from "zod";
import { PHONE_RE } from "@/lib/constants";
import { adminDb } from "@/lib/firebase/admin";
import { companyKey } from "@/lib/server/companies";
import { ApiError, handle, requireRoleOrNew, roleTakenMessage } from "@/lib/server/http";

const schema = z.object({
  ownerName: z.string().trim().min(1, "Enter your name").max(80, "Name is too long"),
  companyName: z
    .string()
    .trim()
    .min(1, "Enter your company name")
    .max(100, "Company name is too long")
    .transform((name) => name.replace(/\s+/g, " ")),
  phone: z.string().regex(PHONE_RE, "Enter a valid 10-digit mobile number").optional(),
  address: z.string().trim().max(250, "Address is too long").default(""),
});

// Each owner account (phone number) has one company, and each company name is registered once.
// A new account (no role yet) becomes an owner here, with its company: not when "Truck Owner" is tapped.
export const POST = handle(async (req) => {
  const { session } = await requireRoleOrNew(req, "owner");
  const { ownerName, companyName, phone: typedPhone, address } = schema.parse(await req.json());
  // A phone-login number always wins; Google sign-in users type theirs.
  const phone = session.phone ?? typedPhone;
  if (!phone) throw new ApiError(400, "Enter a valid 10-digit mobile number");
  const id = companyKey(companyName);
  if (id.length < 2) throw new ApiError(400, "Enter a valid company name");

  const db = adminDb();
  const userRef = db.doc(`users/${session.uid}`);
  const companyRef = db.doc(`companies/${id}`);
  await db.runTransaction(async (tx) => {
    const [user, company] = await Promise.all([tx.get(userRef), tx.get(companyRef)]);
    const role = user.get("role") as string | null | undefined;
    if (role && role !== "owner") throw new ApiError(409, roleTakenMessage(role));
    const current = user.get("companyId") as string | undefined;
    if (current && current !== id) {
      throw new ApiError(409, `This account is already registered for ${user.get("companyName")}. One account can have one company.`);
    }
    if (company.exists && company.get("ownerId") !== session.uid) {
      throw new ApiError(409, "This company name is already registered. Enter a different name, for example with your city.");
    }
    tx.set(companyRef, {
      name: companyName,
      nameLower: companyName.toLowerCase(),
      ownerId: session.uid,
      ownerName,
      createdAt: (company.get("createdAt") as number | undefined) ?? Date.now(),
    });
    tx.update(userRef, { role: "owner", displayName: ownerName, phone, address, companyName, companyId: id, profileComplete: true });
  });
});
