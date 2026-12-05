"use client";

import { ArrowRight, BadgeCheck, Gift, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/components/auth-provider";
import { FREE_BOOKINGS, LISTING_PLANS } from "@/lib/constants";
import { cx, fmtDate } from "@/lib/format";
import { useNow } from "@/lib/hooks";

/**
 * The owner's listing plan: active plan, free bookings left, or hidden from customers, with a link
 * to the plans page (website only; the Android app never sells plans).
 */
export function PlanStatus({ className, plansLink = true }: { className?: string; plansLink?: boolean }) {
  const { profile } = useAuth();
  const now = useNow(60_000);
  const plan = profile?.listingPlan && profile.listingPlan.activeUntil > now ? profile.listingPlan : null;
  const freeLeft = Math.max(0, FREE_BOOKINGS - (profile?.freeBookingsUsed ?? 0));

  const [tone, Icon, title, text] = plan
    ? (["ok", BadgeCheck, `${LISTING_PLANS.find((p) => p.id === plan.id)?.label ?? "Listing"} plan`, `Active until ${fmtDate(plan.activeUntil)}. Your listed vehicles are shown to customers.`] as const)
    : freeLeft > 0
      ? (["free", Gift, `${freeLeft} of ${FREE_BOOKINGS} free bookings left`, "Your listed vehicles are shown to customers. After the free bookings, a plan keeps them listed."] as const)
      : (["off", TriangleAlert, "Free bookings used", "Your vehicles are hidden from customers until you take a listing plan."] as const);

  return (
    <div
      className={cx(
        "flex items-start gap-3 rounded-3xl border p-4",
        tone === "ok" && "border-emerald-200 bg-emerald-50/70",
        tone === "free" && "border-brand-200 bg-brand-50/70",
        tone === "off" && "border-amber-200 bg-amber-50/70",
        className,
      )}
    >
      <span
        className={cx(
          "grid h-10 w-10 shrink-0 place-items-center rounded-2xl",
          tone === "ok" && "bg-emerald-100 text-emerald-700",
          tone === "free" && "bg-brand-100 text-brand-700",
          tone === "off" && "bg-amber-100 text-amber-700",
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-bold text-ink">{title}</p>
        <p className="mt-0.5 text-xs text-muted">{text}</p>
        {plansLink && (
          <Link href="/owner/plans" className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline">
            {plan ? "Extend plan" : "See plans"} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}
