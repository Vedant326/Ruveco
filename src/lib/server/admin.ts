import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { ApiError, loadProfile, requireSession, type Session } from "./http";

/**
 * Main admins: phone numbers (10 digits, without +91) that are always admins. Only they can add or
 * remove the other admins, which are kept in the `admins` collection (the panel's Admins page).
 * Every admin request is checked here on the server; the app only shows or hides the entry.
 */
export const MAIN_ADMIN_PHONES: ReadonlySet<string> = new Set(["9876543210"]);

export interface AdminSession extends Session {
  phone: string;
  /** Name from the admin's profile, for the activity log. */
  name: string;
  /** One of [MAIN_ADMIN_PHONES]. */
  main: boolean;
}

/** Signed in with an admin phone number (verified by OTP, so it cannot be typed in). */
export async function isAdmin(session: Session) {
  return isAdminPhone(session.phone);
}

export async function isAdminPhone(phone: string | null) {
  if (!phone) return false;
  if (MAIN_ADMIN_PHONES.has(phone)) return true;
  return (await adminDb().doc(`admins/${phone}`).get()).exists;
}

export async function requireAdmin(req: NextRequest): Promise<AdminSession> {
  const session = await requireSession(req);
  if (!session.phone || !(await isAdmin(session))) throw new ApiError(403, "Only Ruveco admins can open this.");
  const profile = await loadProfile(session.uid);
  return { ...session, phone: session.phone, name: profile?.displayName || session.phone, main: MAIN_ADMIN_PHONES.has(session.phone) };
}

export interface AdminLogEntry {
  id: string;
  at: number;
  byPhone: string;
  byName: string;
  /** What was done, for example "Blocked account". */
  action: string;
  /** Who or what it was done to, for example "Sai Patil · 9876543210". */
  target: string;
  detail: string | null;
}

/**
 * Records an admin action in the activity log (Admins → Activity). Called after the action
 * succeeded; a failure to log is reported but never undoes or fails the action.
 */
export async function logAdmin(admin: AdminSession, action: string, target: string, detail: string | null = null) {
  try {
    const entry: Omit<AdminLogEntry, "id"> = { at: Date.now(), byPhone: admin.phone, byName: admin.name, action, target, detail };
    await adminDb().collection("adminLog").add(entry);
  } catch (err) {
    console.error("[admin] could not log", action, target, err);
  }
}
