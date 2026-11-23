import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleApi } from "../src/api";
import { putSetting } from "../src/settings";
import { signApplyLink, verifyApplyLink } from "../src/sendnow";
import { CATALOG_SOURCES } from "../src/sources.generated";
import type { Env } from "../src/types";

const NOW = new Date("2026-11-20T10:00:00Z");
const e = (over: Partial<Env> = {}): Env => ({ ...(env as unknown as Env), AGENT_TOKEN: "test-secret", GITHUB_TOKEN: "gh", GITHUB_REPO: "o/r", ...over });
// Made by agent/applylink.py: sign("test-secret", "cej", "42", 2000000000).
const PY_TOKEN = "eyJzIjoiY2VqIiwiaSI6IjQyIiwiZSI6MjAwMDAwMDAwMH0.Pcs-HpJnvK4dRBTyc9LORFMV2kHF1f2rImRMnx5EGfg";
const post = (token: string, over: Partial<Env> = {}) =>
  handleApi(new Request(`https://w.example/api/apply-now/${token}`, { method: "POST" }), e(over), NOW);

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM listings"), env.DB.prepare("DELETE FROM settings")]);
  for (const k of (await env.STATE.list()).keys) await env.STATE.delete(k.name);
  await putSetting(env as unknown as Env, "sources", CATALOG_SOURCES.filter((s) => s.name === "cej"), "test", NOW);
  await env.DB.prepare("INSERT INTO listings (source, id, url, title, detected_at, outcome, updated_at) VALUES ('cej', '42', 'https://x.example/42', 'Bolig', ?1, 'dry_run', ?1)")
    .bind(NOW.toISOString()).run();
});

describe("apply link", () => {
  it("accepts a link signed by the agent, and refuses a changed or expired one", async () => {
    expect(await verifyApplyLink("test-secret", PY_TOKEN, NOW)).toEqual({ source: "cej", id: "42" });
    expect(await verifyApplyLink("other", PY_TOKEN, NOW)).toBe("ugyldigt link");
    expect(await verifyApplyLink("test-secret", PY_TOKEN.replace(/.$/, "A"), NOW)).toBe("ugyldigt link");
    const old = await signApplyLink("test-secret", "cej", "42", NOW.getTime() / 1000 - 1);
    expect(await verifyApplyLink("test-secret", old, NOW)).toContain("udløbet");
  });
});

describe("POST /api/apply-now", () => {
  it("starts the apply workflow with send_now, once", async () => {
    const calls: { url: string; body: any }[] = [];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: 204 });
    });
    try {
      const res = (await post(PY_TOKEN))!;
      expect(res.status).toBe(202);
      expect(calls).toHaveLength(1);
      expect(calls[0].body.inputs).toMatchObject({ dry_run: "false", send_now: "true" });
      expect(JSON.parse(calls[0].body.inputs.listing)).toMatchObject({ source: "cej", id: "42", url: "https://x.example/42" });
      expect((await post(PY_TOKEN))!.status).toBe(202); // a second tap: no second run
      expect(calls).toHaveLength(1);
    } finally { spy.mockRestore(); }
  });

  it("refuses without a valid link, with FORCE_DRY_RUN, when switched off or already applied", async () => {
    expect((await post("x".repeat(30)))!.status).toBe(403);
    expect((await post(PY_TOKEN, { FORCE_DRY_RUN: "true" }))!.status).toBe(409);
    await env.STATE.put("ENABLED", "false");
    expect((await post(PY_TOKEN))!.status).toBe(409);
    await env.STATE.delete("ENABLED");
    await env.DB.prepare("UPDATE listings SET submitted_at = ?1").bind(NOW.toISOString()).run();
    expect((await post(PY_TOKEN))!.status).toBe(409);
  });

  it("needs no bearer token, but every other /api route still does", async () => {
    const res = (await handleApi(new Request("https://w.example/api/config"), e(), NOW))!;
    expect(res.status).toBe(401);
  });
});
