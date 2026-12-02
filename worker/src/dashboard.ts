import { LANDLORD_STATUSES, setLandlordStatus, upcomingViewings } from "./api";
import { DEMO_SUGGEST_DELAY_MS, demoSuggestion, demoTest, isDemoUrl } from "./demo";
import { dispatchWorkflow } from "./github";
import { ntfyWanted, pushErrorText, pushNtfy, PUSH_ERROR_KEY, PUSH_LAST_ERROR_KEY, PUSH_RETRY_KEY, type PushError } from "./notify";
import { saveSubscription, subscriptions, webPushAll } from "./webpush";
import { pausedUntil } from "./backoff";
import { relayTimes } from "./relay";
import { priceReference } from "./price";
import { TIMEZONES } from "./notifyRules";
import { startSendNow } from "./sendnow";
import { Budget, fillPrices, place, postcodePlace, reverse, snapshotListings, withAgentFacts, type MapListing } from "./geo";
import { envFor, modeFrom, type Mode } from "./mode";
import { ensureTestProfile, runChecks, startTestRun, testRunStatus } from "./sandbox";
import { testSource } from "./sourcetest";
import { clearCookie, isLoggedIn, login } from "./auth";
import {
  getSetting,
  historyVersion,
  isSettingKey,
  loadSources,
  putSetting,
  settingHistory,
  SETTING_KEYS,
  VALIDATORS,
  validateSources,
} from "./settings";
import { CATALOG, CRONS, SOURCES } from "./sources.generated";
import { DEFAULT_CRON } from "./adapters";
import { isOpenNow, type SourceState } from "./state";
import type { Env, SourceConfig } from "./types";


function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

const OUTCOME_BUCKET = `CASE kind
  WHEN 'submitted' THEN 'submitted'
  WHEN 'dry_run' THEN 'dry_run'
  WHEN 'match' THEN 'manual'
  WHEN 'error' THEN 'errors'
  WHEN 'submit_failed' THEN 'errors'
  ELSE 'skipped' END`;

/** When the Worker last checked the websites. Demo and test have no cron of their own. */
async function lastCheck(env: Env, mode: Mode): Promise<string | null> {
  if (mode === "demo") return new Date().toISOString();
  try {
    const row = await env.DB.prepare("SELECT MAX(at) AS at FROM heartbeat WHERE cron NOT LIKE 'relay:%'").first<{ at: string | null }>();
    return row?.at ?? null;
  } catch {
    return null;
  }
}

