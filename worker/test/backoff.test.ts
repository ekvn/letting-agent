import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import capitalPage from "../../tests/fixtures/capitalbolig/listing.html?raw";
import cejBody from "../../tests/fixtures/cej/search_data.remix-deferred.txt?raw";
import { pausedUntil, pauseFor, retryAfterSeconds, startPause } from "../src/backoff";
import { backfill, saveSnapshot } from "../src/geo";
import { runSource } from "../src/index";
import { push, PUSH_ERROR_KEY } from "../src/notify";
import { putSetting } from "../src/settings";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env, Listing } from "../src/types";

const NOW = new Date("2026-11-20T10:00:00Z");
const e = (over: Partial<Env> = {}): Env => ({ ...(env as unknown as Env), NTFY_TOPIC: "test-topic", DASHBOARD_PASSWORD: "pw", ...over });
const cej = CATALOG_SOURCES.find((s) => s.name === "cej")!;
const capital = CATALOG_SOURCES.find((s) => s.name === "capitalbolig")!;
const limited = () => new Response("Your access to this site has been limited", { status: 503, headers: { "Retry-After": "3600" } });

beforeEach(async () => {
  await env.DB.batch(["active_snapshot", "page_facts", "settings", "settings_history"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
});

describe("Retry-After", () => {
  it("reads seconds and HTTP dates, and clamps the pause", () => {
    expect(retryAfterSeconds("120", NOW)).toBe(120);
    expect(retryAfterSeconds("Fri, 20 Nov 2026 10:30:00 GMT", NOW)).toBe(1800);
    expect(retryAfterSeconds("soon", NOW)).toBeNull();
    expect(pauseFor(limited(), NOW)).toBe(3600);
    expect(pauseFor(new Response("", { status: 503, headers: { "Retry-After": "5" } }), NOW)).toBe(60);
    expect(pauseFor(new Response("", { status: 429, headers: { "Retry-After": "86400" } }), NOW)).toBe(6 * 3600);
    expect(pauseFor(new Response("", { status: 429 }), NOW)).toBe(900);
    expect(pauseFor(new Response("", { status: 503 }), NOW)).toBeNull(); // a plain outage is a failure
    expect(pauseFor(new Response("", { status: 200, headers: { "Retry-After": "60" } }), NOW)).toBeNull();
  });
});

describe("a site that asks for a pause", () => {
  it("is not asked again until the pause is over, and is not counted as failing", async () => {
    await env.STATE.put("fail:cej", "7");
    const calls: string[] = [];
    const fetcher = (async (u: RequestInfo | URL) => { calls.push(String(u)); return limited(); }) as typeof fetch;
    expect(await runSource(e(), cej, NOW, fetcher)).toMatchObject({ status: "paused", until: "2026-11-20T11:00:00.000Z" });
    expect(await env.STATE.get("fail:cej")).toBeNull();
    expect(calls).toHaveLength(1); // no failure push

    const later = new Date(NOW.getTime() + 30 * 60_000);
    expect(await runSource(e(), cej, later, fetcher)).toMatchObject({ status: "paused" });
    expect(calls).toHaveLength(1); // no request during the pause

    const after = new Date(NOW.getTime() + 61 * 60_000);
    expect(await runSource(e(), cej, after, (async () => new Response(cejBody)) as typeof fetch)).toMatchObject({ status: "seeded" });
  });

  it("gets no listing-page requests from the background fill", async () => {
    await putSetting(e(), "sources", [capital], "t", NOW);
    const l: Listing = { source: "capitalbolig", landlord: "Capital Bolig", id: "a", url: "https://capitalbolig.dk/bolig/a/", title: "a", address: "Vej 1",
      zip: "2100", city: "København Ø", m2: 70, rooms: 3, rent: null, available_from: null, status: null, status_detail: null, images: [], open: true, detected_at: "" };
    await saveSnapshot(e(), "capitalbolig", [l], NOW);
    await startPause(e(), "capitalbolig", 600, new Date());
    const fetcher = vi.fn(async () => new Response(capitalPage)) as unknown as typeof fetch;
    await backfill(e(), fetcher, { prices: 1, places: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("is paused when a listing page asks for it, without storing the page as failed", async () => {
    await putSetting(e(), "sources", [capital], "t", NOW);
    const l: Listing = { source: "capitalbolig", landlord: "Capital Bolig", id: "a", url: "https://capitalbolig.dk/bolig/a/", title: "a", address: "Vej 1",
      zip: "2100", city: "København Ø", m2: 70, rooms: 3, rent: null, available_from: null, status: null, status_detail: null, images: [], open: true, detected_at: "" };
    await saveSnapshot(e(), "capitalbolig", [l], NOW);
    await backfill(e(), (async () => limited()) as typeof fetch, { prices: 1, places: 0 });
    expect(await pausedUntil(e(), "capitalbolig")).not.toBeNull();
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM page_facts").first<{ n: number }>())!.n).toBe(0);
  });
});

describe("push errors", () => {
  it("are remembered until a push gets through, and the token is sent", async () => {
    const quota = JSON.stringify({ code: 42908, http: 429, error: "limit reached: daily message quota reached" });
    expect(await push(e(), { title: "t", message: "m" }, (async () => new Response(quota, { status: 429 })) as typeof fetch)).toBe(false);
    expect(await env.STATE.get(PUSH_ERROR_KEY, "json")).toMatchObject({ status: 429, error: "limit reached: daily message quota reached" });

    let auth: string | null = null;
    const ok = (async (_u: RequestInfo | URL, init?: RequestInit) => { auth = new Headers(init?.headers).get("Authorization"); return new Response("{}"); }) as typeof fetch;
    expect(await push(e({ NTFY_TOKEN: "tk_abc" }), { title: "t", message: "m" }, ok)).toBe(true);
    expect(auth).toBe("Bearer tk_abc");
    expect(await env.STATE.get(PUSH_ERROR_KEY)).toBeNull();
  });

});
