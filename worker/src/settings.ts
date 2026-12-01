import { DEFAULT_CRON } from "./adapters";
import { CRONS, SOURCES } from "./sources.generated";
import type { Env, SourceConfig } from "./types";

/** Settings the dashboard can edit. Stored as JSON in D1 with full history. */
export const SETTING_KEYS = ["profile", "message", "sources"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export interface StoredSetting<T = unknown> {
  value: T;
  version: number;
  updated_at: string;
  updated_by: string | null;
}

export function isSettingKey(k: string): k is SettingKey {
  return (SETTING_KEYS as readonly string[]).includes(k);
}

export async function getSetting<T>(env: Env, key: SettingKey): Promise<StoredSetting<T> | null> {
  const row = await env.DB.prepare("SELECT value, version, updated_at, updated_by FROM settings WHERE key = ?1")
    .bind(key)
    .first<{ value: string; version: number; updated_at: string; updated_by: string | null }>();
  return row ? { ...row, value: JSON.parse(row.value) as T } : null;
}

export async function putSetting(env: Env, key: SettingKey, value: unknown, by: string, now: Date): Promise<number> {
  const current = await env.DB.prepare("SELECT version FROM settings WHERE key = ?1").bind(key).first<{ version: number }>();
  const version = (current?.version ?? 0) + 1;
  const json = JSON.stringify(value);
  const at = now.toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO settings (key, value, version, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, version = excluded.version,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(key, json, version, at, by),
    env.DB.prepare(
      "INSERT INTO settings_history (key, value, version, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(key, json, version, at, by),
  ]);
  return version;
}

export async function settingHistory(env: Env, key: SettingKey, limit = 30) {
  const rows = await env.DB.prepare(
    "SELECT version, updated_at, updated_by, value FROM settings_history WHERE key = ?1 ORDER BY version DESC LIMIT ?2",
  )
    .bind(key, limit)
    .all<{ version: number; updated_at: string; updated_by: string | null; value: string }>();
  return rows.results.map((r) => ({ ...r, value: JSON.parse(r.value) }));
}

export async function historyVersion(env: Env, key: SettingKey, version: number): Promise<unknown | null> {
  const row = await env.DB.prepare("SELECT value FROM settings_history WHERE key = ?1 AND version = ?2")
    .bind(key, version)
    .first<{ value: string }>();
  return row ? JSON.parse(row.value) : null;
}

/** Sources from D1 if saved from the dashboard, else the bundled defaults (config/sources/*.yaml). */
export async function loadSources(env: Env): Promise<SourceConfig[]> {
  try {
    const stored = await getSetting<SourceConfig[]>(env, "sources");
    if (stored && Array.isArray(stored.value) && validateSources(stored.value).length === 0) return stored.value;
  } catch (err) {
    console.error(`loading sources from D1 failed, using defaults: ${err}`);
  }
  return SOURCES;
}

// ---------------------------------------------------------------- validation

const SUBMIT_FLOWS = ["boligio_contact", "jorato_booking", "cf7_form", "form_post"];
const PLACEHOLDERS = ["adresse", "udlejer", "område", "indflytning"];

function checkRegex(errors: string[], where: string, pattern: unknown) {
  if (pattern === undefined) return;
  try {
    new RegExp(String(pattern));
  } catch (e) {
    errors.push(`${where}: ugyldig regex (${(e as Error).message})`);
  }
}

export function validateSources(value: unknown): string[] {
  const errors: string[] = [];
  if (!Array.isArray(value)) return ["kilder skal være en liste"];
  const names = new Set<string>();
  value.forEach((s: Partial<SourceConfig>, i) => {
    const at = `kilde ${i + 1}${s?.name ? ` (${s.name})` : ""}`;
    if (!s || typeof s !== "object") return errors.push(`${at}: ikke et objekt`);
    if (!s.name || !/^[a-z0-9_-]+$/.test(s.name)) errors.push(`${at}: name skal være små bogstaver, tal, - eller _`);
    else if (names.has(s.name)) errors.push(`${at}: navnet er brugt to gange`);
    else names.add(s.name);
    const d = s.discover;
    if (!d || typeof d !== "object") return errors.push(`${at}: mangler discover`);
    try {
      const u = new URL(d.url);
      const local = u.hostname === "localhost" || u.hostname === "127.0.0.1"; // wrangler dev (the test sandbox)
      if (u.protocol !== "https:" && !(local && u.protocol === "http:")) errors.push(`${at}: discover.url skal være https`);
    } catch {
      errors.push(`${at}: discover.url er ikke en gyldig URL`);
    }
    if (d.type !== "json" && d.type !== "html") errors.push(`${at}: discover.type skal være json eller html`);
    if (d.via !== undefined && d.via !== "worker" && d.via !== "github") errors.push(`${at}: discover.via skal være worker eller github`);
    if (d.skip_when !== undefined) {
      if (!d.skip_when || typeof d.skip_when !== "object" || Array.isArray(d.skip_when)) errors.push(`${at}: discover.skip_when skal være felt: regex`);
      else for (const [k, v] of Object.entries(d.skip_when)) {
        if (typeof v !== "string") errors.push(`${at}: discover.skip_when.${k} skal være en regex`);
        else checkRegex(errors, `${at} skip_when.${k}`, v);
      }
    }
    if (d.type === "html" && !d.item_selector) errors.push(`${at}: html kræver item_selector`);
    if (d.type === "json" && !d.items_path) errors.push(`${at}: json kræver items_path`);
    if (!d.fields || typeof d.fields !== "object" || !("id" in d.fields)) errors.push(`${at}: fields skal have id`);
    else {
      if (!("url" in d.fields) && !d.url_template) errors.push(`${at}: fields.url eller url_template mangler`);
      for (const [k, spec] of Object.entries(d.fields)) {
        if (typeof spec === "object" && spec) checkRegex(errors, `${at} felt ${k}`, (spec as { regex?: string }).regex);
      }
    }
    if ((d.cron ?? DEFAULT_CRON) && !CRONS.includes(d.cron ?? DEFAULT_CRON)) {
      errors.push(`${at}: cron skal være en af ${CRONS.join(", ")}`);
    }
    const submit = (s.submit ?? {}) as { mode?: string; flow?: string };
    if (submit.mode && !["http", "manual", "llm"].includes(submit.mode)) errors.push(`${at}: submit.mode skal være http, manual eller llm`);
    if (submit.mode === "http" && !SUBMIT_FLOWS.includes(String(submit.flow))) {
      errors.push(`${at}: submit.flow skal være en af ${SUBMIT_FLOWS.join(", ")}`);
    }
  });
  return errors;
}

function placeholderErrors(text: string, where: string): string[] {
  const unknown = [...text.matchAll(/\{([^{}\s]+)\}/g)].map((m) => m[1]).filter((p) => !PLACEHOLDERS.includes(p));
  return unknown.length ? [`${where}ukendte pladsholdere: ${[...new Set(unknown)].join(", ")}`] : [];
}

/** One text, or {templates: [{name, text}, ...]} where the first is the default. */
export function validateMessage(value: unknown): string[] {
  if (typeof value === "string") return value.trim() === "" ? ["teksten må ikke være tom"] : placeholderErrors(value, "");
  const templates = (value as { templates?: unknown })?.templates;
  if (!Array.isArray(templates) || templates.length === 0) return ["der skal være mindst én skabelon"];
  if (templates.length > 10) return ["højst 10 skabeloner"];
  const errors: string[] = [];
  const names = new Set<string>();
  templates.forEach((t: { name?: unknown; text?: unknown }, i) => {
    const name = typeof t?.name === "string" ? t.name.trim() : "";
    const at = `skabelon ${i + 1}${name ? ` (${name})` : ""}: `;
    if (!/^[\p{L}\d _-]{1,40}$/u.test(name)) errors.push(`${at}navnet skal være 1–40 bogstaver, tal, mellemrum, - eller _`);
    else if (names.has(name)) errors.push(`${at}navnet er brugt to gange`);
    names.add(name);
    if (typeof t?.text !== "string" || t.text.trim() === "") errors.push(`${at}teksten må ikke være tom`);
    else errors.push(...placeholderErrors(t.text, at));
  });
  return errors;
}

/** Postcodes: 4 digits (Denmark, Norway) or 5 (Sweden, Finland, Germany), or a range. */
const ZIP = /^\d{4,5}(-\d{4,5})?$/;

/** Must match agent/scoring.py (WEIGHTS, LLM_INPUTS). */
export const WISH_WEIGHTS = ["must", "important", "nice", "avoid"];
export const LLM_INPUTS = ["description", "title", "address", "area", "size", "rent", "rent_per_m2", "available_from",
  "building", "facilities", "terms", "deposit", "pets", "landlord"];

/** profile.notify.rules from the Notifikationer tab (see notifyRules.ts). */
function validateNotifyRules(rules: unknown): string[] {
  if (rules === undefined || rules === null) return [];
  if (!Array.isArray(rules) || rules.length > 20) return ["notifikationsregler skal være en liste med højst 20 regler"];
  const errors: string[] = [];
  const isList = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.every((x) => typeof x === "string"));
  rules.forEach((r: Record<string, unknown>, i) => {
    const at = `notifikationsregel ${i + 1}`;
    if (!r || typeof r !== "object") return void errors.push(`${at}: skal være et objekt`);
    if (r.name !== undefined && (typeof r.name !== "string" || r.name.length > 60)) errors.push(`${at}: navnet må højst være 60 tegn`);
    if (r.enabled !== undefined && typeof r.enabled !== "boolean") errors.push(`${at}: enabled skal være true eller false`);
    for (const k of ["sources", "zip_codes", "areas"]) if (!isList(r[k])) errors.push(`${at}: ${k} skal være en liste med tekst`);
    for (const z of Array.isArray(r.zip_codes) ? r.zip_codes : []) if (!ZIP.test(String(z))) errors.push(`${at}: postnummer "${z}" skal være 4–5 cifre eller et interval`);
    for (const a of Array.isArray(r.areas) ? r.areas : []) if (String(a).length > 60) errors.push(`${at}: et områdenavn må højst være 60 tegn`);
    for (const b of ["rent", "rooms", "m2"]) {
      const min = r[`min_${b}`], max = r[`max_${b}`];
      for (const [k, v] of [[`min_${b}`, min], [`max_${b}`, max]] as const) {
        if (v !== undefined && v !== null && !(typeof v === "number" && Number.isFinite(v) && v >= 0)) errors.push(`${at}: ${k} skal være et tal ≥ 0`);
      }
      if (typeof min === "number" && typeof max === "number" && min > max) errors.push(`${at}: min_${b} er større end max_${b}`);
    }
  });
  return errors;
}

