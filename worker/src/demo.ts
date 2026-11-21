import type { Listing, SourceConfig } from "./types";

/**
 * Demo mode's stand-ins for the two dashboard features that would otherwise start
 * real work: "Tilføj hjemmeside" (an LLM run on GitHub) and "Test" of an adapter whose
 * site does not exist. Everything is invented; demo.invalid never resolves.
 */

export const DEMO_SUGGEST_DELAY_MS = 9000; // the wizard shows its progress steps first
export const DEMO_HOST = "https://demo.invalid";

export function isDemoUrl(url: string): boolean {
  try {
    return new URL(url).hostname === "demo.invalid";
  } catch {
    return false;
  }
}

const STREETS = ["Eksempelvej", "Prøvegade", "Demoallé", "Modelvej", "Fiktivgade", "Skitsevej", "Udkastgade", "Attrapgade"];

export function demoListings(now: Date): Listing[] {
  return STREETS.map((street, i) => ({
    source: "eksempel",
    landlord: "Eksempel Udlejning",
    id: `ex-${101 + i}`,
    url: `${DEMO_HOST}/bolig/ex-${101 + i}`,
    title: `${street} ${3 + i * 4}, ${(i % 4) + 1}. th.`,
    address: `${street} ${3 + i * 4}, ${(i % 4) + 1}. th.`,
    zip: ["1360", "1820", "2100", "2200", "2300", "1452", "2000", "2100"][i],
    city: ["København K", "Frederiksberg C", "København Ø", "København N", "København S", "København K", "Frederiksberg", "København Ø"][i],
    m2: 58 + i * 9,
    rooms: 2 + (i % 3),
    rent: 9800 + i * 1150,
    available_from: new Date(now.getTime() + (20 + i * 7) * 86_400_000).toISOString().slice(0, 10),
    status: i % 5 === 4 ? "Udlejet" : "Ledig",
    status_detail: null,
    images: [],
    open: i % 5 !== 4,
    detected_at: now.toISOString(),
  }));
}

export function demoSource(url: string): SourceConfig {
  return {
    name: "eksempel",
    landlord: "Eksempel Udlejning",
    enabled: true,
    discover: {
      type: "html",
      url,
      item_selector: "div.property-card",
      fields: {
        id: { attr: "data-property-id" },
        url: { selector: "a.property-card__link", attr: "href" },
        title: { selector: ".property-card__title", text: true },
        address: { selector: ".property-card__address", text: true },
        zip: { selector: ".property-card__address", text: true, regex: "\\b(\\d{4})\\b" },
        rent: { selector: ".property-card__price", text: true, regex: "([\\d.]+) kr" },
        m2: { selector: ".property-card__facts", text: true, regex: "(\\d+) m²" },
        rooms: { selector: ".property-card__facts", text: true, regex: "(\\d+) vær" },
        status: { selector: ".property-card__badge", text: true },
      },
      open_when: { status: "Ledig" },
    },
    detail: {
      type: "text_regex",
      container: "main",
      fields: {
        rent: { regex: "Husleje ([\\d.,]+) kr", number: true },
        utilities: { sum_regex: ["Aconto varme ([\\d.,]+) kr", "Aconto vand ([\\d.,]+) kr"] },
        available_from: { regex: "Ledig fra (\\d{2}-\\d{2}-\\d{4})", date: true },
        year_built: { regex: "Opført (\\d{4})", number: true },
      },
    },
    submit: {
      mode: "http",
      flow: "form_post",
      form_selector: "form#contact",
      fields: { name: "{applicant.name}", email: "{applicant.email}", phone: "{applicant.phone}", message: "{message}" },
      expect_text: "Tak for din henvendelse",
    },
  };
}

export function demoTest(now: Date) {
  const listings = demoListings(now);
  return {
    ok: true,
    errors: [],
    count: listings.length,
    open: listings.filter((l) => l.open).length,
    missing: { url: 0, address: 0, zip: 0, rent: 0, m2: 0, rooms: 0 },
    ms: 812,
    listings,
    demo: true,
  };
}

/** What a finished suggestion job looks like, for a URL pasted in demo mode. */
export function demoSuggestion(url: string, now: Date) {
  const target = isDemoUrl(url) ? url : `${DEMO_HOST}/ledige-boliger`;
  return {
    source: demoSource(target),
    test: demoTest(now),
    quality: 0.97,
    detail_values: { rent: 12450, utilities: 900, available_from: "2027-01-01", year_built: 1898 },
    submit_info: {
      kind: "form_post",
      summary: [
        `POST ${DEMO_HOST}/kontakt (urlencoded)`,
        "Felter: name ← {applicant.name}, email ← {applicant.email}, phone ← {applicant.phone}, message ← {message}",
        "Besked: din tekst",
      ],
    },
    notes: [
      "Demo: intet er hentet fra nettet, og ingen LLM er kaldt. Forslaget er et fast eksempel.",
      isDemoUrl(url) ? "Kortene blev fundet ud fra fælles klasser (div.property-card)." : `Adressen ${url} bruges ikke i demo; eksemplet viser en opdigtet udlejer.`,
    ],
    model: "demo",
  };
}
