"use client";

import { TruckArt } from "@/components/brand/illustrations";
import { VEHICLE_TYPES } from "@/lib/constants";
import { cx } from "@/lib/format";
import type { VehicleType } from "@/lib/types";

/** LCV, MCV or HCV as three picture cards, each with its load range. */
export function VehicleTypePicker({ value, onChange }: { value: VehicleType | null; onChange: (type: VehicleType) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Vehicle type">
      {VEHICLE_TYPES.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={cx(
              "flex cursor-pointer flex-col items-center rounded-2xl border-2 px-1.5 pb-2.5 pt-2 text-center transition-colors",
              selected ? "border-brand-600 bg-brand-50" : "border-line bg-white hover:border-brand-300",
            )}
          >
            <TruckArt type={option.value} className="h-12 w-full" />
            <span className="mt-1 text-sm font-bold text-ink">{option.label}</span>
            <span className="text-[11px] leading-tight text-muted">{option.range}</span>
          </button>
        );
      })}
    </div>
  );
}
