import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import cejBody from "../../tests/fixtures/cej/search_data.remix-deferred.txt?raw";
import { runAll, runSource } from "../src/index";
import { retryPushes } from "../src/notify";
import { putSetting } from "../src/settings";
import { CATALOG_SOURCES as SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const cej = SOURCES.find((s) => s.name === "cej")!;
const NOW = new Date("2026-11-20T10:00:00Z");

interface Call { url: string; body?: string }

function fakeFetch(pageBody: string | null, opts: { dispatchStatus?: number } = {}) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("api.github.com")) return new Response(null, { status: opts.dispatchStatus ?? 204 });
    if (url.includes("ntfy")) return new Response("{}");
    if (pageBody === null) return new Response("down", { status: 503 });
    return new Response(pageBody);
  }) as typeof fetch;
  return { fetcher, calls };
}

/** Removes the first open CEJ item from the fixture, to simulate it appearing later. */
function withoutFirstItem(body: string): { body: string; removedId: string } {
  const [head, data] = body.split("\n").filter((l) => l.trim());
  const doc = JSON.parse(data.slice(5));
  const removed = doc.searchResponse.items.shift();
  return { body: `${head}\n\ndata:${JSON.stringify(doc)}\n`, removedId: removed.id };
}

const testEnv = (): Env => ({
  ...(env as unknown as Env),
  GITHUB_TOKEN: "test-token",
  GITHUB_REPO: "someone/bolig-agent",
  NTFY_TOPIC: "test-topic",
});

describe("runSource", () => {
  beforeEach(async () => {
    for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
  });

  it("seeds on first run, then dispatches a new open listing exactly once", async () => {
    const e = testEnv();
    const { body: before, removedId } = withoutFirstItem(cejBody);

    const first = fakeFetch(before);
    expect(await runSource(e, cej, NOW, first.fetcher)).toMatchObject({ status: "seeded", listings: 27 });
    expect(first.calls.filter((c) => c.url.includes("github"))).toHaveLength(0);

    const second = fakeFetch(cejBody);
    expect(await runSource(e, cej, NOW, second.fetcher)).toMatchObject({ status: "ok", triggered: [removedId] });
    const dispatches = second.calls.filter((c) => c.url.includes("github"));
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].url).toBe(
      "https://api.github.com/repos/someone/bolig-agent/actions/workflows/apply.yml/dispatches",
    );
    const payload = JSON.parse(dispatches[0].body!);
    expect(payload.ref).toBe("main");
    expect(payload.inputs.dry_run).toBe("false"); // the profile decides
    expect(JSON.parse(payload.inputs.listing)).toMatchObject({ source: "cej", id: removedId, open: true });

    const third = fakeFetch(cejBody);
    expect(await runSource(e, cej, NOW, third.fetcher)).toMatchObject({ status: "ok", triggered: [] });
  });

  it("retries a failed dispatch on the next run", async () => {
    const e = testEnv();
    const { body: before, removedId } = withoutFirstItem(cejBody);
    await runSource(e, cej, NOW, fakeFetch(before).fetcher);
    expect(await runSource(e, cej, NOW, fakeFetch(cejBody, { dispatchStatus: 500 }).fetcher)).toMatchObject({
      triggered: [],
    });
    expect(await runSource(e, cej, NOW, fakeFetch(cejBody).fetcher)).toMatchObject({ triggered: [removedId] });
  });

  it("keeps a listing pending until GitHub is configured", async () => {
    const e = { ...testEnv(), GITHUB_TOKEN: undefined };
    const { body: before, removedId } = withoutFirstItem(cejBody);
    await runSource(e, cej, NOW, fakeFetch(before).fetcher);
    expect(await runSource(e, cej, NOW, fakeFetch(cejBody).fetcher)).toMatchObject({ triggered: [] });
    expect(await runSource(testEnv(), cej, NOW, fakeFetch(cejBody).fetcher)).toMatchObject({ triggered: [removedId] });
  });

  it("guards against many new listings at once", async () => {
    const e = testEnv();
    await env.STATE.put("state:cej", JSON.stringify({}));
    const run = fakeFetch(cejBody);
    expect(await runSource(e, cej, NOW, run.fetcher)).toMatchObject({ status: "guarded" });
    expect(run.calls.filter((c) => c.url.includes("github"))).toHaveLength(0);
    expect(run.calls.filter((c) => c.url.includes("ntfy"))).toHaveLength(1);
  });

  it("counts failures, alerts at five and leaves state untouched", async () => {
    const e = testEnv();
    await env.STATE.put("state:cej", JSON.stringify({ x: [1, 1] }));
    let pushes = 0;
    for (let i = 0; i < 5; i++) {
      const run = fakeFetch(null);
      expect(await runSource(e, cej, NOW, run.fetcher)).toMatchObject({ status: "error" });
      pushes += run.calls.filter((c) => c.url.includes("ntfy")).length;
    }
    expect(pushes).toBe(1);
    expect(await env.STATE.get("state:cej")).toBe(JSON.stringify({ x: [1, 1] }));
    await runSource(e, cej, NOW, fakeFetch(cejBody).fetcher);
    expect(await env.STATE.get("fail:cej")).toBeNull();
  });

  it("treats an empty page as a failure", async () => {
    const run = fakeFetch('{"searchResponse":{"items":[]}}');
    expect(await runSource(testEnv(), cej, NOW, run.fetcher)).toMatchObject({
      status: "error",
      error: "no listings parsed",
    });
  });
});

