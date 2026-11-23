import { DEFAULT_CRON, extractListings } from "./adapters";
import { handleApi } from "./api";
import { handleDashboard } from "./dashboard";
import { handleSandbox } from "./sandbox";
import { getSetting, loadSources } from "./settings";
import { dispatch } from "./github";
import { push } from "./notify";
import { matchingRules, newListingPush, type NotifyRule } from "./notifyRules";
import { SOURCES } from "./sources.generated";
import { diff, epochDay, type SourceState } from "./state";
import type { Env, Listing, SourceConfig } from "./types";

const DEFAULT_USER_AGENT = "bolig-agent/0.1 (low-volume personal rental watcher)";
const FAILURE_ALERT_AT = 5; // consecutive failed runs (= minutes) before a push
const FAILURE_REALERT_EVERY = 60;

export interface SourceResult {
  source: string;
  status: "disabled" | "seeded" | "ok" | "error" | "guarded";
  listings?: number;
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
  let listings;
  try {
    const res = await fetcher(source.discover.url, {
      headers: { "User-Agent": env.USER_AGENT ?? DEFAULT_USER_AGENT, Accept: "*/*" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    listings = await extractListings(await res.text(), source, now.toISOString());
    // An empty result almost always means the page changed, not that every listing is gone.
    if (listings.length === 0) throw new Error("no listings parsed");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failures = Number((await env.STATE.get(failKey)) ?? "0") + 1;
    await env.STATE.put(failKey, String(failures));
    if (failures === FAILURE_ALERT_AT || (failures > FAILURE_ALERT_AT && failures % FAILURE_REALERT_EVERY === 0)) {
      await push(env, {
        title: `Lejebolig agent: ${source.name} fejler`,
        message: `${failures} fejl i træk: ${message}`,
        click: source.discover.url,
        tags: ["warning"],
        priority: 4,
      }, fetcher);
    }
    return { source: source.name, status: "error", error: message };
  }

  if ((await env.STATE.get(failKey)) !== null) await env.STATE.delete(failKey);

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
  const rules = result.triggers.length ? await notifyRules(env) : [];
  for (const listing of result.triggers) {
    await notifyNewListing(env, listing, rules, fetcher);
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

/** The Notifikationer tab's rules (profile.notify.rules). A D1 error must never stop the polling. */
async function notifyRules(env: Env): Promise<NotifyRule[]> {
  try {
    const profile = await getSetting<{ notify?: { rules?: unknown } }>(env, "profile");
    const rules = profile?.value?.notify?.rules;
    return Array.isArray(rules) ? (rules as NotifyRule[]) : [];
  } catch (err) {
    console.error(`loading notification rules failed: ${err}`);
    return [];
  }
}

/** "Ny bolig" push for a new listing that matches a rule. Once per listing, also if the dispatch is retried. */
async function notifyNewListing(env: Env, listing: Listing, rules: NotifyRule[], fetcher: typeof fetch) {
  const matched = matchingRules(rules, listing);
  if (!matched.length) return;
  const key = `notified:${listing.source}:${listing.id}`;
  if ((await env.STATE.get(key)) !== null) return;
  await env.STATE.put(key, "1", { expirationTtl: NOTIFIED_TTL });
  try {
    await push(env, newListingPush(listing, matched), fetcher);
  } catch (err) {
    console.error(`new-listing push failed: ${err}`);
  }
}

/** Sources polled on this cron trigger. Each trigger runs as its own invocation (own CPU budget). */
export function sourcesForCron(cron: string | undefined, sources = SOURCES): SourceConfig[] {
  return cron === undefined ? sources : sources.filter((s) => (s.discover.cron ?? DEFAULT_CRON) === cron);
}

export async function runAll(env: Env, now: Date, fetcher: typeof fetch = fetch, sources?: SourceConfig[]) {
  sources ??= await loadSources(env);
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
  return results;
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const sources = sourcesForCron(controller.cron, await loadSources(env));
        await runAll(env, new Date(controller.scheduledTime), fetch, sources);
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
