import { ApiError, handle, requireSession } from "@/lib/server/http";
import { GOOGLE_SESSION, googleServerKey } from "@/lib/server/maps";

// Google place IDs are letters, digits, "-" and "_".
const PLACE_ID = /^[A-Za-z0-9_-]{10,512}$/;

/**
 * Position of a chosen Google suggestion (Places API (New) Place Details, location only).
 * Ends the search session, so the suggestions shown while typing are not charged.
 */
export const GET = handle(async (req) => {
  await requireSession(req);
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const session = req.nextUrl.searchParams.get("session") ?? "";
  if (!PLACE_ID.test(id)) throw new ApiError(400, "Choose a place from the list");
  const key = googleServerKey();
  if (!key) throw new ApiError(503, "Place search is not available right now. Please try again.");

  const params = new URLSearchParams({ languageCode: "en" });
  if (GOOGLE_SESSION.test(session)) params.set("sessionToken", session);
  const res = await fetch(`https://places.googleapis.com/v1/places/${id}?${params}`, {
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": "location" },
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { location?: { latitude?: number; longitude?: number } } | null) : null;
  const lat = data?.location?.latitude;
  const lng = data?.location?.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") {
    if (res && !res.ok) console.warn("[places] Google details failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    throw new ApiError(502, "Could not get this place. Please try again.");
  }
  return { lat, lng };
});
