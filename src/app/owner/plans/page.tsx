"use client";

import { BadgePercent, ChevronRight, CircleCheck, Clock, Download, ReceiptText, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app-shell";
import { PlanStatus } from "@/components/booking/plan-status";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Card, ErrorState, SectionTitle, SkeletonList } from "@/components/ui/misc";
import { api, apiDownload, errorMessage } from "@/lib/api";
import { LISTING_PLANS } from "@/lib/constants";
import { cx, fmtDate, fmtRupees } from "@/lib/format";
import type { PlanId, PlanReceipt } from "@/lib/types";

type Plan = (typeof LISTING_PLANS)[number];

/**
 * What a longer plan saves against buying the next shorter one again and again for about as long
 * ("Save ₹989 vs 12 monthly plans"), or null for the shortest plan.
 */
function savingOf(plan: Plan, plans: Plan[]) {
  const shorter = plans[plans.findIndex((p) => p.id === plan.id) - 1];
  if (!shorter) return null;
  const times = Math.round(plan.days / shorter.days);
  const saved = shorter.price * times - plan.price;
  return saved > 0 ? { saved, versus: `vs ${times} ${shorter.label.toLowerCase()} plans` } : null;
}

interface PlansData {
  configured: boolean;
  plans: Plan[];
  payments: PlanReceipt[];
}

interface OrderResponse {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
  plan: { id: PlanId; label: string; days: number };
  prefill: { name: string; email: string; contact: string };
}

interface CheckoutSuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckout {
  open: () => void;
  on: (event: "payment.failed", handler: (response: { error?: { description?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckout;
  }
}

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** Razorpay's Checkout script, added to the page once, the first time someone buys. */
function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SRC}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Could not load the payment window. Check your internet and try again.")));
    if (!existing) {
      script.src = CHECKOUT_SRC;
      script.async = true;
      document.body.appendChild(script);
    }
  });
}

/**
 * Owner listing plans, bought here with Razorpay (UPI, cards, netbanking). Only on the website:
 * the Android app shows the plan status but never sells plans (Google Play billing rules).
 */
