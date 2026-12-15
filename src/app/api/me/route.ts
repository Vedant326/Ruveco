import { adminDb } from "@/lib/firebase/admin";
import { deleteAccount } from "@/lib/server/account-deletion";
import { isAdmin } from "@/lib/server/admin";
import { handle, requireSession } from "@/lib/server/http";

// Called after every sign-in. Creates the user record the first time.
// `admin`: the app shows the admin panel entry (see lib/server/admin.ts).
export const POST = handle(async (req) => {
  const session = await requireSession(req);
  const admin = await isAdmin(session);
  const ref = adminDb().doc(`users/${session.uid}`);
  const snap = await ref.get();
  if (snap.exists) return { profile: { ...snap.data(), uid: session.uid }, admin };

  const profile = {
    phone: session.phone,
    email: session.email,
    displayName: session.name,
    role: null,
    companyName: null,
    profileComplete: false,
    createdAt: Date.now(),
  };
  await ref.set(profile);
  return { profile: { ...profile, uid: session.uid }, admin };
});

// "Delete account" in the app. Removes the account and its data (see /delete-account).
export const DELETE = handle(async (req) => {
  const session = await requireSession(req);
  await deleteAccount(session.uid);
});
