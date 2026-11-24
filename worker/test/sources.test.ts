import { describe, expect, it } from "vitest";
import cap from "../../tests/fixtures/capitalbolig/list.html?raw";
import city from "../../tests/fixtures/cityapartment/list.html?raw";
import heim from "../../tests/fixtures/heimstaden/list.html?raw";
import { extractListings, normalizeDate, zipIncluded } from "../src/adapters";
import { sourcesForCron } from "../src/index";
import { CATALOG, CATALOG_SOURCES as SOURCES } from "../src/sources.generated";

const src = (name: string) => SOURCES.find((s) => s.name === name)!;
const NOW = "2026-11-20T10:00:00.000Z";

describe("heimstaden", () => {
  it("keeps only Greater Copenhagen and parses cards", async () => {
    const ls = await extractListings(heim, src("heimstaden"), NOW);
    expect(ls).toHaveLength(61);
    expect(ls.every((l) => Number(l.zip) >= 1000 && Number(l.zip) <= 2999)).toBe(true);
    expect(ls[0]).toMatchObject({
      id: "9-323-27",
      url: "https://www.heimstaden.dk/lejebolig/cf-richs-vej-105c-1-108-2000-frederiksberg/",
      address: "C.F. Richs Vej 105C, 1. 108",
      zip: "2000",
      city: "Frederiksberg",
      rent: 8300,
      m2: 23,
      rooms: 1,
      available_from: "2027-02-01",
      open: true,
    });
    expect(ls.every((l) => l.id && l.rent && l.m2 && l.rooms)).toBe(true);
  });

  it("is fetched via GitHub, the others every minute", () => {
    const dk = CATALOG.dk.sources;
    expect(sourcesForCron("*/5 * * * *", dk).map((s) => s.name)).toEqual([]);
    expect(sourcesForCron("* * * * *", dk).map((s) => s.name)).toEqual(["capitalbolig", "cej", "cityapartment", "kereby"]);
    expect(sourcesForCron(undefined, dk)).toHaveLength(4); // heimstaden: .github/workflows/poll.yml
    expect(sourcesForCron("*/5 * * * *", SOURCES).map((s) => s.name)).toContain("sato"); // 2 MB page
  });
});

describe("capitalbolig", () => {
  it("uses the url slug as id and parses the card text", async () => {
    const ls = await extractListings(cap, src("capitalbolig"), NOW);
    expect(ls).toHaveLength(13); // 18 cards, of which 5 are parking spaces and garages
    expect(new Set(ls.map((l) => l.id)).size).toBe(13);
    expect(ls.find((l) => l.id === "henriettevej-1a-1-tv-2920-charlottenlund")).toMatchObject({
      address: "Henriettevej 1a, 1 tv", zip: "2920", city: "Charlottenlund", m2: 127.7, rooms: 3, rent: null,
    });
  });

  it("leaves out parking spaces and garages (skip_when)", async () => {
    const ids = (await extractListings(cap, src("capitalbolig"), NOW)).map((l) => l.id);
    expect(ids.filter((id) => /p-pladser|garager/.test(id))).toEqual([]);
    const all = await extractListings(cap, { ...src("capitalbolig"), discover: { ...src("capitalbolig").discover, skip_when: undefined } }, NOW);
    const parking = all.find((l) => l.id === "udlejning-af-p-pladser-ved-skelmosevej-2500-valby")!;
    expect(parking).toMatchObject({ m2: null, rooms: null });
    expect(all).toHaveLength(18);
  });
});

describe("cityapartment", () => {
  it("parses the card text without noscript markup", async () => {
    const ls = await extractListings(city, src("cityapartment"), NOW);
    expect(ls).toHaveLength(7);
    expect(ls.find((l) => l.id === "39041")).toMatchObject({
      url: "https://cityapartment.dk/cityapartments/osterbrogade-39-2-tv/",
      address: "ØSTERBROGADE 39, 2. TV.",
      zip: "2100",
      rent: 21450,
      m2: 132,
      rooms: 4,
      available_from: "2027-01-15",
      title: "4-room apartment in Østerbro",
    });
    expect(ls.every((l) => !l.address?.includes("<"))).toBe(true);
  });
});

describe("helpers", () => {
  it("normalizes dates", () => {
    expect(normalizeDate("15/01/2027")).toBe("2027-01-15");
    expect(normalizeDate("1-2-2027")).toBe("2027-02-01");
    expect(normalizeDate("Ledig nu")).toBe("Ledig nu");
    expect(normalizeDate(null)).toBeNull();
  });
  it("matches zip ranges", () => {
    expect(zipIncluded("2100", ["1000-2999"])).toBe(true);
    expect(zipIncluded("4420", ["1000-2999"])).toBe(false);
    expect(zipIncluded(null, ["1000-2999"])).toBe(false);
    expect(zipIncluded(null, undefined)).toBe(true);
  });
});

describe("child selectors with several matches", () => {
  it("takes the first match that fits the regex and skips dead links", async () => {
    const html = `<div class="card"><a href="#">86 m²</a><a href="/bolig/1">Vej 1</a>
      <p class="h">86 m²</p><p class="h">Zip code 2200</p><p class="h">14000 DKK</p></div>
      <div class="card"><a href="javascript:void(0)">x</a><a href="/bolig/2">Vej 2</a><p class="h">Zip code 2100</p></div>`;
    const source = { name: "t", landlord: "T", enabled: true, discover: { type: "html" as const, url: "https://x.dk/list",
      item_selector: "div.card", fields: {
        id: { selector: "a", attr: "href", regex: "/bolig/(\\d+)" }, url: { selector: "a", attr: "href" },
        zip: { selector: "p.h", text: true, regex: "Zip code (\\d{4})" }, rent: { selector: "p.h", text: true, regex: "(\\d+) DKK" } } } };
    const ls = await extractListings(html, source, "2026-11-20T00:00:00Z");
    expect(ls.map((l) => [l.id, l.url, l.zip, l.rent])).toEqual([
      ["1", "https://x.dk/bolig/1", "2200", 14000],
      ["2", "https://x.dk/bolig/2", "2100", null],
    ]);
  });
});
