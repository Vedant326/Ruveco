import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminBucket, adminDb } from "@/lib/firebase/admin";
import { ApiError, loadProfile } from "./http";

// Profile photos (everyone: owners, drivers and customers). Stored privately at users/{uid}/ and
// only ever sent to the person themselves through /api/me/photo, never as a public link.
// The app sends a small photo (it resizes it first); the path changes with every new photo.

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** JPEG, PNG or WebP, from the file's first bytes (what the app says it is is not trusted). */
function photoType(bytes: Buffer): { contentType: string; ext: string } | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { contentType: "image/jpeg", ext: "jpg" };
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { contentType: "image/png", ext: "png" };
  }
  if (bytes.length > 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    return { contentType: "image/webp", ext: "webp" };
  }
  return null;
}

/** Saves a new profile photo and removes the previous one. */
export async function saveProfilePhoto(uid: string, base64: string) {
  const profile = await loadProfile(uid);
  if (!profile) throw new ApiError(404, "Account not found. Please sign in again.");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > MAX_PHOTO_BYTES) throw new ApiError(400, "This photo is too large. Choose a smaller one.");
  const type = photoType(bytes);
  if (!type) throw new ApiError(400, "Choose a JPG or PNG photo.");

  const photoPath = `users/${uid}/photo-${randomUUID()}.${type.ext}`;
  await adminBucket().file(photoPath).save(bytes, { contentType: type.contentType, resumable: false });
  await adminDb().doc(`users/${uid}`).update({ photoPath });
  if (profile.photoPath && profile.photoPath !== photoPath) await removeFile(profile.photoPath);
  return { photoPath };
}

/** Removes the profile photo (the app then shows the first letter of the name again). */
export async function removeProfilePhoto(uid: string) {
  const profile = await loadProfile(uid);
  if (!profile?.photoPath) return;
  await adminDb().doc(`users/${uid}`).update({ photoPath: FieldValue.delete() });
  await removeFile(profile.photoPath);
}

/** The person's own current photo, for the app to show. */
export async function readProfilePhoto(uid: string) {
  const profile = await loadProfile(uid);
  // Only ever a file in the person's own folder.
  if (!profile?.photoPath?.startsWith(`users/${uid}/`)) throw new ApiError(404, "No profile photo.");
  const file = adminBucket().file(profile.photoPath);
  try {
    const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    return { bytes, contentType: meta.contentType ?? "image/jpeg" };
  } catch {
    throw new ApiError(404, "No profile photo.");
  }
}

async function removeFile(path: string) {
  // A leftover file is harmless: the whole users/{uid}/ folder goes when the account is deleted.
  await adminBucket()
    .file(path)
    .delete({ ignoreNotFound: true })
    .catch((err) => console.warn(`[photo] could not remove ${path}`, err));
}
