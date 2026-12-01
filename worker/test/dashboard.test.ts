import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleApi } from "../src/api";
import { handleDashboard } from "../src/dashboard";
import { loadSources, submitProblem, validateMessage, validateProfile, validateSources, VALIDATORS } from "../src/settings";
import { CATALOG, CATALOG_SOURCES, SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const PASSWORD = "correct horse battery staple";
const NOW = new Date("2026-11-20T10:00:00Z");
const e = (over: Partial<Env> = {}): Env => ({
  ...(env as unknown as Env), DASHBOARD_PASSWORD: PASSWORD, AGENT_TOKEN: "agent", ...over,
});
const req = (path: string, init: RequestInit = {}) => new Request(`https://w.example${path}`, init);

async function loginCookie(): Promise<string> {
  const res = (await handleDashboard(req("/login", { method: "POST", body: new URLSearchParams({ password: PASSWORD }) }), e(), NOW))!;
  expect(res.status).toBe(303);
  return res.headers.get("Set-Cookie")!.split(";")[0];
}

async function ui(path: string, cookie: string, init: RequestInit = {}) {
  const res = (await handleDashboard(req(`/ui/api${path}`, {
    ...init, headers: { Cookie: cookie, "X-Bolig-Agent": "1", "Content-Type": "application/json", ...(init.headers || {}) },
  }), e(), NOW))!;
  return { status: res.status, body: (await res.json()) as any };
}

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM settings"), env.DB.prepare("DELETE FROM settings_history"),
    env.DB.prepare("DELETE FROM listings"), env.DB.prepare("DELETE FROM events"), env.DB.prepare("DELETE FROM heartbeat")]);
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
});

describe("dashboard access", () => {
  it("is off without a password, or when switched off", async () => {
    expect(await handleDashboard(req("/"), e({ DASHBOARD_PASSWORD: undefined }))).toBeNull();
    expect(await handleDashboard(req("/"), e({ DASHBOARD_ENABLED: "false" }))).toBeNull();
  });

  it("redirects to login and serves the login page", async () => {
    const res = (await handleDashboard(req("/"), e(), NOW))!;
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/login");
    const page = (await handleDashboard(req("/login"), e(), NOW))!;
    expect(await page.text()).toContain('name="password"');
    expect((await handleDashboard(req("/ui/api/overview"), e(), NOW))!.status).toBe(401);
  });

  it("logs in with the right password and serves the app", async () => {
    const cookie = await loginCookie();
    const res = (await handleDashboard(req("/", { headers: { Cookie: cookie } }), e(), NOW))!;
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("app.js");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects a wrong password, a tampered cookie and an expired one, and rate limits", async () => {
    const wrong = (await handleDashboard(req("/login", { method: "POST", body: new URLSearchParams({ password: "nope" }) }), e(), NOW))!;
    expect(wrong.headers.get("Location")).toBe("/login?e=wrong");
    const cookie = await loginCookie();
    const tampered = cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
    expect((await handleDashboard(req("/", { headers: { Cookie: tampered } }), e(), NOW))!.status).toBe(303);
    const later = new Date(NOW.getTime() + 31 * 86400_000);
    expect((await handleDashboard(req("/", { headers: { Cookie: cookie } }), e(), later))!.status).toBe(303);
    // another password invalidates sessions
    expect((await handleDashboard(req("/", { headers: { Cookie: cookie } }), e({ DASHBOARD_PASSWORD: "new" }), NOW))!.status).toBe(303);
    for (let i = 0; i < 10; i++) {
      await handleDashboard(req("/login", { method: "POST", headers: { "CF-Connecting-IP": "1.2.3.4" }, body: new URLSearchParams({ password: "x" }) }), e(), NOW);
    }
    const locked = (await handleDashboard(req("/login", { method: "POST", headers: { "CF-Connecting-IP": "1.2.3.4" }, body: new URLSearchParams({ password: PASSWORD }) }), e(), NOW))!;
    expect(locked.headers.get("Location")).toBe("/login?e=locked");
  });

  it("requires the custom header on writes", async () => {
    const cookie = await loginCookie();
    const res = (await handleDashboard(req("/ui/api/switch", { method: "POST", headers: { Cookie: cookie }, body: "{}" }), e(), NOW))!;
    expect(res.status).toBe(403);
  });
});