export async function overview(env: Env, mode: Mode = "live") {
  const sources = await loadSources(env);
  const profile = (await getSetting<{ limits?: { live_sources?: string[]; dry_run?: boolean } }>(env, "profile"))?.value;
  const live = new Set(profile?.limits?.live_sources ?? []);

  const [weekly, totals, rejectedWeekly, scores, timing, bySource, listings, events] = await Promise.all([
    env.DB.prepare(
      `SELECT strftime('%Y-%W', at) AS week, ${OUTCOME_BUCKET} AS bucket, COUNT(*) AS n
       FROM events WHERE at >= date('now', '-84 days') GROUP BY week, bucket ORDER BY week`,
    ).all<{ week: string; bucket: string; n: number }>(),
    env.DB.prepare(
      `SELECT ${OUTCOME_BUCKET.replace(/kind/g, "outcome")} AS bucket, COUNT(*) AS n FROM listings GROUP BY bucket`,
    ).all<{ bucket: string; n: number }>(),
    env.DB.prepare(
      `SELECT strftime('%Y-%W', landlord_status_at) AS week, COUNT(*) AS n FROM listings
       WHERE landlord_status = 'rejected' AND landlord_status_at >= date('now', '-84 days') GROUP BY week`,
    ).all<{ week: string; n: number }>(),
    env.DB.prepare(
      "SELECT MIN(score / 10, 9) AS bin, COUNT(*) AS n FROM listings WHERE score IS NOT NULL GROUP BY bin",
    ).all<{ bin: number; n: number }>(),
    env.DB.prepare(
      `SELECT at, kind, json_extract(data, '$.seconds') AS seconds FROM events
       WHERE kind IN ('submitted', 'dry_run', 'match') AND json_extract(data, '$.seconds') IS NOT NULL
       ORDER BY at DESC LIMIT 200`,
    ).all<{ at: string; kind: string; seconds: number }>(),
    env.DB.prepare(
      `SELECT source, ${OUTCOME_BUCKET.replace(/kind/g, "outcome")} AS bucket, COUNT(*) AS n
       FROM listings GROUP BY source, bucket`,
    ).all<{ source: string; bucket: string; n: number }>(),
    env.DB.prepare(
      `SELECT source, id, url, title, address, zip, city, rent, total_rent, m2, rooms, detected_at, outcome,
              score, reason, submitted_at, landlord_status, landlord_status_at, updated_at, image, available_from, starred, dismissed,
              (SELECT json_extract(e.data, '$.seconds') FROM events e
                WHERE e.source = listings.source AND e.listing_id = listings.id AND e.kind = listings.outcome
                ORDER BY e.seq DESC LIMIT 1) AS seconds,
              (SELECT json_extract(e.data, '$.template') FROM events e
                WHERE e.source = listings.source AND e.listing_id = listings.id AND json_extract(e.data, '$.template') IS NOT NULL
                ORDER BY e.seq DESC LIMIT 1) AS template
       FROM listings ORDER BY updated_at DESC LIMIT 300`,
    ).all(),
    env.DB.prepare(
      `SELECT e.at, e.source, e.listing_id, e.kind, l.title, l.url FROM events e
       LEFT JOIN listings l ON l.source = e.source AND l.id = e.listing_id ORDER BY e.seq DESC LIMIT 60`,
    ).all(),
  ]);

  const relayed = await relayTimes(env);
  const active = await Promise.all(
    sources.map(async (s) => {
      const state = await env.STATE.get<SourceState>(`state:${s.name}`, "json");
      const entries = Object.values(state ?? {});
      const failures = Number((await env.STATE.get(`fail:${s.name}`)) ?? "0");
      const paused_until = mode === "live" ? await pausedUntil(env, s.name) : null;
      return {
        source: s.name,
        landlord: s.landlord,
        enabled: s.enabled,
        url: s.discover.url,
        cron: s.discover.cron ?? DEFAULT_CRON,
        mode: (s.submit as { mode?: string } | undefined)?.mode ?? "manual",
        live: live.has(s.name),
        known: entries.length,
        open: entries.filter(isOpenNow).length,
        failures,
        paused_until,
        via: s.discover.via === "github" ? "github" : "worker",
        relayed_at: relayed.get(s.name) ?? null, // when GitHub last posted the page (via: github)
      };
    }),
  );

  const t: Record<string, number> = {};
  for (const r of totals.results) t[r.bucket] = r.n;
  const statusCounts = await env.DB.prepare(
    "SELECT landlord_status AS s, COUNT(*) AS n FROM listings WHERE landlord_status IS NOT NULL GROUP BY s",
  ).all<{ s: string; n: number }>();
  for (const r of statusCounts.results) t[`status_${r.s}`] = r.n;

  return {
    mode,
    enabled: (await env.STATE.get("ENABLED")) !== "false",
    // Medians of rent per m² per postcode, for the price check on the cards and in the sheet.
    price_ref: await priceReference(env).catch(() => null),
    // A push ntfy refused (live only); cleared by the next push that gets through.
    push_error: mode === "live" ? await pushError(env) : null,
    push_waiting: mode === "live" ? ((await env.STATE.get<unknown[]>(PUSH_RETRY_KEY, "json")) ?? []).length : 0,
    totals: t,
    active,
    weekly: weekly.results,
    rejected_weekly: rejectedWeekly.results,
    scores: scores.results,
    timing: timing.results,
    by_source: bySource.results,
    listings: listings.results,
    events: events.results,
    viewings: await upcomingViewings(env, new Date()),
    last_check: await lastCheck(env, mode),
    dry_run: profile?.limits?.dry_run !== false,
    force_dry_run: env.FORCE_DRY_RUN === "true",
  };
}

