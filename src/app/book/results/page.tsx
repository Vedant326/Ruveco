"use client";

import { ChevronDown, Clock, Lock, MapPin, Package, Pencil, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { PriceBreakdown, RouteStops } from "@/components/booking/booking-bits";
import { TruckArt } from "@/components/brand/illustrations";
import { Button } from "@/components/ui/button";
import { buttonClass } from "@/components/ui/button-class";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Card, EmptyState, ErrorState, SkeletonList } from "@/components/ui/misc";
import { Stagger, StaggerItem } from "@/components/ui/motion";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { completeSearch, defaultPickupAt, parseSearch, type VehicleSearch } from "@/lib/booking-search";
import { PHONE_RE, SEARCH_RADIUS_KM, VEHICLE_TYPES } from "@/lib/constants";
import { cx, fmtDuration, fmtKm, fmtPhone, fmtRupees, toLocalInput } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import type { VehicleOffer } from "@/lib/types";

interface SearchResult {
  distanceKm: number | null;
  durationMin: number | null;
  offers: VehicleOffer[];
}

export default function ResultsPage() {
  const params = useSearchParams();
  const query = params.toString();
  const search = useMemo(() => parseSearch(new URLSearchParams(query)), [query]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: SearchResult; error?: string } | null>(null);
  const [booking, setBooking] = useState<VehicleOffer | null>(null);
  const key = `${query}#${attempt}`;

  useEffect(() => {
    if (!completeSearch(search)) return;
    let cancelled = false;
    api<SearchResult>("/api/market/search", { body: { pickup: search.pickup, drop: search.drop, vehicleType: search.vehicleType } })
      .then((data) => !cancelled && setResult({ key, data }))
      .catch((err) => !cancelled && setResult({ key, error: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [key, search]);

  if (!completeSearch(search)) {
    return (
      <Card>
        <EmptyState
          title="Search for a vehicle first"
          text="Choose pickup, drop, load and vehicle type."
          action={
            <Link href="/book" className={buttonClass()}>
              Find vehicle
            </Link>
          }
        />
      </Card>
    );
  }

  const current = result?.key === key ? result : null;
  const typeLabel = VEHICLE_TYPES.find((t) => t.value === search.vehicleType);

  return (
    <>
      <PageHeader title="Available vehicles" subtitle={`${typeLabel?.label} · ${typeLabel?.range}`} back={`/book?${query}`} />

      <Card className="mb-5">
        <RouteStops pickup={search.pickup} drop={search.drop} compact />
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-sm text-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Package className="h-4 w-4 shrink-0 text-brand-500" />
            <span className="truncate">{search.load}</span>
          </span>
          {current?.data?.distanceKm != null && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4 text-brand-500" /> {fmtKm(current.data.distanceKm)}
              {current.data.durationMin != null && ` · ${fmtDuration(current.data.durationMin * 60)}`}
            </span>
          )}
          <Link href={`/book?${query}`} className="ml-auto inline-flex items-center gap-1 font-semibold text-brand-700">
            <Pencil className="h-3.5 w-3.5" /> Change
          </Link>
        </div>
      </Card>

      {!current ? (
        <SkeletonList rows={3} />
      ) : current.error ? (
        <ErrorState message={current.error} onRetry={() => setAttempt((a) => a + 1)} />
      ) : !current.data?.offers.length ? (
        <Card>
          <EmptyState
            title="No vehicles available yet"
            text={`No ${search.vehicleType} is listed within ${SEARCH_RADIUS_KM} km of your pickup right now. Try another vehicle type or check again later.`}
            action={
              <Link href={`/book?${query}`} className={buttonClass("secondary")}>
                Change search
              </Link>
            }
          />
        </Card>
      ) : (
        <Stagger className="space-y-3">
          {current.data.offers.map((offer) => (
            <StaggerItem key={offer.listingId}>
              <OfferCard offer={offer} distanceKm={current.data!.distanceKm ?? 0} onBook={() => setBooking(offer)} />
            </StaggerItem>
          ))}
        </Stagger>
      )}

      <BookSheet offer={booking} search={search} onClose={() => setBooking(null)} />
    </>
  );
}

/**
 * One vehicle: price, how far away it is and Book now. The number and owner lines are placeholder
 * text shown blurred; the real details are never sent until the owner accepts.
 */
function OfferCard({ offer, distanceKm, onBook }: { offer: VehicleOffer; distanceKm: number; onBook: () => void }) {
  const [details, setDetails] = useState(false);
  return (
    <Card>
      <div className="flex items-start gap-3">
        <span className="grid h-14 w-20 shrink-0 place-items-center rounded-2xl bg-brand-50 px-2">
          <TruckArt type={offer.vehicleType} className="w-full" />
        </span>
        <div className="min-w-0 flex-1">
          <div aria-hidden className="pointer-events-none select-none blur-[5px]">
            <p className="text-[15px] font-bold tracking-widest text-ink">MH 12 AB 0000</p>
            <p className="text-sm text-muted">Owner name · +91 00000 00000</p>
          </div>
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-muted">
            <Lock className="h-3 w-3 shrink-0" /> Vehicle and owner details are shared once the owner accepts
          </p>
        </div>
        <span className="rounded-full bg-brand-100 px-2.5 py-1 text-xs font-bold text-brand-700">{offer.vehicleType}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        {/* Driver Mode on: the distance is from where the vehicle is right now. */}
        {offer.live && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
            <span className="relative flex h-2 w-2">
              <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ring" />
              <span className="relative h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            Live
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <Truck className="h-4 w-4 text-brand-500" /> {fmtKm(offer.awayKm)} from pickup
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-4 w-4 text-brand-500" /> Can reach in about {fmtDuration(offer.arrivesInMin * 60)}
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3 border-t border-line pt-3">
        <button type="button" onClick={() => setDetails((d) => !d)} className="cursor-pointer text-left" aria-expanded={details}>
          <span className="block text-2xl font-extrabold tabular-nums text-ink">{fmtRupees(offer.price)}</span>
          <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-700">
            Price details <ChevronDown className={cx("h-3.5 w-3.5 transition-transform", details && "rotate-180")} />
          </span>
        </button>
        <Button onClick={onBook}>Book now</Button>
      </div>
      {details && (
        <div className="mt-3 rounded-2xl bg-brand-50/60 p-3">
          <PriceBreakdown distanceKm={distanceKm} ratePerKm={offer.ratePerKm} minFare={offer.minFare} price={offer.price} />
        </div>
      )}
    </Card>
  );
}

type FormErrors = Partial<Record<"pickupAt" | "name" | "phone" | "email", string>>;

/**
 * Book now: the customer's details and the pickup time. Sending it registers the person as a
 * customer (first time) and sends the request to the owner. Prefilled from the account.
 */
function BookSheet({ offer, search, onClose }: { offer: VehicleOffer | null; search: VehicleSearch; onClose: () => void }) {
  const { profile } = useAuth();
  const router = useRouter();
  const verifiedPhone = profile?.phone ?? null;
  const now = useNow(60_000);
  const [pickupAt, setPickupAt] = useState(() => toLocalInput(defaultPickupAt()));
  const [name, setName] = useState(profile?.displayName ?? "");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(profile?.email ?? "");
  const [address, setAddress] = useState(profile?.address ?? "");
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!offer) return;
    const at = pickupAt ? new Date(pickupAt).getTime() : NaN;
    const found: FormErrors = {};
    if (!Number.isFinite(at)) found.pickupAt = "Choose the pickup date and time";
    else if (at < Date.now()) found.pickupAt = "Pickup time cannot be in the past";
    if (name.trim().length < 2) found.name = "Enter your name";
    if (!verifiedPhone && !PHONE_RE.test(phone)) found.phone = "Enter a valid 10-digit mobile number";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = "Enter a valid email address";
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      const res = await api<{ id: string }>("/api/bookings", {
        body: {
          listingId: offer.listingId,
          pickup: search.pickup,
          drop: search.drop,
          pickupAt: at,
          load: search.load,
          customer: { name: name.trim(), email: email.trim(), address: address.trim(), ...(verifiedPhone ? {} : { phone }) },
        },
      });
      toast.success("Request sent. The owner will answer soon.");
      router.push(`/book/bookings/${res.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Sheet open={Boolean(offer)} onClose={onClose} title="Book this vehicle" description={offer ? `${offer.vehicleType} · ${fmtRupees(offer.price)}` : undefined}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Pickup date and time" required error={errors.pickupAt}>
          <Input
            type="datetime-local"
            value={pickupAt}
            min={toLocalInput(now)}
            invalid={Boolean(errors.pickupAt)}
            onChange={(e) => (setPickupAt(e.target.value), setErrors((x) => ({ ...x, pickupAt: undefined })))}
          />
        </Field>
        <Field label="Your name" required error={errors.name}>
          <Input value={name} maxLength={60} autoComplete="name" invalid={Boolean(errors.name)} onChange={(e) => (setName(e.target.value), setErrors((x) => ({ ...x, name: undefined })))} />
        </Field>
        <Field label="Mobile number" required={!verifiedPhone} error={errors.phone}>
          {verifiedPhone ? (
            <Input value={fmtPhone(verifiedPhone)} readOnly disabled />
          ) : (
            <Input
              value={phone}
              type="tel"
              inputMode="numeric"
              placeholder="98765 43210"
              invalid={Boolean(errors.phone)}
              onChange={(e) => (setPhone(e.target.value.replace(/\D/g, "").slice(0, 10)), setErrors((x) => ({ ...x, phone: undefined })))}
            />
          )}
        </Field>
        <Field label="Email (optional)" error={errors.email}>
          <Input value={email} type="email" autoComplete="email" maxLength={120} invalid={Boolean(errors.email)} onChange={(e) => (setEmail(e.target.value), setErrors((x) => ({ ...x, email: undefined })))} />
        </Field>
        <Field label="Address (optional)">
          <Textarea value={address} rows={2} maxLength={200} autoComplete="street-address" onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <p className="rounded-2xl bg-brand-50/70 p-3 text-xs text-muted">
          Your name and number go to the vehicle owner with this request. Once they accept, you see their details and can call them. Booking is free.
        </p>
        <Button type="submit" block size="lg" loading={busy}>
          Send booking request
        </Button>
      </form>
    </Sheet>
  );
}
