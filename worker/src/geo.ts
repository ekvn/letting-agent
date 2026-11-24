import { extractListings } from "./adapters";
import { pausedUntil, pauseFor, startPause } from "./backoff";
import { recordPageRent, recordPrices } from "./price";
import { DEFAULT_USER_AGENT } from "./useragent";
import { readPrices, type DetailConfig } from "./detail";
import { getSetting, loadSources } from "./settings";
import type { Env, Listing, SourceConfig } from "./types";

/**
 * Places for the dashboard map. Addresses are looked up with OpenStreetMap's Nominatim
 * (https://operations.osmfoundation.org/policies/nominatim/): an identifying User-Agent,
 * at most one request a second, and every answer cached in D1 so an address is looked up
 * once. Only listing addresses are sent, never anything about the user.
 */
const NOMINATIM = "https://nominatim.openstreetmap.org";
const PAUSE_MS = 1100;
const NOT_FOUND_RETRY_DAYS = 30;
/** How long a landlord's list page is reused for the map, so opening it often stays polite. */
export const ACTIVE_CACHE_SECONDS = 300;

export interface Place { lat: number; lon: number }
export interface MapListing {
  source: string; landlord: string; id: string; url: string; title: string | null; address: string | null;
  zip: string | null; city: string | null; rent: number | null; m2: number | null; rooms: number | null;
  image: string | null; lat?: number; lon?: number; approx?: boolean;
  /** From the agent's own run, when it has looked at the listing: rent incl. utilities from the listing page, and its result. */
  total_rent?: number | null; outcome?: string | null; reason?: string | null;
  /** The listing page says heating and water are paid to the supplier: no aconto, total unknown. */
  utilities_direct?: boolean;
}

/**
 * Adds what the agent already knows about these listings (D1): the total rent read from the
 * listing page, the rent if the list page had none, and the agent's result (e.g. "filtered").
 * The list page alone often lacks the rent, so without this the map cannot tell.
 */
export async function withAgentFacts(env: Env, listings: MapListing[]): Promise<void> {
  const bySource = new Map<string, MapListing[]>();
  for (const l of listings) bySource.set(l.source, [...(bySource.get(l.source) ?? []), l]);
  for (const [source, items] of bySource) {
    for (let i = 0; i < items.length; i += 90) {
      const chunk = items.slice(i, i + 90);
      const rows = await env.DB.prepare(
        `SELECT id, rent, total_rent, outcome, reason FROM listings WHERE source = ?1 AND id IN (${chunk.map((_, j) => `?${j + 2}`).join(", ")})`,
      ).bind(source, ...chunk.map((l) => l.id)).all<{ id: string; rent: number | null; total_rent: number | null; outcome: string | null; reason: string | null }>();
      const known = new Map(rows.results.map((r) => [r.id, r]));
      for (const l of chunk) {
        const k = known.get(l.id);
        if (!k) continue;
        l.total_rent = k.total_rent;
        l.rent ??= k.rent;
        l.outcome = k.outcome;
        l.reason = k.reason;
      }
    }
  }
}

/** Live look-ups allowed in one request; the rest are filled in by the next request. */
export class Budget {
  constructor(public left: number, private sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))) {}
  private used = 0;
  async take(): Promise<boolean> {
    if (this.left <= 0) return false;
    if (this.used++ > 0) await this.sleep(PAUSE_MS);
    this.left--;
    return true;
  }
}

const norm = (s: string) => s.toLocaleLowerCase("da").replace(/\s+/g, " ").trim();

async function cached(env: Env, key: string): Promise<{ place: Place | null; fresh: boolean } | undefined> {
  const row = await env.DB.prepare("SELECT lat, lon, at FROM geocode WHERE q = ?1").bind(key).first<{ lat: number | null; lon: number | null; at: string }>();
  if (!row) return undefined;
  if (row.lat === null || row.lon === null) {
    const old = Date.now() - Date.parse(row.at) > NOT_FOUND_RETRY_DAYS * 86_400_000;
    return { place: null, fresh: !old };
  }
  return { place: { lat: row.lat, lon: row.lon }, fresh: true };
}

async function remember(env: Env, key: string, place: Place | null) {
  await env.DB.prepare(
    "INSERT INTO geocode (q, lat, lon, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (q) DO UPDATE SET lat = excluded.lat, lon = excluded.lon, at = excluded.at",
  ).bind(key, place?.lat ?? null, place?.lon ?? null, new Date().toISOString()).run();
}

