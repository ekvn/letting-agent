import type { Env } from "./types";

/**
 * A pause a website has asked for. When a site answers 429 (too many requests), or 503 with a
 * Retry-After header (e.g. a WordPress firewall that has limited us), the Worker stops asking it
 * until the pause is over: no list page, no listing pages, and no failure count or failure push,
 * because the site is not broken, it asked us to wait. Stored in KV with the pause as its TTL.
 */
const MIN_SECONDS = 60; // KV's shortest TTL
const MAX_SECONDS = 6 * 3600; // never stop watching a site for longer than this in one go
const DEFAULT_429_SECONDS = 15 * 60; // a 429 without Retry-After

const key = (source: string) => `backoff:${source}`;

/** Seconds to wait from a Retry-After header ("3600" or an HTTP date), or null when there is none. */
export function retryAfterSeconds(header: string | null, now: Date): number | null {
  if (!header) return null;
  const v = header.trim();
  if (/^\d+$/.test(v)) return Number(v);
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, Math.round((at - now.getTime()) / 1000)) : null;
}

/** The pause this response asks for, in seconds (clamped), or null when it does not ask for one. */
export function pauseFor(res: Response, now: Date): number | null {
  if (res.status !== 429 && res.status !== 503) return null;
  const asked = retryAfterSeconds(res.headers.get("Retry-After"), now);
  const seconds = asked ?? (res.status === 429 ? DEFAULT_429_SECONDS : null);
  return seconds === null ? null : Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, seconds));
}

/** Stores the pause; returns when it ends. */
export async function startPause(env: Env, source: string, seconds: number, now: Date): Promise<string> {
  const until = new Date(now.getTime() + seconds * 1000).toISOString();
  await env.STATE.put(key(source), until, { expirationTtl: seconds });
  return until;
}

/** When the site's pause ends (ISO time), or null when it is not paused. */
export async function pausedUntil(env: Env, source: string, now = new Date()): Promise<string | null> {
  const until = await env.STATE.get(key(source));
  return until && Date.parse(until) > now.getTime() ? until : null;
}
