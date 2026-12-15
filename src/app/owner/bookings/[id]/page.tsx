"use client";

import { CircleCheck, Clock, Mail, MapPin, Package, Phone, Truck, User, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { BookingStatusBadge, PriceBreakdown, RouteStops } from "@/components/booking/booking-bits";
import { usePolled } from "@/components/booking/use-polled";
import { useOwnerData } from "@/components/data-providers";
import { selfDriver } from "@/components/trip/drive-controls";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Card, Detail, ErrorState, SectionTitle, SkeletonList } from "@/components/ui/misc";
import { SearchSelect, type Option } from "@/components/ui/search-select";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime, fmtKm, fmtPhone, toLocalInput } from "@/lib/format";
import type { Booking, DriverSummary } from "@/lib/types";

const HALF_HOUR = 30 * 60_000;

/** Pickup plus the drive time and an hour for loading, rounded up to the half hour. */
function suggestedDelivery(b: Booking) {
  return Math.ceil((b.pickupAt + b.durationMin * 60_000 + 2 * HALF_HOUR) / HALF_HOUR) * HALF_HOUR;
}

/** Driver search on the server (name and phone only), the same search as Create Trip. */
function useDriverOptions() {
  const [drivers, setDrivers] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searchId = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (query: string) => {
    clearTimeout(timer.current);
    setLoading(true);
    timer.current = setTimeout(async () => {
      const id = ++searchId.current;
      try {
        const res = await api<{ drivers: DriverSummary[] }>(`/api/drivers?q=${encodeURIComponent(query.trim())}`);
        if (id === searchId.current) setDrivers(res.drivers.map((d) => ({ value: d.uid, label: d.name, sub: fmtPhone(d.phone) })));
      } catch {
        if (id === searchId.current) setDrivers([]);
      } finally {
        if (id === searchId.current) setLoading(false);
      }
    }, 300);
  };
  return { drivers, loading, search };
}

/** Accepting picks the driver and confirms the times; the trip is then created like Create Trip does. */
function AcceptForm({ booking, onDone }: { booking: Booking; onDone: () => void }) {
  const { drivers, loading, search } = useDriverOptions();
  const { user, profile } = useAuth();
  const { vehicles } = useOwnerData();
  const booked = vehicles.items.find((v) => v.id === booking.vehicleId);
  // A vehicle the owner drives: the owner is the driver unless they choose someone else.
  const self = user && booked?.ownerDrives ? selfDriver(user.uid, profile) : null;
  // A driver with Driver Mode on in this vehicle is most likely the one the customer found nearby.
  const live: Option | null =
    booked?.driverMode && booked.driverMode.uid !== user?.uid ? { value: booked.driverMode.uid, label: booked.driverMode.name, sub: "Driver mode on with this vehicle" } : null;
  const [picked, setDriver] = useState<Option | null>(null);
  const driver = picked ?? live ?? self;
  const first = [live, self].filter((o): o is Option => o !== null);
  const driverOptions = [...first, ...drivers.filter((d) => !first.some((o) => o.value === d.value))];
  const [pickup, setPickup] = useState(() => toLocalInput(booking.pickupAt));
  const [delivery, setDelivery] = useState(() => toLocalInput(suggestedDelivery(booking)));
  const [errors, setErrors] = useState<Partial<Record<"driver" | "pickup" | "delivery", string>>>({});
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const pickupAt = pickup ? new Date(pickup).getTime() : NaN;
    const deliveryAt = delivery ? new Date(delivery).getTime() : NaN;
    const found: typeof errors = {};
    if (!driver) found.driver = "Choose a driver";
    if (!Number.isFinite(pickupAt)) found.pickup = "Choose the pickup time";
    if (!Number.isFinite(deliveryAt)) found.delivery = "Choose the delivery time";
    else if (Number.isFinite(pickupAt) && deliveryAt <= pickupAt) found.delivery = "Delivery time must be after pickup time";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      const res = await api<{ tripCode: string }>(`/api/bookings/${booking.id}/accept`, { body: { driverId: driver!.value, pickupAt, deliveryAt } });
      toast.success(`Booking accepted. Trip ${res.tripCode} created.`, { icon: <CircleCheck className="h-4 w-4 text-emerald-600" /> });
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <SectionTitle>Accept this booking</SectionTitle>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field as="div" label="Driver" required error={errors.driver}>
          <SearchSelect
            value={driver}
            onChange={(o) => (setDriver(o), setErrors((x) => ({ ...x, driver: undefined })))}
            options={driverOptions}
            onSearch={search}
            loading={loading}
            title="Choose a driver"
            placeholder="Choose a driver"
            searchPlaceholder="Search name or phone"
            emptyText="No driver found. Drivers show here after they sign up and choose your company."
            invalid={Boolean(errors.driver)}
            icon={<User className="h-4 w-4" />}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pickup time" required error={errors.pickup}>
            <Input type="datetime-local" value={pickup} invalid={Boolean(errors.pickup)} onChange={(e) => (setPickup(e.target.value), setErrors((x) => ({ ...x, pickup: undefined })))} />
          </Field>
          <Field label="Delivery time" required error={errors.delivery}>
            <Input type="datetime-local" value={delivery} min={pickup || undefined} invalid={Boolean(errors.delivery)} onChange={(e) => (setDelivery(e.target.value), setErrors((x) => ({ ...x, delivery: undefined })))} />
          </Field>
        </div>
        <p className="text-xs text-muted">
          {driver && driver.value === self?.value
            ? "Accepting creates the trip for you to drive: start it from the trip page when you leave. Your name, phone and vehicle number are shared with the customer."
            : "Accepting creates the trip for this driver and shares your name, phone and vehicle number with the customer."}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" block onClick={() => setDeclining(true)} disabled={busy}>
            Decline
          </Button>
          <Button type="submit" block loading={busy}>
            Accept
          </Button>
        </div>
      </form>
      <DeclineSheet open={declining} booking={booking} onClose={() => setDeclining(false)} onDone={onDone} />
    </Card>
  );
}

