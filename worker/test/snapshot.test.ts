import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import capitalPage from "../../tests/fixtures/capitalbolig/listing.html?raw";
import cejBody from "../../tests/fixtures/cej/search_data.remix-deferred.txt?raw";
import { handleDashboard } from "../src/dashboard";
import { backfill, saveSnapshot, snapshotListings } from "../src/geo";
import { runSource, sourcesForCron } from "../src/index";
import { putSetting } from "../src/settings";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env, Listing } from "../src/types";

const NOW = new Date("2026-11-20T10:00:00Z");
const e = (over: Partial<Env> = {}): Env => ({ ...(env as unknown as Env), DASHBOARD_PASSWORD: "pw", ...over });
const cej = CATALOG_SOURCES.find((s) => s.name === "cej")!;
const capital = CATALOG_SOURCES.find((s) => s.name === "capitalbolig")!;
const listing = (id: string, over: Partial<Listing> = {}): Listing => ({ source: "capitalbolig", landlord: "Capital Bolig", id, url: `https://capitalbolig.dk/bolig/${id}/`,
  title: id, address: "Vej 1", zip: "2100", city: "København Ø", m2: 70, rooms: 3, rent: null, available_from: null, status: null, status_detail: null,
  images: [], open: true, detected_at: "", ...over });

beforeEach(async () => {
  await env.DB.batch(["active_snapshot", "page_facts", "geocode", "settings", "settings_history", "listings"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
});

describe("snapshot of open listings", () => {
  it("is written when the open listings change, not every minute", async () => {
    expect(await saveSnapshot(e(), "capitalbolig", [listing("a"), listing("b", { open: false })], NOW)).toBe(true);
    expect(await saveSnapshot(e(), "capitalbolig", [listing("a"), listing("b", { open: false })], NOW)).toBe(false);
    expect(await saveSnapshot(e(), "capitalbolig", [listing("a"), listing("c")], NOW)).toBe(true);
    const { listings, missing } = await snapshotListings(e(), [capital, { ...cej, enabled: true }]);
    expect(listings.map((l) => l.id).sort()).toEqual(["a", "c"]);
    expect(missing.map((s) => s.name)).toEqual(["cej"]);
  });

  it("is saved by the cron after it reads a list page", async () => {
    const fetcher = (async () => new Response(cejBody)) as typeof fetch;
    await runSource(e(), cej, NOW, fetcher);
    const { listings } = await snapshotListings(e(), [cej]);
    expect(listings.length).toBeGreaterThan(0);
  });

  it("the background cron does not poll any source", () => {
    expect(sourcesForCron("*/2 * * * *", CATALOG_SOURCES)).toEqual([]);
  });
});

describe("background fill", () => {
  it("reads one listing page and places a few addresses per run", async () => {
    await putSetting(e(), "sources", [capital], "t", NOW);
    await saveSnapshot(e(), "capitalbolig", [listing("a"), listing("b")], NOW);
    const calls: string[] = [];
    const fetcher = (async (u: RequestInfo | URL) => {
      const url = String(u);
      calls.push(url);
      return url.includes("nominatim") ? new Response(JSON.stringify([{ lat: "55.7", lon: "12.58" }])) : new Response(capitalPage);
    }) as typeof fetch;
    const r = await backfill(e(), fetcher, { prices: 1, places: 1 });
    expect(calls.filter((u) => u.includes("capitalbolig.dk/bolig/"))).toHaveLength(1);
    expect(calls.filter((u) => u.includes("nominatim"))).toHaveLength(1);
    expect(r).toMatchObject({ skipped: false, prices: 1 });
    const stored = await env.DB.prepare("SELECT rent, utilities FROM page_facts").all();
    expect(stored.results).toEqual([{ rent: 20700, utilities: 1250 }]);
  });

  it("does nothing when the agent is switched off", async () => {
    await env.STATE.put("ENABLED", "false");
    const fetcher = vi.fn() as unknown as typeof fetch;
    expect(await backfill(e(), fetcher)).toMatchObject({ skipped: true });
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("the map reads only the database", () => {
  it("makes no request to the landlords when every site has a snapshot", async () => {
    await putSetting(e(), "sources", [capital], "t", NOW);
    await saveSnapshot(e(), "capitalbolig", [listing("a")], NOW);
    await env.DB.prepare("INSERT INTO page_facts (source, id, rent, utilities, ok, at) VALUES ('capitalbolig', 'a', 28800, 1700, 1, ?1)").bind(NOW.toISOString()).run();
    const login = (await handleDashboard(new Request("https://w.example/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }), e(), NOW))!;
    const cookie = login.headers.get("Set-Cookie")!.split(";")[0];
    const spy = vi.spyOn(globalThis, "fetch");
    try {
      const res = (await handleDashboard(new Request("https://w.example/ui/api/active", { headers: { Cookie: cookie } }), e(), NOW))!;
      const body = (await res.json()) as any;
      expect(spy).not.toHaveBeenCalled();
      expect(body.listings[0]).toMatchObject({ id: "a", rent: 28800, total_rent: 30500 });
      expect(body.price_pending).toBe(0);
    } finally { spy.mockRestore(); }
  });
});

describe("sites without a snapshot or failing", () => {
  it("are reported, never fetched", async () => {
    await putSetting(e(), "sources", [capital, { ...cej, enabled: true }], "t", NOW);
    await saveSnapshot(e(), "capitalbolig", [listing("a")], NOW);
    await env.STATE.put("fail:capitalbolig", "4");
    const login = (await handleDashboard(new Request("https://w.example/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }), e(), NOW))!;
    const cookie = login.headers.get("Set-Cookie")!.split(";")[0];
    const spy = vi.spyOn(globalThis, "fetch");
    try {
      const body = (await (await handleDashboard(new Request("https://w.example/ui/api/active", { headers: { Cookie: cookie } }), e(), NOW))!.json()) as any;
      expect(spy).not.toHaveBeenCalled();
      expect(body.errors).toEqual(["CEJ Udlejning: ikke tjekket endnu", "Capital Bolig: siden svarer ikke (4 forsøg i træk)"]);
    } finally { spy.mockRestore(); }
  });
});

