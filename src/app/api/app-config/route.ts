import { connection } from "next/server";
import { readSettings } from "@/lib/server/admin-data";
import { handle } from "@/lib/server/http";

/**
 * Read by every app at start, signed in or not: the lowest build that may still be used (older
 * ones show "Please update"; 0 = no limit), a maintenance message to show, if any, and which maps
 * to show ("google" or "osm"; the website reads this too). Set in the admin panel (App settings).
 */
export const GET = handle(async () => {
  // Read at request time, never at build time.
  await connection();
  const { minBuild, maintenance, mapProvider } = await readSettings();
  return { minBuild, maintenance, mapProvider };
});
