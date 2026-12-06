import type { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { clearDriverMode } from "@/lib/server/driver-mode";
import { ApiError, handle, requireRole } from "@/lib/server/http";
import { listingSchema, toListing } from "@/lib/server/market";
import type { VehicleListing } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

/** Shows the vehicle to customers (or hides it), with its base location and pricing. */
export const POST = handle(async (req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { session } = await requireRole(req, "owner");
  const input = listingSchema.parse(await req.json());

  const ref = adminDb().doc(`vehicles/${id}`);
  const { listing, driverId } = await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    // Same answer as "not found" so vehicle IDs cannot be probed.
    if (!snap.exists || snap.get("ownerId") !== session.uid) throw new ApiError(404, "Vehicle not found.");
    const next = toListing(input, snap.get("listing") as VehicleListing | undefined);
    tx.update(ref, { listing: next });
    return { listing: next, driverId: snap.get("driverMode.uid") as string | undefined };
  });
  // Hidden from customers: Driver Mode with this vehicle has no use, so the driver's phone stops sharing.
  if (!listing.enabled && driverId) await clearDriverMode(driverId);
  return { listing };
});
