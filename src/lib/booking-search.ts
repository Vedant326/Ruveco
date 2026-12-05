import type { Place, VehicleType } from "./types";

/** A customer's vehicle search, kept in the URL so results can be shared, refreshed and changed. */
export interface VehicleSearch {
  pickup: Place;
  drop: Place;
  vehicleType: VehicleType;
  load: string;
}

const TYPES: VehicleType[] = ["LCV", "MCV", "HCV"];

export function searchQuery(s: VehicleSearch) {
  return new URLSearchParams({
    pa: s.pickup.address,
    plat: String(s.pickup.lat),
    plng: String(s.pickup.lng),
    da: s.drop.address,
    dlat: String(s.drop.lat),
    dlng: String(s.drop.lng),
    type: s.vehicleType,
    load: s.load,
  }).toString();
}

function place(params: URLSearchParams, prefix: "p" | "d"): Place | null {
  const address = params.get(`${prefix}a`);
  const lat = Number(params.get(`${prefix}lat`));
  const lng = Number(params.get(`${prefix}lng`));
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { address, lat, lng };
}

/** Whatever part of a search the URL holds (a missing or broken field is left empty). */
export function parseSearch(params: URLSearchParams): Partial<VehicleSearch> {
  const type = params.get("type") as VehicleType | null;
  return {
    pickup: place(params, "p") ?? undefined,
    drop: place(params, "d") ?? undefined,
    vehicleType: type && TYPES.includes(type) ? type : undefined,
    load: params.get("load") ?? undefined,
  };
}

export function completeSearch(s: Partial<VehicleSearch>): s is VehicleSearch {
  return Boolean(s.pickup && s.drop && s.vehicleType && s.load?.trim());
}

/** Next full hour, at least an hour from now: a sensible default pickup time. */
export function defaultPickupAt(now = Date.now()) {
  const d = new Date(now + 60 * 60_000);
  d.setMinutes(0, 0, 0);
  return d.getTime() + 60 * 60_000;
}
