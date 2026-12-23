"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/format";
import { GOOGLE_MAP_ID, loadGoogleMaps } from "@/lib/google-maps";
import type { LngLat } from "@/lib/types";
import { destinationPin, sourcePin, truckPin, type TripMapProps } from "./trip-map-shared";

const INDIA = { lat: 22.5, lng: 79 };

const toLatLng = ([lng, lat]: LngLat): google.maps.LatLngLiteral => ({ lat, lng });

/** The truck's ring and icon are placed inside it, so it must be a positioned box. */
function truckElement() {
  const el = truckPin();
  el.style.position = "relative";
  return el;
}

interface GoogleParts {
  map: google.maps.Map;
  Marker: typeof google.maps.marker.AdvancedMarkerElement;
  LatLngBounds: typeof google.maps.LatLngBounds;
  event: typeof google.maps.event;
  route: google.maps.Polyline;
  path: google.maps.Polyline;
}

/**
 * The trip map drawn with Google Maps: same pins, route, path and truck as the MapLibre map.
 * Google's zoom levels are one higher than MapLibre's for the same view (13 there is 14 here).
 */
export function GoogleTripMap({ source, destination, vehicle, route, path, className }: TripMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const parts = useRef<GoogleParts | null>(null);
  const markers = useRef<{
    source?: google.maps.marker.AdvancedMarkerElement;
    destination?: google.maps.marker.AdvancedMarkerElement;
    vehicle?: google.maps.marker.AdvancedMarkerElement;
  }>({});
  const fitKey = useRef("");
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then(() =>
        Promise.all([google.maps.importLibrary("maps"), google.maps.importLibrary("marker"), google.maps.importLibrary("core")]),
      )
      .then(([maps, marker, core]) => {
        if (cancelled || !container.current) return;
        const map = new maps.Map(container.current, {
          mapId: GOOGLE_MAP_ID,
          center: INDIA,
          zoom: 4.6,
          disableDefaultUI: true,
          zoomControl: true,
          zoomControlOptions: { position: core.ControlPosition.INLINE_END_BLOCK_START },
          clickableIcons: false,
          gestureHandling: "greedy",
        });
        // Planned route as a dotted line, like the MapLibre map's round dashes.
        const routeLine = new maps.Polyline({
          map,
          clickable: false,
          strokeOpacity: 0,
          zIndex: 1,
          icons: [
            {
              icon: { path: core.SymbolPath.CIRCLE, scale: 2.5, fillColor: "#9a72f5", fillOpacity: 0.7, strokeOpacity: 0 },
              offset: "0",
              repeat: "9px",
            },
          ],
        });
        const pathLine = new maps.Polyline({ map, clickable: false, strokeColor: "#4f0bb8", strokeOpacity: 1, strokeWeight: 5, zIndex: 2 });
        parts.current = { map, Marker: marker.AdvancedMarkerElement, LatLngBounds: core.LatLngBounds, event: core.event, route: routeLine, path: pathLine };
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      const p = parts.current;
      parts.current = null;
      for (const m of Object.values(markers.current)) m.map = null;
      markers.current = {};
      fitKey.current = "";
      if (p) {
        p.route.setMap(null);
        p.path.setMap(null);
        p.event.clearInstanceListeners(p.map);
      }
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    parts.current?.route.setPath((route ?? []).map(toLatLng));
  }, [ready, route]);

  useEffect(() => {
    if (!ready) return;
    parts.current?.path.setPath((path ?? []).map(toLatLng));
  }, [ready, path]);

  const sLat = source?.lat;
  const sLng = source?.lng;
  const dLat = destination?.lat;
  const dLng = destination?.lng;
  const vLat = vehicle?.lat;
  const vLng = vehicle?.lng;

  useEffect(() => {
    const p = parts.current;
    if (!ready || !p) return;

    const place = (key: "source" | "destination" | "vehicle", lat: number | undefined, lng: number | undefined, el: () => HTMLElement, zIndex: number) => {
      const existing = markers.current[key];
      if (lat === undefined || lng === undefined) {
        if (existing) existing.map = null;
        delete markers.current[key];
        return;
      }
      if (existing) existing.position = { lat, lng };
      // Anchored at the middle of the pin, like MapLibre's markers (Google's default is the bottom edge).
      else markers.current[key] = new p.Marker({ map: p.map, position: { lat, lng }, content: el(), anchorLeft: "-50%", anchorTop: "-50%", zIndex });
    };
    place("source", sLat, sLng, sourcePin, 1);
    place("destination", dLat, dLng, destinationPin, 1);
    place("vehicle", vLat, vLng, truckElement, 2);

    // Frame everything when the set of things on the map changes, not on every GPS point,
    // so the map never fights the person panning it.
    const key = [sLng !== undefined, dLng !== undefined, vLng !== undefined].join();
    const points = [
      [sLat, sLng],
      [dLat, dLng],
      [vLat, vLng],
    ]
      .filter((pt): pt is [number, number] => pt[0] !== undefined && pt[1] !== undefined)
      .map(([lat, lng]) => ({ lat, lng }));
    if (key !== fitKey.current && points.length) {
      fitKey.current = key;
      if (points.length === 1) {
        p.map.panTo(points[0]);
        p.map.setZoom(14);
      } else {
        const bounds = new p.LatLngBounds();
        for (const pt of points) bounds.extend(pt);
        p.map.fitBounds(bounds, 64);
        // Same closest view as the MapLibre map (its maxZoom 14) when the points are near each other.
        p.event.addListenerOnce(p.map, "idle", () => {
          if ((p.map.getZoom() ?? 0) > 15) p.map.setZoom(15);
        });
      }
    } else if (vLat !== undefined && vLng !== undefined) {
      const visible = p.map.getBounds();
      if (visible && !visible.contains({ lat: vLat, lng: vLng })) p.map.panTo({ lat: vLat, lng: vLng });
    }
  }, [ready, sLat, sLng, dLat, dLng, vLat, vLng]);

  return (
    <div className={cx("overflow-hidden bg-brand-50", className)}>
      <div ref={container} className="rv-gmap h-full w-full" />
      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-sm font-medium text-muted">
          {failed ? "Map could not be loaded" : <span className="skeleton absolute inset-0" />}
        </div>
      )}
    </div>
  );
}
