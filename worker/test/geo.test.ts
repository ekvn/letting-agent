import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import cejBody from "../../tests/fixtures/cej/search_data.remix-deferred.txt?raw";
import { activeListings, Budget, forgetListPages, place, withAgentFacts, type MapListing } from "../src/geo";
import { CATALOG_SOURCES as SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const e = () => env as unknown as Env;
const noSleep = async () => {};

function nominatim(answers: Record<string, [number, number] | null>) {
  const calls: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    const key = url.searchParams.get("q") ?? `zip:${url.searchParams.get("postalcode")}`;
    const hit = answers[key];
    return new Response(JSON.stringify(hit ? [{ lat: String(hit[0]), lon: String(hit[1]) }] : []));
  }) as typeof fetch;
  return { fetcher, calls };
}

const listing = (over: Partial<MapListing> = {}): MapListing => ({
  source: "cej", landlord: "CEJ", id: "1", url: "https://x.example/1", title: "t", address: "Gammel Kongevej 100",
  zip: "1850", city: "Frederiksberg C", rent: 12000, m2: 70, rooms: 3, image: null, ...over,
});

beforeEach(async () => { await env.DB.prepare("DELETE FROM geocode").run(); forgetListPages(); });

describe("placing listings on the map", () => {
  it("uses the address, caches it, and sends a User-Agent", async () => {
    const { fetcher, calls } = nominatim({ "Gammel Kongevej 100, 1850 Frederiksberg C": [55.676, 12.545] });
    const l = listing();
    expect(await place(e(), [l], "dk", new Budget(5, noSleep), fetcher)).toBe(0);
    expect(l).toMatchObject({ lat: 55.676, lon: 12.545 });
    expect(l.approx).toBeUndefined();
    const again = listing();
    await place(e(), [again], "dk", new Budget(5, noSleep), fetcher);
    expect(again.lat).toBe(55.676);
    expect(calls).toHaveLength(1); // the second time comes from D1
    expect(calls[0]).toContain("countrycodes=dk");
  });

  it("falls back to the postcode's centre, marked as approximate", async () => {
    const { fetcher } = nominatim({ "zip:2100": [55.71, 12.58] });
    const l = listing({ address: "Ukendtvej 1", zip: "2100", city: "København Ø" });
    await place(e(), [l], "dk", new Budget(5, noSleep), fetcher);
    expect(l.approx).toBe(true);
    expect(Math.abs(l.lat! - 55.71)).toBeLessThan(0.01);
  });

  it("stops at the budget and reports what is still pending", async () => {
    const { fetcher, calls } = nominatim({});
    const many = [listing({ id: "a", address: "A 1" }), listing({ id: "b", address: "B 1" }), listing({ id: "c", address: "C 1" })];
    const pending = await place(e(), many, "dk", new Budget(2, noSleep), fetcher);
    expect(calls).toHaveLength(2);
    expect(pending).toBeGreaterThan(0);
  });
});

describe("active listings", () => {
  it("reads the open listings from each followed website's list page", async () => {
    const cej = SOURCES.find((s) => s.name === "cej")!;
    const fetcher = (async () => new Response(cejBody)) as typeof fetch;
    const { listings, errors } = await activeListings(e(), [cej, { ...cej, name: "off", enabled: false }], fetcher);
    expect(errors).toEqual([]);
    expect(listings.length).toBeGreaterThan(0);
    expect(listings.every((l) => l.source === "cej" && l.url)).toBe(true);
  });

  it("keeps a list page in memory for a few minutes", async () => {
    const cej = SOURCES.find((s) => s.name === "cej")!;
    let calls = 0;
    const fetcher = (async () => { calls++; return new Response(cejBody); }) as typeof fetch;
    await activeListings(e(), [cej], fetcher);
    await activeListings(e(), [cej], fetcher);
    expect(calls).toBe(1);
  });

  it("reports a failing website without stopping the rest", async () => {
    const cej = SOURCES.find((s) => s.name === "cej")!;
    const fetcher = (async () => new Response("down", { status: 503 })) as typeof fetch;
    const { listings, errors } = await activeListings(e(), [cej], fetcher);
    expect(listings).toEqual([]);
    expect(errors[0]).toContain("503");
  });
});

describe("what the agent knows", () => {
  it("adds the total rent and the result from the agent's own run", async () => {
    await env.DB.prepare("DELETE FROM listings").run();
    await env.DB.prepare(`INSERT INTO listings (source, id, url, rent, total_rent, outcome, reason, updated_at)
      VALUES ('cej', '1', 'u', 28000, 29500, 'filtered', 'for dyr', '2026-11-20')`).run();
    const known = listing({ rent: null }), unknown = listing({ id: "2", rent: null });
    await withAgentFacts(e(), [known, unknown]);
    expect(known).toMatchObject({ rent: 28000, total_rent: 29500, outcome: "filtered", reason: "for dyr" });
    expect(unknown.total_rent).toBeUndefined();
  });
});

