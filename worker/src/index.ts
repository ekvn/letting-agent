import { DEFAULT_CRON, extractListings } from "./adapters";
import { handleApi } from "./api";
import { handleDashboard } from "./dashboard";
import { handleSandbox } from "./sandbox";
import { getSetting, loadSources } from "./settings";
import { dispatch } from "./github";
import { push, pushOrQueue, retryPushes } from "./notify";
import { isQuiet, matchingRules, newListingPush, quietPriority, type NotifyPrefs } from "./notifyRules";
import { backfill, BACKFILL_CRON, saveSnapshot } from "./geo";
import { pausedUntil, pauseFor, startPause } from "./backoff";
import { checkRelays, kickRelays } from "./relay";
import { DEFAULT_USER_AGENT } from "./useragent";
import { priceCheck, priceLine, priceReference, type PriceReference } from "./price";
import { SOURCES } from "./sources.generated";
import { diff, epochDay, type SourceState } from "./state";
import type { Env, Listing, SourceConfig } from "./types";

const FAILURE_ALERT_AT = 5; // consecutive failed runs (= minutes) before a push
const FAILURE_REALERT_EVERY = 60;

export interface SourceResult {
  source: string;
  status: "disabled" | "seeded" | "ok" | "error" | "guarded" | "paused";
  listings?: number;
  until?: string; // "paused": when the site's pause ends
  triggered?: string[];
  error?: string;
}

export async function runSource(
  env: Env,
  source: SourceConfig,
  now: Date,
  fetcher: typeof fetch = fetch,
): Promise<SourceResult> {
  const stateKey = `state:${source.name}`;
  const failKey = `fail:${source.name}`;
  // The site asked us to wait (Retry-After): don't ask again until the pause is over.
  const paused = await pausedUntil(env, source.name, now);
  if (paused) return { source: source.name, status: "paused", until: paused };
  let listings;
  try {
    const res = await fetcher(source.discover.url, {
      headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, Accept: "*/*" },
    });
    const pause = pauseFor(res, now);
    if (pause !== null) {
      // Not a failure: no failure count and no failure push, just a polite pause.
      const until = await startPause(env, source.name, pause, now);
      // Earlier answers like this were the same request to wait, not breakage.
      if ((await env.STATE.get(failKey)) !== null) await env.STATE.delete(failKey);
      console.log(`${source.name} asked for a pause (HTTP ${res.status}) until ${until}`);
      return { source: source.name, status: "paused", until };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    listings = await extractListings(await res.text(), source, now.toISOString());
    // An empty result almost always means the page changed, not that every listing is gone.
    if (listings.length === 0) throw new Error("no listings parsed");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordFailure(env, source, message, now, fetcher);
    return { source: source.name, status: "error", error: message };
  }

  if ((await env.STATE.get(failKey)) !== null) await env.STATE.delete(failKey);
  // For the dashboard's map: the open listings, saved only when they change.
  try { await saveSnapshot(env, source.name, listings, now); } catch (err) { console.error(`snapshot failed: ${err}`); }

  const prev = await env.STATE.get<SourceState>(stateKey, "json");
  const result = diff(prev, listings, epochDay(now));
  const max = Number(env.MAX_TRIGGERS_PER_RUN ?? "5");

  if (result.triggers.length > max) {
    // Far more "new" listings than normal: probably an id or markup change.
    // Record them as seen so this does not repeat, but do not apply to any.
    await env.STATE.put(stateKey, JSON.stringify(result.next));
    await push(env, {
      title: `Lejebolig agent: ${source.name} har ${result.triggers.length} nye på én gang`,
      message: "Intet er sendt videre. Tjek kilden og adapteren.",
      click: source.discover.url,
      tags: ["warning"],
      priority: 4,
    }, fetcher);
    return { source: source.name, status: "guarded", listings: listings.length };
  }

  const triggered: string[] = [];
  const prefs = result.triggers.length ? await notifyPrefs(env) : null;
  const quiet = prefs ? isQuiet(prefs.notify.quiet_hours, prefs.country, now) : false;
  // The price check's reference, read once per run and only when a push needs it.
  let ref: Promise<PriceReference | null> | null = null;
  const prices = () => (ref ??= priceReference(env).catch((err) => { console.error(`price reference failed: ${err}`); return null; }));
  for (const listing of result.triggers) {
    if (prefs) await notifyNewListing(env, listing, prefs.notify, quiet, now, fetcher, prices);
    if (await dispatch(env, listing, fetcher)) triggered.push(listing.id);
    else {
      // Leave it as not-open so the next run retries the dispatch.
      result.next[listing.id] = [0, epochDay(now)];
      result.changed = true;
    }
  }
  if (result.changed) await env.STATE.put(stateKey, JSON.stringify(result.next));

  return {
    source: source.name,
    status: result.seeded ? "seeded" : "ok",
    listings: listings.length,
    triggered,
  };
}

const NOTIFIED_TTL = 14 * 24 * 3600;

/** Notification settings (profile.notify) and country. A D1 error must never stop the polling. */
async function notifyPrefs(env: Env): Promise<{ notify: NotifyPrefs; country?: string }> {
  try {
    const profile = await getSetting<{ notify?: NotifyPrefs; country?: string }>(env, "profile");
    const notify = profile?.value?.notify;
    return { notify: notify && typeof notify === "object" ? notify : {}, country: profile?.value?.country };
  } catch (err) {
    console.error(`loading notification settings failed: ${err}`);
    return { notify: {} };
  }
}

