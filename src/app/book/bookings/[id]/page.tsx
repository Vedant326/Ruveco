"use client";

import { Ban, Building2, CircleCheck, Clock, Hourglass, MapPinned, Package, Phone, RotateCcw, Truck, User } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { bookAgainHref, BookingStatusBadge, isFinished, PriceBreakdown, RouteStops } from "@/components/booking/booking-bits";
import { usePolled } from "@/components/booking/use-polled";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Card, Detail, ErrorState, SectionTitle, SkeletonList, StatusBadge } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { cx, fmtDateTime, fmtPhone } from "@/lib/format";
import type { CustomerBooking } from "@/lib/types";

function CallButton({ phone, name }: { phone: string; name: string }) {
  return (
    <a
      href={`tel:+91${phone}`}
      aria-label={`Call ${name}`}
      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-brand-50 px-4 text-sm font-bold text-brand-700 hover:bg-brand-100"
    >
      <Phone className="h-4 w-4" /> Call
    </a>
  );
}

function Person({ icon, label, name, phone, sub }: { icon: ReactNode; label: string; name: string; phone?: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-700 text-white">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-muted">{label}</p>
        <p className="truncate text-sm font-bold text-ink">{name}</p>
        {phone && <p className="text-sm text-muted">{fmtPhone(phone)}</p>}
        {sub && <p className="truncate text-xs text-muted">{sub}</p>}
      </div>
      {phone && <CallButton phone={phone} name={name} />}
    </div>
  );
}

/** The owner's answer, at the top: waiting, accepted (with their details), or not going ahead. */
function StatusPanel({ booking, onCancel }: { booking: CustomerBooking; onCancel: () => void }) {
  const { status, contact, trip } = booking;

  if (status === "requested") {
    return (
      <Card className="border-amber-200 bg-amber-50/60">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-700">
            <Hourglass className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-ink">Waiting for the owner</h2>
            <p className="mt-0.5 text-sm text-muted">We sent your request. You get a notification when the owner answers, and then see their details here.</p>
          </div>
        </div>
        <Button variant="outline" block className="mt-4" onClick={onCancel}>
          Cancel request
        </Button>
      </Card>
    );
  }

  if (status === "accepted" && contact) {
    const canTrack = trip && trip.status !== "cancelled";
    return (
      <Card>
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-600">
            <CircleCheck className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-ink">Booking accepted</h2>
            <p className="text-sm text-muted">Call the owner to confirm loading and payment.</p>
          </div>
          {trip && <StatusBadge status={trip.status} />}
        </div>
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <Person icon={<Building2 className="h-5 w-5" />} label="Owner" name={contact.ownerName || contact.companyName} phone={contact.ownerPhone} sub={contact.ownerName ? contact.companyName : undefined} />
          {trip?.driverName && <Person icon={<User className="h-5 w-5" />} label="Driver" name={trip.driverName} phone={trip.driverPhone} />}
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">
              <Truck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted">Vehicle</p>
              <p className="truncate text-sm font-bold tracking-wide text-ink">{contact.vehicleNumber}</p>
              <p className="truncate text-xs text-muted">
                {contact.vehicleCompany} · {booking.vehicleType}
              </p>
            </div>
          </div>
        </div>
        {trip?.status === "cancelled" && <p className="mt-4 rounded-2xl bg-rose-50 p-3 text-sm font-medium text-rose-700">The owner cancelled this trip.</p>}
        {canTrack && (
          <Link href={`/b/${booking.id}`} className={cx(buttonClass("primary", "md", true), "mt-4")}>
            <MapPinned className="h-5 w-5" /> {trip.status === "in_progress" ? "Track live" : trip.status === "completed" ? "View trip" : "View route"}
          </Link>
        )}
      </Card>
    );
  }

  const text =
    status === "rejected"
      ? `The owner could not take this booking${booking.rejectReason ? `: ${booking.rejectReason}` : "."}`
      : status === "expired"
        ? "The owner did not answer before the pickup time."
        : booking.cancelledBy === "ruveco"
          ? "Ruveco support cancelled this request."
          : "You cancelled this request.";
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-600">
          <Ban className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-bold text-ink">{status === "rejected" ? "Not accepted" : status === "expired" ? "Request expired" : "Request cancelled"}</h2>
          <p className="mt-0.5 text-sm text-muted">{text}</p>
        </div>
      </div>
    </Card>
  );
}

export default function CustomerBookingPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = usePolled<{ booking: CustomerBooking }>(`/api/bookings/${id}`, 20_000);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const booking = data?.booking;

  const cancel = async () => {
    setBusy(true);
    try {
      await api(`/api/bookings/${id}/cancel`, { body: {} });
      toast.success("Request cancelled");
      setConfirm(false);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={booking?.tripCode ? `Booking ${booking.tripCode}` : "Booking"}
        subtitle={booking ? fmtDateTime(booking.pickupAt) : undefined}
        back="/book/bookings"
        right={booking && <BookingStatusBadge status={booking.status} />}
      />
      {loading ? (
        <SkeletonList rows={3} />
      ) : error || !booking ? (
        <ErrorState message={error ?? "This booking could not be loaded."} onRetry={reload} />
      ) : (
        <div className="space-y-4">
          <StatusPanel booking={booking} onCancel={() => setConfirm(true)} />

          {isFinished(booking) && (
            <Link href={bookAgainHref(booking)} className={buttonClass("secondary", "md", true)}>
              <RotateCcw className="h-4 w-4" /> {booking.status === "accepted" ? "Book again" : "Find another vehicle"}
            </Link>
          )}

          <Card>
            <SectionTitle>Trip</SectionTitle>
            <RouteStops pickup={booking.pickup} drop={booking.drop} />
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
              <Detail label="Pickup">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-brand-500" /> {fmtDateTime(booking.pickupAt)}
                </span>
              </Detail>
              <Detail label="Vehicle type">{booking.vehicleType}</Detail>
              <Detail label="Load" className="col-span-2">
                <span className="inline-flex items-start gap-1.5">
                  <Package className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" /> {booking.load}
                </span>
              </Detail>
            </div>
          </Card>

          <Card>
            <SectionTitle>Price</SectionTitle>
            <PriceBreakdown distanceKm={booking.distanceKm} ratePerKm={booking.ratePerKm} minFare={booking.minFare} price={booking.price} />
          </Card>

          <Card>
            <SectionTitle>Your details</SectionTitle>
            <div className="grid grid-cols-2 gap-3">
              <Detail label="Name">{booking.customerName}</Detail>
              <Detail label="Mobile">{fmtPhone(booking.customerPhone)}</Detail>
              {booking.customerEmail && <Detail label="Email">{booking.customerEmail}</Detail>}
              {booking.customerAddress && (
                <Detail label="Address" className="col-span-2">
                  {booking.customerAddress}
                </Detail>
              )}
            </div>
          </Card>
        </div>
      )}

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Cancel this request?" description="The owner is told that you no longer need the vehicle.">
        <div className="flex gap-2">
          <Button variant="outline" block onClick={() => setConfirm(false)}>
            Keep it
          </Button>
          <Button variant="danger" block loading={busy} onClick={cancel}>
            Cancel request
          </Button>
        </div>
      </Sheet>
    </>
  );
}
