import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { handleApi } from "../src/api";
import { handleDashboard } from "../src/dashboard";
import { push } from "../src/notify";
import { putSetting } from "../src/settings";
import type { Env } from "../src/types";
import { allowedEndpoint, b64u, encryptPayload, saveSubscription, vapidAuthorization, webPushAll } from "../src/webpush";

const NOW = new Date("2026-12-01T12:00:00Z");
const enc = new TextEncoder();
const APPLE = "https://web.push.apple.com/QGuUgo-abc123";

/** A browser's side: its own key pair and auth secret, as pushManager.subscribe() makes them. */
async function device() {
  const keys = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { keys, pub, auth, sub: { endpoint: APPLE, keys: { p256dh: b64u.encode(pub), auth: b64u.encode(auth) } } };
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, n * 8));
}

/** What the browser does with an aes128gcm push (RFC 8291), written independently of the Worker's code. */
async function decrypt(body: Uint8Array, d: Awaited<ReturnType<typeof device>>): Promise<string> {
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), sealed = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, d.keys.privateKey, 256));
  const info = new Uint8Array([...enc.encode("WebPush: info\0"), ...d.pub, ...asPub]);
  const ikm = await hkdf(d.auth, shared, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, sealed));
  expect(plain[plain.length - 1]).toBe(2); // the last record's delimiter
  return new TextDecoder().decode(plain.slice(0, -1));
}

/** A VAPID key pair as worker/scripts/vapid-keys.mjs makes it. */
async function vapid() {
  const kp = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", kp.privateKey)) as JsonWebKey;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", kp.publicKey)) as ArrayBuffer);
  return { publicKey: b64u.encode(pub), privateKey: jwk.d!, verifyKey: kp.publicKey };
}

let keys: Awaited<ReturnType<typeof vapid>>;
const e = (over: Partial<Env> = {}): Env => ({ ...(env as unknown as Env), VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey,
  NTFY_TOPIC: undefined, ...over });