async function nominatim(env: Env, params: Record<string, string>, fetcher: typeof fetch): Promise<Place | null> {
  const url = `${NOMINATIM}/search?${new URLSearchParams({ format: "jsonv2", limit: "1", ...params })}`;
  const res = await fetcher(url, { headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, "Accept-Language": "da,en" } });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const hits = (await res.json()) as { lat: string; lon: string }[];
  return hits[0] ? { lat: Number(hits[0].lat), lon: Number(hits[0].lon) } : null;
}

/** A cached place, or a live look-up while the budget lasts. undefined = not looked up yet. */
async function lookup(env: Env, key: string, params: Record<string, string>, budget: Budget, fetcher: typeof fetch): Promise<Place | null | undefined> {
  const hit = await cached(env, key);
  if (hit?.fresh) return hit.place;
  if (!(await budget.take())) return hit ? hit.place : undefined;
  try {
    const place = await nominatim(env, params, fetcher);
    await remember(env, key, place);
    return place;
  } catch (err) {
    console.error(`geocode failed: ${err}`);
    budget.left = 0; // the service is unhappy: stop for this request
    return hit ? hit.place : undefined;
  }
}

export function postcodePlace(env: Env, zip: string, country: string, budget: Budget, fetcher: typeof fetch = fetch) {
  const code = zip.replace(/\s+/g, "");
  return lookup(env, `z:${country}:${code}`, { postalcode: code, countrycodes: country }, budget, fetcher);
}

/** Small, stable offset so listings placed at a postcode's centre do not sit on top of each other. */
function jitter(id: string): [number, number] {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return [((h & 0xff) / 255 - 0.5) * 0.008, (((h >> 8) & 0xff) / 255 - 0.5) * 0.012];
}