describe("settings", () => {
  it("validates, saves with history, rolls back, and serves /api/config to the agent", async () => {
    const cookie = await loginCookie();
    const bad = await ui("/settings/message", cookie, { method: "PUT", body: JSON.stringify({ value: "Hej {adrese}" }) });
    expect(bad.status).toBe(422);
    expect(bad.body.errors[0]).toContain("adrese");
    expect((await ui("/settings/message", cookie, { method: "PUT", body: JSON.stringify({ value: "v1 {adresse}" }) })).body).toEqual({ ok: true, version: 1 });
    expect((await ui("/settings/message", cookie, { method: "PUT", body: JSON.stringify({ value: "v2" }) })).body.version).toBe(2);
    const hist = await ui("/settings/message/history", cookie);
    expect(hist.body.map((h: any) => h.version)).toEqual([2, 1]);
    expect((await ui("/settings/message/rollback", cookie, { method: "POST", body: JSON.stringify({ version: 1 }) })).body.version).toBe(3);

    const cfgRes = (await handleApi(req("/api/config", { headers: { Authorization: "Bearer agent" } }), e()))!;
    const cfg = (await cfgRes.json()) as any;
    expect(cfg.message).toBe("v1 {adresse}");
    expect(cfg.profile).toBeNull();
    expect(cfg.sources).toEqual(SOURCES); // nothing chosen yet: no sources
    await ui("/settings/sources", cookie, { method: "PUT", body: JSON.stringify({ value: CATALOG.dk.sources }) });
    const cfg2 = (await (await handleApi(req("/api/config", { headers: { Authorization: "Bearer agent" } }), e()))!.json()) as any;
    expect(cfg2.sources.find((s: any) => s.name === "kereby").submit.flow).toBe("jorato_booking");
    expect((await handleApi(req("/api/config"), e()))!.status).toBe(401);
  });

  it("uses dashboard sources in the Worker once saved", async () => {
    const cookie = await loginCookie();
    const sources = structuredClone(CATALOG_SOURCES);
    sources[0].enabled = false;
    expect((await ui("/settings/sources", cookie, { method: "PUT", body: JSON.stringify({ value: sources }) })).body.ok).toBe(true);
    expect((await loadSources(e()))[0].enabled).toBe(false);
  });

  it("validates sources, profile and message", () => {
    expect(validateSources(CATALOG_SOURCES)).toEqual([]);
    const s = structuredClone(CATALOG_SOURCES[0]);
    expect(validateSources([s, s])[0]).toContain("navnet er brugt to gange");
    expect(validateSources([{ ...s, discover: { ...s.discover, url: "http://x.dk" } }])[0]).toContain("https");
    expect(validateSources([{ ...s, discover: { ...s.discover, cron: "*/2 * * * *" } }])[0]).toContain("cron");
    expect(validateSources([{ ...s, discover: { ...s.discover, fields: { ...s.discover.fields, id: { text: true, regex: "(" } } } }])[0]).toContain("ugyldig regex");
    expect(validateSources([{ ...s, submit: { mode: "http", flow: "nope" } }])[0]).toContain("submit.flow");
    expect(validateProfile({ search: { zip_codes: ["21"] } })[0]).toContain("postnummer");
    expect(validateProfile({ applicant: { birth_date: "24/04/1997" } })[0]).toContain("ÅÅÅÅ-MM-DD");
    expect(validateProfile({ search: { wish_list: [{ text: "Altan", weight: "nice" }], llm_inputs: ["description", "rent_per_m2"], min_score: 70, notify_min_score: 50 } })).toEqual([]);
    expect(validateProfile({ search: { wish_list: [{ text: "", weight: "nice" }] } })[0]).toContain("1–200 tegn");
    expect(validateProfile({ search: { wish_list: [{ text: "Altan", weight: "maybe" }] } })[0]).toContain("vægt");
    expect(validateProfile({ search: { llm_inputs: [] } })[0]).toContain("mindst én");
    expect(validateProfile({ search: { llm_inputs: ["applicant"] } })[0]).toContain("ukendt LLM-input");
    const rules = (r: unknown) => validateProfile({ notify: { rules: r } });
    expect(rules([{ name: "Frb", enabled: true, sources: ["cej"], zip_codes: ["1800-2000"], areas: ["Frederiksberg"], max_rent: 15000, min_rooms: 2 }, {}])).toEqual([]);
    expect(rules("alle")[0]).toContain("højst 20 regler");
    expect(rules(Array(21).fill({}))[0]).toContain("højst 20 regler");
    expect(rules([{ zip_codes: ["18"] }])[0]).toContain("notifikationsregel 1: postnummer");
    expect(rules([{ min_rent: 9000, max_rent: 8000 }])[0]).toContain("min_rent er større end max_rent");
    expect(rules([{ max_m2: -1 }])[0]).toContain("max_m2 skal være et tal");
    expect(rules([{ name: "x".repeat(61) }])[0]).toContain("60 tegn");
    expect(rules([{ sources: "cej" }])[0]).toContain("sources skal være en liste");
    const notify = (n: unknown) => validateProfile({ notify: n });
    expect(notify({ on_submitted: false, on_skipped: true, on_site_errors: false, quiet_hours: { enabled: true, start: "22:00", end: "07:00" } })).toEqual([]);
    expect(notify({ on_submitted: "no" })[0]).toContain("on_submitted");
    expect(notify({ quiet_hours: { enabled: true, start: "25:00", end: "07:00" } })[0]).toContain("klokkeslæt");
    expect(notify({ quiet_hours: { enabled: true, start: "07:00", end: "07:00" } })[0]).toContain("samme klokkeslæt");
    expect(validateProfile({ search: { min_score: 60, notify_min_score: 80 } })[0]).toContain("push-grænsen");
    expect(validateProfile({ search: { min_score: 120 } })[0]).toContain("mellem 0 og 100");
    expect(validateProfile({ search: { zip_codes: ["41264", "10115-10179", "2100"] } })).toEqual([]);
    expect(validateProfile({ search: { zip_codes: ["123456"] } })[0]).toContain("4–5 cifre");
    expect(validateMessage({ templates: [{ name: "standard", text: "Hej {udlejer}" }, { name: "kort", text: "Kort {adresse}" }] })).toEqual([]);
    expect(validateMessage({ templates: [{ name: "a", text: "x" }, { name: "a", text: "y" }] })[0]).toContain("brugt to gange");
    expect(validateMessage({ templates: [{ name: "kort", text: "{adrese}" }] })[0]).toContain("ukendte pladsholdere: adrese");
    expect(validateMessage({ templates: [] })[0]).toContain("mindst én");
    expect(validateProfile({ message_rules: [{ template: "kort", sources: ["kereby"] }, { template: "fam", min_rooms: 4 }] })).toEqual([]);
    expect(validateProfile({ message_rules: [{ template: "kort" }] })[0]).toContain("mindst én betingelse");
    expect(validateProfile({ message_rules: [{ template: "kort", zip_codes: ["21"] }] })[0]).toContain("postnummer");
  });

  it("offers suggestions for Sweden, Finland and Germany too, all push only", () => {
    expect(Object.keys(CATALOG).sort()).toEqual(["de", "dk", "fi", "se"]);
    for (const c of ["se", "fi", "de"]) {
      expect(CATALOG[c].sources.length).toBeGreaterThan(0);
      for (const s of CATALOG[c].sources) expect((s.submit as { mode: string }).mode).toBe("manual");
    }
    expect(VALIDATORS.sources(CATALOG_SOURCES)).toEqual([]);
  });

  it("starts with no own sources and offers the Danish catalog", () => {
    expect(SOURCES).toEqual([]);
    expect(CATALOG.dk.name.en).toBe("Denmark");
    expect(CATALOG.dk.sources.map((s) => s.name).sort()).toEqual(["capitalbolig", "cej", "cityapartment", "heimstaden", "kereby"]);
    for (const s of CATALOG.dk.sources) expect((s.catalog as { description: { en: string } }).description.en.length).toBeGreaterThan(10);
  });

  it("only lets a source send by itself with a complete form config, checked on save", async () => {
    expect(VALIDATORS.sources(CATALOG_SOURCES)).toEqual([]);
    const base = CATALOG_SOURCES.find((x) => x.name === "cityapartment")!;
    const broken = { ...base, submit: { mode: "http", flow: "form_post", form_selector: "", fields: {} } };
    expect(submitProblem(broken)).toContain("CSS-selector");
    expect(submitProblem({ ...broken, submit: { ...broken.submit, form_selector: "form#a" } })).toContain("felter");
    expect(submitProblem({ ...broken, submit: { ...broken.submit, form_selector: "form#a", fields: { name: "{applicant.name}" } } })).toBeNull();
    expect(VALIDATORS.sources([broken])[0]).toContain("Udfyld og send formularen");
    // An older saved list with such a source still loads (no silent fallback to the defaults).
    expect(validateSources([broken])).toEqual([]);
    expect(validateMessage("")).toHaveLength(1);
  });
});

