import { z } from "zod";
import { PHONE_RE } from "@/lib/constants";
import { todayIST } from "@/lib/format";
import { createTrip } from "@/lib/server/create-trip";
import { goodsList } from "@/lib/server/goods";
import { ApiError, handle, requireRole } from "@/lib/server/http";

const place = z.object({
  address: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const schema = z
  .object({
    vehicleId: z.string().min(1, "Choose a vehicle"),
    driverId: z.string().min(1, "Choose a driver"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    source: place,
    destination: place,
    pickupAt: z.number().int().positive(),
    deliveryAt: z.number().int().positive(),
    receiverName: z.string().trim().min(1, "Enter the receiver name").max(80),
    receiverPhone: z.string().regex(PHONE_RE, "Enter a valid 10-digit receiver phone"),
    goodsDescription: z.string().trim().max(200).default(""),
    goods: goodsList.default([]),
  })
  .refine((v) => v.deliveryAt > v.pickupAt, "Delivery time must be after pickup time")
  .refine(
    (v) => v.source.lat !== v.destination.lat || v.source.lng !== v.destination.lng,
    "Destination must be different from source",
  );

export const POST = handle(async (req) => {
  const { session, profile } = await requireRole(req, "owner");
  const body = schema.parse(await req.json());
  if (body.date < todayIST()) throw new ApiError(400, "Trip date cannot be in the past");

  const { id, tripCode } = await createTrip({ uid: session.uid, companyName: profile.companyName }, body);
  return { id, tripCode };
});
