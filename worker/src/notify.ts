import { getSetting } from "./settings";
import type { Env } from "./types";
import { openUrl, webPushAll } from "./webpush";

export interface Push {
  title: string;
  message: string;
  click?: string;
  tags?: string[];
  priority?: 1 | 2 | 3 | 4 | 5;
  /** ntfy buttons, e.g. "Send ansøgning" (web push on iOS shows no buttons; a tap opens the listing). */
  actions?: unknown[];
  /** The listing the push is about: a tap on the web push opens it in the dashboard. */
  listing?: { source: string; id: string } | null;
}

/** The last push ntfy refused, shown in the dashboard until a push gets through again. */
export interface PushError { at: string; status: number; error: string }
export const PUSH_ERROR_KEY = "push:error";

/**
 * Sends a push to every device that turned on push in the dashboard (web push, src/webpush.ts)
 * and, unless switched off, via ntfy's JSON API (UTF-8 safe, unlike header-based publishing).
 * Returns whether at least one of them took it.
 *
 * Without NTFY_TOKEN, ntfy.sh counts its daily message quota per IP address, and a Worker sends
 * from Cloudflare addresses that many others share, so the quota can be used up by someone else
 * ("daily message quota reached"). With an access token from a (free) ntfy account the quota is
 * counted for that account.
 */
export async function push(env: Env, msg: Push, fetcher: typeof fetch = fetch, now = new Date()): Promise<boolean> {
  const [web, ntfy] = await Promise.all([
    webPushAll(env, {
      title: msg.title, body: msg.message, url: openUrl(msg.listing),
      tag: msg.listing ? `${msg.listing.source}:${msg.listing.id}` : undefined, silent: (msg.priority ?? 3) <= 2,
    }, now, fetcher, (msg.priority ?? 3) >= 4 ? "high" : (msg.priority ?? 3) <= 2 ? "low" : "normal").catch((err) => {
      console.error(`web push failed: ${err}`);
      return 0;
    }),
    ntfyWanted(env).then((on) => (on ? pushNtfy(env, msg, fetcher) : false)),
  ]);
  return web > 0 || ntfy;
}

/** ntfy is used when a topic is set and not switched off under Notifications (profile.notify.ntfy). */
export async function ntfyWanted(env: Env): Promise<boolean> {
  if (!env.NTFY_TOPIC) return false;
  try {
    return (await getSetting<{ notify?: { ntfy?: boolean } }>(env, "profile"))?.value?.notify?.ntfy !== false;
  } catch {
    return true;
  }
}

/** Is any channel set up at all (a device with web push, or ntfy)? */
export async function canPush(env: Env): Promise<boolean> {
  if (await ntfyWanted(env)) return true;
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return false;
  try {
    return ((await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())?.n ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function pushNtfy(env: Env, msg: Push, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!env.NTFY_TOPIC) {
    console.log(`[push skipped, no NTFY_TOPIC] ${msg.title}: ${msg.message}`);
    return false;
  }
  const { listing: _listing, ...ntfyMsg } = msg;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (env.NTFY_TOKEN) headers.Authorization = `Bearer ${env.NTFY_TOKEN}`;
  let res: Response;
  try {
    res = await fetcher(env.NTFY_SERVER ?? "https://ntfy.sh", {
      method: "POST",
      headers,
      body: JSON.stringify({ topic: env.NTFY_TOPIC, ...ntfyMsg }),
    });
  } catch (err) {
    await remember(env, { at: new Date().toISOString(), status: 0, error: String(err) });
    return false;
  }
  if (!res.ok) {
    let error = `HTTP ${res.status}`;
    try { error = ((await res.json()) as { error?: string }).error ?? error; } catch { /* not JSON */ }
    console.error(`ntfy failed: ${res.status} ${error}`);
    await remember(env, { at: new Date().toISOString(), status: res.status, error });
    return false;
  }
  if ((await env.STATE.get(PUSH_ERROR_KEY)) !== null) await env.STATE.delete(PUSH_ERROR_KEY);
  return true;
}

async function remember(env: Env, e: PushError) {
  try {
    await env.STATE.put(PUSH_ERROR_KEY, JSON.stringify(e), { expirationTtl: 7 * 86_400 });
    // Kept after later pushes get through, so the dashboard can say when a push was last refused.
    await env.STATE.put(PUSH_LAST_ERROR_KEY, JSON.stringify(e), { expirationTtl: 7 * 86_400 });
  } catch { /* best effort */ }
}

export const PUSH_LAST_ERROR_KEY = "push:lasterror";

/**
 * Pushes no channel took (ntfy refused, no device answered), tried again every minute for up to RETRY_HOURS (one KV key, written only
 * when it changes). Without this a "Ny bolig" push that ntfy refused once was lost for good.
 */
export const PUSH_RETRY_KEY = "push:retry";
const RETRY_HOURS = 6;
const RETRY_MAX = 20;
interface Pending { push: Push; first: string; tries: number }

/** Sends now, or queues the push for retryPushes when no channel took it. */
export async function pushOrQueue(env: Env, msg: Push, now: Date, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (await push(env, msg, fetcher, now)) return true;
  if (!(await canPush(env))) return false;
  const queue = (await env.STATE.get<Pending[]>(PUSH_RETRY_KEY, "json")) ?? [];
  queue.push({ push: msg, first: now.toISOString(), tries: 1 });
  await env.STATE.put(PUSH_RETRY_KEY, JSON.stringify(queue.slice(-RETRY_MAX)), { expirationTtl: RETRY_HOURS * 3600 + 3600 });
  return false;
}

/** Sends the queued pushes again (every-minute cron). Gives up on one after RETRY_HOURS. */
export async function retryPushes(env: Env, now: Date, fetcher: typeof fetch = fetch): Promise<{ sent: number; waiting: number }> {
  const queue = await env.STATE.get<Pending[]>(PUSH_RETRY_KEY, "json");
  if (!queue?.length) return { sent: 0, waiting: 0 };
  const left: Pending[] = [];
  let sent = 0;
  for (const p of queue) {
    if (now.getTime() - Date.parse(p.first) > RETRY_HOURS * 3_600_000) {
      console.error(`push given up after ${p.tries} tries: ${p.push.title}`);
      continue;
    }
    // Stop at the first refusal: the rest would be refused too, and each try is a request to ntfy.
    if (left.length || !(await push(env, p.push, fetcher, now))) left.push({ ...p, tries: p.tries + (left.length ? 0 : 1) });
    else sent++;
  }
  if (left.length) await env.STATE.put(PUSH_RETRY_KEY, JSON.stringify(left), { expirationTtl: RETRY_HOURS * 3600 + 3600 });
  else await env.STATE.delete(PUSH_RETRY_KEY);
  return { sent, waiting: left.length };
}

/** Plain Danish for the dashboard (translated by i18n.js). */
export function pushErrorText(e: PushError): string {
  if (e.status === 429 && /quota/i.test(e.error)) return "ntfy har brugt den daglige kvote op for Workerens IP-adresse. Tilføj NTFY_TOKEN (se README).";
  if (e.status === 429) return "ntfy afviser for mange beskeder lige nu";
  if (e.status === 401 || e.status === 403) return "ntfy afviser NTFY_TOKEN eller emnet";
  return `ntfy svarede: ${e.error}`;
}