/** Adds lat/lon: the exact address if found, else the postcode's centre (approx). Returns how many are still unplaced. */
export async function place(env: Env, listings: MapListing[], country: string, budget: Budget, fetcher: typeof fetch = fetch, addresses = true): Promise<number> {
  let pending = 0;
  for (const l of listings) {
    const where = [l.address, [l.zip, l.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    let p: Place | null | undefined = null;
    if (addresses && l.address && where) p = await lookup(env, `a:${country}:${norm(where)}`, { q: where, countrycodes: country }, budget, fetcher);
    if (p) { Object.assign(l, p); continue; }
    if (p === undefined) { pending++; continue; }
    const z = l.zip ? await postcodePlace(env, l.zip, country, budget, fetcher) : null;
    if (z) {
      const [dLat, dLon] = jitter(`${l.source}:${l.id}`);
      Object.assign(l, { lat: z.lat + dLat, lon: z.lon + dLon, approx: true });
    } else if (z === undefined) pending++;
  }
  return pending;
}

/** Postcode (and neighbourhood) at a point on the map. */
export async function reverse(env: Env, lat: number, lon: number, fetcher: typeof fetch = fetch) {
  const url = `${NOMINATIM}/reverse?${new URLSearchParams({ format: "jsonv2", lat: String(lat), lon: String(lon), zoom: "16", addressdetails: "1" })}`;
  const res = await fetcher(url, { headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, "Accept-Language": "da,en" } });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const a = ((await res.json()) as { address?: Record<string, string> }).address ?? {};
  return { zip: a.postcode?.replace(/\s+/g, "") ?? null, area: a.suburb ?? a.city_district ?? a.city ?? a.town ?? null };
}

/** List pages kept in this Worker's memory too: the Cache API does nothing on a workers.dev address. */
const listPages = new Map<string, { body: string; at: number }>();
/** For tests: forget the list pages kept in memory. */
export const forgetListPages = () => listPages.clear();

/** The listings that are open on the followed websites right now, read from their list pages (cached for a few minutes). */
export async function activeListings(env: Env, sources: SourceConfig[], fetcher: typeof fetch = fetch, cache?: Cache): Promise<{ listings: MapListing[]; errors: string[] }> {
  const listings: MapListing[] = [];
  const errors: string[] = [];
  const now = new Date().toISOString();
  for (const s of sources.filter((x) => x.enabled)) {
    try {
      const req = new Request(s.discover.url, { headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, Accept: "*/*" } });
      const kept = listPages.get(s.discover.url);
      let res = kept && Date.now() - kept.at < ACTIVE_CACHE_SECONDS * 1000 ? new Response(kept.body) : cache ? await cache.match(req) : undefined;
      if (!res) {
        const live = await fetcher(req);
        if (!live.ok) throw new Error(`HTTP ${live.status}`);
        const body = await live.text();
        listPages.set(s.discover.url, { body, at: Date.now() });
        res = new Response(body, { headers: { "Cache-Control": `max-age=${ACTIVE_CACHE_SECONDS}` } });
        if (cache) await cache.put(req, res.clone());
      }
      const found: Listing[] = await extractListings(await res.text(), s, now);
      for (const l of found.filter((x) => x.open)) {
        listings.push({ source: l.source, landlord: l.landlord, id: l.id, url: l.url, title: l.title, address: l.address, zip: l.zip,
          city: l.city, rent: l.rent, m2: l.m2, rooms: l.rooms, image: l.images[0] ?? null });
      }
    } catch (err) {
      errors.push(`${s.landlord || s.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { listings, errors };
}

const RETRY_FAILED_DAYS = 7;

/**
 * Fills in the price of listings whose list page does not show it (e.g. Capital Bolig), by
 * reading each listing's own page once with the adapter's `detail` rules and keeping the result
 * in D1 (`page_facts`). Only a few pages per request, one second apart, so the landlord's site
 * sees no more than a person clicking through. Returns how many are still waiting.
 */
export async function fillPrices(env: Env, listings: MapListing[], sources: SourceConfig[], budget: Budget, fetcher: typeof fetch = fetch): Promise<MapListing[]> {
  const detailOf = new Map(sources.map((s) => [s.name, s.detail as DetailConfig | undefined]));
  const wanted = listings.filter((l) => l.total_rent == null && ["text_regex", "embedded_json"].includes(detailOf.get(l.source)?.type ?? ""));
  if (!wanted.length) return [];
  // Unknown rent first: those are the ones the map cannot judge at all.
  wanted.sort((a, b) => Number(a.rent != null) - Number(b.rent != null));
  // page_facts.ok: 0 = the read failed, 1 = read, 2 = read, and there is no aconto (paid to the supplier).
  const apply = (l: MapListing, rent: number | null, utilities: number | null, ok = 1) => {
    l.rent ??= rent;
    if (l.rent != null && utilities != null) l.total_rent = l.rent + utilities;
    if (ok === 2) l.utilities_direct = true;
  };
  const stored = new Map<string, { rent: number | null; utilities: number | null; ok: number; at: string }>();
  const bySource = new Map<string, MapListing[]>();
  for (const l of wanted) bySource.set(l.source, [...(bySource.get(l.source) ?? []), l]);
  for (const [source, items] of bySource) {
    for (let i = 0; i < items.length; i += 90) {
      const chunk = items.slice(i, i + 90);
      const rows = await env.DB.prepare(
        `SELECT id, rent, utilities, ok, at FROM page_facts WHERE source = ?1 AND id IN (${chunk.map((_, j) => `?${j + 2}`).join(", ")})`,
      ).bind(source, ...chunk.map((l) => l.id)).all<{ id: string; rent: number | null; utilities: number | null; ok: number; at: string }>();
      for (const r of rows.results) stored.set(`${source}:${r.id}`, r);
    }
  }
  const pending: MapListing[] = [];
  for (const l of wanted) {
    const row = stored.get(`${l.source}:${l.id}`);
    const stale = row && !row.ok && Date.now() - Date.parse(row.at) > RETRY_FAILED_DAYS * 86_400_000;
    if (row && !stale) { apply(l, row.rent, row.utilities, row.ok); continue; }
    if (!(await budget.take())) { pending.push(l); continue; }
    const facts = await readListingPage(env, l.source, l.id, l.url, detailOf.get(l.source)!, fetcher);
    apply(l, facts.rent, facts.utilities, facts.utilities_direct ? 2 : 1);
  }
  return pending;
}

/** Reads one listing page and stores its rent and utilities (page_facts). Never throws: a failed read is stored as such. */
/** The page the adapter's `detail` rules read for a listing (its own page unless detail.url says otherwise). */
export const detailUrl = (cfg: DetailConfig, listingUrl: string, id: string) =>
  (cfg.url ?? "{url}").replace("{url}", listingUrl).replace("{id}", encodeURIComponent(id));

export async function readListingPage(env: Env, source: string, id: string, listingUrl: string, cfg: DetailConfig, fetcher: typeof fetch = fetch) {
  const url = detailUrl(cfg, listingUrl, id);
  let rent: number | null = null, utilities: number | null = null, ok = 0, direct = false;
  try {
    const res = await fetcher(url, { headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, Accept: "text/html,*/*" } });
    const pause = pauseFor(res, new Date());
    if (pause !== null) {
      // The site asked us to wait: pause the whole site, and don't store this page as failed.
      await startPause(env, source, pause, new Date());
      return { rent: null, utilities: null, ok: false, utilities_direct: false };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let utilities_direct: boolean;
    ({ rent, utilities, utilities_direct } = await readPrices(await res.text(), cfg));
    direct = utilities_direct;
    ok = direct ? 2 : 1;
  } catch (err) {
    console.error(`reading the listing page failed (${source}:${id}): ${err}`);
  }
  if (ok) { try { await recordPageRent(env, source, id, rent); } catch (err) { console.error(`price record failed: ${err}`); } }
  await env.DB.prepare(
    `INSERT INTO page_facts (source, id, rent, utilities, ok, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT (source, id) DO UPDATE SET rent = excluded.rent, utilities = excluded.utilities, ok = excluded.ok, at = excluded.at`,
  ).bind(source, id, rent, utilities, ok, new Date().toISOString()).run();
  return { rent, utilities, ok: !!ok, utilities_direct: direct };
}

// ---------------------------------------------------------------- snapshot and background fill
/** The cron's background fill (wrangler.jsonc). Not a polling schedule for sources: gen-sources leaves it out of CRONS. */
export const BACKFILL_CRON = "*/2 * * * *";

const toMapListing = (l: Listing): MapListing => ({ source: l.source, landlord: l.landlord, id: l.id, url: l.url, title: l.title, address: l.address,
  zip: l.zip, city: l.city, rent: l.rent, m2: l.m2, rooms: l.rooms, image: l.images[0] ?? null });

async function sha1(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Called by the cron after it has read a list page: keeps the open listings for the map, writing only when they changed. */
export async function saveSnapshot(env: Env, source: string, listings: Listing[], now: Date): Promise<boolean> {
  const open = listings.filter((l) => l.open).map(toMapListing).sort((a, b) => a.id.localeCompare(b.id));
  const json = JSON.stringify(open);
  const hash = await sha1(json);
  const row = await env.DB.prepare("SELECT hash FROM active_snapshot WHERE source = ?1").bind(source).first<{ hash: string }>();
  if (row?.hash === hash) return false;
  await env.DB.prepare(
    `INSERT INTO active_snapshot (source, hash, listings, at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (source) DO UPDATE SET hash = excluded.hash, listings = excluded.listings, at = excluded.at`,
  ).bind(source, hash, json, now.toISOString()).run();
  // The price check's reference grows with every listing seen (written only when the list changed).
  try { await recordPrices(env, source, open, now); } catch (err) { console.error(`price record failed: ${err}`); }
  return true;
}

/** The open listings of these sources from their snapshots; `missing` are sources the cron has not saved yet. */
export async function snapshotListings(env: Env, sources: SourceConfig[]): Promise<{ listings: MapListing[]; missing: SourceConfig[] }> {
  const rows = await env.DB.prepare("SELECT source, listings FROM active_snapshot").all<{ source: string; listings: string }>();
  const bySource = new Map(rows.results.map((r) => [r.source, r.listings]));
  const listings: MapListing[] = [];
  const missing: SourceConfig[] = [];
  for (const s of sources.filter((x) => x.enabled)) {
    const saved = bySource.get(s.name);
    if (saved === undefined) { missing.push(s); continue; }
    for (const l of JSON.parse(saved) as MapListing[]) listings.push({ ...l, landlord: s.landlord || l.landlord });
  }
  return { listings, missing };
}

/**
 * The background fill, on its own cron so it has its own CPU budget: reads one listing page for
 * a missing price and places a few addresses. Over a few hours every open listing on the map has
 * both, without anyone keeping the map open, and opening the map costs the landlords nothing.
 */
export async function backfill(env: Env, fetcher: typeof fetch = fetch, opts = { prices: 1, places: 3 }) {
  if ((await env.STATE.get("ENABLED")) === "false") return { skipped: true, prices: 0, places: 0 };
  const sources = await loadSources(env);
  const { listings } = await snapshotListings(env, sources);
  await withAgentFacts(env, listings);
  // A site that asked for a pause gets no listing-page requests either.
  const asking: SourceConfig[] = [];
  // Nor does a site fetched via GitHub: it limits Cloudflare's addresses, so its listing pages are not read from here.
  for (const s of sources) if (s.discover.via !== "github" && !(await pausedUntil(env, s.name))) asking.push(s);
  const prices = (await fillPrices(env, listings, asking, new Budget(opts.prices), fetcher)).length;
  const profile = (await getSetting<{ country?: string }>(env, "profile"))?.value;
  const country = /^[a-z]{2}$/.test(profile?.country ?? "") ? profile!.country! : "dk";
  const places = await place(env, listings, country, new Budget(opts.places), fetcher);
  return { skipped: false, prices, places };
}