export function validateProfile(value: unknown): string[] {
  const errors: string[] = [];
  const p = value as Record<string, Record<string, unknown>>;
  if (!p || typeof p !== "object") return ["profilen skal være et objekt"];
  const search = p.search ?? {};
  for (const k of ["min_m2", "max_m2", "min_rooms", "max_rooms", "min_rent", "max_rent", "max_total_rent", "min_score", "notify_min_score"]) {
    const v = search[k];
    if (v !== undefined && v !== null && (typeof v !== "number" || v < 0)) errors.push(`search.${k} skal være et tal ≥ 0`);
  }
  for (const k of ["min_score", "notify_min_score"]) {
    const v = search[k];
    if (typeof v === "number" && v > 100) errors.push(`search.${k} skal være mellem 0 og 100`);
  }
  if (typeof search.notify_min_score === "number" && typeof search.min_score === "number" && search.notify_min_score > search.min_score) {
    errors.push("push-grænsen kan ikke være højere end grænsen for at sende");
  }
  if (search.wish_list !== undefined) {
    const list = search.wish_list as { text?: unknown; weight?: unknown }[];
    if (!Array.isArray(list) || list.length > 30) errors.push("ønskerne skal være en liste med højst 30 punkter");
    else
      list.forEach((w, i) => {
        const text = typeof w?.text === "string" ? w.text.trim() : "";
        if (!text || text.length > 200) errors.push(`ønske ${i + 1}: tekst skal være 1–200 tegn`);
        if (!WISH_WEIGHTS.includes(String(w?.weight))) errors.push(`ønske ${i + 1}: vægt skal være en af ${WISH_WEIGHTS.join(", ")}`);
      });
  }
  if (search.llm_inputs !== undefined) {
    const inputs = search.llm_inputs as unknown[];
    if (!Array.isArray(inputs) || inputs.length === 0) errors.push("vælg mindst én ting, LLM'en må se");
    else for (const n of inputs) if (!LLM_INPUTS.includes(String(n))) errors.push(`ukendt LLM-input: ${n}`);
  }
  const country = (p as Record<string, unknown>).country;
  if (country !== undefined && country !== null && !/^[a-z]{2}$/.test(String(country))) errors.push("country skal være en landekode på 2 bogstaver, fx dk");
  const rules = (p as Record<string, unknown>).message_rules;
  if (rules !== undefined) {
    if (!Array.isArray(rules) || rules.length > 20) errors.push("tekstregler skal være en liste med højst 20 regler");
    else
      rules.forEach((r: Record<string, unknown>, i) => {
        const at = `tekstregel ${i + 1}`;
        if (typeof r?.template !== "string" || !r.template.trim()) errors.push(`${at}: mangler skabelon`);
        const conditions = ["sources", "zip_codes", "min_rooms", "max_rooms"].filter((k) => r?.[k] !== undefined && r?.[k] !== null && !(Array.isArray(r[k]) && !(r[k] as unknown[]).length));
        if (!conditions.length) errors.push(`${at}: vælg mindst én betingelse (hjemmeside, postnummer eller værelser)`);
        for (const z of (r?.zip_codes as unknown[]) ?? []) if (!ZIP.test(String(z))) errors.push(`${at}: postnummer "${z}" skal være 4–5 cifre eller et interval`);
        for (const k of ["min_rooms", "max_rooms"]) if (r?.[k] !== undefined && r?.[k] !== null && !(typeof r[k] === "number" && (r[k] as number) >= 0)) errors.push(`${at}: ${k} skal være et tal ≥ 0`);
      });
  }
  errors.push(...validateNotifyRules((p.notify ?? {}).rules));
  const nt = (p.notify ?? {}) as Record<string, unknown>;
  for (const k of ["on_filtered", "on_low_score", "on_submitted", "on_skipped", "on_site_errors", "ntfy"]) {
    if (nt[k] !== undefined && typeof nt[k] !== "boolean") errors.push(`notify.${k} skal være true eller false`);
  }
  const q = nt.quiet_hours as Record<string, unknown> | undefined;
  if (q !== undefined && q !== null) {
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (typeof q !== "object") errors.push("rolige timer skal være et objekt");
    else {
      if (q.enabled !== undefined && typeof q.enabled !== "boolean") errors.push("rolige timer: enabled skal være true eller false");
      for (const k of ["start", "end"]) if (q[k] !== undefined && !hhmm.test(String(q[k]))) errors.push(`rolige timer: ${k === "start" ? "fra" : "til"} skal være et klokkeslæt som 22:00`);
      if (q.enabled && q.start === q.end) errors.push("rolige timer: fra og til kan ikke være det samme klokkeslæt");
    }
  }
  for (const z of (search.zip_codes as unknown[]) ?? []) {
    if (!ZIP.test(String(z))) errors.push(`postnummer "${z}" skal være 4–5 cifre eller et interval`);
  }
  const limits = p.limits ?? {};
  if (limits.max_submissions_per_day !== undefined && !(Number(limits.max_submissions_per_day) >= 0)) {
    errors.push("limits.max_submissions_per_day skal være et tal ≥ 0");
  }
  const a = p.applicant ?? {};
  if (a.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(a.email))) errors.push("applicant.email er ikke en gyldig e-mail");
  if (a.birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(String(a.birth_date))) errors.push("applicant.birth_date skal være ÅÅÅÅ-MM-DD");
  return errors;
}

