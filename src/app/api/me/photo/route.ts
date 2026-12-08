import { z } from "zod";
import { handle, requireSession } from "@/lib/server/http";
import { readProfilePhoto, removeProfilePhoto, saveProfilePhoto } from "@/lib/server/profile-photo";

// About 2 MB once decoded; the app sends a resized photo, far smaller.
const photoSchema = z.object({ image: z.string().min(100, "Choose a JPG or PNG photo.").max(3_000_000, "This photo is too large. Choose a smaller one.") });

/** The signed-in person's own profile photo. */
export const GET = handle(async (req) => {
  const session = await requireSession(req);
  const { bytes, contentType } = await readProfilePhoto(session.uid);
  return new Response(Buffer.from(bytes), { headers: { "Content-Type": contentType, "Cache-Control": "private, no-store" } });
});

/** A new profile photo, as base64 JPEG, PNG or WebP. */
export const POST = handle(async (req) => {
  const session = await requireSession(req);
  const { image } = photoSchema.parse(await req.json());
  return saveProfilePhoto(session.uid, image);
});

/** "Remove photo". */
export const DELETE = handle(async (req) => {
  const session = await requireSession(req);
  await removeProfilePhoto(session.uid);
});
