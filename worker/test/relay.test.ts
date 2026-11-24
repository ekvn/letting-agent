import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import heimstadenList from "../../tests/fixtures/heimstaden/list.html?raw";
import heimstadenPage from "../../tests/fixtures/heimstaden/listing.html?raw";
import { handleApi } from "../src/api";
import { startPause } from "../src/backoff";
import { sourcesForCron } from "../src/index";
import { checkRelays, kickRelays, relayTimes } from "../src/relay";
import { saveSnapshot } from "../src/geo";
import { putSetting } from "../src/settings";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env, Listing } from "../src/types";

const NOW = new Date("2026-11-24T20:00:00Z");
const TOKEN = "agent-token";
const e = (): Env => ({ ...(env as unknown as Env), AGENT_TOKEN: TOKEN });
const heimstaden = CATALOG_SOURCES.find((s) => s.name === "heimstaden")!;
const cej = CATALOG_SOURCES.find((s) => s.name === "cej")!;
const call = (path: string, init: RequestInit = {}) =>
  handleApi(new Request(`https://w.example${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers ?? {}) } }), e(), NOW);
const post = (headers: Record<string, string>, body = "") => call("/api/relay/heimstaden", { method: "POST", body, headers });

beforeEach(async () => {
  await env.DB.batch(["settings", "settings_history", "heartbeat", "active_snapshot", "page_facts"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
  await putSetting(e(), "sources", [heimstaden, cej], "t", NOW);
});

describe("sites fetched via GitHub", () => {
  it("are fetched by GitHub, not by the Worker's crons", () => {
    expect(heimstaden.discover.via).toBe("github");
    expect(sourcesForCron("*/5 * * * *", [heimstaden, cej]).map((s) => s.name)).toEqual([]);
    expect(sourcesForCron("* * * * *", [heimstaden, cej]).map((s) => s.name)).toEqual(["cej"]);
  });

  it("are listed for the workflow, unless the site asked for a pause, and only with the token", async () => {
    const res = (await call("/api/relay"))!;
    expect(await res.json()).toEqual({ sources: [{ name: "heimstaden", url: heimstaden.discover.url, user_agent: expect.stringContaining("bolig-agent") }], pages: [] });
    await startPause(e(), "heimstaden", 600, NOW);
    expect(await (await call("/api/relay"))!.json()).toEqual({ sources: [], pages: [] });
    const anon = await handleApi(new Request("https://w.example/api/relay"), e(), NOW);
    expect(anon!.status).toBe(401);
  });

  it("handles the posted page like one the Worker fetched", async () => {
    const res = (await post({ "X-Relay-Status": "200" }, heimstadenList))!;
    expect(await res.json()).toMatchObject({ source: "heimstaden", status: "seeded" });
    expect(await env.STATE.get("state:heimstaden")).not.toBeNull();
    const beat = await env.DB.prepare("SELECT at FROM heartbeat WHERE cron = 'relay:heimstaden'").first<{ at: string }>();
    expect(beat?.at).toBe(NOW.toISOString());
  });

  it("pauses when the site asks GitHub to wait, and counts an unreachable site as a failure", async () => {
    expect(await (await post({ "X-Relay-Status": "503", "X-Relay-Retry-After": "3600" }, "limited"))!.json())
      .toMatchObject({ status: "paused", until: "2026-11-24T21:00:00.000Z" });
    await env.STATE.delete("backoff:heimstaden");
    expect(await (await post({ "X-Relay-Status": "000" }))!.json()).toMatchObject({ status: "error", error: "GitHub kunne ikke hente siden" });
    expect(await env.STATE.get("fail:heimstaden")).toBe("1");
  });

  it("refuses a site the Worker fetches itself", async () => {
    const res = (await call("/api/relay/cej", { method: "POST", body: "x", headers: { "X-Relay-Status": "200" } }))!;
    expect(res.status).toBe(404);
  });

  it("counts as failing when GitHub has not posted for a while", async () => {
    const sources = [heimstaden, cej];
    await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES ('relay:heimstaden', ?1)").bind("2026-11-24T19:40:00Z").run();
    await checkRelays(e(), sources, NOW);
    expect(await env.STATE.get("fail:heimstaden")).toBeNull(); // 20 minutes: fine
    await checkRelays(e(), sources, new Date("2026-11-24T20:30:00Z"));
    expect(await env.STATE.get("fail:heimstaden")).toBe("1");
    expect(await env.STATE.get("fail:cej")).toBeNull();
  });

  it("asks GitHub for a few listing pages whose price the map is missing, and reads them", async () => {
    const listing = (id: string): Listing => ({ source: "heimstaden", landlord: "Heimstaden", id, url: `https://www.heimstaden.dk/lejebolig/${id}/`,
      title: id, address: "Vej 1", zip: "2500", city: "Valby", m2: 93, rooms: 3, rent: 16495, available_from: null, status: null, status_detail: null,
      images: [], open: true, detected_at: "" });
    await saveSnapshot(e(), "heimstaden", ["a", "b", "c", "d"].map(listing), NOW);
    const { pages } = (await (await call("/api/relay"))!.json()) as { pages: { source: string; id: string; url: string }[] };
    expect(pages).toHaveLength(3);
    expect(pages[0]).toMatchObject({ source: "heimstaden", url: expect.stringMatching(/^https:\/\/www\.heimstaden\.dk\/lejebolig\//) });

    const read = (id: string, headers: Record<string, string>, body = "") =>
      call("/api/relay/heimstaden/page", { method: "POST", body, headers: { "X-Relay-Id": id, ...headers } });
    expect(await (await read(pages[0].id, { "X-Relay-Status": "200" }, heimstadenPage))!.json()).toMatchObject({ rent: 13350, utilities: 650, ok: true });
    const stored = await env.DB.prepare("SELECT rent, utilities, ok FROM page_facts WHERE source = 'heimstaden' AND id = ?1").bind(pages[0].id).first();
    expect(stored).toEqual({ rent: 13350, utilities: 650, ok: 1 });
    // The next run asks for the others.
    const next = (await (await call("/api/relay"))!.json()) as { pages: { id: string }[] };
    expect(next.pages.map((x) => x.id)).not.toContain(pages[0].id);

    // A pause asked on a listing page pauses the site and is not stored as a failed read.
    await read(pages[1].id, { "X-Relay-Status": "503", "X-Relay-Retry-After": "3600" }, "limited");
    expect(await env.STATE.get("backoff:heimstaden")).not.toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM page_facts WHERE id = ?1").bind(pages[1].id).first()).toBeNull();
  });

  it("is started by the Worker every 10 minutes, not more often, and not while paused or switched off", async () => {
    const env2 = { ...e(), GITHUB_TOKEN: "t", GITHUB_REPO: "o/r" } as Env;
    const calls: string[] = [];
    const gh = (async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response(null, { status: 204 }); }) as typeof fetch;
    const sources = [heimstaden, cej];
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000);

    expect(await kickRelays(env2, sources, at(0), gh)).toBe(true);
    expect(calls).toEqual(["https://api.github.com/repos/o/r/actions/workflows/poll.yml/dispatches"]);
    expect(await kickRelays(env2, sources, at(5), gh)).toBe(false); // started 5 minutes ago
    // GitHub posted the page at minute 8: not due again until minute 17.
    await env.DB.prepare("INSERT INTO heartbeat (cron, at) VALUES ('relay:heimstaden', ?1)").bind(at(8).toISOString()).run();
    expect(await kickRelays(env2, sources, at(10), gh)).toBe(false);
    expect(await kickRelays(env2, sources, at(20), gh)).toBe(true);
    expect(calls).toHaveLength(2);
    // The kick is not taken for a fetch: the dashboard's "fetched … ago" only counts real posts.
    expect([...(await relayTimes(env2)).keys()]).toEqual(["heimstaden"]);

    await startPause(env2, "heimstaden", 3600, at(30));
    expect(await kickRelays(env2, sources, at(31), gh)).toBe(false);
    await env.STATE.delete("backoff:heimstaden");
    await env.STATE.put("ENABLED", "false");
    expect(await kickRelays(env2, sources, at(40), gh)).toBe(false);
    expect(calls).toHaveLength(2);
  });
});
