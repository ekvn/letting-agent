import { pausedUntil } from "./backoff";
import { dispatchWorkflow } from "./github";
import type { DetailConfig } from "./detail";
import { Budget, detailUrl, fillPrices, readListingPage, snapshotListings, withAgentFacts } from "./geo";
import { recordFailure, runSource, viaGithub, type SourceResult } from "./index";
import { DEFAULT_USER_AGENT } from "./useragent";
import { loadSources } from "./settings";
import type { Env, SourceConfig } from "./types";

/**
 * List pages fetched by GitHub Actions for the Worker (discover.via: "github").
 *
 * Some sites limit requests per IP address, and a Worker sends from Cloudflare addresses that
 * many others share: Heimstaden's firewall (Wordfence) answers them 503 "Exceeded the maximum
 * number of requests per minute for crawlers" while the same page loads fine elsewhere. For such
 * a site, .github/workflows/poll.yml fetches the list page every 10 minutes with the same
 * User-Agent and posts it here, and the Worker handles it exactly like a page it fetched itself
 * (new listings, pushes, map, a pause the site asks for). Live mode only.
 */
export const RELAY_STALE_MINUTES = 45;
/** How often the Worker starts the fetch (GitHub's own timer is unreliable: a new schedule ran 0 times in 2 hours). */
export const RELAY_EVERY_MINUTES = 10;
const KICK = "relay:kick"; // heartbeat row: when the Worker last started poll.yml
const beatKey = (source: string) => `relay:${source}`;

/** Listing pages read per run for the map's missing prices (rent and aconto), per site. */
export const RELAY_PAGES = 3;

/**
 * GET /api/relay: what the workflow should fetch now (sites that asked for a pause are left out):
 * each site's list page, and a few listing pages whose price the map is missing (the Worker cannot
 * read them itself, for the same reason it cannot read the list).
 */
export async function relayTargets(env: Env, now = new Date()) {
  const none = { sources: [] as { name: string; url: string; user_agent: string }[], pages: [] as { source: string; id: string; url: string }[] };
  if ((await env.STATE.get("ENABLED")) === "false") return none;
  const relayed: SourceConfig[] = [];
  for (const s of (await loadSources(env)).filter((x) => x.enabled && viaGithub(x))) {
    if (!(await pausedUntil(env, s.name, now))) relayed.push(s);
  }
  const user_agent = env.USER_AGENT ?? DEFAULT_USER_AGENT;
  const out = { sources: relayed.map((s) => ({ name: s.name, url: s.discover.url, user_agent })), pages: none.pages };
  if (!relayed.length) return out;
  const { listings } = await snapshotListings(env, relayed);
  await withAgentFacts(env, listings);
  const waiting = await fillPrices(env, listings, relayed, new Budget(0)); // nothing fetched: only says which are missing
  for (const s of relayed) {
    const cfg = s.detail as DetailConfig | undefined;
    if (!cfg) continue;
    for (const l of waiting.filter((w) => w.source === s.name).slice(0, RELAY_PAGES)) {
      out.pages.push({ source: s.name, id: l.id, url: detailUrl(cfg, l.url, l.id) });
    }
  }
  return out;
}

/** POST /api/relay/<source>/page: a listing page GitHub fetched (X-Relay-Id), read like the Worker's own fill would. */
export async function receiveRelayPage(env: Env, name: string, request: Request) {
  const source = (await loadSources(env)).find((s) => s.name === name && s.enabled && viaGithub(s));
  const cfg = source?.detail as DetailConfig | undefined;
  const id = request.headers.get("X-Relay-Id") ?? "";
  if (!source || !cfg || !id) return null;
  const page = await relayedResponse(request);
  return readListingPage(env, name, id, "", cfg, (async () => {
    if (!page) throw new Error("GitHub kunne ikke hente siden");
    return page;
  }) as typeof fetch);
}

/** The site's answer as GitHub got it: X-Relay-Status, X-Relay-Retry-After and the body. Null when GitHub got no answer. */
async function relayedResponse(request: Request): Promise<Response | null> {
  const status = Number(request.headers.get("X-Relay-Status") ?? "0");
  if (!(status >= 200 && status <= 599)) return null;
  const headers = new Headers();
  const retry = request.headers.get("X-Relay-Retry-After");
  if (retry) headers.set("Retry-After", retry);
  return new Response(status === 204 || status === 304 ? null : await request.text(), { status, headers });
}

