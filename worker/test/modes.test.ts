import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleApi } from "../src/api";
import { handleDashboard } from "../src/dashboard";
import { envFor, modeFrom } from "../src/mode";
import { handleSandbox, runChecks, SANDBOX_SOURCE, startTestRun, testRunStatus } from "../src/sandbox";
import type { Env } from "../src/types";

const PASSWORD = "correct horse battery staple";
const NOW = new Date("2026-11-20T10:00:00Z");
const ORIGIN = "https://w.example";
const e = (over: Partial<Env> = {}): Env => ({
  ...(env as unknown as Env), DASHBOARD_PASSWORD: PASSWORD, AGENT_TOKEN: "agent", ...over,
});
const req = (path: string, init: RequestInit = {}) => new Request(`${ORIGIN}${path}`, init);
const agent = (path: string, mode: string | null, init: RequestInit = {}) =>
  req(path, { ...init, headers: { Authorization: "Bearer agent", "Content-Type": "application/json", ...(mode ? { "X-Bolig-Mode": mode } : {}) } });

async function loginCookie(): Promise<string> {
  const res = (await handleDashboard(req("/login", { method: "POST", body: new URLSearchParams({ password: PASSWORD }) }), e(), NOW))!;
  return res.headers.get("Set-Cookie")!.split(";")[0];
}
async function ui(path: string, mode: string, cookie: string, init: RequestInit = {}, over: Partial<Env> = {}) {
  const res = (await handleDashboard(req(`/ui/api${path}`, {
    ...init, headers: { Cookie: cookie, "X-Bolig-Agent": "1", "X-Bolig-Mode": mode, "Content-Type": "application/json" },
  }), e(over), NOW))!;
  return { status: res.status, body: (await res.json()) as any };
}
const count = async (db: D1Database, table: string) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

beforeEach(async () => {
  for (const db of [env.DB, env.DEMO_DB, env.TEST_DB]) {
    await db.batch(["settings", "settings_history", "listings", "events", "submissions", "suggestions", "test_runs", "sandbox_requests"]
      .map((t) => db.prepare(`DELETE FROM ${t}`)));
  }
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
});

const listing = { source: "cej", id: "x1", url: "https://example.org/x1", title: "Testvej 1" };

