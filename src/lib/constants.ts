import type { BookingStatus, DocType, PlanId, TripStatus, VehicleDocType, VehicleType } from "./types";

export const VEHICLE_TYPES: { value: VehicleType; label: string; range: string }[] = [
  { value: "LCV", label: "LCV", range: "up to 7.5 ton" },
  { value: "MCV", label: "MCV", range: "7.5 to 16 ton" },
  { value: "HCV", label: "HCV", range: "16 to 40 ton" },
];

export const DOC_TYPES: { value: DocType; label: string }[] = [
  { value: "eway", label: "E-way bill" },
  { value: "gst", label: "GST bill" },
  { value: "other", label: "Other" },
];

export const VEHICLE_DOC_TYPES: { value: VehicleDocType; label: string }[] = [
  { value: "rc", label: "RC" },
  { value: "insurance", label: "Insurance" },
  { value: "puc", label: "PUC" },
  { value: "permit", label: "Permit" },
  { value: "fitness", label: "Fitness certificate" },
  { value: "other", label: "Other" },
];

/** Units of goods items saved before weights existed. */
export const GOODS_UNITS = ["kg", "ton", "pieces", "boxes"] as const;
/** Units of a goods item's weight or amount (the first is preselected). */
export const WEIGHT_UNITS = ["kg", "ton", "quintal", "gram", "litre", "pieces", "boxes", "bags"] as const;

export const STATUS_META: Record<TripStatus, { label: string; className: string; dot: string }> = {
  scheduled: { label: "Scheduled", className: "bg-slate-100 text-slate-700", dot: "bg-slate-400" },
  in_progress: { label: "In progress", className: "bg-brand-100 text-brand-700", dot: "bg-brand-500" },
  completed: { label: "Completed", className: "bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  cancelled: { label: "Cancelled", className: "bg-rose-100 text-rose-700", dot: "bg-rose-500" },
};

export const BOOKING_STATUS_META: Record<BookingStatus, { label: string; className: string }> = {
  requested: { label: "Waiting for owner", className: "bg-amber-100 text-amber-800" },
  accepted: { label: "Accepted", className: "bg-emerald-100 text-emerald-700" },
  rejected: { label: "Not accepted", className: "bg-rose-100 text-rose-700" },
  cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-700" },
  expired: { label: "Expired", className: "bg-slate-100 text-slate-700" },
};

/** Customers see listed vehicles whose base is within this distance of their pickup. */
export const SEARCH_RADIUS_KM = 50;
/**
 * Driver Mode: a vehicle's live position (sent about once a minute) is used in search only if it is
 * newer than this; otherwise the vehicle shows at its usual base, as without Driver Mode.
 */
export const DRIVER_MODE_FRESH_MS = 10 * 60_000;
/** Customer bookings an owner can accept before a listing plan is needed. */
export const FREE_BOOKINGS = 2;
/** Requests a customer can have waiting for an owner's answer at once. */
export const MAX_OPEN_BOOKINGS = 5;

/**
 * Owner listing plans, bought on the website with Razorpay. `price` is in ₹, charged as shown
 * (the server works out the amount from here, never from the browser).
 * PLACEHOLDER PRICES: confirm with the client before going live.
 */
export const LISTING_PLANS: { id: PlanId; label: string; days: number; price: number }[] = [
  { id: "weekly", label: "Weekly", days: 7, price: 199 },
  { id: "monthly", label: "Monthly", days: 30, price: 599 },
  { id: "yearly", label: "Yearly", days: 365, price: 4999 },
];

/**
 * Who issues the plan receipts (PDF). Fill `operator`, `address` and `gstin` with the registered
 * business's details from the Razorpay KYC; empty values are left off the receipt. With a GSTIN
 * the receipt also needs GST worked out, so it stays a payment receipt, not a tax invoice, until then.
 */
export const RECEIPT_ISSUER = {
  brand: "Ruveco",
  operator: "",
  address: "",
  gstin: "",
  email: "vedant.pawar@ruveco.com",
  website: "www.ruveco.com",
};

export const MAX_FILE_BYTES =10 * 1024 * 1024;
export const ALLOWED_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"];

export const GPS_INTERVAL_MS = 15_000;
export const TRACK_REFRESH_MS = 15_000;
export const ETA_REFRESH_MS = 5 * 60_000;
export const STALE_AFTER_MS = 5 * 60_000;
export const LINK_EXPIRY_MS = 48 * 60 * 60_000;

export const PHONE_RE = /^[6-9]\d{9}$/;
/** Standard plates (MH12AB1234) and BH series (22BH1234AA). */
export const PLATE_RE = /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

export function normalizePlate(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