describe("runAll", () => {
  it("does nothing when the kill switch is off", async () => {
    await env.STATE.put("ENABLED", "false");
    const run = fakeFetch(cejBody);
    expect(await runAll(testEnv(), NOW, run.fetcher)).toEqual([]);
    expect(run.calls).toHaveLength(0);
    await env.STATE.delete("ENABLED");
  });
});

describe("new-listing notifications", () => {
  beforeEach(async () => {
    for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
    await env.DB.batch([env.DB.prepare("DELETE FROM settings"), env.DB.prepare("DELETE FROM settings_history")]);
  });

  const withRules = (rules: unknown[]) => putSetting(env as unknown as Env, "profile", { search: {}, notify: { rules } }, "test", NOW);
  const pushes = (calls: Call[]) => calls.filter((c) => c.url.includes("ntfy")).map((c) => JSON.parse(c.body!));

  it("pushes once for a new listing that matches a rule", async () => {
    await withRules([{ name: "Alle nye boliger", enabled: true }]);
    const { body: before } = withoutFirstItem(cejBody);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const run = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, run.fetcher);
    const sent = pushes(run.calls);
    expect(sent).toHaveLength(1);
    expect(sent[0].title).toMatch(/^Ny bolig: /);
    expect(sent[0].message).toContain("Regel: Alle nye boliger");
    expect(sent[0].tags).toEqual(["house", "new"]);
  });

  it("says in the push whether the price is typical for the area", async () => {
    await withRules([{ name: "Alle nye boliger", enabled: true }]);
    const { body: before, removedId } = withoutFirstItem(cejBody);
    const doc = JSON.parse(cejBody.split("\n").filter((l) => l.trim())[1].slice(5));
    const item = doc.searchResponse.items.find((i: { id: string }) => i.id === removedId);
    const zip = String(item.location?.zipCode ?? item.address?.zipCode ?? item.zipCode ?? "");
    await env.DB.prepare("DELETE FROM price_obs").run();
    for (let i = 0; i < 5; i++) {
      await env.DB.prepare("INSERT INTO price_obs (source, id, zip, m2, rent, first_seen) VALUES ('x', ?1, ?2, 100, ?3, 'now')").bind(`p${i}`, zip, 15000 + i * 1000).run();
    }
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const run = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, run.fetcher);
    expect(pushes(run.calls)[0].message).toMatch(new RegExp(`kr\\./m², (\\d+ % (under|over) normalen|normal pris) for ${zip}`));
    await env.DB.prepare("DELETE FROM price_obs").run();
  });

  it("sends nothing without rules or when no rule matches", async () => {
    const { body: before } = withoutFirstItem(cejBody);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const none = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, none.fetcher);
    expect(pushes(none.calls)).toHaveLength(0);

    for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
    await withRules([{ name: "Andetsteds", zip_codes: ["9990-9999"] }, { name: "Slået fra", enabled: false }]);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const miss = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, miss.fetcher);
    expect(pushes(miss.calls)).toHaveLength(0);
    expect(miss.calls.filter((c) => c.url.includes("github"))).toHaveLength(1); // the agent still runs
  });

  it("does not push again when a failed dispatch is retried", async () => {
    await withRules([{}]);
    const { body: before, removedId } = withoutFirstItem(cejBody);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const failed = fakeFetch(cejBody, { dispatchStatus: 500 });
    await runSource(testEnv(), cej, NOW, failed.fetcher);
    expect(pushes(failed.calls)).toHaveLength(1);
    const retry = fakeFetch(cejBody);
    expect(await runSource(testEnv(), cej, NOW, retry.fetcher)).toMatchObject({ triggered: [removedId] });
    expect(pushes(retry.calls)).toHaveLength(0);
  });

  it("sends a push that ntfy refused again later, once", async () => {
    await withRules([{ name: "Alle nye boliger", enabled: true }]);
    const { body: before } = withoutFirstItem(cejBody);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const refusing = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("ntfy") ? new Response('{"error":"limit reached: daily message quota reached"}', { status: 429 })
        : fakeFetch(cejBody).fetcher(input, init)) as typeof fetch;
    await runSource(testEnv(), cej, NOW, refusing);
    expect(JSON.parse((await env.STATE.get("push:retry"))!)).toHaveLength(1);

    expect(await retryPushes(testEnv(), new Date(NOW.getTime() + 60_000), refusing)).toEqual({ sent: 0, waiting: 1 });
    const ok = fakeFetch(cejBody);
    expect(await retryPushes(testEnv(), new Date(NOW.getTime() + 120_000), ok.fetcher)).toEqual({ sent: 1, waiting: 0 });
    expect(pushes(ok.calls)[0].title).toMatch(/^Ny bolig: /);
    expect(await env.STATE.get("push:retry")).toBeNull();
    expect(await env.STATE.get("push:lasterror")).toContain("quota"); // kept for the dashboard

    // The next run does not push the same listing again.
    const again = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, again.fetcher);
    expect(pushes(again.calls)).toHaveLength(0);
  });

  it("gives up on a refused push after six hours", async () => {
    await env.STATE.put("push:retry", JSON.stringify([{ push: { title: "t", message: "m" }, first: NOW.toISOString(), tries: 3 }]));
    const run = fakeFetch(cejBody);
    expect(await retryPushes(testEnv(), new Date(NOW.getTime() + 7 * 3_600_000), run.fetcher)).toEqual({ sent: 0, waiting: 0 });
    expect(run.calls).toHaveLength(0);
  });
});

