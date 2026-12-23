import { z } from "zod";
import { handle, requireSession } from "@/lib/server/http";
import { googleMapsOn, googleServerKey } from "@/lib/server/maps";

// parseFloat makes a missing value NaN, which z.number() refuses (Number() would make it 0).
const schema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

interface GeocodeResult {
  formatted_address?: string;
  types?: string[];
  address_components?: { short_name?: string; types?: string[] }[];
}

// A plus code at the start of an address, for example "72JX+G83 ".
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]*\s*/;
// Devanagari and the other Indian scripts: some addresses mix in local names.
const LOCAL_SCRIPT = /[\u0900-\u0DFF]/;

/** Address from Google's Geocoding API. Undefined when Google does not answer; null when it finds no address in India. */
async function fromGoogle(lat: number, lng: number): Promise<string | null | undefined> {
  const params = new URLSearchParams({ latlng: `${lat},${lng}`, language: "en", region: "in", key: googleServerKey() });
  const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, { signal: AbortSignal.timeout(6000) }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { status?: string; error_message?: string; results?: GeocodeResult[] } | null) : null;
  if (!data || (data.status !== "OK" && data.status !== "ZERO_RESULTS")) {
    console.warn("[places] Google address lookup failed", res?.status, data?.status, data?.error_message);
    return undefined;
  }
  // Google lists several addresses for a point, closest first. Bare plus codes ("72JX+G8 Bhiwandi") are
  // skipped, a plus code or "Unnamed Road" at the start is dropped, and an all-English address is preferred.
  const addresses = (data.results ?? [])
    .filter((r) => r.formatted_address && !r.types?.includes("plus_code"))
    .filter((r) => r.address_components?.some((c) => c.types?.includes("country") && c.short_name === "IN"))
    .map((r) => r.formatted_address!.replace(PLUS_CODE, "").replace(/^Unnamed Road, /, "").replace(/, India$/, ""))
    .filter(Boolean);
  return addresses.find((a) => !LOCAL_SCRIPT.test(a)) ?? addresses[0] ?? null;
}

/** Address from Photon (OpenStreetMap), built like the place search's addresses. Null when none is found in India. */
async function fromPhoton(lat: number, lng: number): Promise<string | null> {
  const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en&limit=1`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { features?: { properties?: Record<string, unknown> }[] } | null) : null;
  const p = data?.features?.[0]?.properties;
  if (!p || (typeof p.countrycode === "string" && p.countrycode !== "IN")) return null;
  const parts: string[] = [];
  for (const key of ["name", "street", "locality", "district", "city", "county", "state", "postcode"]) {
    const part = p[key];
    if (typeof part === "string" && part && !parts.includes(part)) parts.push(part);
  }
  return parts.length ? parts.join(", ") : null;
}

// The address at a point, for the app's "use my location" pickup. Google while the Maps switch is on
// Google, otherwise (or when Google fails) Photon. { address: null } when nothing is found.
export const GET = handle(async (req) => {
  await requireSession(req);
  const params = req.nextUrl.searchParams;
  const { lat, lng } = schema.parse({ lat: parseFloat(params.get("lat") ?? ""), lng: parseFloat(params.get("lng") ?? "") });
  if (await googleMapsOn()) {
    const google = await fromGoogle(lat, lng);
    if (google !== undefined) return { address: google };
  }
  return { address: await fromPhoton(lat, lng) };
});
