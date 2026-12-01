import { push } from "./notify";
import { receiveRelay, receiveRelayPage, relayTargets } from "./relay";
import { startSendNow, verifyApplyLink } from "./sendnow";
import { envFor, modeFrom, type Mode } from "./mode";
import { getSetting, isSettingKey, loadSources, putSetting, VALIDATORS } from "./settings";
import { testSource } from "./sourcetest";
import type { SourceConfig } from "./types";
import type { Env } from "./types";

/** Calendar day in Copenhagen (YYYY-MM-DD), used for the daily submission limit. */
export function copenhagenDay(date: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen" }).format(date);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function authorized(request: Request, env: Env): boolean {
  const header = request.headers.get("Authorization") ?? "";
  return !!env.AGENT_TOKEN && header === `Bearer ${env.AGENT_TOKEN}`;
}

interface ListingRef {
  source: string;
  id: string;
}

function isRef(v: unknown): v is ListingRef {
  const r = v as ListingRef;
  return !!r && typeof r.source === "string" && typeof r.id === "string" && r.source !== "" && r.id !== "";
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
/** First photo for the dashboard's listing card: only an http(s) URL is kept. */
const firstImage = (v: unknown) => {
  const first = Array.isArray(v) ? v[0] : v;
  return typeof first === "string" && /^https?:\/\//i.test(first) && first.length <= 1000 ? first : null;
};

export type ClaimResult =
  | { ok: true }
  | { ok: false; reason: "disabled" | "duplicate" | "daily_limit" | "slot_taken" };

/**
 * Reserves the right to submit one application. Atomic: the insert only happens
 * if the listing has no submission yet and today's count is below the limit,
 * so two concurrent runs can never both get `ok`.
 */
export async function claim(
  env: Env,
  ref: ListingRef,
  maxPerDay: number,
  now: Date,
  viewingAt: string | null = null,
): Promise<ClaimResult> {
  if ((await env.STATE.get("ENABLED")) === "false") return { ok: false, reason: "disabled" };
  const day = copenhagenDay(now);
  const result = await env.DB.prepare(
    `INSERT INTO submissions (source, listing_id, claimed_at, day, status, viewing_at)
     SELECT ?1, ?2, ?3, ?4, 'claimed', ?6
     WHERE (SELECT COUNT(*) FROM submissions WHERE day = ?4 AND status IN ('claimed', 'sent')) < ?5
       AND (?6 IS NULL OR NOT EXISTS (
         SELECT 1 FROM submissions WHERE viewing_at = ?6 AND status IN ('claimed', 'sent')))
     ON CONFLICT (source, listing_id) DO NOTHING`,
  )
    .bind(ref.source, ref.id, now.toISOString(), day, maxPerDay, viewingAt)
    .run();
  if (result.meta.changes === 1) return { ok: true };
  const existing = await env.DB.prepare("SELECT 1 FROM submissions WHERE source = ?1 AND listing_id = ?2")
    .bind(ref.source, ref.id)
    .first();
  if (existing) return { ok: false, reason: "duplicate" };
  if (viewingAt) {
    const taken = await env.DB.prepare(
      "SELECT 1 FROM submissions WHERE viewing_at = ?1 AND status IN ('claimed', 'sent')",
    )
      .bind(viewingAt)
      .first();
    if (taken) return { ok: false, reason: "slot_taken" };
  }
  return { ok: false, reason: "daily_limit" };
}

/** Upcoming booked viewings (claimed or sent), for picking a free time. */
export async function upcomingViewings(env: Env, now: Date) {
  const rows = await env.DB.prepare(
    `SELECT s.viewing_at, s.source, s.listing_id, s.status, l.title, l.address, l.url
     FROM submissions s LEFT JOIN listings l ON l.source = s.source AND l.id = s.listing_id
     WHERE s.viewing_at IS NOT NULL AND s.viewing_at >= ?1 AND s.status IN ('claimed', 'sent')
     ORDER BY s.viewing_at`,
  )
    .bind(now.toISOString())
    .all<{ viewing_at: string; source: string; listing_id: string; status: string; title: string | null; address: string | null; url: string | null }>();
  return rows.results;
}

export async function finishSubmission(
  env: Env,
  ref: ListingRef,
  status: "sent" | "failed",
  detail: string | null,
  now: Date,
): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE submissions SET status = ?3, detail = ?4, finished_at = ?5
     WHERE source = ?1 AND listing_id = ?2 AND status = 'claimed'`,
  )
    .bind(ref.source, ref.id, status, detail, now.toISOString())
    .run();
  if (status === "sent") {
    await env.DB.prepare("UPDATE listings SET submitted_at = ?3 WHERE source = ?1 AND id = ?2")
      .bind(ref.source, ref.id, now.toISOString())
      .run();
  }
  return result.meta.changes === 1;
}

export interface EventBody {
  listing: Record<string, unknown> & ListingRef;
  kind: string;
  at?: string;
  score?: number | null;
  reason?: string | null;
  data?: unknown;
}

export async function recordEvent(env: Env, body: EventBody, now: Date): Promise<void> {
  const l = body.listing;
  const at = str(body.at) ?? now.toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO listings (source, id, url, title, address, zip, city, rent, total_rent, m2, rooms,
                             detected_at, outcome, score, reason, updated_at, image, available_from)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
       ON CONFLICT (source, id) DO UPDATE SET
         url = excluded.url, title = excluded.title, address = excluded.address, zip = excluded.zip,
         city = excluded.city, rent = excluded.rent, total_rent = COALESCE(excluded.total_rent, listings.total_rent),
         m2 = excluded.m2, rooms = excluded.rooms,
         detected_at = COALESCE(listings.detected_at, excluded.detected_at),
         outcome = excluded.outcome, score = COALESCE(excluded.score, listings.score),
         reason = excluded.reason, updated_at = excluded.updated_at,
         image = COALESCE(excluded.image, listings.image),
         available_from = COALESCE(excluded.available_from, listings.available_from)`,
    ).bind(
      l.source, l.id, str(l.url), str(l.title), str(l.address), str(l.zip), str(l.city),
      num(l.rent), num(l.total_rent), num(l.m2), num(l.rooms), str(l.detected_at),
      body.kind, num(body.score), str(body.reason), at, firstImage(l.images), str(l.available_from),
    ),
    env.DB.prepare("INSERT INTO events (at, source, listing_id, kind, data) VALUES (?1, ?2, ?3, ?4, ?5)").bind(
      at, l.source, l.id, body.kind, body.data === undefined ? null : JSON.stringify(body.data),
    ),
  ]);
}

