import type { NextRequest } from "next/server";
import { z } from "zod";
import { clearDriverMode, driverModeVehicles, startDriverMode } from "@/lib/server/driver-mode";
import { ApiError, handle, loadProfile, requireSession } from "@/lib/server/http";

/** Drivers, and owners who drive their own vehicles. */
async function requireDriving(req: NextRequest) {
  const session = await requireSession(req);
  const profile = await loadProfile(session.uid);
  if (!profile || (profile.role !== "driver" && profile.role !== "owner")) throw new ApiError(403, "Only drivers can do this.");
  return { session, profile };
}

/** Whether Driver Mode is on, and the vehicles it can be turned on with. */
export const GET = handle(async (req: NextRequest) => {
  const { session, profile } = await requireDriving(req);
  const vehicles = await driverModeVehicles(session.uid, profile);
  return {
    driverMode: profile.driverMode ?? null,
    vehicles: vehicles.map((v) => ({ id: v.id, number: v.number, type: v.type, company: v.company })),
  };
});

const schema = z.object({ vehicleId: z.string().min(1).nullable() });

/** Turns Driver Mode on with one of those vehicles, or off when vehicleId is null. */
export const POST = handle(async (req: NextRequest) => {
  const { session, profile } = await requireDriving(req);
  const { vehicleId } = schema.parse(await req.json());
  if (!vehicleId) {
    await clearDriverMode(session.uid);
    return { driverMode: null };
  }

  const vehicle = (await driverModeVehicles(session.uid, profile)).find((v) => v.id === vehicleId);
  if (!vehicle) throw new ApiError(400, "Choose a vehicle of your company that is listed for customers.");
  const name = profile.displayName || profile.companyName || "Driver";
  return { driverMode: await startDriverMode(session.uid, name, vehicle) };
});