export default function PlansPage() {
  const [data, setData] = useState<PlansData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [buying, setBuying] = useState<PlanId | null>(null);
  const [receipt, setReceipt] = useState<PlanReceipt | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<PlansData>("/api/plans"));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<PlansData>("/api/plans")
      .then((res) => live && setData(res))
      .catch((err) => live && setError(errorMessage(err)));
    return () => {
      live = false;
    };
  }, []);

  const buy = async (planId: PlanId) => {
    setBuying(planId);
    try {
      const order = await api<OrderResponse>("/api/plans/order", { body: { planId } });
      await loadCheckout();
      const checkout = new window.Razorpay!({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "Ruveco",
        description: `${order.plan.label} listing plan (${order.plan.days} days)`,
        prefill: order.prefill,
        theme: { color: "#4F0BB8" },
        handler: async (response: CheckoutSuccess) => {
          try {
            const result = await api<{ planId: PlanId; activeUntil: number }>("/api/plans/verify", {
              body: { orderId: response.razorpay_order_id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature },
            });
            toast.success(`${order.plan.label} plan active until ${fmtDate(result.activeUntil)}`, { icon: <CircleCheck className="h-4 w-4 text-emerald-600" /> });
            void load();
          } catch (err) {
            toast.error(errorMessage(err));
          } finally {
            setBuying(null);
          }
        },
        modal: { ondismiss: () => setBuying(null) },
      });
      checkout.on("payment.failed", (response) => {
        toast.error(response.error?.description || "Payment failed. No money was taken. Please try again.");
      });
      checkout.open();
    } catch (err) {
      toast.error(errorMessage(err));
      setBuying(null);
    }
  };

  return (
    <>
      <PageHeader title="Listing plans" subtitle="Keep your vehicles shown to customers" back="/owner/bookings" />
      <PlanStatus className="mb-5" plansLink={false} />

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <SkeletonList rows={3} />
      ) : (
        <>
          {!data.configured && (
            <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-sm text-amber-900">
              Online payments are being set up. You can buy a plan here very soon.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            {data.plans.map((plan) => {
              const saving = savingOf(plan, data.plans);
              return (
                <Card key={plan.id} className={cx("flex flex-col", plan.id === "monthly" && "border-brand-300 ring-2 ring-brand-100")}>
                  <p className="flex items-center justify-between gap-2 text-sm font-bold text-ink">
                    {plan.label}
                    {plan.id === "monthly" && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700">Popular</span>}
                  </p>
                  <p className="mt-2 text-3xl font-extrabold tabular-nums text-ink">{fmtRupees(plan.price)}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                    <Clock className="h-3.5 w-3.5" /> {plan.days} days · {fmtRupees(Math.round(plan.price / plan.days))}/day
                  </p>
                  {saving && (
                    // Pulled left so its icon sits under the clock icon, which leaves room for one line.
                    <p className="-ml-1.5 mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700">
                        <BadgePercent className="h-3.5 w-3.5" /> Save {fmtRupees(saving.saved)}
                      </span>
                      <span className="whitespace-nowrap text-[11px] text-muted">{saving.versus}</span>
                    </p>
                  )}
                  {/* At the bottom, so the buttons line up whether or not a card has a saving. */}
                  <div className="mt-auto pt-4">
                    <Button
                      block
                      variant={plan.id === "monthly" ? "primary" : "secondary"}
                      disabled={!data.configured || (buying !== null && buying !== plan.id)}
                      loading={buying === plan.id}
                      onClick={() => buy(plan.id)}
                    >
                      Buy {plan.label.toLowerCase()}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          <p className="mt-4 flex items-start gap-2 text-xs text-muted">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            Payments are processed securely by Razorpay (UPI, cards, netbanking). Ruveco never sees your card or UPI details. A new plan starts
            when your current one ends, so buying early never loses days.
          </p>

          {data.payments.length > 0 && (
            <section className="mt-7">
              <SectionTitle>Payment history</SectionTitle>
              <Card className="p-0">
                <ul className="divide-y divide-line">
                  {data.payments.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setReceipt(p)}
                        className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:bg-brand-50/60"
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                          <ReceiptText className="h-4.5 w-4.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-ink">{planName(p)} plan</p>
                          <p className="truncate text-xs text-muted">
                            Paid {p.paidAt ? fmtDate(p.paidAt) : ""}
                            {p.receiptNo ? ` · ${p.receiptNo}` : ""}
                          </p>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-ink">{fmtRupees(p.amount / 100)}</span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
                      </button>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
        </>
      )}

      <ReceiptSheet receipt={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}

const planName = (p: PlanReceipt) => LISTING_PLANS.find((x) => x.id === p.planId)?.label ?? p.planId;

/** One paid plan: what was bought, for which dates, and its PDF receipt. */
function ReceiptSheet({ receipt, onClose }: { receipt: PlanReceipt | null; onClose: () => void }) {
  const [downloading, setDownloading] = useState(false);

  const download = async (r: PlanReceipt) => {
    setDownloading(true);
    try {
      await apiDownload(`/api/plans/payments/${r.id}/receipt`, `Ruveco-receipt-${r.receiptNo ?? r.id}.pdf`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const rows: [string, string][] = receipt
    ? [
        ["Plan", `${planName(receipt)} listing plan`],
        ["Valid", receipt.startsAt && receipt.activeUntil ? `${fmtDate(receipt.startsAt)} to ${fmtDate(receipt.activeUntil)}` : "-"],
        ["Paid on", receipt.paidAt ? fmtDate(receipt.paidAt) : "-"],
        ...(receipt.method ? [["Paid by", receipt.method] as [string, string]] : []),
        ...(receipt.receiptNo ? [["Receipt no.", receipt.receiptNo] as [string, string]] : []),
        ["Payment ID", receipt.paymentId ?? "-"],
      ]
    : [];

  return (
    <Sheet open={receipt !== null} onClose={onClose} title="Payment receipt">
      {receipt && (
        <>
          <div className="rounded-2xl bg-emerald-50/70 p-4 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Paid</p>
            <p className="mt-1 text-3xl font-extrabold tabular-nums text-ink">{fmtRupees(receipt.amount / 100)}</p>
          </div>
          <dl className="mt-4 divide-y divide-line text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted">{label}</dt>
                <dd className="min-w-0 break-all text-right font-semibold text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <Button block className="mt-4" icon={<Download className="h-4 w-4" />} loading={downloading} onClick={() => download(receipt)}>
            Download PDF
          </Button>
        </>
      )}
    </Sheet>
  );
}