describe("overview and status", () => {
  it("summarises listings, events and sources, and stores landlord status", async () => {
    const cookie = await loginCookie();
    await ui("/settings/sources", cookie, { method: "PUT", body: JSON.stringify({ value: CATALOG.dk.sources }) });
    const ev = async (id: string, kind: string, score: number, seconds = 90) =>
      handleApi(req("/api/event", { method: "POST", headers: { Authorization: "Bearer agent" },
        body: JSON.stringify({ listing: { source: "kereby", id, title: `T${id}`, url: "https://x" }, kind, score, data: { seconds } }) }), e(), NOW);
    await ev("1", "dry_run", 80);
    await ev("2", "low_score", 30);
    await ev("3", "match", 75, 150);
    await env.STATE.put("state:kereby", JSON.stringify({ a: [1, 1], b: [0, 1] }));

    const o = (await ui("/overview", cookie)).body;
    expect(o.totals).toMatchObject({ dry_run: 1, skipped: 1, manual: 1 });
    expect(o.active.find((a: any) => a.source === "kereby")).toMatchObject({ open: 1, known: 2, mode: "http" });
    expect(o.scores.find((b: any) => b.bin === 8).n).toBe(1);
    expect(o.timing.map((t: any) => t.seconds).sort()).toEqual([150, 90]);
    expect(o.listings).toHaveLength(3);

    expect((await ui("/listings/status", cookie, { method: "POST", body: JSON.stringify({ source: "kereby", id: "1", status: "rejected" }) })).body.ok).toBe(true);
    expect((await ui("/listings/status", cookie, { method: "POST", body: JSON.stringify({ source: "kereby", id: "1", status: "maybe" }) })).status).toBe(400);
    expect((await ui("/overview", cookie)).body.totals.status_rejected).toBe(1);
  });

  it("toggles the kill switch", async () => {
    const cookie = await loginCookie();
    await ui("/switch", cookie, { method: "POST", body: JSON.stringify({ enabled: false }) });
    expect(await env.STATE.get("ENABLED")).toBe("false");
    await ui("/switch", cookie, { method: "POST", body: JSON.stringify({ enabled: true }) });
    expect(await env.STATE.get("ENABLED")).toBeNull();
  });
});

