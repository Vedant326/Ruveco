"use client";

import { searchQuery } from "@/lib/booking-search";
import { BOOKING_STATUS_META } from "@/lib/constants";
import { cx, fmtKm, fmtRupees } from "@/lib/format";
import type { BookingStatus, CustomerBooking, Place } from "@/lib/types";

/** The same search again, for a finished booking. */
export function bookAgainHref(b: CustomerBooking) {
  return `/book/results?${searchQuery({ pickup: b.pickup, drop: b.drop, vehicleType: b.vehicleType, load: b.load })}`;
}

/** Nothing more will happen: declined, cancelled, expired, or its trip has ended. */
export function isFinished(b: CustomerBooking) {
  return b.status === "rejected" || b.status === "cancelled" || b.status === "expired" || b.trip?.status === "completed" || b.trip?.status === "cancelled";
}

export function BookingStatusBadge({ status, className }: { status: BookingStatus; className?: string }) {
  const meta = BOOKING_STATUS_META[status];
  return <span className={cx("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-bold", meta.className, className)}>{meta.label}</span>;
}

/** Pickup (A) and drop (B), one under the other. */
export function RouteStops({ pickup, drop, compact }: { pickup: Place; drop: Place; compact?: boolean }) {
  return (
    <ol className="relative space-y-3">
      <span className="absolute bottom-2 left-[11px] top-7 border-l-2 border-dashed border-brand-200" aria-hidden />
      {[
        { label: "Pickup", place: pickup, mark: "A", dot: "bg-brand-400" },
        { label: "Drop", place: drop, mark: "B", dot: "bg-brand-950" },
      ].map((stop) => (
        <li key={stop.mark} className="relative flex gap-3">
          <span className={cx("z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-extrabold text-white ring-4 ring-white", stop.dot)}>
            {stop.mark}
          </span>
          <div className="min-w-0">
            {!compact && <p className="text-xs font-medium text-muted">{stop.label}</p>}
            <p className={cx("text-sm font-semibold text-ink", compact && "truncate")}>{stop.place.address}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** How the price was worked out: km × rate, or the owner's minimum fare when that is higher. */
export function PriceBreakdown({ distanceKm, ratePerKm, minFare, price }: { distanceKm: number; ratePerKm: number; minFare: number; price: number }) {
  const byKm = Math.round(distanceKm * ratePerKm);
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="text-muted">
          {fmtKm(distanceKm)} × {fmtRupees(ratePerKm)}/km
        </dt>
        <dd className="font-semibold tabular-nums text-ink">{fmtRupees(byKm)}</dd>
      </div>
      {minFare > byKm && (
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Minimum fare</dt>
          <dd className="font-semibold tabular-nums text-ink">{fmtRupees(minFare)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-3 border-t border-line pt-1.5">
        <dt className="font-bold text-ink">Price</dt>
        <dd className="font-extrabold tabular-nums text-ink">{fmtRupees(price)}</dd>
      </div>
      <p className="pt-1 text-xs text-muted">Paid to the owner directly. Tolls and loading are agreed with them.</p>
    </dl>
  );
}
