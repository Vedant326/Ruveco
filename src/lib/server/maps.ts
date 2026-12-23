import { adminDb } from "@/lib/firebase/admin";

/**
 * The admin panel's Maps switch (App settings, saved in config/app as mapProvider):
 * - "google": Google Maps for the map, address search and routes (Google Cloud project ruveco-63bfc).
 * - "osm": OpenStreetMap maps, Photon and openrouteservice search, and openrouteservice/OSRM routes.
 * Google always falls back to the OpenStreetMap services when a Google request fails.
 */
export type MapProvider = "google" | "osm";

export function parseMapProvider(value: unknown): MapProvider {
  return value === "google" ? "google" : "osm";
}

// Read at most every 30 seconds per server instance, so searches and routes do not each cost a read.
const CACHE_MS = 30_000;
let cached: { value: MapProvider; at: number } | null = null;

async function savedMapProvider(): Promise<MapProvider> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const value = parseMapProvider((await adminDb().doc("config/app").get()).get("mapProvider"));
  cached = { value, at: Date.now() };
  return value;
}

/** Called after the admin panel saves the switch, so this server instance uses it at once. */
export function forgetMapProvider() {
  cached = null;
}

/** A Google search session token: the website and the app make one per place search (a UUID), as Google asks. */
export const GOOGLE_SESSION = /^[A-Za-z0-9-]{8,36}$/;

/** The "Ruveco Maps – Server" key (Places API (New), Routes API, Geocoding API). Server only. */
export function googleServerKey() {
  return process.env.GOOGLE_MAPS_SERVER_KEY ?? "";
}

/** True when the switch is on Google and the server key is set. Never throws: false means OpenStreetMap. */
export async function googleMapsOn(): Promise<boolean> {
  if (!googleServerKey()) return false;
  try {
    return (await savedMapProvider()) === "google";
  } catch (err) {
    console.warn("[maps] Could not read the Maps switch; using OpenStreetMap", err);
    return false;
  }
}
