import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import capitalPage from "../../tests/fixtures/capitalbolig/listing.html?raw";
import cejPage from "../../tests/fixtures/cej/residence.html?raw";
import cityPage from "../../tests/fixtures/cityapartment/listing.html?raw";
import heimPage from "../../tests/fixtures/heimstaden/listing.html?raw";
import kerebyPage from "../../tests/fixtures/kereby/case.html?raw";
import { parseNumber, readPrices, type DetailConfig } from "../src/detail";
import { Budget, fillPrices, type MapListing } from "../src/geo";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const cfg = (name: string) => CATALOG_SOURCES.find((s) => s.name === name)!.detail as DetailConfig;

describe("reading prices from a listing page (same as agent/detail.py)", () => {
  it("parses Danish amounts", () => {
    expect(parseNumber("13.350,00")).toBe(13350);
    expect(parseNumber("20.700")).toBe(20700);
    expect(parseNumber("1250")).toBe(1250);
    expect(parseNumber("Inkl.")).toBe(0);
    expect(parseNumber("–")).toBeNull();
  });

  // Expected values come from the Python agent on the same fixtures.
  it.each([
    ["capitalbolig", capitalPage, 20700, 1250],
    ["cityapartment", cityPage, 21450, 1000],
    ["heimstaden", heimPage, 13350, 650],
    ["cej", cejPage, null, 2030],
    ["kereby", kerebyPage, null, 1030],
  ])("%s", async (name, page, rent, utilities) => {
    expect(await readPrices(page, cfg(name))).toMatchObject({ rent, utilities });
  });

  it("says when heating and water are paid to the supplier (no aconto)", async () => {
    const page = "<div><p>About a house 16250 DKK/md.</p><p>Heating</p><p>Water</p><p>not included</p><p>Casenumber 1</p></div>";
    expect(await readPrices(page, cfg("cityapartment"))).toEqual({ rent: 16250, utilities: null, total_rent: null, utilities_direct: true });
    expect(await readPrices(cityPage, cfg("cityapartment"))).toMatchObject({ utilities: 1000, utilities_direct: false });
  });

  it("adds Heimstaden's heating and water aconto together", async () => {
    const water = '<label style="flex-grow: 1;">A/C vand (pr. md.)</label>';
    expect(heimPage).toContain(water);
    const split = heimPage.replace(water, `<label>A/C varme (pr. md.)</label><span>700,00 kr.</span></div><div>${water}`);
    expect(await readPrices(split, cfg("heimstaden"))).toMatchObject({ rent: 13350, utilities: 1350, total_rent: 14700 });
  });
});

describe("filling in prices for the map", () => {
  beforeEach(async () => { await env.DB.prepare("DELETE FROM page_facts").run(); });
  const capital = CATALOG_SOURCES.find((s) => s.name === "capitalbolig")!;
  const listing = (id: string): MapListing => ({ source: "capitalbolig", landlord: "C", id, url: `https://x.example/bolig/${id}/`, title: null,
    address: null, zip: null, city: null, rent: null, m2: 70, rooms: 3, image: null });

  it("reads each listing page once, a few per request, and remembers it", async () => {
    const calls: string[] = [];
    const fetcher = (async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response(capitalPage); }) as typeof fetch;
    const noSleep = async () => {};
    const first = [listing("a"), listing("b"), listing("c")];
    expect(await fillPrices(env as unknown as Env, first, [capital], new Budget(2, noSleep), fetcher)).toHaveLength(1);
    expect(first[0]).toMatchObject({ rent: 20700, total_rent: 21950 });
    expect(calls).toHaveLength(2);
    const again = [listing("a"), listing("b"), listing("c")];
    expect(await fillPrices(env as unknown as Env, again, [capital], new Budget(2, noSleep), fetcher)).toHaveLength(0);
    expect(calls).toHaveLength(3); // only "c" was new
    expect(again.every((l) => l.total_rent === 21950)).toBe(true);
  });

  it("skips listings whose total is already known, and remembers a page that failed", async () => {
    const calls: string[] = [];
    const fetcher = (async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response("gone", { status: 404 }); }) as typeof fetch;
    const known = { ...listing("k"), rent: 10000, total_rent: 11000 };
    const failing = listing("f");
    await fillPrices(env as unknown as Env, [known, failing], [capital], new Budget(5, async () => {}), fetcher);
    expect(calls).toEqual(["https://x.example/bolig/f/"]);
    await fillPrices(env as unknown as Env, [listing("f")], [capital], new Budget(5, async () => {}), fetcher);
    expect(calls).toHaveLength(1); // not retried within a week
  });
});

describe("prices without a budget", () => {
  const capital = CATALOG_SOURCES.find((s) => s.name === "capitalbolig")!;
  it("with no budget, nothing is fetched and everything waits", async () => {
    let calls = 0;
    const fetcher = (async () => { calls++; return new Response(""); }) as typeof fetch;
    const waiting = await fillPrices(env as unknown as Env, [{ source: "capitalbolig", landlord: "C", id: "z", url: "https://capitalbolig.dk/bolig/z/",
      title: null, address: null, zip: null, city: null, rent: null, m2: 70, rooms: 3, image: null }], [capital], new Budget(0), fetcher);
    expect(waiting).toHaveLength(1);
    expect(calls).toBe(0);
  });
});

