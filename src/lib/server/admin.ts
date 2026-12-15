import type { NextRequest } from "next/server";
import { ApiError, requireSession, type Session } from "./http";

/**
 * Phone numbers (10 digits, without +91) that can open the admin panel from the app's account sheet.
 * Every admin request is checked here on the server; the app only shows or hides the entry.
 * To add someone, add their number and deploy the website: no app update is needed.
 */
const ADMIN_PHONES: ReadonlySet<string> = new Set(["9876543210"]);

/** Signed in with one of the admin phone numbers (verified by OTP, so it cannot be typed in). */
export function isAdmin(session: Session) {
  return session.phone !== null && ADMIN_PHONES.has(session.phone);
}

export async function requireAdmin(req: NextRequest) {
  const session = await requireSession(req);
  if (!isAdmin(session)) throw new ApiError(403, "Only Ruveco admins can open this.");
  return session;
}
