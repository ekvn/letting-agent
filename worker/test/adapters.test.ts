import { describe, expect, it } from "vitest";
import cejBody from "../../tests/fixtures/cej/search_data.remix-deferred.txt?raw";
import kerebyBody from "../../tests/fixtures/kereby/bolig.html?raw";
import { decodeEntities, extractListings, parseRemixDeferred } from "../src/adapters";
import { CATALOG_SOURCES as SOURCES } from "../src/sources.generated";

const cej = SOURCES.find((s) => s.name === "cej")!;
const kereby = SOURCES.find((s) => s.name === "kereby")!;
const NOW = "2026-11-20T10:00:00.000Z";

describe("cej (remix-deferred JSON)", () => {
  it("parses the deferred body", () => {
    const doc = parseRemixDeferred(cejBody) as { searchResponse: { items: unknown[] }; pageSize: number };
    expect(doc.pageSize).toBe(32);
    expect(doc.searchResponse.items).toHaveLength(28);
  });

  it("normalizes listings", async () => {
    const listings = await extractListings(cejBody, cej, NOW);
    expect(listings).toHaveLength(28);
    expect(listings[0]).toMatchObject({
      source: "cej",
      landlord: "CEJ Udlejning",
      id: "d7931a7bccfe42db8c176bdec0ba9190",
      url: "https://udlejning.cej.dk/boliger/d7931a7bccfe42db8c176bdec0ba9190",
      title: "Stor 2-værelses lejlighed på skønne Rantzausgade",
      address: "Rantzausgade 60C, 3., th",
      zip: "2200",
      city: "København N",
      m2: 87,
      rooms: 2,
      rent: 16900,
      available_from: "2027-01-01",
      status: "available",
      status_detail: null,
      open: true,
      detected_at: NOW,
    });
    expect(listings[0].images.length).toBeGreaterThan(0);
  });

  it("marks reserved and leads-disabled listings as not open", async () => {
    const listings = await extractListings(cejBody, cej, NOW);
    const open = listings.filter((l) => l.open);
    expect(open.length).toBeGreaterThan(0);
    for (const l of open) {
      expect(l.status).toBe("available");
      expect(l.status_detail).toBeNull();
    }
    expect(listings.some((l) => l.status_detail === "leadsDisabled" && !l.open)).toBe(true);
    expect(listings.some((l) => l.status === "reserved" && !l.open)).toBe(true);
  });
});

describe("kereby (HTML cards)", () => {
  it("normalizes listings", async () => {
    const listings = await extractListings(kerebyBody, kereby, NOW);
    expect(listings).toHaveLength(17);
    expect(listings[0]).toMatchObject({
      source: "kereby",
      landlord: "Kereby",
      id: "28738",
      url: "https://kereby.dk/bolig/heimdalsgade-10b-st-2200-kobenhavn-n/",
      title: "5 vær. på Nørrebro",
      address: "Heimdalsgade 10B, st.",
      zip: "2200",
      city: "København N",
      m2: 95,
      rooms: 5,
      rent: 25333,
      status: "available",
      open: true,
    });
    expect(listings[0].images).toHaveLength(6);
    expect(listings[0].images[0]).toMatch(/^https:\/\/media\.jorato\.com\//);
  });

  it("only available cards are open, and only they have their own url", async () => {
    const listings = await extractListings(kerebyBody, kereby, NOW);
    const open = listings.filter((l) => l.open);
    expect(open.map((l) => l.id)).toEqual(["28738", "28682", "28666", "28650", "28262"]);
    for (const l of listings.filter((x) => !x.open)) {
      expect(["reserved", "completed"]).toContain(l.status);
    }
  });
});

describe("decodeEntities", () => {
  it("decodes named and numeric entities", () => {
    expect(decodeEntities("A &amp; B &#248; &#xE6; &quot;x&quot;")).toBe('A & B ø æ "x"');
  });
});
