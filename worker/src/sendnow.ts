import { dispatchWorkflow } from "./github";
import { loadSources } from "./settings";
import type { Env, Listing } from "./types";

/**
 * "Send ansøgning" with one tap from a push (or from the dashboard): the user approves one
 * listing, and the agent applies to it with the user's own text, even in dry run or below
 * the score threshold. Everything else still holds: FORCE_DRY_RUN, the kill switch, the
 * daily limit, the duplicate check, and the captcha / changed-form checks before sending.
 *
 * The push button calls POST /api/apply-now/<token>. The token is signed by the agent
 * (agent/applylink.py) with an HMAC of AGENT_TOKEN, names one listing and expires.
 */
const PURPOSE = "apply-link:v1";
const LOCK_SECONDS = 600;

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function hmac(secret: string, message: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${PURPOSE}.${message}`));
}

/** Same format as agent/applylink.py; used by the tests. */
export async function signApplyLink(secret: string, source: string, id: string, expires: number): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ s: source, i: id, e: expires })));
  return `${payload}.${b64url(await hmac(secret, payload))}`;
}

export async function verifyApplyLink(secret: string | undefined, token: string, now: Date): Promise<{ source: string; id: string } | string> {
  if (!secret) return "AGENT_TOKEN er ikke sat på Workeren";
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return "ugyldigt link";
  const expected = new Uint8Array(await hmac(secret, payload));
  let given: Uint8Array;
  try { given = fromB64url(sig); } catch { return "ugyldigt link"; }
  if (given.length !== expected.length || !crypto.subtle.timingSafeEqual(given, expected)) return "ugyldigt link";
  let data: { s?: unknown; i?: unknown; e?: unknown };
  try { data = JSON.parse(new TextDecoder().decode(fromB64url(payload))); } catch { return "ugyldigt link"; }
  if (typeof data.s !== "string" || typeof data.i !== "string" || typeof data.e !== "number") return "ugyldigt link";
  if (now.getTime() / 1000 > data.e) return "linket er udløbet; søg via annoncen";
  return { source: data.s, id: data.i };
}

export interface SendNowResult { ok: boolean; status: number; message: string }

/** Starts the apply workflow for one listing with the user's approval. Live data only. */
export async function startSendNow(env: Env, source: string, id: string, fetcher: typeof fetch = fetch): Promise<SendNowResult> {
  if (env.FORCE_DRY_RUN === "true") return { ok: false, status: 409, message: "FORCE_DRY_RUN er sat på Workeren, så intet sendes" };
  if ((await env.STATE.get("ENABLED")) === "false") return { ok: false, status: 409, message: "Agenten er slået fra" };
  const row = await env.DB.prepare(
    `SELECT source, id, url, title, address, zip, city, rent, m2, rooms, available_from, detected_at, image, submitted_at
     FROM listings WHERE source = ?1 AND id = ?2`,
  ).bind(source, id).first<Record<string, string | number | null>>();
  if (!row) return { ok: false, status: 404, message: "boligen findes ikke" };
  if (row.submitted_at) return { ok: false, status: 409, message: "der er allerede søgt på boligen" };
  const src = (await loadSources(env)).find((s) => s.name === source);
  if (!src || (src.submit as { mode?: string } | undefined)?.mode !== "http") {
    return { ok: false, status: 409, message: "hjemmesiden kan ikke sende selv; søg via annoncen" };
  }
  const lock = `sendnow:${source}:${id}`;
  if ((await env.STATE.get(lock)) !== null) return { ok: true, status: 202, message: "afsendelsen er allerede startet" };
  const listing: Listing = {
    source, landlord: src.landlord, id, url: String(row.url), title: (row.title as string) ?? null, address: (row.address as string) ?? null,
    zip: (row.zip as string) ?? null, city: (row.city as string) ?? null, m2: (row.m2 as number) ?? null, rooms: (row.rooms as number) ?? null,
    rent: (row.rent as number) ?? null, available_from: (row.available_from as string) ?? null, status: null, status_detail: null,
    images: row.image ? [String(row.image)] : [], open: true, detected_at: String(row.detected_at ?? new Date().toISOString()),
  };
  const ok = await dispatchWorkflow(env, env.GITHUB_WORKFLOW ?? "apply.yml",
    { listing: JSON.stringify(listing), dry_run: "false", send_now: "true" }, fetcher);
  if (!ok) return { ok: false, status: 502, message: "kunne ikke starte agenten på GitHub" };
  await env.STATE.put(lock, "1", { expirationTtl: LOCK_SECONDS });
  return { ok: true, status: 202, message: "agenten sender ansøgningen nu; du får en push, når den er sendt" };
}
