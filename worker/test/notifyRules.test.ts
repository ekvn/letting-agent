import { describe, expect, it } from "vitest";
import { areaMatches, matchingRules, newListingPush, ruleMatches, zipMatches } from "../src/notifyRules";
import type { Listing } from "../src/types";

const listing = (over: Partial<Listing> = {}): Listing => ({
  source: "cej", landlord: "CEJ", id: "1", url: "https://example.invalid/1", title: "3 vær. lejlighed",
  address: "Gammel Kongevej 100, 2. th", zip: "1850", city: "Frederiksberg C", m2: 80, rooms: 3, rent: 14000,
  available_from: null, status: null, status_detail: null, images: [], open: true, detected_at: "2026-11-20T10:00:00Z",
  ...over,
});

describe("notification rules", () => {
  it("an empty rule matches every new listing", () => {
    expect(ruleMatches({}, listing())).toBe(true);
    expect(ruleMatches({ name: "Alle" }, listing({ zip: null, rent: null }))).toBe(true);
  });

  it("a disabled rule never matches", () => {
    expect(ruleMatches({ enabled: false }, listing())).toBe(false);
  });

  it("limits by source", () => {
    expect(ruleMatches({ sources: ["kereby"] }, listing())).toBe(false);
    expect(ruleMatches({ sources: ["kereby", "cej"] }, listing())).toBe(true);
  });

  it("matches postcode ranges, with or without spaces", () => {
    expect(zipMatches("1850", ["1800-2000"])).toBe(true);
    expect(zipMatches("2100", ["1800-2000"])).toBe(false);
    expect(zipMatches("114 55", ["11455"])).toBe(true);
    expect(zipMatches(null, ["1800-2000"])).toBe(false);
  });

  it("matches area names as whole words", () => {
    expect(areaMatches(listing(), ["frederiksberg"])).toBe(true);
    expect(areaMatches(listing({ city: "København N", address: "X" }), ["København NV"])).toBe(false);
    expect(areaMatches(listing({ city: "København NV", address: "X" }), ["København N"])).toBe(false);
  });

  it("passes the area if the postcode OR the area name matches", () => {
    const rule = { zip_codes: ["1800-2000"], areas: ["Frederiksberg"] };
    expect(ruleMatches(rule, listing({ zip: "2000", city: "Frederiksberg" }))).toBe(true);
    expect(ruleMatches(rule, listing({ zip: "9999", city: "Frederiksberg" }))).toBe(true);
    expect(ruleMatches(rule, listing({ zip: "2100", city: "København Ø", address: "Øster Allé 1" }))).toBe(false);
  });

  it("checks rent, rooms and m², and lets a missing value pass", () => {
    expect(ruleMatches({ max_rent: 15000 }, listing())).toBe(true);
    expect(ruleMatches({ max_rent: 13000 }, listing())).toBe(false);
    expect(ruleMatches({ min_rent: 15000 }, listing())).toBe(false);
    expect(ruleMatches({ max_rent: 13000 }, listing({ rent: null }))).toBe(true);
    expect(ruleMatches({ min_rooms: 2, max_rooms: 3 }, listing())).toBe(true);
    expect(ruleMatches({ min_rooms: 4 }, listing())).toBe(false);
    expect(ruleMatches({ min_m2: 90 }, listing())).toBe(false);
  });

  it("returns every matching rule and builds the push", () => {
    const rules = [{ name: "Alle" }, { name: "Frb", zip_codes: ["1800-2000"] }, { name: "Østerbro", zip_codes: ["2100"] }];
    const hits = matchingRules(rules, listing());
    expect(hits.map((r) => r.name)).toEqual(["Alle", "Frb"]);
    expect(matchingRules(undefined, listing())).toEqual([]);
    const msg = newListingPush(listing({ rent: null }), hits);
    expect(msg.title).toBe("Ny bolig: 3 vær. lejlighed");
    expect(msg.message).toContain("husleje ukendt");
    expect(msg.message).toContain("Regel: Alle, Frb");
    expect(msg.click).toBe("https://example.invalid/1");
  });
});
