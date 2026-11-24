import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import heimstadenList from "../../tests/fixtures/heimstaden/list.html?raw";
import { handleApi } from "../src/api";
import { startPause } from "../src/backoff";
import { sourcesForCron } from "../src/index";
import { checkRelays } from "../src/relay";
import { putSetting } from "../src/settings";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const NOW = new Date("2026-11-24T20:00:00Z");
const TOKEN = "agent-token";
const e = (): Env => ({ ...(env as unknown as Env), AGENT_TOKEN: TOKEN });
const heimstaden = CATALOG_SOURCES.find((s) => s.name === "heimstaden")!;
const cej = CATALOG_SOURCES.find((s) => s.name === "cej")!;
const call = (path: string, init: RequestInit = {}) =>
  handleApi(new Request(`https://w.example${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers ?? {}) } }), e(), NOW);
const post = (headers: Record<string, string>, body = "") => call("/api/relay/heimstaden", { method: "POST", body, headers });

beforeEach(async () => {
  await env.DB.batch(["settings", "settings_history", "heartbeat", "active_snapshot"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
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
    expect(await res.json()).toEqual({ sources: [{ name: "heimstaden", url: heimstaden.discover.url, user_agent: expect.stringContaining("bolig-agent") }] });
    await startPause(e(), "heimstaden", 600, NOW);
    expect(await (await call("/api/relay"))!.json()).toEqual({ sources: [] });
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
});
