import type { LngLat } from "@/lib/types";

// Shared by the two trip maps (MapLibre and Google), so both show the same pins and truck.
// Their look is in globals.css (.rv-pin, .rv-truck).

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface TripMapProps {
  source?: MapPoint | null;
  destination?: MapPoint | null;
  vehicle?: MapPoint | null;
  route?: LngLat[];
  path?: LngLat[];
  /** Must position and size the map, for example "absolute inset-0" inside a sized parent. */
  className: string;
}

const TRUCK_SVG =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';

function pinElement(className: string, html: string) {
  const el = document.createElement("div");
  el.className = className;
  el.innerHTML = html;
  return el;
}

export const sourcePin = () => pinElement("rv-pin rv-pin-source", "A");
export const destinationPin = () => pinElement("rv-pin rv-pin-destination", "B");
export const truckPin = () => pinElement("rv-truck-wrap", `<span class="rv-truck-ring"></span><span class="rv-truck">${TRUCK_SVG}</span>`);