beforeEach(async () => {
  keys ??= await vapid();
  await env.DB.batch(["push_subs", "settings", "settings_history"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
});

describe("web push", () => {
  it("encrypts so that only the device can read it", async () => {
    const d = await device();
    const body = await encryptPayload(enc.encode('{"title":"Ny bolig: 3 vær., Østerbro"}'), d.sub.keys.p256dh, d.sub.keys.auth);
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(await decrypt(body, d)).toBe('{"title":"Ny bolig: 3 vær., Østerbro"}');
    const other = await device();
    await expect(decrypt(body, other)).rejects.toThrow();
  });

  it("signs a VAPID token for the push service's origin that the public key verifies", async () => {
    const auth = await vapidAuthorization(APPLE, keys.publicKey, keys.privateKey, "https://example.org", NOW);
    const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const [h, c, sig] = jwt.split(".");
    const claims = JSON.parse(new TextDecoder().decode(b64u.decode(c)));
    expect(claims).toMatchObject({ aud: "https://web.push.apple.com", sub: "https://example.org" });
    expect(claims.exp - NOW.getTime() / 1000).toBeLessThanOrEqual(24 * 3600);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, keys.verifyKey, b64u.decode(sig), enc.encode(`${h}.${c}`))).toBe(true);
  });

  it("only stores devices on known push services", async () => {
    expect(allowedEndpoint(APPLE)).toBe(true);
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(allowedEndpoint("https://evil.example/web.push.apple.com")).toBe(false);
    expect(allowedEndpoint("http://web.push.apple.com/x")).toBe(false);
    const d = await device();
    expect(await saveSubscription(e(), { subscription: { ...d.sub, endpoint: "https://169.254.169.254/" } }, NOW)).toBe("ukendt push-tjeneste");
    expect(await saveSubscription(e(), { subscription: d.sub, label: "iPhone" }, NOW)).toBeNull();
    expect(await saveSubscription(e(), { subscription: d.sub, label: "iPhone" }, NOW)).toBeNull(); // the same device again
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())!.n).toBe(1);
  });

  it("sends to every device, drops one that is gone and remembers why one failed", async () => {
    const [a, b, c] = [await device(), await device(), await device()];
    const subs = [a, b, c].map((d, i) => ({ ...d, sub: { ...d.sub, endpoint: `${APPLE}-${i}` } }));
    for (const d of subs) await saveSubscription(e(), { subscription: d.sub }, NOW);
    const seen: { url: string; headers: Headers; body: Uint8Array }[] = [];
    const fetcher = (async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      seen.push({ url, headers: new Headers(init?.headers), body: init?.body as Uint8Array });
      return new Response(null, { status: url.endsWith("-1") ? 410 : url.endsWith("-2") ? 500 : 201 });
    }) as typeof fetch;
    const n = await webPushAll(e(), { title: "Sendt: Vej 1", body: "Agenten søgte.", url: "/?listing=cej%3A1", tag: "cej:1" }, NOW, fetcher, "high");
    expect(n).toBe(1);
    expect(seen[0].headers.get("Content-Encoding")).toBe("aes128gcm");
    expect(seen[0].headers.get("Urgency")).toBe("high");
    expect(seen[0].headers.get("Authorization")).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse(await decrypt(seen[0].body, subs[0]))).toMatchObject({ title: "Sendt: Vej 1", url: "/?listing=cej%3A1", tag: "cej:1" });
    const rows = (await env.DB.prepare("SELECT endpoint, last_ok_at, last_error, failures FROM push_subs ORDER BY endpoint").all()).results;
    expect(rows).toEqual([
      { endpoint: `${APPLE}-0`, last_ok_at: NOW.toISOString(), last_error: null, failures: 0 },
      { endpoint: `${APPLE}-2`, last_ok_at: null, last_error: "HTTP 500", failures: 1 },
    ]);
  });

  it("sends a push to the devices and to ntfy, unless ntfy is switched off", async () => {
    const d = await device();
    await saveSubscription(e(), { subscription: d.sub }, NOW);
    const hits: string[] = [];
    const fetcher = (async (u: RequestInfo | URL) => { hits.push(new URL(String(u)).host); return new Response(null, { status: 201 }); }) as typeof fetch;
    const msg = { title: "Ny bolig: Vej 1", message: "3 vær.", listing: { source: "cej", id: "1" } };
    expect(await push(e({ NTFY_TOPIC: "t" }), msg, fetcher, NOW)).toBe(true);
    expect(hits.sort()).toEqual(["ntfy.sh", "web.push.apple.com"]);
    await putSetting(e(), "profile", { notify: { ntfy: false } }, "t", NOW);
    hits.length = 0;
    expect(await push(e({ NTFY_TOPIC: "t" }), msg, fetcher, NOW)).toBe(true);
    expect(hits).toEqual(["web.push.apple.com"]);
    // Without VAPID keys and with ntfy off nothing can take it.
    expect(await push(e({ NTFY_TOPIC: "t", VAPID_PRIVATE_KEY: undefined }), msg, fetcher, NOW)).toBe(false);
  });

  it("lets the agent push through the Worker", async () => {
    const res = (await handleApi(new Request("https://w.example/api/push", { method: "POST", body: JSON.stringify({ title: "Sendt", message: "ok", priority: 9 }),
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" } }), e({ AGENT_TOKEN: "tok" }), NOW))!;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false }); // no device and no ntfy: nothing took it
    const anon = (await handleApi(new Request("https://w.example/api/push", { method: "POST", body: "{}" }), e({ AGENT_TOKEN: "tok" }), NOW))!;
    expect(anon.status).toBe(401);
  });

  it("turns push on and off for a device from the dashboard, in live mode only", async () => {
    const PASSWORD = "pw-for-test";
    const base = e({ DASHBOARD_PASSWORD: PASSWORD });
    const login = (await handleDashboard(new Request("https://w.example/login", { method: "POST", body: new URLSearchParams({ password: PASSWORD }) }), base, NOW))!;
    const cookie = login.headers.get("Set-Cookie")!.split(";")[0];
    const call = (path: string, body?: unknown, mode = "live") => handleDashboard(new Request(`https://w.example/ui/api${path}`, {
      method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Cookie: cookie, "X-Bolig-Agent": "1", "X-Bolig-Mode": mode } }), base, NOW);
    const d = await device();
    expect((await (await call("/notify/webpush"))!.json()) as object).toMatchObject({ public_key: keys.publicKey, devices: [] });
    expect((await call("/notify/webpush/subscribe", { subscription: d.sub, label: "iPhone" }, "demo"))!.status).toBe(403);
    expect((await call("/notify/webpush/subscribe", { subscription: d.sub, label: "iPhone" }))!.status).toBe(200);
    const listed = (await (await call("/notify/webpush"))!.json()) as { devices: { label: string; endpoint: string }[] };
    expect(listed.devices).toMatchObject([{ label: "iPhone", endpoint: APPLE }]);
    expect((await call("/notify/webpush/remove", { endpoint: APPLE }))!.status).toBe(200);
    expect(((await (await call("/notify/webpush"))!.json()) as { devices: unknown[] }).devices).toEqual([]);
  });
});