describe("notification settings and heartbeat", () => {
  beforeEach(async () => {
    for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
    await env.DB.batch([env.DB.prepare("DELETE FROM settings"), env.DB.prepare("DELETE FROM settings_history"), env.DB.prepare("DELETE FROM heartbeat")]);
  });
  const profile = (notify: unknown) => putSetting(env as unknown as Env, "profile", { search: {}, notify }, "test", NOW);

  it("turns off the failing-website push", async () => {
    await profile({ on_site_errors: false });
    await env.STATE.put("state:cej", JSON.stringify({ x: [1, 1] }));
    let pushes = 0;
    for (let i = 0; i < 5; i++) {
      const run = fakeFetch(null);
      await runSource(testEnv(), cej, NOW, run.fetcher);
      pushes += run.calls.filter((c) => c.url.includes("ntfy")).length;
    }
    expect(pushes).toBe(0);
  });

  it("sends new-listing pushes silently in quiet hours", async () => {
    // NOW is 10:00 UTC = 11:00 in Copenhagen.
    await profile({ rules: [{}], quiet_hours: { enabled: true, start: "08:00", end: "12:00" } });
    const { body: before } = withoutFirstItem(cejBody);
    await runSource(testEnv(), cej, NOW, fakeFetch(before).fetcher);
    const run = fakeFetch(cejBody);
    await runSource(testEnv(), cej, NOW, run.fetcher);
    const sent = run.calls.filter((c) => c.url.includes("ntfy")).map((c) => JSON.parse(c.body!));
    expect(sent).toHaveLength(1);
    expect(sent[0].priority).toBe(2);
  });

  it("records when each cron trigger last ran", async () => {
    await runAll(testEnv(), NOW, fakeFetch(cejBody).fetcher, [cej], "* * * * *");
    const row = await env.DB.prepare("SELECT cron, at FROM heartbeat").first<{ cron: string; at: string }>();
    expect(row).toEqual({ cron: "* * * * *", at: NOW.toISOString() });
  });
});