/** Routes /api/*. Returns null for other paths. */
export const LANDLORD_STATUSES = ["applied_manually", "viewing", "offer", "rejected", "declined"];

/** Sets (or clears, with null) the landlord's answer for a listing. */
export async function setLandlordStatus(env: Env, source: string, id: string, status: string | null, at: Date) {
  const r = await env.DB.prepare(
    "UPDATE listings SET landlord_status = ?3, landlord_status_at = ?4 WHERE source = ?1 AND id = ?2",
  )
    .bind(source, id, status, status ? at.toISOString() : null)
    .run();
  return r.meta.changes === 1;
}

/** Empties a demo/test database and its KV keys (never called for live). */
export async function resetModeData(env: Env): Promise<void> {
  await env.DB.batch(
    ["listings", "events", "submissions", "settings", "settings_history", "suggestions", "test_runs", "sandbox_requests"].map(
      (t) => env.DB.prepare(`DELETE FROM ${t}`),
    ),
  );
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
}

/** Optional `at` (ISO) lets demo data be backdated; anything else uses the Worker's clock. */
function whenOf(body: Record<string, unknown>, now: Date): Date {
  const at = typeof body.at === "string" ? Date.parse(body.at) : NaN;
  return Number.isNaN(at) ? now : new Date(at);
}