describe("listing details", () => {
  it("returns a listing's events with parsed data", async () => {
    const cookie = await loginCookie();
    await handleApi(req("/api/event", { method: "POST", headers: { Authorization: "Bearer agent" },
      body: JSON.stringify({ listing: { source: "x", id: "1" }, kind: "dry_run", data: { proposal: { submit: { flow: "form_post" } } } }) }), e(), NOW);
    const r = await ui("/listing?source=x&id=1", cookie);
    expect(r.body[0]).toMatchObject({ kind: "dry_run", data: { proposal: { submit: { flow: "form_post" } } } });
    expect((await ui("/listing?source=x", cookie)).status).toBe(400);
  });
});

describe("add-a-site suggestions", () => {
  beforeEach(async () => { await env.DB.prepare("DELETE FROM suggestions").run(); });

  it("creates a job, records a failed dispatch, and lets the agent store the result", async () => {
    const cookie = await loginCookie();
    expect((await ui("/suggest", cookie, { method: "POST", body: JSON.stringify({ url: "ikke en url" }) })).status).toBe(400);
    const created = await ui("/suggest", cookie, { method: "POST", body: JSON.stringify({ url: "https://udlejer.example/ledige" }) });
    expect(created.body.ok).toBe(true);
    const id = created.body.id;
    // no GITHUB_TOKEN in tests: the job is marked as an error instead of hanging
    expect((await ui(`/suggest/${id}`, cookie)).body).toMatchObject({ status: "error", url: "https://udlejer.example/ledige" });

    const post = (body: unknown, token = "agent") => handleApi(req("/api/suggestion", { method: "POST",
      headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), e(), NOW);
    expect((await post({ id, status: "done" }, "wrong"))!.status).toBe(401);
    expect(await (await post({ id, status: "done", result: { source: { name: "udlejer" } } }))!.json()).toEqual({ ok: true });
    expect((await ui(`/suggest/${id}`, cookie)).body).toMatchObject({ status: "done", result: { source: { name: "udlejer" } } });
    expect((await post({ id, status: "weird" }))!.status).toBe(400);
  });

  it("guards the agent's test-source endpoint", async () => {
    const r = (await handleApi(req("/api/test-source", { method: "POST", headers: { Authorization: "Bearer agent" }, body: "{}" }), e(), NOW))!;
    expect(r.status).toBe(400);
    const anon = (await handleApi(req("/api/test-source", { method: "POST", body: "{}" }), e(), NOW))!;
    expect(anon.status).toBe(401);
  });
});

describe("notification test push", () => {
  it("sends only in live mode and only with a topic", async () => {
    const cookie = await loginCookie();
    const send = async (over: Partial<Env>, mode = "live") => {
      const res = (await handleDashboard(req("/ui/api/notify/test", { method: "POST", body: "{}",
        headers: { Cookie: cookie, "X-Bolig-Agent": "1", "X-Bolig-Mode": mode } }), e(over), NOW))!;
      return { status: res.status, body: (await res.json()) as any };
    };
    expect((await send({ NTFY_TOPIC: "t" }, "demo")).status).toBe(403);
    expect((await send({ NTFY_TOPIC: undefined })).status).toBe(409);
    const calls: string[] = [];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push(String(init?.body));
      return new Response("{}");
    });
    try {
      expect((await send({ NTFY_TOPIC: "t" })).body).toEqual({ ok: true, devices: 0, ntfy: true });
    } finally {
      spy.mockRestore();
    }
    expect(JSON.parse(calls[0])).toMatchObject({ topic: "t", title: "Lejebolig agent: testbesked" });
  });

  it("says why ntfy refused the test message", async () => {
    const cookie = await loginCookie();
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ error: "limit reached: daily message quota reached" }), { status: 429 }));
    try {
      const res = (await handleDashboard(req("/ui/api/notify/test", { method: "POST", body: "{}",
        headers: { Cookie: cookie, "X-Bolig-Agent": "1", "X-Bolig-Mode": "live" } }), e({ NTFY_TOPIC: "t" }), NOW))!;
      expect(res.status).toBe(502);
      expect(((await res.json()) as { errors: string[] }).errors[0]).toMatch(/daglige kvote/);
    } finally {
      spy.mockRestore();
      await env.STATE.delete("push:error");
    }
  });
});