/**
 * Why a source cannot send by itself, or null if its submit config is complete enough
 * to try. Must match submitProblem() in public/app.js. The agent still checks the live
 * page (captcha, changed form) before every submission.
 */
export function submitProblem(source: Partial<SourceConfig>): string | null {
  const submit = (source.submit ?? {}) as { mode?: string; flow?: string; form_selector?: unknown; form_id?: unknown; fields?: unknown };
  if (submit.mode !== "http") return "sender ikke selv (kun push)";
  const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";
  const hasFields = !!submit.fields && typeof submit.fields === "object" && Object.keys(submit.fields).length > 0;
  if (submit.flow === "form_post") {
    if (!filled(submit.form_selector)) return "mangler formularens CSS-selector";
    if (!hasFields) return "mangler felter at udfylde";
  }
  if (submit.flow === "cf7_form" && !filled(submit.form_id)) return "mangler formularens id (form_id)";
  return null;
}

/** Checked when sources are saved (not when loaded, so an older saved list keeps working). */
export function validateSubmitConfigs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((s: Partial<SourceConfig>, i) => {
    if ((s?.submit as { mode?: string } | undefined)?.mode !== "http") return [];
    const why = submitProblem(s);
    return why ? [`kilde ${i + 1} (${s.name}): “Udfyld og send formularen” ${why}. Udfyld det under 4. Ansøgning, eller vælg kun push.`] : [];
  });
}

export const VALIDATORS: Record<SettingKey, (v: unknown) => string[]> = {
  profile: validateProfile,
  message: validateMessage,
  sources: (v) => [...validateSources(v), ...validateSubmitConfigs(v)],
};