/** "Ny bolig" push for a new listing that matches a rule. Once per listing, also if the dispatch is retried. */
async function notifyNewListing(env: Env, listing: Listing, prefs: NotifyPrefs, quiet: boolean, now: Date, fetcher: typeof fetch,
  prices: () => Promise<PriceReference | null>) {
  const matched = matchingRules(prefs.rules, listing);
  if (!matched.length) return;
  const key = `notified:${listing.source}:${listing.id}`;
  if ((await env.STATE.get(key)) !== null) return;
  // Marked once the push is sent or queued: a refused push is sent again by retryPushes.
  try {
    const ref = await prices();
    const price = ref ? priceLine(priceCheck(ref, listing)) : null;
    await pushOrQueue(env, quietPriority(newListingPush(listing, matched, price), quiet), now, fetcher);
  } catch (err) {
    console.error(`new-listing push failed: ${err}`);
  }
  await env.STATE.put(key, "1", { expirationTtl: NOTIFIED_TTL });
}

/** Sources polled on this cron trigger. Each trigger runs as its own invocation (own CPU budget). */
/** Counts a failed check and pushes at 5 in a row, then every 60 (unless the user turned it off). */
export async function recordFailure(env: Env, source: SourceConfig, message: string, now: Date, fetcher: typeof fetch = fetch) {
  const failKey = `fail:${source.name}`;
  const failures = Number((await env.STATE.get(failKey)) ?? "0") + 1;
  await env.STATE.put(failKey, String(failures));
  if (failures === FAILURE_ALERT_AT || (failures > FAILURE_ALERT_AT && failures % FAILURE_REALERT_EVERY === 0)) {
    const prefs = await notifyPrefs(env);
    if (prefs.notify.on_site_errors !== false) {
      await push(env, quietPriority({
        title: `Lejebolig agent: ${source.name} fejler`,
        message: `${failures} fejl i træk: ${message}`,
        click: source.discover.url,
        tags: ["warning"],
        priority: 4,
      }, isQuiet(prefs.notify.quiet_hours, prefs.country, now)), fetcher);
    }
  }
  return failures;
}

/** A source whose list page GitHub Actions fetches for the Worker (src/relay.ts). */
export function viaGithub(s: SourceConfig): boolean { return s.discover.via === "github"; }

export function sourcesForCron(cron: string | undefined, sources = SOURCES): SourceConfig[] {
  const own = sources.filter((s) => !viaGithub(s));
  return cron === undefined ? own : own.filter((s) => (s.discover.cron ?? DEFAULT_CRON) === cron);
}

/** "Last checked" for the dashboard: one D1 row per cron trigger (KV allows too few writes for this). */
async function beat(env: Env, cron: string, now: Date) {
  try {
    await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES (?1, ?2) ON CONFLICT (cron) DO UPDATE SET at = excluded.at")
      .bind(cron, now.toISOString()).run();
  } catch (err) {
    console.error(`heartbeat failed: ${err}`);
  }
}

export async function runAll(env: Env, now: Date, fetcher: typeof fetch = fetch, sources?: SourceConfig[], cron = "manual") {
  sources ??= (await loadSources(env)).filter((s) => !viaGithub(s));
  if ((await env.STATE.get("ENABLED")) === "false") {
    console.log("kill switch: ENABLED=false in KV, skipping run");
    return [];
  }
  const results: SourceResult[] = [];
  for (const source of sources) {
    if (!source.enabled) {
      results.push({ source: source.name, status: "disabled" });
      continue;
    }
    results.push(await runSource(env, source, now, fetcher));
  }
  console.log(JSON.stringify({ at: now.toISOString(), results }));
  await beat(env, cron, now);
  return results;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        if (controller.cron === BACKFILL_CRON) {
          console.log(JSON.stringify({ backfill: await backfill(env) }));
          return;
        }
        const all = await loadSources(env);
        const now = new Date(controller.scheduledTime);
        await runAll(env, now, fetch, sourcesForCron(controller.cron, all), controller.cron);
        // Every minute: pushes ntfy refused earlier.
        if (controller.cron === DEFAULT_CRON) {
          try {
            const r = await retryPushes(env, now);
            if (r.sent || r.waiting) console.log(JSON.stringify({ push_retry: r }));
          } catch (err) { console.error(`push retry failed: ${err}`); }
        }
        // Every 5 minutes: is GitHub still fetching the sites it fetches for us?
        if (controller.cron === "*/5 * * * *") {
          // Start GitHub's fetch for the sites that limit Cloudflare, then check that it keeps arriving.
          try { await kickRelays(env, all, now); } catch (err) { console.error(`starting the GitHub fetch failed: ${err}`); }
          await checkRelays(env, all, now);
        }
      })(),
    );
  },
  async fetch(request, env) {
    return (
      (await handleApi(request, env)) ??
      (await handleSandbox(request, env)) ??
      (await handleDashboard(request, env)) ??
      new Response("Lejebolig agent (Letting Agent) worker\n", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
