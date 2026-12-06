"use client";

import { IndianRupee } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PlaceInput } from "@/components/place-input";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { cx } from "@/lib/format";
import type { Place, Vehicle } from "@/lib/types";
import { PlanStatus } from "./plan-status";

export interface ListingDraft {
  enabled: boolean;
  base: Place | null;
  ratePerKm: string;
  minFare: string;
}

export type ListingErrors = Partial<Record<"base" | "ratePerKm" | "minFare", string>>;

export function draftFrom(vehicle?: Vehicle | null): ListingDraft {
  const l = vehicle?.listing;
  return { enabled: l?.enabled ?? false, base: l?.base ?? null, ratePerKm: l ? String(l.ratePerKm) : "", minFare: l?.minFare ? String(l.minFare) : "" };
}

/** Checks a listing that is switched on. Returns the errors and, when there are none, the body for the API. */
export function checkListing(d: ListingDraft) {
  const errors: ListingErrors = {};
  const rate = Number(d.ratePerKm);
  const minFare = d.minFare.trim() ? Number(d.minFare) : 0;
  if (d.enabled) {
    if (!d.base) errors.base = "Pick the vehicle's location from the suggestions";
    if (!d.ratePerKm.trim() || !Number.isFinite(rate) || rate <= 0) errors.ratePerKm = "Enter the price per km";
    else if (rate > 1000) errors.ratePerKm = "Price per km looks too high";
    if (!Number.isFinite(minFare) || minFare < 0) errors.minFare = "Enter a valid amount";
  }
  const ok = Object.keys(errors).length === 0;
  return { errors, body: ok && d.base ? { enabled: d.enabled, base: d.base, ratePerKm: rate, minFare } : null };
}

/** On/off switch (also used for "I drive this vehicle"). */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-wait disabled:opacity-60", checked ? "bg-brand-600" : "bg-line")}
    >
      <span className={cx("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
    </button>
  );
}

/** "List for customers" switch, and when on: the vehicle's location, price per km and minimum fare. */
export function ListingFields({ value, onChange, errors, onClearError }: { value: ListingDraft; onChange: (d: ListingDraft) => void; errors: ListingErrors; onClearError: (key: keyof ListingErrors) => void }) {
  const set = (patch: Partial<ListingDraft>) => onChange({ ...value, ...patch });
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">List for customers</p>
          <p className="mt-0.5 text-xs text-muted">Customers near this vehicle can see its price and send you booking requests.</p>
        </div>
        <Switch checked={value.enabled} onChange={(enabled) => set({ enabled })} label="List for customers" />
      </div>
      {value.enabled && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <Field as="div" label="Vehicle location" required error={errors.base} hint="Where it usually waits">
            <PlaceInput value={value.base} onChange={(base) => (set({ base }), onClearError("base"))} placeholder="Search area or city" invalid={Boolean(errors.base)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Price per km" required error={errors.ratePerKm}>
              <span className="relative block">
                <IndianRupee className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-500" />
                <Input
                  value={value.ratePerKm}
                  inputMode="decimal"
                  placeholder="45"
                  className="pl-10"
                  invalid={Boolean(errors.ratePerKm)}
                  onChange={(e) => (set({ ratePerKm: e.target.value.replace(/[^\d.]/g, "").slice(0, 7) }), onClearError("ratePerKm"))}
                />
              </span>
            </Field>
            <Field label="Minimum fare" error={errors.minFare}>
              <span className="relative block">
                <IndianRupee className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-500" />
                <Input
                  value={value.minFare}
                  inputMode="numeric"
                  placeholder="1500"
                  className="pl-10"
                  invalid={Boolean(errors.minFare)}
                  onChange={(e) => (set({ minFare: e.target.value.replace(/\D/g, "").slice(0, 7) }), onClearError("minFare"))}
                />
              </span>
            </Field>
          </div>
          <p className="text-xs text-muted">Customers see: road km from pickup to drop × your price per km, never below your minimum fare.</p>
        </div>
      )}
    </div>
  );
}

/** Edit a registered vehicle's listing. */
export function ListingSheet({ vehicle, open, onClose }: { vehicle: Vehicle; open: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState(() => draftFrom(vehicle));
  const [errors, setErrors] = useState<ListingErrors>({});
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    // Switching off an existing listing keeps its location and price for next time.
    const { errors: found, body } = checkListing(draft.enabled ? draft : { ...draftFrom(vehicle), enabled: false });
    setErrors(found);
    if (!body) {
      if (!draft.enabled && !vehicle.listing) onClose();
      return;
    }
    setBusy(true);
    try {
      await api(`/api/vehicles/${vehicle.id}/listing`, { body });
      toast.success(body.enabled ? `${vehicle.number} is listed for customers` : `${vehicle.number} is hidden from customers`);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Customer listing" description={vehicle.number}>
      <form onSubmit={save} noValidate className="space-y-4">
        <PlanStatus />
        <ListingFields value={draft} onChange={setDraft} errors={errors} onClearError={(k) => setErrors((x) => ({ ...x, [k]: undefined }))} />
        <Button type="submit" block loading={busy}>
          Save
        </Button>
      </form>
    </Sheet>
  );
}
