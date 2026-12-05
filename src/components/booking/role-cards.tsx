"use client";

import { ArrowRight, Building2, IdCard } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { TruckArt } from "@/components/brand/illustrations";
import { Spinner } from "@/components/ui/misc";
import { api, errorMessage } from "@/lib/api";

const ROLES = [
  { role: "driver" as const, title: "I'm a driver", text: "Drive for a company and share trips live.", icon: IdCard, truck: "LCV" as const },
  { role: "owner" as const, title: "I'm an owner", text: "Add vehicles, create trips and get bookings.", icon: Building2, truck: "HCV" as const },
];

/**
 * Small cards under the vehicle search, for people who sign up to work with Ruveco instead of
 * booking. Choosing one fixes the account's role; the app then moves on to that sign-up step.
 */
export function RoleCards() {
  const [busy, setBusy] = useState<"driver" | "owner" | null>(null);

  const choose = async (role: "driver" | "owner") => {
    setBusy(role);
    try {
      // The profile listener picks up the new role and moves to the next step.
      await api("/api/me/role", { body: { role } });
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <section className="mt-8">
      <h2 className="text-sm font-bold text-ink">Work with Ruveco</h2>
      <p className="mt-0.5 text-xs text-muted">Drivers and vehicle owners, start here.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {ROLES.map((item) => (
          <button
            key={item.role}
            type="button"
            disabled={busy !== null}
            onClick={() => choose(item.role)}
            className="group flex cursor-pointer flex-col rounded-2xl border border-line bg-white p-3 text-left shadow-card transition-colors hover:border-brand-400 disabled:cursor-wait disabled:opacity-70"
          >
            <span className="flex h-14 items-end justify-center rounded-xl bg-brand-50 px-2 pt-1.5">
              <TruckArt type={item.truck} className="w-full max-w-[110px]" />
            </span>
            <span className="mt-2.5 flex items-center gap-1.5 text-sm font-bold text-ink">
              <item.icon className="h-4 w-4 shrink-0 text-brand-600" /> {item.title}
            </span>
            <span className="mt-0.5 text-xs text-muted">{item.text}</span>
            <span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-brand-700">
              {busy === item.role ? (
                <Spinner className="h-3.5 w-3.5" />
              ) : (
                <>
                  Continue <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
