import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { saveSnapshot } from "../src/geo";
import { priceCheck, priceLine, priceReference, recordPageRent, referenceFrom } from "../src/price";
import type { Env, Listing } from "../src/types";

const NOW = new Date("2026-11-24T20:00:00Z");
const e = () => env as unknown as Env;
const rows = (zip: string, ...ppm: number[]) => ppm.map((p) => ({ zip, ppm: p }));
const listing = (id: string, over: Partial<Listing> = {}): Listing => ({ source: "s", landlord: "S", id, url: `https://x.example/${id}`, title: id, address: null,
  zip: "2100", city: "København Ø", m2: 80, rooms: 3, rent: 16000, available_from: null, status: null, status_detail: null, images: [], open: true, detected_at: "", ...over });

beforeEach(async () => {
  await env.DB.batch(["price_obs", "active_snapshot", "page_facts", "listings"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});

describe("price check", () => {
  const ref = referenceFrom([...rows("2100", 180, 190, 200, 210, 220), ...rows("2150", 150, 160), ...rows("2200", 170, 180, 190), ...rows("2300", 999)]);

  it("compares rent per m² with the postcode's median", () => {
    expect(ref.zip["2100"]).toEqual({ median: 200, count: 5 });
    expect(priceCheck(ref, { zip: "2100", m2: 100, rent: 17600 })).toEqual({ ppm: 176, typical: 200, count: 5, where: "2100", pct: -12, level: "under" });
    expect(priceCheck(ref, { zip: "2100", m2: 100, rent: 20600 })).toMatchObject({ pct: 3, level: "typical" });
    expect(priceCheck(ref, { zip: "2100", m2: 100, rent: 23000 })).toMatchObject({ pct: 15, level: "over" });
  });

  it("uses the postcodes around it when its own has too few, and says nothing with too few there", () => {
    // 21xx: 2100 (5) + 2150 (2) = 7 listings, median 190
    expect(priceCheck(ref, { zip: "2150", m2: 100, rent: 19000 })).toMatchObject({ where: "21xx", typical: 190, count: 7, level: "typical" });
    expect(priceCheck(ref, { zip: "2200", m2: 100, rent: 15000 })).toBeNull(); // 22xx has 3
    expect(ref.zip["2300"]).toBeUndefined(); // 999 kr./m² is left out
  });

  it("says nothing without size, rent or postcode, or for an implausible price", () => {
    expect(priceCheck(ref, { zip: "2100", m2: null, rent: 17000 })).toBeNull();
    expect(priceCheck(ref, { zip: "2100", m2: 100, rent: null })).toBeNull();
    expect(priceCheck(ref, { zip: null, m2: 100, rent: 17000 })).toBeNull();
    expect(priceCheck(ref, { zip: "2100", m2: 2, rent: 17000 })).toBeNull();
  });

  it("has a line for the push", () => {
    expect(priceLine(priceCheck(ref, { zip: "2100", m2: 100, rent: 17600 }))).toBe("176 kr./m², 12 % under normalen for 2100");
    expect(priceLine(priceCheck(ref, { zip: "2100", m2: 100, rent: 20000 }))).toBe("200 kr./m², normal pris for 2100");
    expect(priceLine(null)).toBeNull();
  });
});

describe("the price reference", () => {
  it("grows with every listing the cron sees, and fills in a rent read from the listing page", async () => {
    const seen = ["a", "b", "c", "d"].map((id, i) => listing(id, { rent: 15000 + i * 1000 }));
    await saveSnapshot(e(), "s", [...seen, listing("e", { rent: null }), listing("f", { m2: null })], NOW);
    const count = await env.DB.prepare("SELECT COUNT(*) AS n, COUNT(rent) AS r FROM price_obs").first<{ n: number; r: number }>();
    expect(count).toEqual({ n: 5, r: 4 }); // f has no size
    expect((await priceReference(e())).zip["2100"]).toBeUndefined(); // 4 rents: too few

    await recordPageRent(e(), "s", "e", 19000);
    expect((await priceReference(e())).zip["2100"]).toEqual({ median: 213, count: 5 }); // 187.5 200 212.5 225 237.5

    // Seen again: kept once, and a known rent is not overwritten.
    await saveSnapshot(e(), "s", [listing("e", { rent: 1 }), listing("g")], NOW);
    expect(await env.DB.prepare("SELECT rent FROM price_obs WHERE id = 'e'").first()).toEqual({ rent: 19000 });
  });

  it("also uses the listings the agent looked at (all there is in demo and test)", async () => {
    for (const [i, rent] of [14000, 15000, 16000, 17000, 18000].entries()) {
      await env.DB.prepare("INSERT INTO listings (source, id, url, zip, m2, rent, detected_at, updated_at) VALUES ('demo', ?1, 'u', '2200', 100, ?2, '2026-11-24', '2026-11-24')")
        .bind(`d${i}`, rent).run();
    }
    expect((await priceReference(e())).zip["2200"]).toEqual({ median: 160, count: 5 });
  });
});