function DeclineSheet({ open, booking, onClose, onDone }: { open: boolean; booking: Booking; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const decline = async () => {
    setBusy(true);
    try {
      await api(`/api/bookings/${booking.id}/reject`, { body: { reason: reason.trim() } });
      toast.success("Booking declined. The customer is told.");
      onClose();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Decline this booking?" description={`${booking.customerName} is told so they can book another vehicle.`}>
      <Field label="Reason (optional)">
        <Textarea value={reason} rows={2} maxLength={200} placeholder="Vehicle not free on this date" onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="mt-4 flex gap-2">
        <Button variant="outline" block onClick={onClose}>
          Back
        </Button>
        <Button variant="danger" block loading={busy} onClick={decline}>
          Decline
        </Button>
      </div>
    </Sheet>
  );
}

export default function OwnerBookingPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = usePolled<{ booking: Booking }>(`/api/bookings/${id}`, 20_000);
  const booking = data?.booking;

  return (
    <>
      <PageHeader title={booking?.customerName ?? "Booking"} subtitle={booking?.vehicleNumber} back="/owner/bookings" right={booking && <BookingStatusBadge status={booking.status} />} />
      {loading ? (
        <SkeletonList rows={3} />
      ) : error || !booking ? (
        <ErrorState message={error ?? "This booking could not be loaded."} onRetry={reload} />
      ) : (
        <div className="space-y-4">
          {booking.status === "accepted" && booking.tripId && (
            <Card className="border-emerald-200 bg-emerald-50/60">
              <p className="flex items-center gap-2 font-bold text-ink">
                <CircleCheck className="h-5 w-5 text-emerald-600" /> Accepted · trip {booking.tripCode}
              </p>
              <p className="mt-1 text-sm text-muted">The customer can now see your details and track the trip.</p>
              <Link href={`/owner/trips/${booking.tripId}`} className={`${buttonClass("primary", "md", true)} mt-3`}>
                Open trip
              </Link>
            </Card>
          )}
          {booking.status === "rejected" && <p className="rounded-2xl bg-slate-100 p-3 text-sm text-slate-700">You declined this booking{booking.rejectReason ? `: ${booking.rejectReason}` : "."}</p>}
          {booking.status === "cancelled" && <p className="rounded-2xl bg-slate-100 p-3 text-sm text-slate-700">{booking.cancelledBy === "ruveco" ? "Ruveco support cancelled this request." : "The customer cancelled this request."}</p>}
          {booking.status === "expired" && <p className="rounded-2xl bg-slate-100 p-3 text-sm text-slate-700">This request expired: its pickup time passed without an answer.</p>}

          <Card>
            <SectionTitle>Customer</SectionTitle>
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-700 text-white">
                <UserRound className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ink">{booking.customerName}</p>
                <p className="text-sm text-muted">{fmtPhone(booking.customerPhone)}</p>
              </div>
              <a
                href={`tel:+91${booking.customerPhone}`}
                aria-label={`Call ${booking.customerName}`}
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-brand-50 px-4 text-sm font-bold text-brand-700 hover:bg-brand-100"
              >
                <Phone className="h-4 w-4" /> Call
              </a>
            </div>
            {(booking.customerEmail || booking.customerAddress) && (
              <div className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm text-muted">
                {booking.customerEmail && (
                  <p className="flex items-center gap-2">
                    <Mail className="h-4 w-4 shrink-0 text-brand-500" /> {booking.customerEmail}
                  </p>
                )}
                {booking.customerAddress && (
                  <p className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /> {booking.customerAddress}
                  </p>
                )}
              </div>
            )}
          </Card>

          <Card>
            <SectionTitle>Trip</SectionTitle>
            <RouteStops pickup={booking.pickup} drop={booking.drop} />
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
              <Detail label="Pickup">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-brand-500" /> {fmtDateTime(booking.pickupAt)}
                </span>
              </Detail>
              <Detail label="Vehicle">
                <span className="inline-flex items-center gap-1.5">
                  <Truck className="h-3.5 w-3.5 text-brand-500" /> {booking.vehicleNumber}
                </span>
              </Detail>
              <Detail label="Distance">{fmtKm(booking.distanceKm)}</Detail>
              <Detail label="Requested">{fmtDateTime(booking.createdAt)}</Detail>
              <Detail label="Load" className="col-span-2">
                <span className="inline-flex items-start gap-1.5">
                  <Package className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-500" /> {booking.load}
                </span>
              </Detail>
            </div>
          </Card>

          <Card>
            <SectionTitle>Price shown to the customer</SectionTitle>
            <PriceBreakdown distanceKm={booking.distanceKm} ratePerKm={booking.ratePerKm} minFare={booking.minFare} price={booking.price} />
          </Card>

          {booking.status === "requested" && <AcceptForm booking={booking} onDone={reload} />}
        </div>
      )}
    </>
  );
}
