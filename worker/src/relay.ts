import { pausedUntil } from "./backoff";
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
const beatKey = (source: string) => `relay:${source}`;

/** GET /api/relay: what the workflow should fetch now (sites that asked for a pause are left out). */
export async function relayTargets(env: Env, now = new Date()) {
  if ((await env.STATE.get("ENABLED")) === "false") return [];
  const out: { name: string; url: string; user_agent: string }[] = [];
  for (const s of (await loadSources(env)).filter((x) => x.enabled && viaGithub(x))) {
    if (await pausedUntil(env, s.name, now)) continue;
    out.push({ name: s.name, url: s.discover.url, user_agent: env.USER_AGENT ?? DEFAULT_USER_AGENT });
  }
  return out;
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
  const status = Number(request.headers.get("X-Relay-Status") ?? "0");
  if (!(status >= 200 && status <= 599)) {
    const message = "GitHub kunne ikke hente siden";
    await recordFailure(env, source, message, now, fetcher);
    return { source: name, status: "error", error: message };
  }
  const headers = new Headers();
  const retry = request.headers.get("X-Relay-Retry-After");
  if (retry) headers.set("Retry-After", retry);
  const page = new Response(status === 204 || status === 304 ? null : await request.text(), { status, headers });
  // The same handling as a page the Worker fetched itself; every other request goes out as usual.
  const relayed = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === source.discover.url ? page : fetcher(input, init)) as typeof fetch;
  return runSource(env, source, now, relayed);
}

/** When GitHub last posted each relayed site's page (ISO time), for the dashboard. */
export async function relayTimes(env: Env): Promise<Map<string, string>> {
  const rows = await env.DB.prepare("SELECT cron, at FROM heartbeat WHERE cron LIKE 'relay:%'").all<{ cron: string; at: string }>();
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