describe("mode routing", () => {
  it("reads the mode header, defaulting to live", () => {
    expect(modeFrom(req("/", { headers: { "X-Bolig-Mode": "Demo" } }))).toBe("demo");
    expect(modeFrom(req("/", { headers: { "X-Bolig-Mode": "prod" } }))).toBe("live");
    expect(modeFrom(req("/"))).toBe("live");
  });

  it("keeps demo and test events out of the live database, and live out of theirs", async () => {
    for (const mode of ["demo", "test", null]) {
      const res = (await handleApi(agent("/api/event", mode, { method: "POST", body: JSON.stringify({ listing, kind: "filtered" }) }), e(), NOW))!;
      expect(res.status).toBe(200);
    }
    expect(await count(env.DB, "events")).toBe(1);
    expect(await count(env.DEMO_DB, "events")).toBe(1);
    expect(await count(env.TEST_DB, "events")).toBe(1);
  });

  it("prefixes KV keys per mode", async () => {
    await envFor(e(), "demo").STATE.put("ENABLED", "false");
    expect(await env.STATE.get("ENABLED")).toBeNull();
    expect(await env.STATE.get("demo:ENABLED")).toBe("false");
    const keys = (await envFor(e(), "demo").STATE.list()).keys.map((k) => k.name);
    expect(keys).toEqual(["ENABLED"]);
  });

  it("refuses the seeding endpoints in live mode", async () => {
    const put = (mode: string | null) => handleApi(agent("/api/settings/message", mode, { method: "PUT", body: JSON.stringify({ value: "Hej {udlejer}" }) }), e(), NOW);
    expect((await put(null))!.status).toBe(403);
    expect((await put("demo"))!.status).toBe(200);
    expect(await count(env.DB, "settings")).toBe(0);
    expect((await handleApi(agent("/api/demo/reset", null, { method: "POST", body: "{}" }), e(), NOW))!.status).toBe(403);
    expect((await handleApi(agent("/api/demo/reset", "test", { method: "POST", body: "{}" }), e(), NOW))!.status).toBe(403);
    expect((await handleApi(agent("/api/listing-status", null, { method: "POST", body: JSON.stringify({ ...listing, status: "viewing" }) }), e(), NOW))!.status).toBe(403);
  });

  it("demo reset empties only the demo database", async () => {
    await env.DB.prepare("INSERT INTO events (source, listing_id, kind, at) VALUES ('cej', 'x', 'filtered', ?1)").bind(NOW.toISOString()).run();
    await env.DEMO_DB.prepare("INSERT INTO events (source, listing_id, kind, at) VALUES ('cej', 'x', 'filtered', ?1)").bind(NOW.toISOString()).run();
    await env.STATE.put("demo:state:cej", "{}");
    await env.STATE.put("state:cej", "{}");
    expect((await handleApi(agent("/api/demo/reset", "demo", { method: "POST", body: "{}" }), e(), NOW))!.status).toBe(200);
    expect(await count(env.DEMO_DB, "events")).toBe(0);
    expect(await count(env.DB, "events")).toBe(1);
    expect(await env.STATE.get("state:cej")).toBe("{}");
    expect(await env.STATE.get("demo:state:cej")).toBeNull();
  });

  it("backdates demo events with `at` and sets the open-now numbers", async () => {
    const at = "2026-10-01T08:00:00.000Z";
    await handleApi(agent("/api/event", "demo", { method: "POST", body: JSON.stringify({ listing, kind: "submitted", at }) }), e(), NOW);
    expect((await env.DEMO_DB.prepare("SELECT at FROM events").first<{ at: string }>())!.at).toBe(at);
    await handleApi(agent("/api/demo/state", "demo", { method: "POST", body: JSON.stringify({ source: "cej", open: 3, known: 5 }) }), e(), NOW);
    const state = JSON.parse((await env.STATE.get("demo:state:cej"))!);
    expect(Object.values(state).filter((v: any) => v[0] === 1)).toHaveLength(3);
  });

  it("the dashboard follows the mode header", async () => {
    const cookie = await loginCookie();
    const put = await ui("/settings/message", "demo", cookie, { method: "PUT", body: JSON.stringify({ value: "Hej {udlejer}" }) });
    expect(put.status).toBe(200);
    expect(await count(env.DB, "settings")).toBe(0);
    expect(await count(env.DEMO_DB, "settings")).toBe(1);
    expect((await ui("/overview", "demo", cookie)).body.mode).toBe("demo");
    expect((await ui("/overview", "live", cookie)).body.mode).toBe("live");
    expect((await ui("/test/runs", "live", cookie)).status).toBe(403);
  });

  it("gives a stored example suggestion in demo, after a pretend delay", async () => {
    const cookie = await loginCookie();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await ui("/suggest", "demo", cookie, { method: "POST", body: JSON.stringify({ url: "https://demo.invalid/ledige" }) });
    expect(res.body.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
    const early = await ui(`/suggest/${res.body.id}`, "demo", cookie);
    expect(early.body.status).toBe("running");
    const later = (await handleDashboard(req(`/ui/api/suggest/${res.body.id}`, { headers: { Cookie: cookie, "X-Bolig-Mode": "demo" } }), e(), new Date(NOW.getTime() + 20_000)))!;
    const body = (await later.json()) as any;
    expect(body.status).toBe("done");
    expect(body.result.source.discover.url).toBe("https://demo.invalid/ledige");
  });
});

describe("public demo", () => {
  it("serves the app and reads the demo database without login", async () => {
    await env.DEMO_DB.prepare("INSERT INTO events (source, listing_id, kind, at) VALUES ('cej', 'd1', 'submitted', ?1)").bind(NOW.toISOString()).run();
    const page = (await handleDashboard(req("/demo"), e(), NOW))!;
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("app.js");
    expect((await handleDashboard(req("/app.js"), e(), NOW))!.status).toBe(200);
    const o = (await handleDashboard(req("/demo/ui/api/overview"), e(), NOW))!;
    const body = (await o.json()) as any;
    expect(body.mode).toBe("demo");
    expect(body.readonly).toBe(true);
    expect(body.events).toHaveLength(1);
  });

  it("ignores a live mode header and refuses every write", async () => {
    await env.DB.prepare("INSERT INTO events (source, listing_id, kind, at) VALUES ('cej', 'real', 'submitted', ?1)").bind(NOW.toISOString()).run();
    const o = (await handleDashboard(req("/demo/ui/api/overview", { headers: { "X-Bolig-Mode": "live" } }), e(), NOW))!;
    expect(((await o.json()) as any).events).toHaveLength(0);
    for (const [path, method] of [["/settings/message", "PUT"], ["/switch", "POST"], ["/suggest", "POST"], ["/listings/status", "POST"], ["/demo/reset", "POST"]]) {
      const res = (await handleDashboard(req(`/demo/ui/api${path}`, { method, headers: { "X-Bolig-Agent": "1" }, body: "{}" }), e(), NOW))!;
      expect(res.status, path).toBe(403);
    }
    expect(await env.STATE.get("demo:ENABLED")).toBeNull();
  });
});

describe("sandbox and test runs", () => {
  const ok = () => new Response(null, { status: 204 });

  it("starts a run, serves its pages and records the form; nothing else answers", async () => {
    const calls: { url: string; body: any }[] = [];
    const fetcher = (async (input: RequestInfo, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
      return ok();
    }) as typeof fetch;
    const testEnv = envFor(e({ GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" }), "test");
    const run = await startTestRun(testEnv, ORIGIN, true, NOW, fetcher);
    expect(run.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.inputs.mode).toBe("test");
    expect(calls[0].body.inputs.mock).toBe("true");
    const sent = JSON.parse(calls[0].body.inputs.listing);
    expect(sent.url).toBe(`${ORIGIN}/sandbox/${run.id}/listing`);
    expect(sent.source).toBe(SANDBOX_SOURCE);

    // Settings went to the test database only.
    expect(await count(env.TEST_DB, "settings")).toBe(3);
    expect(await count(env.DB, "settings")).toBe(0);
    const cfg = (await handleApi(agent("/api/config", "test"), e(), NOW))!;
    const config = (await cfg.json()) as any;
    expect(config.profile.applicant.email).toBe("test@example.invalid");
    expect(config.sources.map((s: any) => s.name)).toEqual([SANDBOX_SOURCE]);

    const page = (await handleSandbox(req(`/sandbox/${run.id}/listing`), e(), NOW))!;
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<form id="apply" method="post" action="apply">');
    const post = (await handleSandbox(req(`/sandbox/${run.id}/apply`, { method: "POST", body: "name=Test+Person&consent=1" }), e(), NOW))!;
    expect(await post.text()).toContain("Tak for din henvendelse");

    const status = await testRunStatus(testEnv, run.id, (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch);
    expect(status!.received[0].fields).toEqual({ name: "Test Person", consent: "1" });

    expect((await handleSandbox(req(`/sandbox/00000000-0000-0000-0000-000000000000/listing`), e(), NOW))!.status).toBe(404);
    const late = new Date(NOW.getTime() + 3 * 3600_000);
    expect((await handleSandbox(req(`/sandbox/${run.id}/listing`), e(), late))!.status).toBe(404);
    expect((await handleSandbox(req(`/sandbox/${run.id}/apply`, { method: "POST", body: "x".repeat(20_000) }), e(), NOW))!.status).toBe(413);
    expect(await handleSandbox(req("/other"), e(), NOW)).toBeNull();
  });

  it("runs the Worker checks without touching live data, and only pushes when real", async () => {
    await env.DB.prepare("INSERT INTO events (source, listing_id, kind, at) VALUES ('cej', 'real', 'submitted', ?1)").bind(NOW.toISOString()).run();
    const urls: string[] = [];
    const fetcher = (async (input: RequestInfo) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("api.github.com")) {
        return Response.json({ workflows: ["apply.yml", "suggest.yml", "demo.yml", "test.yml"].map((n) => ({ path: `.github/workflows/${n}` })) });
      }
      if (url.includes("ntfy")) return new Response("{}", { status: 200 });
      return new Response("<html></html>", { status: 200 });
    }) as typeof fetch;
    const live = e({ GITHUB_TOKEN: "t", GITHUB_REPO: "o/r", NTFY_TOPIC: "topic" });
    const mock = await runChecks(live, ORIGIN, false, NOW, fetcher);
    const byName = Object.fromEntries(mock.checks.map((c) => [c.name, c]));
    expect(byName["D1 testdatabase: skriv, læs, slet"].ok).toBe(true);
    expect(byName["KV (test:-nøgler): skriv, læs, slet"].ok).toBe(true);
    expect(byName["Sandkasse: liste og adapter"].ok).toBe(true);
    expect(byName["GitHub: token kan læse workflows"].ok).toBe(true);
    expect(byName["Agent-API i testtilstand (/api/config)"].ok).toBe(true);
    expect(urls.some((u) => u.includes("ntfy"))).toBe(false);
    // Empty list pages are reported as failures, not hidden.
    expect(mock.checks.filter((c) => c.name.startsWith("Kilde ")).every((c) => !c.ok)).toBe(true);

    const real = await runChecks(live, ORIGIN, true, NOW, fetcher);
    expect(real.checks.find((c) => c.name.startsWith("ntfy"))!.ok).toBe(true);
    expect(await count(env.DB, "events")).toBe(1);
    expect(await count(env.TEST_DB, "sandbox_requests")).toBe(0);
  });
});