/**
 * POST /api/relay/<source>: the page GitHub fetched. X-Relay-Status is the site's HTTP status
 * (0 when GitHub could not reach it), X-Relay-Retry-After its Retry-After header.
 */
export async function receiveRelay(env: Env, name: string, request: Request, now: Date, fetcher: typeof fetch = fetch): Promise<SourceResult | null> {
  const source = (await loadSources(env)).find((s) => s.name === name && s.enabled && viaGithub(s));
  if (!source) return null;
  await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES (?1, ?2) ON CONFLICT (cron) DO UPDATE SET at = excluded.at")
    .bind(beatKey(name), now.toISOString()).run();
  const page = await relayedResponse(request);
  if (!page) {
    const message = "GitHub kunne ikke hente siden";
    await recordFailure(env, source, message, now, fetcher);
    return { source: name, status: "error", error: message };
  }
  // The same handling as a page the Worker fetched itself; every other request goes out as usual.
  const relayed = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === source.discover.url ? page : fetcher(input, init)) as typeof fetch;
  return runSource(env, source, now, relayed);
}

/**
 * Run by the 5-minute cron: starts .github/workflows/poll.yml (workflow_dispatch, like the agent's
 * apply.yml) when a site fetched via GitHub is due, at most every RELAY_EVERY_MINUTES. Nothing is
 * started when the agent is off, no site needs it, or every such site has asked for a pause.
 */
export async function kickRelays(env: Env, sources: SourceConfig[], now: Date, fetcher: typeof fetch = fetch): Promise<boolean> {
  if ((await env.STATE.get("ENABLED")) === "false") return false;
  const relayed = sources.filter((s) => s.enabled && viaGithub(s));
  const due: SourceConfig[] = [];
  for (const s of relayed) if (!(await pausedUntil(env, s.name, now))) due.push(s);
  if (!due.length) return false;
  const rows = await env.DB.prepare("SELECT cron, at FROM heartbeat WHERE cron LIKE 'relay:%'").all<{ cron: string; at: string }>();
  const at = new Map(rows.results.map((r) => [r.cron, Date.parse(r.at)]));
  const since = (key: string) => (now.getTime() - (at.get(key) ?? 0)) / 60_000;
  // Started recently (the run may still be going), or every due site was fetched recently: wait.
  if (since(KICK) < RELAY_EVERY_MINUTES - 1) return false;
  if (due.every((s) => since(`relay:${s.name}`) < RELAY_EVERY_MINUTES - 1)) return false;
  if (!(await dispatchWorkflow(env, "poll.yml", {}, fetcher))) return false;
  await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES (?1, ?2) ON CONFLICT (cron) DO UPDATE SET at = excluded.at")
    .bind(KICK, now.toISOString()).run();
  return true;
}

/** When GitHub last posted each relayed site's page (ISO time), for the dashboard. */
export async function relayTimes(env: Env): Promise<Map<string, string>> {
  const rows = await env.DB.prepare("SELECT cron, at FROM heartbeat WHERE cron LIKE 'relay:%' AND cron <> ?1").bind(KICK).all<{ cron: string; at: string }>();
  return new Map(rows.results.map((r) => [r.cron.slice(beatKey("").length), r.at]));
}

/**
 * Run by the 5-minute cron: a relayed site that GitHub has not posted for a while counts as a
 * failed check, so the usual failure push tells the user (scheduled workflows can stop, e.g.
 * GitHub turns them off after 60 days without activity in the repository).
 */
export async function checkRelays(env: Env, sources: SourceConfig[], now: Date, fetcher: typeof fetch = fetch) {
  if ((await env.STATE.get("ENABLED")) === "false") return;
  const relayed = sources.filter((s) => s.enabled && viaGithub(s));
  if (!relayed.length) return;
  const times = await relayTimes(env);
  for (const s of relayed) {
    if (await pausedUntil(env, s.name, now)) continue;
    const at = times.get(s.name);
    const minutes = at ? (now.getTime() - Date.parse(at)) / 60_000 : Infinity;
    if (minutes <= RELAY_STALE_MINUTES) continue;
    await recordFailure(env, s, at ? `GitHub har ikke hentet siden i ${Math.round(minutes)} min` : "GitHub har ikke hentet siden endnu", now, fetcher);
  }
}
