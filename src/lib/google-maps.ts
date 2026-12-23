import { useEffect, useState } from "react";

// Google Maps for the website's trip maps. Which maps to show is the admin panel's Maps switch
// (App settings), read from /api/app-config once per visit. Google also needs the Website key and the
// Map ID (Google Cloud project ruveco-63bfc); without them the maps stay on MapLibre and OpenStreetMap.
// NEXT_PUBLIC_ values are fixed when the site is built: after changing them, restart `next dev` or redeploy.

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "";
export const GOOGLE_MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID ?? "";
const GOOGLE_READY = KEY !== "" && GOOGLE_MAP_ID !== "";

export type MapProvider = "google" | "osm";

let provider: MapProvider | null = null;
let providerLoad: Promise<MapProvider> | null = null;

function loadMapProvider() {
  providerLoad ??= fetch("/api/app-config")
    .then((res) => (res.ok ? (res.json() as Promise<{ mapProvider?: string }>) : null))
    .then((data): MapProvider => (data?.mapProvider === "google" && GOOGLE_READY ? "google" : "osm"))
    // Offline or an error: the OpenStreetMap map, which needs no key.
    .catch((): MapProvider => "osm")
    .then((value) => (provider = value));
  return providerLoad;
}

/** Which maps to show, from the admin panel's Maps switch. Null while it is being read (once per visit). */
export function useMapProvider(): MapProvider | null {
  const [value, setValue] = useState(provider);
  useEffect(() => {
    if (value) return;
    let live = true;
    loadMapProvider().then((p) => {
      if (live) setValue(p);
    });
    return () => {
      live = false;
    };
  }, [value]);
  return value;
}

const READY_CALLBACK = "__ruvecoGoogleMapsReady";
let loading: Promise<void> | null = null;

/** Adds Google's map script once and resolves when google.maps.importLibrary can be used. */
export function loadGoogleMaps(): Promise<void> {
  if (typeof google !== "undefined" && typeof google.maps?.importLibrary === "function") return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const globals = window as unknown as Record<string, unknown>;
    globals[READY_CALLBACK] = () => resolve();
    // Google calls this when it refuses the key, for example on an address missing from the key's website list.
    globals.gm_authFailure = () =>
      console.error("[maps] Google refused the website Maps key. Check its website restrictions in Google Cloud → Credentials.");
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: KEY, v: "weekly", loading: "async", callback: READY_CALLBACK })}`;
    script.async = true;
    script.onerror = () => {
      // Lets the next map try again, for example after the connection comes back.
      loading = null;
      script.remove();
      reject(new Error("Google Maps could not be loaded"));
    };
    document.head.append(script);
  });
  return loading;
}
