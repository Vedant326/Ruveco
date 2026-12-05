import type { NextRequest } from "next/server";
import { ApiError, handle, requireSession } from "@/lib/server/http";
import { mayView, tripByPrivateToken } from "@/lib/server/private-link";
import { tripTrackResponse } from "@/lib/server/track";

type Ctx = { params: Promise<{ token: string }> };

/**
 * Private tracking data: the same as the public link, but only for a phone number on the owner's
 * list, proven by a phone sign-in (OTP). Checked on every refresh, so a number the owner removes
 * loses access at once.
 */
export const GET = handle(async (req: NextRequest, ctx: Ctx) => {
  const { token } = await ctx.params;
  const full = req.nextUrl.searchParams.get("full") === "1";
  const session = await requireSession(req);
  const trip = await tripByPrivateToken(token);
  if (!trip) throw new ApiError(404, "This link is not valid.");
  if (!mayView(trip, session.phone)) throw new ApiError(403, "You don't have access to this link.");

  const body = await tripTrackResponse(trip, full);
  if (!body) throw new ApiError(404, "This link is not valid.");
  return body;
});