interface UiContext {
  mode: Mode;
  /** The public /demo: GET only. */
  readonly: boolean;
  /** The live Env: only for GitHub dispatches and the read-only source checks. */
  liveEnv: Env;
}

async function handleUiApi(request: Request, env: Env, url: URL, now: Date, ctx: UiContext): Promise<Response> {
  if (ctx.readonly && request.method !== "GET") return json({ error: "den offentlige demo kan kun vises, ikke ændres" }, 403);
  if (request.method !== "GET" && request.headers.get("X-Bolig-Agent") !== "1") {
    return json({ error: "missing X-Bolig-Agent header" }, 403);
  }
  const path = url.pathname.replace(/^(\/demo)?\/ui\/api/, "");
  const { mode } = ctx;

  if (path === "/overview" && request.method === "GET") return json({ ...(await overview(env, mode)), readonly: ctx.readonly });

  if (path === "/settings" && request.method === "GET") {
    const out: Record<string, unknown> = { crons: CRONS, default_sources: SOURCES, catalog: CATALOG };
    for (const key of SETTING_KEYS) out[key] = await getSetting(env, key);
    return json(out);
  }

  const settingMatch = path.match(/^\/settings\/([a-z]+)(\/history|\/rollback)?$/);
  if (settingMatch && isSettingKey(settingMatch[1])) {
    const key = settingMatch[1];
    if (!settingMatch[2] && request.method === "PUT") {
      const body = (await request.json()) as { value: unknown };
      const errors = VALIDATORS[key](body.value);
      if (errors.length) return json({ ok: false, errors }, 422);
      const version = await putSetting(env, key, body.value, mode === "live" ? "dashboard" : `dashboard (${mode})`, now);
      return json({ ok: true, version });
    }
    if (settingMatch[2] === "/history" && request.method === "GET") return json(await settingHistory(env, key));
    if (settingMatch[2] === "/rollback" && request.method === "POST") {
      const { version } = (await request.json()) as { version: number };
      const value = await historyVersion(env, key, Number(version));
      if (value === null) return json({ ok: false, errors: ["versionen findes ikke"] }, 404);
      const errors = VALIDATORS[key](value);
      if (errors.length) return json({ ok: false, errors }, 422);
      return json({ ok: true, version: await putSetting(env, key, value, `rollback to v${version}`, now) });
    }
  }

  if (path === "/notify/topic" && request.method === "GET") {
    // The topic works like a password; only the signed-in owner sees it, and only in live mode.
    if (mode !== "live" || ctx.readonly) return json({ topic: null });
    const last = await env.STATE.get<PushError>(PUSH_LAST_ERROR_KEY, "json");
    return json({ topic: env.NTFY_TOPIC ?? null, server: env.NTFY_SERVER ?? "https://ntfy.sh", token: !!env.NTFY_TOKEN,
      error: await pushError(env), last_error: last ? { ...last, text: pushErrorText(last) } : null,
      waiting: ((await env.STATE.get<unknown[]>(PUSH_RETRY_KEY, "json")) ?? []).length });
  }

  if (path === "/notify/test" && request.method === "POST") {
    if (mode !== "live") return json({ ok: false, errors: ["testbeskeden kan kun sendes i Live-tilstand"] }, 403);
    const devices = (await subscriptions(env)).length;
    const ntfyOn = await ntfyWanted(env);
    if (!devices && !ntfyOn) return json({ ok: false, errors: ["slå push til på en enhed først (eller sæt NTFY_TOPIC som secret på Workeren)"] }, 409);
    const msg = {
      title: "Lejebolig agent: testbesked",
      message: "Notifikationer virker. Nye boliger, der passer til dine regler, kommer her.",
      tags: ["bell"],
      priority: 3 as const,
    };
    const [web, ntfy] = await Promise.all([
      webPushAll(env, { title: msg.title, body: msg.message, url: "/#settings/notify", tag: "test" }, now),
      ntfyOn ? pushNtfy(env, msg) : Promise.resolve(false),
    ]);
    if (!web && !ntfy) {
      const why = devices ? (await subscriptions(env)).find((d) => d.last_error)?.last_error : null;
      return json({ ok: false, errors: [why ?? (await pushError(env))?.text ?? "ingen tog imod beskeden"] }, 502);
    }
    return json({ ok: true, devices: web, ntfy });
  }

  // Web push to the installed dashboard (src/webpush.ts): the devices, turning push on and off.
  if (path === "/notify/webpush" && request.method === "GET") {
    if (mode !== "live" || ctx.readonly) return json({ public_key: null, devices: [] });
    return json({
      public_key: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : null,
      devices: (await subscriptions(env)).map((d) => ({ endpoint: d.endpoint, label: d.label, created_at: d.created_at,
        last_ok_at: d.last_ok_at, last_error: d.last_error, failures: d.failures })),
      ntfy: { topic: !!env.NTFY_TOPIC, on: await ntfyWanted(env) },
    });
  }
  if (path === "/notify/webpush/subscribe" && request.method === "POST") {
    if (mode !== "live") return json({ ok: false, errors: ["push kan kun slås til i Live-tilstand"] }, 403);
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return json({ ok: false, errors: ["VAPID-nøglerne er ikke sat på Workeren (se README)"] }, 409);
    const error = await saveSubscription(env, await request.json().catch(() => null), now);
    return error ? json({ ok: false, errors: [error] }, 422) : json({ ok: true });
  }
  if (path === "/notify/webpush/remove" && request.method === "POST") {
    if (mode !== "live") return json({ ok: false, errors: ["kun i Live-tilstand"] }, 403);
    const { endpoint } = ((await request.json().catch(() => ({}))) ?? {}) as { endpoint?: unknown };
    if (typeof endpoint !== "string") return json({ ok: false, errors: ["endpoint mangler"] }, 400);
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?1").bind(endpoint).run();
    return json({ ok: true });
  }

  if (path === "/listing" && request.method === "GET") {
    const source = url.searchParams.get("source"), id = url.searchParams.get("id");
    if (!source || !id) return json({ error: "source and id required" }, 400);
    const events = await env.DB.prepare(
      "SELECT at, kind, data FROM events WHERE source = ?1 AND listing_id = ?2 ORDER BY seq",
    )
      .bind(source, id)
      .all<{ at: string; kind: string; data: string | null }>();
    return json(events.results.map((e) => ({ ...e, data: e.data ? JSON.parse(e.data) : null })));
  }

  if (path === "/listings/status" && request.method === "POST") {
    const b = (await request.json()) as { source?: string; id?: string; status?: string | null };
    if (!b.source || !b.id || (b.status !== null && !LANDLORD_STATUSES.includes(String(b.status)))) {
      return json({ error: `status skal være en af ${LANDLORD_STATUSES.join(", ")} eller null` }, 400);
    }
    return json({ ok: await setLandlordStatus(env, b.source, b.id, b.status ?? null, now) });
  }

  if (path === "/apply-now" && request.method === "POST") {
    if (mode !== "live") return json({ ok: false, errors: ["kun i Live-tilstand"] }, 403);
    const b = (await request.json()) as { source?: string; id?: string };
    if (!b.source || !b.id) return json({ ok: false, errors: ["source og id skal angives"] }, 400);
    const r = await startSendNow(env, b.source, b.id);
    return json({ ok: r.ok, message: r.message, errors: r.ok ? undefined : [r.message] }, r.ok ? 200 : r.status);
  }

  if (path === "/listings/mark" && request.method === "POST") {
    const b = (await request.json()) as { source?: string; id?: string; starred?: unknown; dismissed?: unknown };
    const sets: string[] = [];
    const vals: unknown[] = [b.source, b.id];
    for (const k of ["starred", "dismissed"] as const) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== "boolean") return json({ error: `${k} skal være true eller false` }, 400);
      vals.push(b[k] ? 1 : 0);
      sets.push(`${k} = ?${vals.length}`);
    }
    if (!b.source || !b.id || !sets.length) return json({ error: "source, id og starred eller dismissed skal angives" }, 400);
    const r = await env.DB.prepare(`UPDATE listings SET ${sets.join(", ")} WHERE source = ?1 AND id = ?2`).bind(...vals).run();
    return json({ ok: r.meta.changes === 1 });
  }

  if (path === "/active" && request.method === "GET") {
    // Open listings on the followed websites, placed on the map. Live: from the cron's snapshots
    // in D1 (no request to the landlords and little CPU); the background fill adds prices and places.
    // Demo and test use their own listings.
    const profile = (await getSetting<{ country?: string }>(env, "profile"))?.value;
    const country = /^[a-z]{2}$/.test(profile?.country ?? "") ? profile!.country! : "dk";
    let listings: MapListing[], errors: string[] = [], pricePending = 0;
    if (mode === "live") {
      const sources = await loadSources(env);
      const snap = await snapshotListings(env, sources);
      listings = snap.listings;
      // Never fetch a landlord's page from here: say which sites are not read yet or are failing.
      for (const s of snap.missing) errors.push(`${s.landlord || s.name}: ikke tjekket endnu`);
      const clock = new Intl.DateTimeFormat("da-DK", { timeZone: TIMEZONES[country] ?? TIMEZONES.dk, hour: "2-digit", minute: "2-digit" });
      for (const s of sources.filter((x) => x.enabled && !snap.missing.includes(x))) {
        const paused = await pausedUntil(env, s.name);
        if (paused) { errors.push(`${s.landlord || s.name}: siden har bedt om en pause til kl. ${clock.format(new Date(paused)).replace(".", ":")}`); continue; }
        const fails = Number((await env.STATE.get(`fail:${s.name}`)) ?? "0");
        if (fails) errors.push(`${s.landlord || s.name}: siden svarer ikke (${fails} forsøg i træk)`);
      }
      await withAgentFacts(env, listings);
      pricePending = (await fillPrices(env, listings, sources, new Budget(0))).length;
    } else {
      const rows = await env.DB.prepare(
        `SELECT source, id, url, title, address, zip, city, rent, total_rent, m2, rooms, image, outcome, reason FROM listings
         WHERE dismissed = 0 ORDER BY detected_at DESC LIMIT 80`,
      ).all<MapListing>();
      listings = rows.results.map((r) => ({ ...r, landlord: r.source }));
    }
    // Live: only places already found (the background fill looks up the rest).
    // Demo and test: a few postcode look-ups now (their addresses are made up).
    const pending = await place(env, listings, country, new Budget(mode === "live" ? 0 : 3), fetch, mode === "live");
    return json({ listings, pending, price_pending: pricePending, errors, country });
  }

  if (path === "/geo/reverse" && request.method === "GET") {
    const lat = Number(url.searchParams.get("lat")), lon = Number(url.searchParams.get("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: "lat og lon skal være tal" }, 400);
    try { return json(await reverse(env, lat, lon)); } catch (e) { return json({ error: (e as Error).message }, 502); }
  }

  if (path === "/geo/zip" && request.method === "GET") {
    const country = /^[a-z]{2}$/.test(url.searchParams.get("country") ?? "") ? url.searchParams.get("country")! : "dk";
    const codes = (url.searchParams.get("codes") ?? "").split(",").map((c) => c.trim()).filter((c) => /^\d{3,5}$/.test(c)).slice(0, 20);
    const budget = new Budget(4);
    const out: Record<string, { lat: number; lon: number } | null> = {};
    for (const c of codes) { const p = await postcodePlace(env, c, country, budget); if (p !== undefined) out[c] = p; }
    return json(out);
  }

  if (path === "/switch" && request.method === "POST") {
    const { enabled } = (await request.json()) as { enabled: boolean };
    if (enabled) await env.STATE.delete("ENABLED");
    else await env.STATE.put("ENABLED", "false");
    return json({ ok: true, enabled: !!enabled });
  }

  if (path === "/suggest" && request.method === "POST") {
    const { url: target } = (await request.json()) as { url?: string };
    let parsed: URL;
    try {
      parsed = new URL(String(target ?? "").trim());
    } catch {
      return json({ ok: false, errors: ["indsæt en hel adresse, fx https://udlejer.dk/ledige-boliger"] }, 400);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return json({ ok: false, errors: ["kun http(s)-adresser"] }, 400);
    const id = crypto.randomUUID();
    const at = now.toISOString();
    if (mode === "demo") {
      // Demo: a fixed example, shown after a short pretend run. No GitHub run, no LLM.
      await env.DB.prepare(
        "INSERT INTO suggestions (id, url, status, result, created_at, updated_at) VALUES (?1, ?2, 'done', ?3, ?4, ?4)",
      ).bind(id, parsed.toString(), JSON.stringify(demoSuggestion(parsed.toString(), now)), at).run();
      return json({ ok: true, id, demo: true });
    }
    await env.DB.prepare(
      "INSERT INTO suggestions (id, url, status, created_at, updated_at) VALUES (?1, ?2, 'pending', ?3, ?3)",
    ).bind(id, parsed.toString(), at).run();
    const inputs: Record<string, string> = { job_id: id, url: parsed.toString() };
    if (mode === "test") {
      inputs.mode = "test";
      await ensureTestProfile(env, now);
    }
    if (!(await dispatchWorkflow(ctx.liveEnv, "suggest.yml", inputs))) {
      await env.DB.prepare("UPDATE suggestions SET status = 'error', error = ?2, updated_at = ?3 WHERE id = ?1")
        .bind(id, "kunne ikke starte GitHub-kørslen (GITHUB_TOKEN/GITHUB_REPO)", at).run();
    }
    return json({ ok: true, id });
  }

  const suggestMatch = path.match(/^\/suggest\/([0-9a-f-]{36})$/);
  if (suggestMatch && request.method === "GET") {
    const row = await env.DB.prepare("SELECT id, url, status, result, error, created_at, updated_at FROM suggestions WHERE id = ?1")
      .bind(suggestMatch[1])
      .first<{ result: string | null } & Record<string, unknown>>();
    if (!row) return json({ error: "not found" }, 404);
    if (mode === "demo" && now.getTime() - Date.parse(String(row.created_at)) < DEMO_SUGGEST_DELAY_MS) {
      return json({ ...row, status: "running", result: null });
    }
    return json({ ...row, result: row.result ? JSON.parse(row.result) : null });
  }

  if (path === "/test-source" && request.method === "POST") {
    const { source } = (await request.json()) as { source: SourceConfig };
    if (mode === "demo" && isDemoUrl(source?.discover?.url ?? "")) return json(demoTest(now));
    try {
      return json(await testSource(source));
    } catch (e) {
      return json({ ok: false, errors: [(e as Error).message] });
    }
  }

  if (path === "/demo/reset" && request.method === "POST") {
    if (mode !== "demo") return json({ error: "kun i demo" }, 403);
    const ok = await dispatchWorkflow(ctx.liveEnv, "demo.yml", {});
    return json(ok ? { ok } : { ok, errors: ["kunne ikke starte GitHub-kørslen demo (GITHUB_TOKEN/GITHUB_REPO)"] }, ok ? 200 : 502);
  }

  if (path.startsWith("/test/")) {
    if (mode !== "test") return json({ error: "kun i testtilstand" }, 403);
    if (path === "/test/checks" && request.method === "POST") {
      const { real } = (await request.json()) as { real?: boolean };
      return json(await runChecks(ctx.liveEnv, url.origin, !!real, now));
    }
    if (path === "/test/run" && request.method === "POST") {
      const { mock } = (await request.json()) as { mock?: boolean };
      const result = await startTestRun(env, url.origin, mock !== false, now);
      return json(result.ok ? result : { ...result, error: "kunne ikke starte GitHub-kørslen (GITHUB_TOKEN/GITHUB_REPO)" }, result.ok ? 200 : 502);
    }
    if (path === "/test/runs" && request.method === "GET") {
      const runs = await env.DB.prepare("SELECT id, mock, status, error, created_at FROM test_runs ORDER BY created_at DESC LIMIT 10").all();
      return json(runs.results);
    }
    const runMatch = path.match(/^\/test\/run\/([0-9a-f-]{36})$/);
    if (runMatch && request.method === "GET") {
      const status = await testRunStatus(env, runMatch[1]);
      return status ? json(status) : json({ error: "not found" }, 404);
    }
  }

  return json({ error: "not found" }, 404);
}

/**
 * Dashboard routes. The dashboard is on when DASHBOARD_PASSWORD is set (and not
 * switched off with DASHBOARD_ENABLED="false"); otherwise this returns null and
 * the caller answers 404, so a plain ntfy-only setup exposes nothing.
 */
/** Needed by the login page, the public demo and "add to home screen" (fetched without the cookie). */
const PUBLIC_ASSETS = new Set(["/sw.js", "/favicon.svg", "/style.css", "/app.js", "/i18n.js", "/theme.js", "/buy-me-a-coffee.png",
  "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", "/geo/dk-areas.json",
  "/fonts/funnel-display-latin-wght.woff2", "/fonts/funnel-sans-latin-wght.woff2", "/fonts/OFL.txt"]);

export async function handleDashboard(request: Request, env: Env, now = new Date()): Promise<Response | null> {
  if (env.DASHBOARD_ENABLED === "false" || !env.DASHBOARD_PASSWORD || !env.ASSETS) return null;
  const url = new URL(request.url);

  if (url.pathname === "/login") {
    if (request.method === "POST") {
      const result = await login(request, env, now);
      if (result.ok) return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": result.cookie } });
      const reason = { 400: "empty", 401: "wrong", 429: "locked", 503: "unset" }[result.status];
      return new Response(null, { status: 303, headers: { Location: `/login?e=${reason}` } });
    }
    // Asset routing maps /login to login.html (asking for /login.html would redirect back here).
    return env.ASSETS.fetch(new Request(new URL("/login", url), { headers: request.headers }));
  }
  if (PUBLIC_ASSETS.has(url.pathname)) {
    // public: needed by the login page and the public demo. no-store so a deploy shows at once.
    return withPageHeaders(await env.ASSETS.fetch(request), url.pathname);
  }
  // Public, read-only demo: synthetic data from the demo database, no login.
  if (url.pathname === "/demo" || url.pathname === "/demo/") {
    return withPageHeaders(await env.ASSETS.fetch(new Request(new URL("/", url), { headers: request.headers })));
  }
  if (url.pathname.startsWith("/demo/ui/api/")) {
    if (!env.DEMO_DB) return json({ error: "demo er ikke sat op" }, 404);
    return handleUiApi(request, envFor(env, "demo"), url, now, { mode: "demo", readonly: true, liveEnv: env });
  }
  if (url.pathname === "/logout" && request.method === "POST") {
    return new Response(null, { status: 303, headers: { Location: "/login", "Set-Cookie": clearCookie() } });
  }

  const loggedIn = await isLoggedIn(request, env, now);
  if (url.pathname.startsWith("/ui/api/")) {
    if (!loggedIn) return json({ error: "login required" }, 401);
    const mode = modeFrom(request);
    let modeEnv: Env;
    try {
      modeEnv = envFor(env, mode);
    } catch (e) {
      return json({ error: (e as Error).message }, 503);
    }
    return handleUiApi(request, modeEnv, url, now, { mode, readonly: false, liveEnv: env });
  }
  if (!loggedIn) return new Response(null, { status: 303, headers: { Location: "/login" } });
  return withPageHeaders(await env.ASSETS.fetch(request));
}

function withPageHeaders(res: Response, path = ""): Response {
  const headers = new Headers(res.headers);
  // The map's boundary file is large and only changes with a deploy; everything else is fetched fresh.
  headers.set("Cache-Control", path.startsWith("/geo/") || path.startsWith("/fonts/") ? "public, max-age=86400" : "no-store");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(res.body, { status: res.status, headers });
}

/** The last push ntfy refused, with a plain explanation, or null. */
async function pushError(env: Env): Promise<(PushError & { text: string }) | null> {
  const e = await env.STATE.get<PushError>(PUSH_ERROR_KEY, "json");
  return e ? { ...e, text: pushErrorText(e) } : null;
}
