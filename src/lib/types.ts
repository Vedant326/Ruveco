export type Role = "owner" | "driver" | "customer";
export type TripStatus = "scheduled" | "in_progress" | "completed" | "cancelled";
export type VehicleType = "LCV" | "MCV" | "HCV";
export type DocType = "eway" | "gst" | "other";
export type VehicleDocType = "rc" | "insurance" | "puc" | "permit" | "fitness" | "other";

export interface Place {
  address: string;
  lat: number;
  lng: number;
}

/**
 * A place search suggestion: an OpenStreetMap place comes with its position; a Google one comes
 * with its place ID, and its position is fetched from /api/places/details once it is chosen.
 */
export type PlaceSuggestion = Place | { address: string; placeId: string };

export interface UserProfile {
  uid: string;
  phone: string | null;
  email: string | null;
  displayName: string | null;
  role: Role | null;
  /** Owner: the company they registered. Driver: the company they work for. */
  companyName: string | null;
  /** Key of the `companies` document. Missing on accounts from before company names were unique. */
  companyId?: string | null;
  /** Owners and customers, optional. */
  address?: string | null;
  /** Optional profile photo (everyone), private: see lib/server/profile-photo.ts. Set by the server only. */
  photoPath?: string | null;
  profileComplete: boolean;
  /** Owners: the paid plan that shows their vehicles to customers. Set by the server only. */
  listingPlan?: ListingPlan | null;
  /** Owners: customer bookings accepted while on the free start (see FREE_BOOKINGS). */
  freeBookingsUsed?: number;
  /**
   * Driver Mode is on (drivers, and owners who drive): the app shares this person's position about
   * once a minute, so customers find [vehicleId] where it really is. Set by the server only.
   */
  driverMode?: { vehicleId: string; vehicleNumber: string; since: number } | null;
  /** Blocked by a Ruveco admin: cannot sign in, and their vehicles are not shown to customers. Set by the server only. */
  blocked?: boolean;
  createdAt: number;
}

export type PlanId = "weekly" | "monthly" | "yearly";

export interface ListingPlan {
  id: PlanId;
  activeUntil: number;
}

/**
 * One plan purchase, keyed by its Razorpay order ID. Written by the server only; kept after an
 * account is deleted, as payment records must be kept by law.
 */
export interface PlanPayment {
  id: string;
  ownerId: string;
  planId: PlanId;
  /** Paise, as charged by Razorpay. */
  amount: number;
  currency: "INR";
  status: "created" | "paid" | "failed";
  paymentId: string | null;
  createdAt: number;
  paidAt: number | null;
  /** When the plan bought with this payment ends. */
  activeUntil: number | null;
  /** When it starts: the payment time, or the end of the plan that was running then. Set when paid. */
  startsAt?: number;
  /** Receipt number (RVP-00001), numbered in payment order. Set when paid. */
  receiptNo?: string;
  /** How it was paid, for the receipt ("Card ending 1111", "UPI", ...). Looked up from Razorpay the first time a receipt is made. */
  method?: string | null;
}

/** A paid plan as shown in the payment history (website and app). */
export type PlanReceipt = Pick<PlanPayment, "id" | "planId" | "amount" | "currency" | "paymentId" | "paidAt" | "activeUntil" | "startsAt" | "receiptNo" | "method">;

export interface Vehicle {
  id: string;
  ownerId: string;
  number: string;
  type: VehicleType;
  company: string;
  /** Missing on vehicles added before vehicle documents existed. */
  documents?: VehicleDocument[];
  /** Shown to customers looking for a vehicle. Missing until the owner lists it. */
  listing?: VehicleListing;
  /** The owner drives this vehicle: trips with it are assigned to the owner by default, who starts them. */
  ownerDrives?: boolean;
  /** Who has Driver Mode on with this vehicle (a driver, or the owner). Set by the server only. */
  driverMode?: { uid: string; name: string; since: number } | null;
  /** A Ruveco admin checked its documents: customers see "Verified". Set by the server only. */
  verified?: boolean;
  /** Hidden from customers by a Ruveco admin, even when listed. Set by the server only. */
  hidden?: boolean;
  createdAt: number;
}

export interface VehicleListing {
  enabled: boolean;
  /** Random ID that customers book by, so the vehicle number stays hidden from them. */
  id: string;
  /** Where the vehicle usually waits; customers near it are shown the vehicle. */
  base: Place;
  /** ₹ per km, from pickup to drop. */
  ratePerKm: number;
  /** ₹, the lowest price for any trip. */
  minFare: number;
  updatedAt: number;
}

export interface VehicleDocument {
  id: string;
  type: VehicleDocType;
  name: string;
  fileName: string;
  path: string;
  uploadedAt: number;
}

export interface DriverSummary {
  uid: string;
  name: string;
  phone: string;
}

/**
 * A goods item: name, weight in kg or ton, and an optional quantity.
 * Items saved before weights existed have only `quantity` with its `unit` (kg, ton, pieces or boxes).
 */
export interface GoodsItem {
  id: string;
  item: string;
  weight?: number | null;
  /** One of WEIGHT_UNITS: kg, ton, quintal, gram, litre, pieces, boxes or bags. */
  weightUnit?: string | null;
  quantity?: number | null;
  unit?: string | null;
}

export interface TripDocument {
  id: string;
  type: DocType;
  name: string;
  fileName: string;
  path: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: number;
}

