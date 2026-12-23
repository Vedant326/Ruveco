import { ApiError, handle, requireSession } from "@/lib/server/http";
import { GOOGLE_SESSION, googleMapsOn, googleServerKey } from "@/lib/server/maps";
import type { Place, PlaceSuggestion } from "@/lib/types";

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | undefined>;
}

// Rough bounding box of India: minLng, minLat, maxLng, maxLat.
const INDIA_BBOX = "68.1,6.5,97.4,35.7";

// Photon's free public server has no uptime promise. While it is failing, this server instance goes
// straight to the backup for a few minutes instead of waiting for Photon on every letter typed.
const PHOTON_PAUSE_MS = 5 * 60_000;
let photonDownUntil = 0;

/** Adds a place unless its address is empty or already listed. */
function collect(places: Place[], seen: Set<string>, parts: (string | undefined)[], lng: number, lat: number) {
  const address = parts.filter((part, i, all): part is string => Boolean(part) && all.indexOf(part) === i).join(", ");
  if (!address || seen.has(address)) return;
  seen.add(address);
  places.push({ address, lat, lng });
}

/** Place suggestions from Photon (OpenStreetMap). Free, no key. Null when Photon does not answer. */
async function fromPhoton(q: string): Promise<Place[] | null> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7&lang=en&bbox=${INDIA_BBOX}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { features?: PhotonFeature[] } | null) : null;
  if (!data) return null;

  const seen = new Set<string>();
  const places: Place[] = [];
  for (const feature of data.features ?? []) {
    const p = feature.properties;
    if (p.countrycode && p.countrycode !== "IN") continue;
    const [lng, lat] = feature.geometry.coordinates;
    collect(places, seen, [p.name, p.street, p.locality, p.district, p.city, p.county, p.state, p.postcode], lng, lat);
  }
  return places;
}

/**
 * Backup: openrouteservice's place search (Pelias, also OpenStreetMap), with the same key as routes.
 * Null when it does not answer either.
 */
async function fromOpenRouteService(q: string): Promise<Place[] | null> {
  const key = process.env.ORS_API_KEY;
  if (!key) return null;
  const url = `https://api.heigit.org/pelias/v1/autocomplete?text=${encodeURIComponent(q)}&boundary.country=IND&size=7`;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(6000) }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { features?: PhotonFeature[] } | null) : null;
  if (!data) return null;

  const seen = new Set<string>();
  const places: Place[] = [];
  for (const feature of data.features ?? []) {
    const p = feature.properties;
    const [lng, lat] = feature.geometry.coordinates;
    collect(places, seen, [p.name, p.street, p.neighbourhood, p.locality, p.county, p.region, p.postalcode], lng, lat);
  }
  return places;
}

/**
 * Google's place suggestions (Places API (New) Autocomplete), with place IDs and no positions.
 * Typing is free within a session that ends with the chosen place's details. Null when Google does not answer.
 */
async function fromGoogle(q: string, session: string): Promise<PlaceSuggestion[] | null> {
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": googleServerKey(),
      "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
    },
    body: JSON.stringify({ input: q, sessionToken: session, includedRegionCodes: ["in"], regionCode: "in", languageCode: "en" }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (!res?.ok) {
    if (res) console.warn("[places] Google search failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    return null;
  }
  const data = (await res.json().catch(() => null)) as {
    suggestions?: { placePrediction?: { placeId?: string; text?: { text?: string } } }[];
  } | null;
  if (!data) return null;
  const places: PlaceSuggestion[] = [];
  for (const s of data.suggestions ?? []) {
    const placeId = s.placePrediction?.placeId;
    // Every suggestion is in India, so the country is left off like in the other services' addresses.
    const address = s.placePrediction?.text?.text?.replace(/, India$/, "");
    if (placeId && address) places.push({ address, placeId });
  }
  return places;
}

// Place suggestions for pickup and drop. Google while the admin panel's Maps switch is on Google (for
// newer website and app versions, which send a search session); otherwise, or when Google fails,
// Photon first and openrouteservice when Photon is down. Older apps send no session and get places
// with positions, as before.
export const GET = handle(async (req) => {
  await requireSession(req);
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
  if (q.length < 3) return { places: [] };

  const session = req.nextUrl.searchParams.get("session") ?? "";
  if (GOOGLE_SESSION.test(session) && (await googleMapsOn())) {
    const google = await fromGoogle(q, session);
    if (google) return { places: google, source: "google" };
  }

  let places = Date.now() < photonDownUntil ? null : await fromPhoton(q);
  if (places === null) {
    if (Date.now() >= photonDownUntil) {
      photonDownUntil = Date.now() + PHOTON_PAUSE_MS;
      console.warn("[places] Photon is not answering; using openrouteservice for a few minutes");
    }
    places = await fromOpenRouteService(q);
  }
  if (places === null) throw new ApiError(502, "Place search is not available right now. Please try again.");
  return { places, source: "osm" };
});
