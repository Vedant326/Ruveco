"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/app-shell";
import { BookingStatusBadge, RouteStops } from "@/components/booking/booking-bits";
import { PlanStatus } from "@/components/booking/plan-status";
import { usePolled } from "@/components/booking/use-polled";
import { buttonClass } from "@/components/ui/button-class";
import { Card, EmptyState, ErrorState, SkeletonList } from "@/components/ui/misc";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { cx, fmtDateTime, fmtRupees } from "@/lib/format";
import type { Booking } from "@/lib/types";

/** Customers' booking requests for the owner's listed vehicles. New requests first. */
export default function OwnerBookingsPage() {
  const { data, error, loading, reload } = usePolled<{ bookings: Booking[] }>("/api/bookings", 20_000);
  const [tab, setTab] = useState<"new" | "all">("new");
  const all = data?.bookings ?? [];
  const waiting = all.filter((b) => b.status === "requested");
  const shown = tab === "new" ? waiting : all;

  return (
    <>
      <PageHeader title="Bookings" subtitle="Customer requests for your listed vehicles" />
      <PlanStatus className="mb-5" />

      <div className="mb-4 inline-flex rounded-2xl bg-brand-50 p-1" role="tablist">
        {(
          [
            ["new", `New requests${waiting.length ? ` (${waiting.length})` : ""}`],
            ["all", "All"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={cx("cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold transition-colors", tab === value ? "bg-white text-brand-700 shadow-card" : "text-muted")}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonList rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState
            title={tab === "new" ? "No new requests" : "No bookings yet"}
            text="Customers see vehicles you list for them. Open a vehicle to list it with its location and price."
            action={
              <Link href="/owner/vehicles" className={buttonClass("secondary")}>
                Go to vehicles
              </Link>
            }
          />
        </Card>
      ) : (
        <Stagger className="space-y-3">
          {shown.map((b) => (
            <StaggerItem key={b.id}>
              <Link href={`/owner/bookings/${b.id}`} className="block rounded-3xl border border-line/70 bg-white p-4 shadow-card transition-colors hover:border-brand-300">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink">{b.customerName}</p>
                    <p className="truncate text-xs text-muted">
                      {b.vehicleNumber} · {fmtDateTime(b.pickupAt)}
                    </p>
                  </div>
                  <BookingStatusBadge status={b.status} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                </div>
                <div className="mt-3">
                  <RouteStops pickup={b.pickup} drop={b.drop} compact />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 text-sm">
                  <span className="min-w-0 truncate text-muted">{b.load}</span>
                  <span className="shrink-0 font-extrabold tabular-nums text-ink">{fmtRupees(b.price)}</span>
                </div>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </>
  );
}
