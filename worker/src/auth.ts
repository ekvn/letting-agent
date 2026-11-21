import type { Env } from "./types";

/**
 * Dashboard login: one password (secret DASHBOARD_PASSWORD) and an HMAC-signed
 * session cookie. Changing the password signs everyone out. Failed logins are
 * rate limited per IP in KV.
 */

export const COOKIE = "ba_session";
const SESSION_DAYS = 30;
const MAX_FAILS = 10;
const FAIL_WINDOW_S = 15 * 60;

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/** Constant-time comparison via HMAC of both values. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const k = crypto.getRandomValues(new Uint8Array(16)).join(",");
  const [x, y] = await Promise.all([hmac(k, a), hmac(k, b)]);
  return x === y;
}

export async function sessionCookie(env: Env, now: Date): Promise<string> {
  const exp = Math.floor(now.getTime() / 1000) + SESSION_DAYS * 86400;
  const sig = await hmac(env.DASHBOARD_PASSWORD!, `v1.${exp}`);
  return `${COOKIE}=v1.${exp}.${sig}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearCookie(): string {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

export async function isLoggedIn(request: Request, env: Env, now: Date): Promise<boolean> {
  if (!env.DASHBOARD_PASSWORD) return false;
  const cookie = request.headers.get("Cookie") ?? "";
  const value = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!value) return false;
  const [v, exp, sig] = value.split(".");
  if (v !== "v1" || !exp || !sig || Number(exp) < now.getTime() / 1000) return false;
  return safeEqual(sig, await hmac(env.DASHBOARD_PASSWORD, `v1.${exp}`));
}

export type LoginResult = { ok: true; cookie: string } | { ok: false; status: 400 | 401 | 429 | 503 };

export async function login(request: Request, env: Env, now: Date): Promise<LoginResult> {
  if (!env.DASHBOARD_PASSWORD) return { ok: false, status: 503 };
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const failKey = `loginfail:${ip}`;
  const fails = Number((await env.STATE.get(failKey)) ?? "0");
  if (fails >= MAX_FAILS) return { ok: false, status: 429 };

  let password = "";
  const type = request.headers.get("Content-Type") ?? "";
  if (type.includes("application/json")) password = String(((await request.json()) as { password?: string }).password ?? "");
  else password = String((await request.formData()).get("password") ?? "");
  if (!password) return { ok: false, status: 400 };

  if (await safeEqual(password, env.DASHBOARD_PASSWORD)) {
    if (fails) await env.STATE.delete(failKey);
    return { ok: true, cookie: await sessionCookie(env, now) };
  }
  await env.STATE.put(failKey, String(fails + 1), { expirationTtl: FAIL_WINDOW_S });
  return { ok: false, status: 401 };
}