/**
 * Routes /api/*. Returns null for other paths. The agent sends X-Bolig-Mode; demo and
 * test requests only ever see their own database (see mode.ts). A few endpoints that
 * write settings or seed data exist only for demo/test and answer 403 in live mode.
 */
export async function handleApi(request: Request, liveEnv: Env, now = new Date()): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return null;
  // The push button "Send ansøgning": authorised by its signed, expiring link, not the bearer token.
  const applyNow = url.pathname.match(/^\/api\/apply-now\/([A-Za-z0-9_.-]{20,600})$/);
  if (applyNow && request.method === "POST") {
    const who = await verifyApplyLink(liveEnv.AGENT_TOKEN, applyNow[1], now);
    if (typeof who === "string") return json({ ok: false, error: who }, 403);
    const r = await startSendNow(liveEnv, who.source, who.id);
    return json({ ok: r.ok, message: r.message }, r.status);
  }
  if (!authorized(request, liveEnv)) return json({ error: "unauthorized" }, 401);
  const mode: Mode = modeFrom(request);
  let env: Env;
  try {
    env = envFor(liveEnv, mode);
  } catch (e) {
    return json({ error: (e as Error).message }, 503);
  }
  const sandboxOnly = () => json({ error: `only allowed in demo or test mode, not ${mode}` }, 403);

  // List pages that GitHub Actions fetches for the Worker (src/relay.ts, .github/workflows/poll.yml).
  if (url.pathname === "/api/relay" && request.method === "GET") {
    if (mode !== "live") return json({ sources: [], pages: [] });
    return json(await relayTargets(env, now));
  }
  const relayPage = url.pathname.match(/^\/api\/relay\/([a-z0-9_-]{1,60})\/page$/);
  if (relayPage && request.method === "POST") {
    if (mode !== "live") return sandboxOnly();
    const facts = await receiveRelayPage(env, relayPage[1], request);
    return facts ? json(facts) : json({ error: "not a listing page fetched via GitHub" }, 404);
  }
  const relay = url.pathname.match(/^\/api\/relay\/([a-z0-9_-]{1,60})$/);
  if (relay && request.method === "POST") {
    if (mode !== "live") return sandboxOnly();
    const result = await receiveRelay(env, relay[1], request, now);
    return result ? json(result) : json({ error: "not a source fetched via GitHub" }, 404);
  }
  if (url.pathname === "/api/config" && request.method === "GET") {
    // Read-only for the agent. null means "not set in the dashboard": use secrets/repo files.
    const [profile, message] = await Promise.all([getSetting(env, "profile"), getSetting(env, "message")]);
    return json({ mode, profile: profile?.value ?? null, message: message?.value ?? null, sources: await loadSources(env) });
  }
  if (url.pathname === "/api/viewings" && request.method === "GET") {
    return json({ viewings: (await upcomingViewings(env, now)).map((v) => v.viewing_at) });
  }
  const settingPut = url.pathname.match(/^\/api\/settings\/([a-z]+)$/);
  if (settingPut && request.method === "PUT") {
    if (mode === "live") return sandboxOnly();
    const key = settingPut[1];
    if (!isSettingKey(key)) return json({ error: "unknown setting" }, 404);
    const { value } = (await request.json()) as { value: unknown };
    const errors = VALIDATORS[key](value);
    if (errors.length) return json({ ok: false, errors }, 422);
    return json({ ok: true, version: await putSetting(env, key, value, `agent (${mode})`, now) });
  }
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  const when = whenOf(body, now);

  switch (url.pathname) {
    case "/api/claim": {
      const max = num(body.max_per_day);
      if (!isRef(body) || max === null) return json({ error: "source, id and max_per_day required" }, 400);
      const viewingAt = typeof body.viewing_at === "string" && !Number.isNaN(Date.parse(body.viewing_at)) ? body.viewing_at : null;
      return json(await claim(env, body, max, when, viewingAt));
    }
    case "/api/submission": {
      if (!isRef(body) || (body.status !== "sent" && body.status !== "failed")) {
        return json({ error: "source, id and status (sent|failed) required" }, 400);
      }
      const updated = await finishSubmission(env, body, body.status, str(body.detail), when);
      return json({ ok: updated });
    }
    case "/api/test-source": {
      // Lets the suggester (GitHub Actions) check its own proposal with the real extractor.
      if (!body.source || typeof body.source !== "object") return json({ error: "source required" }, 400);
      return json(await testSource(body.source as SourceConfig));
    }
    case "/api/suggestion": {
      const id = str(body.id), status = str(body.status);
      if (!id || (status !== "done" && status !== "error" && status !== "running")) {
        return json({ error: "id and status (running|done|error) required" }, 400);
      }
      const r = await env.DB.prepare(
        "UPDATE suggestions SET status = ?2, result = COALESCE(?3, result), error = ?4, updated_at = ?5 WHERE id = ?1",
      )
        .bind(id, status, body.result === undefined ? null : JSON.stringify(body.result), str(body.error), now.toISOString())
        .run();
      return json({ ok: r.meta.changes === 1 });
    }
    case "/api/push": {
      // The agent's pushes (agent/notify.py): sent from here to the devices with web push, and to ntfy.
      const p = body as { title?: unknown; message?: unknown; click?: unknown; tags?: unknown; priority?: unknown; actions?: unknown; listing?: unknown };
      if (typeof p.title !== "string" || typeof p.message !== "string" || p.title.length > 300 || p.message.length > 4000) {
        return json({ error: "title and message required" }, 400);
      }
      const l = p.listing as { source?: unknown; id?: unknown } | null | undefined;
      const prio = Number(p.priority);
      const ok = await push(env, {
        title: p.title, message: p.message,
        click: typeof p.click === "string" ? p.click : undefined,
        tags: Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === "string").slice(0, 5) : undefined,
        priority: ([1, 2, 3, 4, 5] as const).find((x) => x === prio) ?? 3,
        actions: Array.isArray(p.actions) ? p.actions.slice(0, 3) : undefined,
        listing: l && typeof l.source === "string" && typeof l.id === "string" ? { source: l.source, id: l.id } : null,
      }, fetch, now);
      return json({ ok });
    }
    case "/api/event": {
      if (!isRef(body.listing) || typeof body.kind !== "string") {
        return json({ error: "listing {source, id} and kind required" }, 400);
      }
      await recordEvent(env, body as unknown as EventBody, now);
      return json({ ok: true });
    }
    case "/api/listing-status": {
      if (mode === "live") return sandboxOnly();
      const status = body.status === null ? null : str(body.status);
      if (!isRef(body) || (status !== null && !LANDLORD_STATUSES.includes(status))) {
        return json({ error: `source, id and status (${LANDLORD_STATUSES.join("|")}) required` }, 400);
      }
      return json({ ok: await setLandlordStatus(env, body.source, body.id, status, when) });
    }
    case "/api/demo/reset": {
      if (mode !== "demo") return json({ error: "only allowed in demo mode" }, 403);
      await resetModeData(env);
      return json({ ok: true });
    }
    case "/api/demo/state": {
      if (mode !== "demo") return json({ error: "only allowed in demo mode" }, 403);
      const source = str(body.source), open = num(body.open), known = num(body.known);
      if (!source || open === null || known === null || open > known || known > 1000) {
        return json({ error: "source, open <= known <= 1000 required" }, 400);
      }
      const day = Math.floor(now.getTime() / 86_400_000);
      const state = Object.fromEntries(Array.from({ length: known }, (_, i) => [`demo-${i}`, [i < open ? 1 : 0, day]]));
      await env.STATE.put(`state:${source}`, JSON.stringify(state));
      return json({ ok: true });
    }
    default:
      return json({ error: "not found" }, 404);
  }
}
