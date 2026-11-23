import type { Env } from "./types";

export interface Push {
  title: string;
  message: string;
  click?: string;
  tags?: string[];
  priority?: 1 | 2 | 3 | 4 | 5;
}

/** The last push ntfy refused, shown in the dashboard until a push gets through again. */
export interface PushError { at: string; status: number; error: string }
export const PUSH_ERROR_KEY = "push:error";

/**
 * Sends a push via ntfy's JSON API (UTF-8 safe, unlike header-based publishing). Returns whether
 * ntfy accepted it.
 *
 * Without NTFY_TOKEN, ntfy.sh counts its daily message quota per IP address, and a Worker sends
 * from Cloudflare addresses that many others share, so the quota can be used up by someone else
 * ("daily message quota reached"). With an access token from a (free) ntfy account the quota is
 * counted for that account.
 */
export async function push(env: Env, msg: Push, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!env.NTFY_TOPIC) {
    console.log(`[push skipped, no NTFY_TOPIC] ${msg.title}: ${msg.message}`);
    return false;
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (env.NTFY_TOKEN) headers.Authorization = `Bearer ${env.NTFY_TOKEN}`;
  let res: Response;
  try {
    res = await fetcher(env.NTFY_SERVER ?? "https://ntfy.sh", {
      method: "POST",
      headers,
      body: JSON.stringify({ topic: env.NTFY_TOPIC, ...msg }),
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
  try { await env.STATE.put(PUSH_ERROR_KEY, JSON.stringify(e), { expirationTtl: 7 * 86_400 }); } catch { /* best effort */ }
}

/** Plain Danish for the dashboard (translated by i18n.js). */
export function pushErrorText(e: PushError): string {
  if (e.status === 429 && /quota/i.test(e.error)) return "ntfy har brugt den daglige kvote op for Workerens IP-adresse. Tilføj NTFY_TOKEN (se README).";
  if (e.status === 429) return "ntfy afviser for mange beskeder lige nu";
  if (e.status === 401 || e.status === 403) return "ntfy afviser NTFY_TOKEN eller emnet";
  return `ntfy svarede: ${e.error}`;
}
