import type { Env, Listing } from "./types";

/**
 * Price check: is a listing cheap or expensive per m² for its area?
 *
 * Compares rent per m² (without aconto, which many listings do not state) with the median of
 * every listing the agent has seen in the same postcode (price_obs, plus the listings the agent
 * looked at, which is all there is in demo and test). With fewer than MIN_COUNT there, the
 * neighbouring postcodes (2100 -> 21xx) are used; with fewer than that too, nothing is said.
 * Display only: it never decides anything for an application. public/app.js has the same
 * comparison (priceCheck) for the dashboard.
 */
export const MIN_COUNT = 5;
const PPM_MIN = 50, PPM_MAX = 600; // kr. per m² outside this is a parsing slip or not a home
const BAND = 10; // per cent either side of the median that still counts as a typical price

export interface PriceStat { median: number; count: number }
export interface PriceReference { zip: Record<string, PriceStat>; area: Record<string, PriceStat> }
export interface PriceCheck { ppm: number; typical: number; count: number; where: string; pct: number; level: "under" | "typical" | "over" }

/** 2100 -> "21", 41102 -> "411": the postcodes around this one. */
export const areaOf = (zip: string) => zip.slice(0, Math.max(1, zip.length - 2));

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function referenceFrom(rows: { zip: string; ppm: number }[]): PriceReference {
  const byZip = new Map<string, number[]>(), byArea = new Map<string, number[]>();
  for (const r of rows) {
    if (!r.zip || !(r.ppm >= PPM_MIN && r.ppm <= PPM_MAX)) continue;
    byZip.set(r.zip, [...(byZip.get(r.zip) ?? []), r.ppm]);
    byArea.set(areaOf(r.zip), [...(byArea.get(areaOf(r.zip)) ?? []), r.ppm]);
  }
  const stats = (m: Map<string, number[]>) =>
    Object.fromEntries([...m].filter(([, v]) => v.length >= MIN_COUNT).map(([k, v]) => [k, { median: Math.round(median(v)), count: v.length }]));
  return { zip: stats(byZip), area: stats(byArea) };
}

/** The medians per postcode and per postcode area, from everything the agent has seen. */
export async function priceReference(env: Env): Promise<PriceReference> {
  const rows = await env.DB.prepare(
    `SELECT zip, rent / m2 AS ppm FROM price_obs WHERE rent IS NOT NULL AND m2 > 0
     UNION ALL
     SELECT l.zip, l.rent / l.m2 FROM listings l
     WHERE l.zip IS NOT NULL AND l.rent IS NOT NULL AND l.m2 > 0
       AND NOT EXISTS (SELECT 1 FROM price_obs p WHERE p.source = l.source AND p.id = l.id)`,
  ).all<{ zip: string; ppm: number }>();
  return referenceFrom(rows.results);
}

export function priceCheck(ref: PriceReference, l: { zip: string | null; m2: number | null; rent: number | null }): PriceCheck | null {
  if (!l.zip || !l.m2 || !l.rent || l.m2 <= 0) return null;
  const ppm = l.rent / l.m2;
  if (!(ppm >= PPM_MIN && ppm <= PPM_MAX)) return null;
  const byZip = ref.zip[l.zip], byArea = ref.area[areaOf(l.zip)];
  const stat = byZip ?? byArea;
  if (!stat) return null;
  const where = byZip ? l.zip : `${areaOf(l.zip)}${"x".repeat(l.zip.length - areaOf(l.zip).length)}`;
  const pct = Math.round((ppm / stat.median - 1) * 100);
  return { ppm: Math.round(ppm), typical: stat.median, count: stat.count, where, pct, level: pct <= -BAND ? "under" : pct >= BAND ? "over" : "typical" };
}

/** One line for a push: "176 kr./m², 12 % under normalen for 2100". */
export function priceLine(c: PriceCheck | null): string | null {
  if (!c) return null;
  const level = c.level === "under" ? `${-c.pct} % under normalen` : c.level === "over" ? `${c.pct} % over normalen` : "normal pris";
  return `${c.ppm} kr./m², ${level} for ${c.where}`;
}

/** Saves the listings seen in a list (first time only; a rent found later is filled in). */
export async function recordPrices(env: Env, source: string, listings: Pick<Listing, "id" | "zip" | "m2" | "rooms" | "rent">[], now: Date) {
  const rows = listings.filter((l) => l.zip && l.m2 && l.m2 > 0);
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(rows.slice(i, i + 50).map((l) => env.DB.prepare(
      `INSERT INTO price_obs (source, id, zip, m2, rooms, rent, first_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (source, id) DO UPDATE SET rent = excluded.rent WHERE price_obs.rent IS NULL AND excluded.rent IS NOT NULL`,
    ).bind(source, l.id, l.zip, l.m2, l.rooms ?? null, l.rent ?? null, now.toISOString())));
  }
}

/** A rent read from the listing page, for a listing whose list did not show it. */
export async function recordPageRent(env: Env, source: string, id: string, rent: number | null) {
  if (rent === null) return;
  await env.DB.prepare("UPDATE price_obs SET rent = ?3 WHERE source = ?1 AND id = ?2 AND rent IS NULL").bind(source, id, rent).run();
}
