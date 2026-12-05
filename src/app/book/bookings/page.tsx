"use client";

import { ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/app-shell";
import { bookAgainHref, BookingStatusBadge, isFinished, RouteStops } from "@/components/booking/booking-bits";
import { usePolled } from "@/components/booking/use-polled";
import { TruckArt } from "@/components/brand/illustrations";
import { buttonClass } from "@/components/ui/button-class";
import { Card, EmptyState, ErrorState, SkeletonList, StatusBadge } from "@/components/ui/misc";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { fmtDateTime, fmtRupees } from "@/lib/format";
import type { CustomerBooking } from "@/lib/types";

export default function MyBookingsPage() {
  const { data, error, loading, reload } = usePolled<{ bookings: CustomerBooking[] }>("/api/bookings");

  return (
    <>
      <PageHeader title="My bookings" subtitle="Requests you sent and their trips" />
      {loading ? (
        <SkeletonList rows={3} />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data?.bookings.length ? (
        <Card>
          <EmptyState
            title="No bookings yet"
            text="Search for a vehicle and send a request. It shows here with the owner's answer."
            action={
              <Link href="/book" className={buttonClass()}>
                Find vehicle
              </Link>
            }
          />
        </Card>
      ) : (
        <Stagger className="space-y-3">
          {data.bookings.map((b) => (
            <StaggerItem key={b.id}>
              <Card className="p-0">
                <Link href={`/book/bookings/${b.id}`} className="block p-4">
                  <div className="flex items-center gap-3">
                    <span className="grid h-11 w-16 shrink-0 place-items-center rounded-xl bg-brand-50 px-1.5">
                      <TruckArt type={b.vehicleType} className="w-full" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">{b.contact?.companyName || `${b.vehicleType} vehicle`}</p>
                      <p className="text-xs text-muted">{fmtDateTime(b.pickupAt)}</p>
                    </div>
                    {b.trip ? <StatusBadge status={b.trip.status} /> : <BookingStatusBadge status={b.status} />}
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                  </div>
                  <div className="mt-3">
                    <RouteStops pickup={b.pickup} drop={b.drop} compact />
                  </div>
                </Link>
                <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
                  <span className="text-base font-extrabold tabular-nums text-ink">{fmtRupees(b.price)}</span>
                  {isFinished(b) && (
                    <Link href={bookAgainHref(b)} className={buttonClass("secondary", "sm")}>
                      <RotateCcw className="h-4 w-4" /> Book again
                    </Link>
                  )}
                </div>
              </Card>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </>
  );
}
