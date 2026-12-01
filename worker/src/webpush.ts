import type { Env } from "./types";

/**
 * Web Push straight to the dashboard installed on a phone's home screen (iOS 16.4+, Android,
 * desktop browsers), without ntfy. The Worker signs each request with its VAPID key (RFC 8292)
 * and encrypts the message for the one device (RFC 8291, aes128gcm), all with WebCrypto, so
 * no library and no third party sees the text: Apple's or Google's push service only carries
 * the ciphertext.
 *
 * Keys: VAPID_PUBLIC_KEY (the uncompressed P-256 point, base64url, 65 bytes) and
 * VAPID_PRIVATE_KEY (the private scalar d, base64url, 32 bytes), made by
 * `node worker/scripts/vapid-keys.mjs` and set as Worker secrets.
 */

/** One device that turned push on, as stored in D1 (push_subs). */
export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string | null;
  created_at: string;
  last_ok_at: string | null;
  last_error: string | null;
  failures: number;
}

/** What the service worker (public/sw.js) shows. */
export interface WebPushMessage {
  title: string;
  body: string;
  /** Opened when the notification is tapped: the dashboard, or one listing in it. */
  url: string;
  /** Same tag = the newer notification replaces the older one (e.g. "Ny bolig", then "Sendt"). */
  tag?: string;
  silent?: boolean;
}

