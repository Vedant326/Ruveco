import type { LngLat } from "@/lib/types";
import { googleMapsOn, googleServerKey } from "./maps";

export interface RouteResult {
  distanceKm: number;
  durationSec: number;
  coords: LngLat[];
  provider: "google" | "ors" | "osrm" | "estimate";
}

interface Point {
  lat: number;
  lng: number;
}

export function haversineKm(a: Point, b: Point) {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Keeps at most `max` points, always including the first and last. */
export function downsample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]);
}

/**
 * Google Routes API, used while the admin panel's Maps switch is on Google. Google has no truck
 * profile, so these are car routes and the time is padded for trucks, like OSRM's below.
 * Traffic is not used, which keeps each request on Google's lowest price.
 */
async function googleRoute(from: Point, to: Point): Promise<RouteResult> {
  const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": googleServerKey(),
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.geoJsonLinestring",
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
      destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_UNAWARE",
      polylineEncoding: "GEO_JSON_LINESTRING",
      // Google's simplified line keeps the bends: trips store 300 points of it, and ETAs ignore it.
      polylineQuality: "OVERVIEW",
      units: "METRIC",
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Google routes ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const data = await res.json();
  const route = data.routes?.[0];
  const coords = route?.polyline?.geoJsonLinestring?.coordinates as LngLat[] | undefined;
  if (!route || !coords?.length) throw new Error("Google returned no route");
  return {
    distanceKm: (route.distanceMeters ?? 0) / 1000,
    // The duration comes as seconds with an "s", for example "5432s".
    durationSec: (parseFloat(route.duration) || 0) * 1.3,
    coords,
    provider: "google",
  };
}

// OpenRouteService (run by HeiGIT) with the truck profile. Free key: about 2,000 requests a day.
async function orsRoute(from: Point, to: Point): Promise<RouteResult> {
  const res = await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson", {
    method: "POST",
    headers: { Authorization: process.env.ORS_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({
      coordinates: [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ],
      radiuses: [5000, 5000],
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`ORS ${res.status}`);
  const data = await res.json();
  const feature = data.features?.[0];
  if (!feature) throw new Error("ORS returned no route");
  return {
    distanceKm: feature.properties.summary.distance / 1000,
    durationSec: feature.properties.summary.duration,
    coords: feature.geometry.coordinates as LngLat[],
    provider: "ors",
  };
}

// Public OSRM demo server: no key, car speeds only, so the time is padded for trucks.
async function osrmRoute(from: Point, to: Point): Promise<RouteResult> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const data = await res.json();
  const route = data.routes?.[0];
  if (!route) throw new Error("OSRM returned no route");
  return {
    distanceKm: route.distance / 1000,
    durationSec: route.duration * 1.3,
    coords: route.geometry.coordinates as LngLat[],
    provider: "osrm",
  };
}

function estimateRoute(from: Point, to: Point): RouteResult {
  const distanceKm = haversineKm(from, to) * 1.3;
  return {
    distanceKm,
    durationSec: (distanceKm / 40) * 3600,
    coords: [
      [from.lng, from.lat],
      [to.lng, to.lat],
    ],
    provider: "estimate",
  };
}

/**
 * Road distance, travel time and line between two points. Never throws.
 * Google first while the Maps switch is on Google; then openrouteservice, OSRM and a straight-line estimate.
 */
export async function getRoute(from: Point, to: Point): Promise<RouteResult> {
  if (await googleMapsOn()) {
    try {
      return await googleRoute(from, to);
    } catch (err) {
      console.warn("[routing] Google failed, trying ORS", err);
    }
  }
  if (process.env.ORS_API_KEY) {
    try {
      return await orsRoute(from, to);
    } catch (err) {
      console.warn("[routing] ORS failed, trying OSRM", err);
    }
  }
  try {
    return await osrmRoute(from, to);
  } catch (err) {
    console.warn("[routing] OSRM failed, using straight-line estimate", err);
    return estimateRoute(from, to);
  }
}
