"use client";

import { Package, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/components/auth-provider";
import { RoleCards } from "@/components/booking/role-cards";
import { VehicleTypePicker } from "@/components/booking/vehicle-type-picker";
import { PlaceInput } from "@/components/place-input";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Card } from "@/components/ui/misc";
import { parseSearch, searchQuery } from "@/lib/booking-search";
import type { Place, VehicleType } from "@/lib/types";

type ErrorKey = "pickup" | "drop" | "load" | "type";

/**
 * Customer home: pickup, drop, load and vehicle type, then Find vehicle.
 * People who have not booked or signed up yet also see the driver and owner sign-up cards.
 */
export default function FindVehiclePage() {
  const { profile } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // "Change search" on the results page comes back here with the search in the URL.
  const [initial] = useState(() => parseSearch(new URLSearchParams(params.toString())));
  const [pickup, setPickup] = useState<Place | null>(initial.pickup ?? null);
  const [drop, setDrop] = useState<Place | null>(initial.drop ?? null);
  const [load, setLoad] = useState(initial.load ?? "");
  const [type, setType] = useState<VehicleType | null>(initial.vehicleType ?? null);
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const clear = (key: ErrorKey) => setErrors((e) => ({ ...e, [key]: undefined }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: Partial<Record<ErrorKey, string>> = {};
    if (!pickup) found.pickup = "Pick the pickup place from the suggestions";
    if (!drop) found.drop = "Pick the drop place from the suggestions";
    else if (pickup && pickup.lat === drop.lat && pickup.lng === drop.lng) found.drop = "Drop must be different from pickup";
    if (!load.trim()) found.load = "Tell us what you are sending";
    if (!type) found.type = "Choose a vehicle type";
    setErrors(found);
    if (Object.keys(found).length) return;
    router.push(`/book/results?${searchQuery({ pickup: pickup!, drop: drop!, vehicleType: type!, load: load.trim() })}`);
  };

  return (
    <>
      <div className="mb-5">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">Book a vehicle</h1>
        <p className="mt-1 text-sm text-muted">Find trucks near your pickup and see the price before you book. Booking is free.</p>
      </div>

      <Card>
        <form onSubmit={submit} noValidate className="space-y-5">
          <Field as="div" label="Pickup" required error={errors.pickup}>
            <PlaceInput value={pickup} onChange={(p) => (setPickup(p), clear("pickup"))} placeholder="Search pickup place" invalid={Boolean(errors.pickup)} />
          </Field>
          <Field as="div" label="Drop" required error={errors.drop}>
            <PlaceInput value={drop} onChange={(p) => (setDrop(p), clear("drop"))} placeholder="Search drop place" tone="destination" invalid={Boolean(errors.drop)} />
          </Field>
          <Field label="Load" required error={errors.load}>
            <span className="relative block">
              <Package className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-500" />
              <Input
                value={load}
                maxLength={200}
                placeholder="Cement bags, about 2 ton"
                invalid={Boolean(errors.load)}
                className="pl-11"
                onChange={(e) => (setLoad(e.target.value), clear("load"))}
              />
            </span>
          </Field>
          <Field as="div" label="Vehicle type" required error={errors.type}>
            <VehicleTypePicker value={type} onChange={(t) => (setType(t), clear("type"))} />
          </Field>
          <Button type="submit" block size="lg" icon={<Search className="h-5 w-5" />}>
            Find vehicle
          </Button>
        </form>
      </Card>

      {!profile?.role && <RoleCards />}
    </>
  );
}