/** Push services a subscription may point at. The Worker posts to the endpoint, so nothing else is allowed. */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export const b64u = {
  encode(bytes: ArrayBuffer | Uint8Array): string {
    const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = "";
    for (const b of a) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  decode(text: string): Uint8Array {
    const s = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

const enc = new TextEncoder();
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** The VAPID signing key from the two secrets (x and y come from the public point). */
async function vapidKey(publicKey: string, privateKey: string): Promise<CryptoKey> {
  const pub = b64u.decode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY is not an uncompressed P-256 point");
  return crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", d: privateKey, x: b64u.encode(pub.slice(1, 33)), y: b64u.encode(pub.slice(33, 65)), ext: true,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** "vapid t=<JWT>, k=<public key>" for one push service (the JWT's audience is its origin). */
export async function vapidAuthorization(endpoint: string, publicKey: string, privateKey: string, subject: string, now: Date): Promise<string> {
  const header = b64u.encode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u.encode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: subject,
  })));
  const unsigned = `${header}.${claims}`;
  // WebCrypto's ECDSA signature is r||s (IEEE P1363), which is what ES256 wants.
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await vapidKey(publicKey, privateKey), enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64u.encode(sig)}, k=${publicKey}`;
}

/** Encrypts the message for one device (RFC 8291 with RFC 8188's aes128gcm, one record). */
export async function encryptPayload(plaintext: Uint8Array, p256dh: string, auth: string,
  salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array> {
  const uaPublic = b64u.decode(p256dh);
  const authSecret = b64u.decode(auth);
  const local = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey("raw", local.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, local.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // 0x02: the last (and only) record, no padding.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const head = new Uint8Array(21);
  head.set(salt, 0);
  new DataView(head.buffer).setUint32(16, 4096);
  head[20] = asPublic.length;
  return concat(head, asPublic, sealed);
}

/** Apple's limit is 4 KB of payload; the body is cut well before that. */
export function payloadOf(msg: WebPushMessage): Uint8Array {
  const body = msg.body.length > 1200 ? `${msg.body.slice(0, 1199)}…` : msg.body;
  return enc.encode(JSON.stringify({ ...msg, body }));
}

export const DEFAULT_VAPID_SUBJECT = "https://github.com/ekvn/letting-agent";

export type SendResult = { ok: true } | { ok: false; gone: boolean; error: string };

/** Sends one message to one device. A 404/410 means the device unsubscribed (or the app was removed). */
export async function sendWebPush(env: Env, sub: Pick<PushSubscriptionRow, "endpoint" | "p256dh" | "auth">, msg: WebPushMessage,
  now: Date, fetcher: typeof fetch = fetch, urgency: "low" | "normal" | "high" = "normal"): Promise<SendResult> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return { ok: false, gone: false, error: "VAPID-nøglerne er ikke sat på Workeren" };
  if (!allowedEndpoint(sub.endpoint)) return { ok: false, gone: true, error: "ukendt push-tjeneste" };
  try {
    const body = await encryptPayload(payloadOf(msg), sub.p256dh, sub.auth);
    const res = await fetcher(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT, now),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(12 * 3600),
        Urgency: urgency,
      },
      body,
    });
    if (res.ok) return { ok: true };
    const text = (await res.text().catch(() => "")).slice(0, 200);
    return { ok: false, gone: res.status === 404 || res.status === 410, error: `HTTP ${res.status}${text ? `: ${text}` : ""}` };
  } catch (err) {
    return { ok: false, gone: false, error: String(err) };
  }
}

/** The devices that turned push on (none when the table is missing, e.g. before the migration). */
export async function subscriptions(env: Env): Promise<PushSubscriptionRow[]> {
  try {
    return (await env.DB.prepare("SELECT * FROM push_subs ORDER BY created_at").all<PushSubscriptionRow>()).results;
  } catch {
    return [];
  }
}

/** A device stops getting pushes after this many failures in a row (it is kept, to show why). */
const MAX_FAILURES = 10;

/** Sends to every device; returns how many took it. Devices that are gone are removed. */
export async function webPushAll(env: Env, msg: WebPushMessage, now: Date, fetcher: typeof fetch = fetch,
  urgency: "low" | "normal" | "high" = "normal"): Promise<number> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return 0;
  const subs = (await subscriptions(env)).filter((s) => s.failures < MAX_FAILURES);
  let delivered = 0;
  for (const s of subs) {
    const r = await sendWebPush(env, s, msg, now, fetcher, urgency);
    try {
      if (r.ok) {
        delivered++;
        await env.DB.prepare("UPDATE push_subs SET last_ok_at = ?2, last_error = NULL, failures = 0 WHERE endpoint = ?1").bind(s.endpoint, now.toISOString()).run();
      } else if (r.gone) {
        await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?1").bind(s.endpoint).run();
      } else {
        await env.DB.prepare("UPDATE push_subs SET last_error = ?2, failures = failures + 1 WHERE endpoint = ?1").bind(s.endpoint, r.error).run();
      }
    } catch (err) {
      console.error(`push_subs update failed: ${err}`);
    }
  }
  return delivered;
}

/** Stores (or refreshes) a device. Returns an error text when the subscription is not usable. */
export async function saveSubscription(env: Env, body: unknown, now: Date): Promise<string | null> {
  const b = (body ?? {}) as { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; label?: unknown };
  const endpoint = b.subscription?.endpoint, p256dh = b.subscription?.keys?.p256dh, auth = b.subscription?.keys?.auth;
  if (typeof endpoint !== "string" || endpoint.length > 1000 || !allowedEndpoint(endpoint)) return "ukendt push-tjeneste";
  if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) {
    return "abonnementets nøgler mangler";
  }
  const label = typeof b.label === "string" ? b.label.slice(0, 60) : null;
  const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())?.n ?? 0;
  const known = await env.DB.prepare("SELECT 1 FROM push_subs WHERE endpoint = ?1").bind(endpoint).first();
  if (!known && count >= 10) return "der kan højst være 10 enheder; fjern en først";
  await env.DB.prepare(
    `INSERT INTO push_subs (endpoint, p256dh, auth, label, created_at, failures) VALUES (?1, ?2, ?3, ?4, ?5, 0)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, label = COALESCE(?4, label), failures = 0, last_error = NULL`,
  ).bind(endpoint, p256dh, auth, label, now.toISOString()).run();
  return null;
}

/** Where a tap on the notification goes: the listing in the dashboard, or the dashboard. */
export function openUrl(listing?: { source: string; id: string } | null): string {
  return listing ? `/?listing=${encodeURIComponent(`${listing.source}:${listing.id}`)}` : "/";
}
