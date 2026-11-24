/**
 * Reads the rent and utilities from a listing's own page, with the adapter's `detail` rules.
 * A port of the price part of agent/detail.py (text_regex and embedded_json), so the map can
 * show listings the agent never looked at. Display only: it never decides anything for an application.
 */

export interface PageFacts {
  rent: number | null; utilities: number | null; total_rent: number | null;
  /** No aconto: heating and water are paid straight to the supplier (detail rule direct_if), so the total is unknown. */
  utilities_direct: boolean;
}

type DetailField = string | string[] | { regex?: string; number?: boolean; sum_regex?: string[]; zero_if?: string; direct_if?: string; sum?: string; value?: string };
export interface DetailConfig {
  type?: string; url?: string; marker?: string; root?: string[]; container?: string; remove?: string[];
  fields?: Record<string, DetailField>;
}

/** Same as agent/detail.py parse_number: "13.350,00" -> 13350, "20.700" -> 20700, "Inkl." -> 0. */
export function parseNumber(value: string): number | null {
  let v = value.trim();
  if (/^(inkl\.?|included|incl\.?)$/i.test(v)) return 0;
  v = v.replace(/[^\d.,]/g, "");
  if (!v) return null;
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, "");
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aelig: "æ", oslash: "ø", aring: "å",
  AElig: "Æ", Oslash: "Ø", Aring: "Å", eacute: "é", ndash: "–", mdash: "—", sup2: "²" };
function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m);
}

/** The page's visible text, like agent/detail.py page_text (scripts, navigation and `remove` left out). */
export async function pageText(html: string, container?: string, remove: string[] = []): Promise<string> {
  const parts: string[] = [], everything: string[] = [];
  let skip = 0;
  let inside = container ? 0 : 1;
  let found = !container;
  const track = (inc: () => void, dec: () => void) => ({
    element(e: Element) {
      try {
        e.onEndTag(dec); // throws for an element without an end tag (e.g. <img>), which holds no text anyway
        inc();
      } catch { /* nothing to track */ }
    },
  });
  let rw = new HTMLRewriter();
  for (const sel of ["script", "style", "noscript", "template", "form", "header", "footer", "nav", ...remove]) {
    rw = rw.on(sel, track(() => skip++, () => { skip--; }));
  }
  if (container) rw = rw.on(container, track(() => { inside++; found = true; }, () => { inside--; }));
  rw = rw.on("*", { element() { parts.push(" "); everything.push(" "); } }).onDocument({
    text(t) { if (skip) return; everything.push(t.text); if (inside > 0) parts.push(t.text); },
  });
  await rw.transform(new Response(html)).text();
  // Like agent/detail.py: without the container on the page, the whole page is read.
  return decode((found ? parts : everything).join("")).replace(/\s+/g, " ").trim();
}

/** The JSON value that starts right after `marker` (like json.JSONDecoder().raw_decode). */
export function embeddedJson(page: string, marker: string): unknown {
  const start = page.indexOf(marker);
  if (start < 0) throw new Error("marker not found");
  let i = start + marker.length;
  while (/\s/.test(page[i] ?? "")) i++;
  const open = page[i];
  if (open !== "{" && open !== "[") throw new Error("no JSON after the marker");
  let depth = 0, inString = false;
  for (let j = i; j < page.length; j++) {
    const c = page[j];
    if (inString) {
      if (c === "\\") j++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      if (--depth === 0) return JSON.parse(page.slice(i, j + 1));
    }
  }
  throw new Error("unfinished JSON");
}

const getPath = (obj: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" ? parseNumber(v) : null);

/** Rent, utilities and their total from one listing page. Unknown values stay null. */
export async function readPrices(page: string, cfg: DetailConfig): Promise<PageFacts> {
  const fields = cfg.fields ?? {};
  let rent: number | null = null, utilities: number | null = null, direct = false;
  if (cfg.type === "text_regex") {
    const text = await pageText(page, cfg.container, cfg.remove);
    const u = fields.utilities;
    const directIf = u && typeof u === "object" && !Array.isArray(u) ? u.direct_if : undefined;
    const one = (spec: DetailField | undefined): number | null => {
      if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
      if (spec.sum_regex) {
        const values = spec.sum_regex.flatMap((p) => [...text.matchAll(new RegExp(p, "g"))].map((m) => parseNumber(m[1] ?? m[0])))
          .filter((v): v is number => v !== null);
        if (values.length) return values.reduce((a, b) => a + b, 0);
        return spec.zero_if && new RegExp(spec.zero_if).test(text) ? 0 : null;
      }
      if (!spec.regex) return null;
      const m = new RegExp(spec.regex).exec(text);
      return m ? parseNumber(m[1] ?? m[0]) : null;
    };
    rent = one(fields.rent);
    utilities = one(fields.utilities);
    direct = utilities === null && !!directIf && new RegExp(directIf).test(text);
  } else if (cfg.type === "embedded_json" && cfg.marker) {
    let data = embeddedJson(page, cfg.marker);
    for (const key of cfg.root ?? []) data = (data as Record<string, unknown>)?.[key];
    const one = (spec: DetailField | undefined): number | null => {
      if (!spec) return null;
      if (typeof spec === "object" && !Array.isArray(spec) && spec.sum) {
        const items = getPath(data, spec.sum);
        if (!Array.isArray(items)) return null;
        return items.map((x) => num(spec.value ? getPath(x, spec.value) : x)).filter((v): v is number => v !== null).reduce((a, b) => a + b, 0);
      }
      const paths = Array.isArray(spec) ? spec : typeof spec === "string" ? [spec] : [];
      for (const p of paths) { const v = num(getPath(data, p)); if (v !== null) return v; }
      return null;
    };
    rent = one(fields.rent);
    utilities = one(fields.utilities);
  }
  return { rent, utilities, total_rent: rent !== null && utilities !== null ? rent + utilities : null, utilities_direct: direct };
}
