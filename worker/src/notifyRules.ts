import type { Listing } from "./types";

/**
 * A notification rule from the dashboard's Notifikationer tab (profile.notify.rules).
 * A new listing gives a "Ny bolig" push if it matches at least one enabled rule.
 * Must match notifyRuleMatches() in public/app.js.
 */
export interface NotifyRule {
  name?: string;
  enabled?: boolean;
  /** Source names; empty = every site that is watched. */
  sources?: string[];
  /** Postcodes or ranges ("1800-2000"). The area passes if a postcode OR an area name matches. */
  zip_codes?: string[];
  /** Whole words in city + address, e.g. "Frederiksberg". */
  areas?: string[];
  min_rent?: number | null;
  max_rent?: number | null;
  min_rooms?: number | null;
  max_rooms?: number | null;
  min_m2?: number | null;
  max_m2?: number | null;
}

export const NOTIFY_BOUNDS = ["rent", "rooms", "m2"] as const;

type Matchable = Pick<Listing, "source" | "zip" | "city" | "address" | "rent" | "rooms" | "m2">;

export function zipMatches(zip: string | null | undefined, patterns: string[]): boolean {
  // Swedish postcodes are often written "123 45".
  const code = String(zip ?? "").replace(/\s+/g, "");
  if (!/^\d+$/.test(code)) return false;
  const z = Number(code);
  return patterns.some((p) => {
    const [lo, hi] = String(p).trim().split("-").map(Number);
    return hi === undefined ? z === lo : z >= lo && z <= hi;
  });
}

export function areaMatches(listing: Pick<Listing, "city" | "address">, areas: string[]): boolean {
  // Whole words only, so "København N" does not match "København NV".
  const haystack = `${listing.city ?? ""} ${listing.address ?? ""}`.toLocaleLowerCase("da");
  return areas.some((a) => {
    const word = String(a).trim().toLocaleLowerCase("da");
    if (!word) return false;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u").test(haystack);
  });
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** A missing listing value passes its bound: some sites only show rent on the listing page. */
export function ruleMatches(rule: NotifyRule, listing: Matchable): boolean {
  if (rule.enabled === false) return false;
  if (rule.sources?.length && !rule.sources.includes(listing.source)) return false;
  const zips = rule.zip_codes ?? [];
  const areas = (rule.areas ?? []).filter((a) => String(a).trim());
  if ((zips.length || areas.length) && !zipMatches(listing.zip, zips) && !areaMatches(listing, areas)) return false;
  for (const key of NOTIFY_BOUNDS) {
    const v = listing[key];
    if (!isNum(v)) continue;
    const min = rule[`min_${key}`];
    const max = rule[`max_${key}`];
    if (isNum(min) && v < min) return false;
    if (isNum(max) && v > max) return false;
  }
  return true;
}

export function matchingRules(rules: unknown, listing: Matchable): NotifyRule[] {
  if (!Array.isArray(rules)) return [];
  return (rules as NotifyRule[]).filter((r) => r && typeof r === "object" && ruleMatches(r, listing));
}

const kr = (n: number) => `${Math.round(n).toLocaleString("da-DK")} kr.`;

/** Push body for a new listing. Listing facts only; never applicant data. */
export function newListingPush(listing: Listing, rules: NotifyRule[], price: string | null = null) {
  const place = [listing.address, [listing.zip, listing.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const facts = [
    isNum(listing.rent) ? kr(listing.rent) : "husleje ukendt",
    isNum(listing.m2) ? `${listing.m2} m²` : null,
    isNum(listing.rooms) ? `${listing.rooms} vær.` : null,
  ].filter(Boolean).join(" · ");
  const names = rules.map((r) => r.name?.trim() || "uden navn");
  return {
    title: `Ny bolig: ${listing.title || listing.address || listing.id}`,
    message: [listing.landlord, place, facts, price, `Regel: ${[...new Set(names)].join(", ")}`].filter(Boolean).join("\n"),
    click: listing.url,
    listing: { source: listing.source, id: listing.id },
    tags: ["house", "new"],
    priority: 3 as const,
  };
}

/** profile.notify from the dashboard's Notifications settings, as far as the Worker uses it. */
export interface NotifyPrefs {
  rules?: NotifyRule[];
  /** Pushes when a website fails 5 times in a row (default on). */
  on_site_errors?: boolean;
  /** Pushes in this window arrive silently (ntfy priority 2: no sound or vibration). */
  quiet_hours?: { enabled?: boolean; start?: string; end?: string };
}

/** Local time zone per profile country. Must match agent/notify.py (TIMEZONES). */
export const TIMEZONES: Record<string, string> = {
  dk: "Europe/Copenhagen", se: "Europe/Stockholm", no: "Europe/Oslo", fi: "Europe/Helsinki", de: "Europe/Berlin",
};

const minutes = (hhmm: string | undefined) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** True inside the quiet window (which may run past midnight, e.g. 22:00–07:00). */
export function isQuiet(quiet: NotifyPrefs["quiet_hours"], country: string | undefined, now: Date): boolean {
  if (!quiet?.enabled) return false;
  const start = minutes(quiet.start), end = minutes(quiet.end);
  if (start === null || end === null || start === end) return false;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONES[country ?? ""] ?? TIMEZONES.dk, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const t = Number(parts.find((p) => p.type === "hour")?.value) * 60 + Number(parts.find((p) => p.type === "minute")?.value);
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/** A quiet push: still delivered and visible, but without sound or vibration. */
export function quietPriority<T extends { priority?: 1 | 2 | 3 | 4 | 5 }>(msg: T, quiet: boolean): T {
  return quiet ? { ...msg, priority: Math.min(msg.priority ?? 3, 2) as 1 | 2 } : msg;
}