describe("overview and ntfy topic", () => {
  it("shows the last check, the image and the dry-run state", async () => {
    const cookie = await loginCookie();
    expect((await ui("/overview", cookie)).body.last_check).toBeNull();
    await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES ('* * * * *', '2026-11-20T09:59:00Z')").run();
    await handleApi(req("/api/event", { method: "POST", headers: { Authorization: "Bearer agent", "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "match", listing: { source: "cej", id: "1", url: "https://x.example/1", images: ["https://img.example/a.jpg", "https://img.example/b.jpg"], available_from: "2027-01-01" }, data: { seconds: 42 } }) }), e());
    const o = (await ui("/overview", cookie)).body;
    expect(o.last_check).toBe("2026-11-20T09:59:00Z");
    expect(o.dry_run).toBe(true);
    expect(o.listings[0]).toMatchObject({ image: "https://img.example/a.jpg", available_from: "2027-01-01", seconds: 42 });
  });

  it("only gives the ntfy topic to the signed-in owner in live mode", async () => {
    const cookie = await loginCookie();
    const get = async (mode: string) => (await (await handleDashboard(req("/ui/api/notify/topic", { headers: { Cookie: cookie, "X-Bolig-Mode": mode } }), e({ NTFY_TOPIC: "secret-topic" }), NOW))!.json()) as any;
    expect((await get("live")).topic).toBe("secret-topic");
    expect((await get("demo")).topic).toBeNull();
    const pub = (await (await handleDashboard(req("/demo/ui/api/notify/topic"), e({ NTFY_TOPIC: "secret-topic" }), NOW))!.json()) as any;
    expect(pub.topic).toBeNull();
  });
});

describe("install as an app", () => {
  it("serves the manifest and icons without a login", async () => {
    for (const path of ["/manifest.webmanifest", "/icon-192.png", "/apple-touch-icon.png"]) {
      const res = (await handleDashboard(req(path), e(), NOW))!;
      expect(res.status, path).toBe(200);
    }
    const areas = (await handleDashboard(req("/geo/dk-areas.json"), e(), NOW))!;
    expect(areas.status).toBe(200);
    expect(areas.headers.get("Cache-Control")).toContain("max-age");
    const dk = (await areas.json()) as any;
    expect(dk.postcodes.some((p: any) => p[0] === "2100")).toBe(true);
    const manifest = (await (await handleDashboard(req("/manifest.webmanifest"), e(), NOW))!.json()) as any;
    expect(manifest.display).toBe("standalone");
  });
});

describe("star and hide", () => {
  it("marks a listing and shows it in the overview", async () => {
    const cookie = await loginCookie();
    await handleApi(req("/api/event", { method: "POST", headers: { Authorization: "Bearer agent", "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "match", listing: { source: "cej", id: "9", url: "https://x.example/9" } }) }), e());
    expect((await ui("/listings/mark", cookie, { method: "POST", body: JSON.stringify({ source: "cej", id: "9", starred: true }) })).body).toEqual({ ok: true });
    expect((await ui("/listings/mark", cookie, { method: "POST", body: JSON.stringify({ source: "cej", id: "9", dismissed: true }) })).body).toEqual({ ok: true });
    expect((await ui("/overview", cookie)).body.listings[0]).toMatchObject({ starred: 1, dismissed: 1 });
    expect((await ui("/listings/mark", cookie, { method: "POST", body: JSON.stringify({ source: "cej", id: "9", starred: "yes" }) })).status).toBe(400);
    expect((await ui("/listings/mark", cookie, { method: "POST", body: JSON.stringify({ source: "cej", id: "9" }) })).status).toBe(400);
  });

  it("is refused in the public demo", async () => {
    const res = (await handleDashboard(req("/demo/ui/api/listings/mark", { method: "POST", headers: { "X-Bolig-Agent": "1" }, body: "{}" }), e(), NOW))!;
    expect(res.status).toBe(403);
  });
});