export interface Trip {
  id: string;
  tripCode: string;
  ownerId: string;
  companyName: string;
  vehicleId: string;
  vehicleNumber: string;
  vehicleType: VehicleType;
  vehicleCompany: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  date: string; // YYYY-MM-DD
  source: Place;
  destination: Place;
  pickupAt: number;
  deliveryAt: number;
  receiverName: string;
  receiverPhone: string;
  goodsDescription: string;
  goods: GoodsItem[];
  documents: TripDocument[];
  status: TripStatus;
  cancelReason: string | null;
  distanceKm: number;
  durationMin: number;
  /** Each time the driver filled fuel. Missing on trips from before entries existed. */
  fuelEntries?: FuelEntry[];
  /** Total litres of all fuel entries (kept by the server). */
  totalFuel: number | null;
  /** Total ₹ of all fuel entries (kept by the server). */
  fuelCost?: number | null;
  /** Entered by the owner. */
  paymentReceived: number | null;
  startedAt: number | null;
  completedAt: number | null;
  cancelledAt: number | null;
  trackingToken: string | null;
  /** Private tracking link: only these phone numbers can open it, after an OTP. Owner only. */
  privateToken?: string | null;
  privateViewers?: string[];
  /** Given after the trip is completed, once by each side. Each side sees the other's. */
  feedback?: { owner?: TripFeedback; driver?: TripFeedback };
  /** Trips made from a customer's booking: the customer, who is told when it starts and ends. */
  customerId?: string | null;
  bookingId?: string | null;
  /** Set when Ruveco support closed a trip stuck in progress (admin panel). */
  closedBy?: "ruveco";
  createdAt: number;
}

export type BookingStatus = "requested" | "accepted" | "rejected" | "cancelled" | "expired";

/** A customer's request for a listed vehicle. Read through the API only, never from the client. */
export interface Booking {
  id: string;
  status: BookingStatus;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  customerAddress: string | null;
  ownerId: string;
  vehicleId: string;
  vehicleNumber: string;
  vehicleType: VehicleType;
  listingId: string;
  pickup: Place;
  drop: Place;
  pickupAt: number;
  /** What the customer is sending, in their words. */
  load: string;
  distanceKm: number;
  durationMin: number;
  ratePerKm: number;
  minFare: number;
  /** ₹, the price shown when booking: distance × rate, at least the minimum fare. */
  price: number;
  /** Shown to the customer once the owner accepts. */
  contact: BookingContact | null;
  rejectReason: string | null;
  /** Set when Ruveco support cancelled a waiting request (admin panel). */
  cancelledBy?: "ruveco";
  tripId: string | null;
  tripCode: string | null;
  createdAt: number;
  respondedAt: number | null;
}

export interface BookingContact {
  companyName: string;
  ownerName: string;
  ownerPhone: string;
  vehicleNumber: string;
  vehicleCompany: string;
}

/** What a customer sees of their booking: no owner or vehicle details until it is accepted. */
export type CustomerBooking = Omit<Booking, "ownerId" | "vehicleId" | "vehicleNumber" | "listingId"> & {
  trip: { status: TripStatus; driverName: string; driverPhone: string } | null;
};

/** A listed vehicle in a customer's search: the price only, nothing that identifies it. */
export interface VehicleOffer {
  listingId: string;
  vehicleType: VehicleType;
  /** Straight-line km from the vehicle to the pickup: from where it is now when [live] (whole km), else from its base. */
  awayKm: number;
  /** Driver Mode is on and [awayKm] is from the vehicle's current position. */
  live?: boolean;
  /** A Ruveco admin checked the vehicle's documents. */
  verified?: boolean;
  /** Rough minutes for the vehicle to reach the pickup. */
  arrivesInMin: number;
  ratePerKm: number;
  minFare: number;
  price: number;
}

export interface FuelEntry {
  id: string;
  litres: number;
  /** ₹ */
  cost: number;
  /** Photo or PDF of the fuel bill. Null only for the single total of an older trip. */
  billPath: string | null;
  billFileName: string | null;
  /** Where the driver was when adding it, if the phone could tell. */
  location: { lat: number; lng: number; accuracy: number | null } | null;
  at: number;
}

export interface TripFeedback {
  /** 1 to 5 stars. */
  rating: number;
  comment: string;
  byName: string;
  at: number;
}

export interface AppNotification {
  id: string;
  userId: string;
  tripId: string;
  tripCode: string;
  /** Booking notifications open the booking instead of a trip. */
  bookingId?: string;
  message: string;
  readAt: number | null;
  createdAt: number;
}

/** One GPS point. `t` is the device time in ms. */
export interface LivePoint {
  lat: number;
  lng: number;
  acc: number | null;
  spd: number | null;
  t: number;
}

export type LngLat = [number, number];

export interface TrackResponse {
  valid: true;
  status: TripStatus;
  source: Place;
  destination: Place;
  latest: { lat: number; lng: number; t: number } | null;
  eta: { seconds: number; distanceKm: number; arrivalAt: number; at: number } | null;
  startedAt: number | null;
  completedAt: number | null;
  serverTime: number;
  route?: LngLat[];
  path?: LngLat[];
  /** Sent with the first (full) request only. */
  details?: TrackDetails;
}

/** What the receiver sees about the delivery: who is driving it and what it carries. */
export interface TrackDetails {
  companyName: string;
  driverName: string;
  driverPhone: string;
  vehicleNumber: string;
  vehicleType: VehicleType;
  goodsDescription: string;
  goods: Omit<GoodsItem, "id">[];
}
