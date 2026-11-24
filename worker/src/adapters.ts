import type { DiscoverConfig, FieldSpec, Listing, SourceConfig } from "./types";

export const DEFAULT_CRON = "* * * * *";

type RawItem = Record<string, unknown>;

/** Reads a dot path ("price.amount") from a JSON value. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const key of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/**
 * Parses a Remix `text/remix-deferred` body: a JSON object on the first line,
 * followed by `data:{...}` lines that resolve the deferred keys.
 */
export function parseRemixDeferred(body: string): RawItem {
  const lines = body.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) throw new Error("empty remix-deferred body");
  const result = JSON.parse(lines[0]) as RawItem;
  for (const line of lines.slice(1)) {
    if (line.startsWith("data:")) Object.assign(result, JSON.parse(line.slice(5)));
  }
  return result;
}

export function extractJsonItems(body: string, cfg: DiscoverConfig): RawItem[] {
  const doc = cfg.format === "remix-deferred" ? parseRemixDeferred(body) : JSON.parse(body);
  const items = cfg.items_path ? getPath(doc, cfg.items_path) : doc;
  if (!Array.isArray(items)) throw new Error(`items_path ${cfg.items_path} is not an array`);
  return items.map((item) => {
    const out: RawItem = {};
    for (const [key, spec] of Object.entries(cfg.fields)) {
      if (typeof spec !== "string") throw new Error(`json field ${key} must be a path string`);
      out[key] = getPath(item, spec);
    }
    return out;
  });
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Extracts items from HTML with HTMLRewriter (streaming, cheap on Worker CPU). */
/** Links that do not lead to a page of their own. */
const DEAD_LINK = /^(#|javascript:|mailto:|tel:)/i;

/**
 * Extracts items from HTML with HTMLRewriter (streaming, cheap on Worker CPU).
 *
 * A child selector often matches several elements in a card (e.g. every heading). Every
 * match is collected, and a single-value field takes the first one that is non-empty, is
 * not a dead link (for href), and matches the field's regex. `all: true` keeps every match.
 */
export async function extractHtmlItems(body: string, cfg: DiscoverConfig): Promise<RawItem[]> {
  if (!cfg.item_selector) throw new Error("html adapter needs item_selector");
  type Card = { fields: RawItem; found: Record<string, string[]> };
  const cards: Card[] = [];
  let current: Card | null = null;
  const capturing = new Map<string, number>(); // text field -> index of the value being read
  const fields = Object.entries(cfg.fields).filter(
    (e): e is [string, Exclude<FieldSpec, string>] => typeof e[1] === "object",
  );
  const itemText = fields.filter(([, spec]) => spec.selector === undefined && spec.text).map(([k]) => k);

  let rw = new HTMLRewriter().on(cfg.item_selector, {
    element(el) {
      current = { fields: {}, found: {} };
      cards.push(current);
      for (const [key, spec] of fields) {
        if (spec.selector === undefined && spec.attr) current.fields[key] = el.getAttribute(spec.attr);
      }
      for (const key of itemText) current.fields[key] = "";
    },
    text(chunk) {
      if (current) for (const key of itemText) current.fields[key] = (current.fields[key] as string) + chunk.text + (chunk.lastInTextNode ? " " : "");
    },
  });

  for (const [key, spec] of fields) {
    if (spec.selector === undefined) continue;
    const { attr, text } = spec;
    rw = rw.on(`${cfg.item_selector} ${spec.selector}`, {
      element(el) {
        if (!current) return;
        const found = (current.found[key] ??= []);
        if (attr) {
          const value = el.getAttribute(attr);
          if (value !== null) found.push(value);
        } else if (text) {
          found.push("");
          const idx = found.length - 1;
          capturing.set(key, idx);
          const card = current;
          el.onEndTag(() => {
            if (current === card && capturing.get(key) === idx) capturing.delete(key);
          });
        }
      },
      text(chunk) {
        const idx = capturing.get(key);
        if (current && idx !== undefined) current.found[key][idx] += chunk.text + (chunk.lastInTextNode ? " " : "");
      },
    });
  }

  await rw.transform(new Response(body)).arrayBuffer();
  const regexes = new Map(fields.filter(([, s]) => s.regex).map(([k, s]) => [k, new RegExp(s.regex!, "i")]));
  // Text inside <noscript> arrives as raw markup, so drop tags from text values.
  const clean = (v: string) => decodeEntities(v.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  const items: RawItem[] = [];
  for (const card of cards) {
    const item = card.fields;
    for (const [key, spec] of fields) {
      const re = regexes.get(key);
      const pick = (v: string): string | null => {
        if (!v) return null;
        if (!re) return v;
        const m = v.match(re);
        return m ? (m[1] ?? m[0]).trim() : null;
      };
      const usable = (v: string) => !(spec.attr === "href" && DEAD_LINK.test(v));
      if (spec.selector === undefined) {
        const v = item[key];
        if (typeof v === "string") item[key] = pick(clean(v));
        continue;
      }
      const values = (card.found[key] ?? []).map(clean).filter(usable);
      if (spec.all) item[key] = values.map(pick).filter((v): v is string => v !== null);
      else item[key] = values.map(pick).find((v) => v !== null) ?? null;
    }
    items.push(item);
  }
  return items;
}

/** "15/01/2027", "30-11-2026" or "2027-01-15" -> "2027-01-15"; anything else unchanged. */
export function normalizeDate(value: string | null): string | null {
  if (!value) return null;
  const dmy = value.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return value;
}

function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const cleaned = v.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

function toStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

export function isOpen(item: RawItem, openWhen: DiscoverConfig["open_when"]): boolean {
  if (!openWhen) return true;
  return Object.entries(openWhen).every(([key, expected]) => {
    const actual = item[key] === undefined ? null : item[key];
    return actual === expected;
  });
}

export function normalize(raw: RawItem, source: SourceConfig, detectedAt: string): Listing | null {
  const cfg = source.discover;
  const id = toStr(raw.id);
  if (!id) return null;
  let url = toStr(raw.url);
  if (url) url = new URL(url, cfg.url).toString();
  else if (cfg.url_template) url = cfg.url_template.replace("{id}", encodeURIComponent(id));
  else url = cfg.url;

  let address = toStr(raw.address);
  let zip = toStr(raw.zip);
  let city = toStr(raw.city);
  // Some sources put "street, 2200 København N" in one string.
  const tail = address?.match(/,\s*(\d{4})\s+([^,]+)$/);
  if (address && tail) {
    zip ??= tail[1];
    city ??= tail[2].trim();
    address = address.slice(0, tail.index).trim();
  }

  const images = Array.isArray(raw.images)
    ? raw.images.filter((x): x is string => typeof x === "string")
    : typeof raw.images === "string"
      ? [raw.images]
      : [];

  return {
    source: source.name,
    landlord: source.landlord,
    id,
    url,
    title: toStr(raw.title),
    address,
    zip,
    city,
    m2: toNumber(raw.m2),
    rooms: toNumber(raw.rooms),
    rent: toNumber(raw.rent),
    available_from: normalizeDate(toStr(raw.available_from)),
    status: toStr(raw.status),
    status_detail: toStr(raw.status_detail),
    images: images.slice(0, 10),
    open: isOpen(raw, cfg.open_when),
    detected_at: detectedAt,
  };
}

export function zipIncluded(zip: string | null, patterns: string[] | undefined): boolean {
  if (!patterns || patterns.length === 0) return true;
  const z = Number(zip);
  if (!zip || !Number.isInteger(z)) return false;
  return patterns.some((p) => {
    const [lo, hi] = p.split("-").map(Number);
    return hi === undefined ? z === lo : z >= lo && z <= hi;
  });
}

/** True when the listing matches one of discover.skip_when (e.g. a parking space or garage, not a home). */
export function skipped(listing: Listing, skipWhen: Record<string, string> | undefined): boolean {
  if (!skipWhen) return false;
  return Object.entries(skipWhen).some(([field, pattern]) => {
    const value = (listing as unknown as Record<string, unknown>)[field];
    return typeof value === "string" && new RegExp(pattern, "i").test(value);
  });
}

export async function extractListings(body: string, source: SourceConfig, detectedAt: string): Promise<Listing[]> {
  const raw =
    source.discover.type === "json"
      ? extractJsonItems(body, source.discover)
      : await extractHtmlItems(body, source.discover);
  return raw
    .map((r) => normalize(r, source, detectedAt))
    .filter((l): l is Listing => l !== null && zipIncluded(l.zip, source.discover.include_zip) && !skipped(l, source.discover.skip_when));
}
