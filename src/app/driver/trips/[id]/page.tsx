"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PageHeader } from "@/components/app-shell";
import { TruckArt } from "@/components/brand/illustrations";
import { useDriverData } from "@/components/data-providers";
import { DocumentsCard } from "@/components/trip/documents";
import { EndTrip, SharingStatus, StartTrip } from "@/components/trip/drive-controls";
import { FeedbackCard } from "@/components/trip/feedback-card";
import { FuelCard } from "@/components/trip/fuel-card";
import { GoodsCard } from "@/components/trip/goods-card";
import { OwnerContact } from "@/components/trip/owner-contact";
import { RouteCard } from "@/components/trip/route-card";
import { VehicleDocumentsCard } from "@/components/trip/vehicle-documents";
import { TripMap } from "@/components/trip-map";
import { buttonClass } from "@/components/ui/button-class";
import { Card, Detail, EmptyState, ErrorState, SectionTitle, SkeletonList, StatusBadge } from "@/components/ui/misc";
import { fmtDateTime } from "@/lib/format";
import { useLiveTrip } from "@/lib/live";
import type { Trip } from "@/lib/types";

function ActiveTrip({ trip }: { trip: Trip }) {
  const { tracker } = useDriverData();
  // Planned route (dashed) and path driven so far, like the owner's map and the shared link.
  const live = useLiveTrip(trip.id);

  return (
    <>
      <div className="relative h-72 overflow-hidden rounded-3xl border border-line/70 shadow-card sm:h-96">
        <TripMap
          source={trip.source}
          destination={trip.destination}
          vehicle={tracker.position ?? live.latest}
          route={live.route}
          path={live.path}
          className="absolute inset-0"
        />
      </div>

      <SharingStatus trip={trip} tracker={tracker} />

      <RouteCard trip={trip} />
      <VehicleDocumentsCard trip={trip} />
      <FuelCard trip={trip} canEdit />
      <Card>
        <SectionTitle>Owner</SectionTitle>
        <OwnerContact trip={trip} />
      </Card>
      <GoodsCard trip={trip} editable={false} />
      <DocumentsCard trip={trip} canAdd />

      <EndTrip trip={trip} tracker={tracker} />
    </>
  );
}

export default function DriverTripPage() {
  const { id } = useParams<{ id: string }>();
  const { trips, activeTrip } = useDriverData();
  const trip = trips.items.find((t) => t.id === id);

  if (trips.loading) return <SkeletonList rows={4} />;
  if (trips.error) return <ErrorState message="This trip could not be loaded." onRetry={trips.retry} />;
  if (!trip) {
    return (
      <Card>
        <EmptyState
          title="Trip not found"
          text="It may have been assigned to another driver."
          action={
            <Link href="/driver" className={buttonClass("secondary")}>
              Back to trips
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={trip.tripCode}
        subtitle={trip.companyName}
        back={trip.status === "completed" || trip.status === "cancelled" ? "/driver/history" : "/driver"}
        right={<StatusBadge status={trip.status} />}
      />

      {trip.status === "in_progress" ? (
        <ActiveTrip trip={trip} />
      ) : (
        <>
          {trip.status === "completed" && (
            <div className="flex items-center gap-3 rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
              <CircleCheck className="h-5 w-5 shrink-0" /> Completed{trip.completedAt ? ` on ${fmtDateTime(trip.completedAt)}` : ""}
            </div>
          )}
          {trip.status === "completed" && <FeedbackCard trip={trip} side="driver" />}
          {trip.status === "completed" && <FuelCard trip={trip} canEdit />}
          {trip.status === "cancelled" && (
            <div className="rounded-3xl border border-rose-200 bg-rose-50 p-4 text-sm">
              <p className="font-bold text-rose-700">This trip was cancelled</p>
              {trip.cancelReason && <p className="mt-1 text-rose-700/90">Reason: {trip.cancelReason}</p>}
            </div>
          )}

          <RouteCard trip={trip} />

          <Card>
            <SectionTitle>Vehicle</SectionTitle>
            <div className="flex items-center gap-4">
              <span className="grid h-16 w-24 shrink-0 place-items-center rounded-2xl bg-brand-50 px-2">
                <TruckArt type={trip.vehicleType} className="w-full" />
              </span>
              <dl className="grid flex-1 grid-cols-2 gap-3">
                <Detail label="Truck no.">{trip.vehicleNumber}</Detail>
                <Detail label="Truck type">{trip.vehicleType}</Detail>
              </dl>
            </div>
            <div className="mt-4 border-t border-line pt-4">
              <OwnerContact trip={trip} />
            </div>
          </Card>

          {trip.status === "scheduled" && <VehicleDocumentsCard trip={trip} />}
          <GoodsCard trip={trip} editable={false} />
          <DocumentsCard trip={trip} canAdd />

          {trip.status === "scheduled" && <StartTrip trip={trip} blocked={Boolean(activeTrip)} />}
        </>
      )}
    </div>
  );
}
