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
export function newListingPush(listing: Listing, rules: NotifyRule[]) {
  const place = [listing.address, [listing.zip, listing.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const facts = [
    isNum(listing.rent) ? kr(listing.rent) : "husleje ukendt",
    isNum(listing.m2) ? `${listing.m2} m²` : null,
    isNum(listing.rooms) ? `${listing.rooms} vær.` : null,
  ].filter(Boolean).join(" · ");
  const names = rules.map((r) => r.name?.trim() || "uden navn");
  return {
    title: `Ny bolig: ${listing.title || listing.address || listing.id}`,
    message: [listing.landlord, place, facts, `Regel: ${[...new Set(names)].join(", ")}`].filter(Boolean).join("\n"),
    click: listing.url,
    tags: ["house", "new"],
    priority: 3 as const,
  };
}
