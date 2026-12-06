"use client";

import { MapPinOff, Play, Radio, Square, WifiOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TruckArt } from "@/components/brand/illustrations";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/misc";
import type { Option } from "@/components/ui/search-select";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { cx, fmtDateTime, fmtTime } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { clearTripQueue, requestLocationPermission, type useTripTracker } from "@/lib/tracker";
import type { Trip, UserProfile } from "@/lib/types";

// Driving a trip: Start (asks for location), location sharing status, and End. Used by drivers,
// and by owners on trips they drive themselves (a vehicle they drive).

type Tracker = ReturnType<typeof useTripTracker>;

/** The owner as a driver choice (Create Trip, accepting a booking), for a vehicle they drive themselves. */
export function selfDriver(uid: string, profile: UserProfile | null): Option {
  return { value: uid, label: `${profile?.displayName || "Me"} (you)`, sub: "You drive this vehicle" };
}

/** Start button and its confirmation. [blocked] while another trip of this person is in progress. */
export function StartTrip({ trip, blocked }: { trip: Trip; blocked: boolean }) {
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    setDenied(false);
    try {
      // No location permission, no trip: the trip is not started.
      if (!(await requestLocationPermission())) {
        setDenied(true);
        return;
      }
      await api(`/api/trips/${trip.id}/start`, { method: "POST" });
      toast.success("Trip started. Location sharing is on.");
      setOpen(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sticky bottom-20 z-20 md:bottom-4">
        <Button block size="lg" disabled={blocked} icon={<Play className="h-5 w-5 fill-current" />} onClick={() => setOpen(true)}>
          Start trip
        </Button>
        {blocked && <p className="mt-2 text-center text-xs font-medium text-muted">End your active trip before starting this one.</p>}
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title="Start this trip?" description="Your location will be shared until the trip ends.">
        <div className="rounded-2xl bg-brand-50 p-4">
          <TruckArt type={trip.vehicleType} moving className="mx-auto w-44" />
          <p className="mt-2 text-center text-sm font-semibold text-ink">
            {trip.tripCode} · {trip.vehicleNumber}
          </p>
        </div>
        <p className="mt-3 text-sm text-muted">Keep this app open and the screen on while driving. Your phone stops sharing location when the screen is locked.</p>

        {denied && (
          <div className="mt-3 flex gap-3 rounded-2xl bg-rose-50 p-3 text-sm text-rose-700">
            <MapPinOff className="mt-0.5 h-5 w-5 shrink-0" />
            <p>
              <span className="font-bold">Location is blocked, so the trip was not started.</span> Tap the lock icon in the address bar, set
              Location to Allow, turn on GPS, then try again.
            </p>
          </div>
        )}

        <div className="mt-5 flex gap-3">
          <Button variant="outline" block onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button block loading={busy} onClick={start}>
            Start
          </Button>
        </div>
      </Sheet>
    </>
  );
}

/** "Location sharing: ON" with the last time a point was sent, and points waiting for the network. */
export function SharingStatus({ trip, tracker }: { trip: Trip; tracker: Tracker }) {
  const now = useNow(10_000);
  const waiting = tracker.queued > 1;
  return (
    <>
      <Card className={cx("flex items-center gap-3", tracker.error && "border-amber-300 bg-amber-50")}>
        <span className={cx("relative grid h-12 w-12 shrink-0 place-items-center rounded-full text-white", tracker.error ? "bg-amber-500" : "bg-emerald-500")}>
          {!tracker.error && <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ring" />}
          {tracker.error ? <MapPinOff className="relative h-5 w-5" /> : <Radio className="relative h-5 w-5" />}
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-ink">Location sharing: {tracker.error ? "PAUSED" : "ON"}</p>
          <p className="text-sm text-muted">
            {tracker.error ?? (tracker.lastSentAt ? `Last sent at ${fmtTime(tracker.lastSentAt)}` : "Getting your position…")}
          </p>
          {waiting && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
              <WifiOff className="h-3.5 w-3.5" /> {tracker.queued} points saved on phone, will send when the network is back
            </p>
          )}
        </div>
      </Card>

      <p className="rounded-2xl bg-brand-50 p-3 text-xs font-medium text-brand-800">
        Keep this app open with the screen on. Started {trip.startedAt ? fmtDateTime(trip.startedAt) : ""}
        {tracker.lastSentAt && now - tracker.lastSentAt > 60_000 ? " · no update sent in the last minute" : ""}
      </p>
    </>
  );
}

/** End button and its confirmation. Sends points still waiting on the phone first. */
export function EndTrip({ trip, tracker }: { trip: Trip; tracker: Tracker }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const end = async () => {
    setBusy(true);
    try {
      // Send anything still waiting on the phone, but do not block ending on a bad network.
      await Promise.race([tracker.flushNow(), new Promise((resolve) => setTimeout(resolve, 6000))]);
      await api(`/api/trips/${trip.id}/end`, { method: "POST" });
      clearTripQueue(trip.id);
      // Stay here: the page turns into the completed trip.
      toast.success(`Trip ${trip.tripCode} completed`);
      setOpen(false);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <>
      <div className="sticky bottom-20 z-20 md:bottom-4">
        <Button variant="danger" block size="lg" icon={<Square className="h-4 w-4 fill-current" />} onClick={() => setOpen(true)}>
          End trip
        </Button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title="End this trip?" description="Location sharing stops and the trip is marked Completed.">
        <div className="mt-2 flex gap-3">
          <Button variant="outline" block onClick={() => setOpen(false)}>
            Not yet
          </Button>
          <Button variant="danger" block loading={busy} onClick={end}>
            End trip
          </Button>
        </div>
      </Sheet>
    </>
  );
}
