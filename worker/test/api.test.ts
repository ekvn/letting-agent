import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { copenhagenDay, handleApi } from "../src/api";
import type { Env } from "../src/types";

const TOKEN = "test-agent-token";
const e = (): Env => ({ ...(env as unknown as Env), AGENT_TOKEN: TOKEN });
const NOW = new Date("2026-11-20T10:00:00Z");

function post(path: string, body: unknown, token = TOKEN) {
  return new Request(`https://w.example${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function call(path: string, body: unknown, now = NOW, token = TOKEN) {
  const res = (await handleApi(post(path, body, token), e(), now))!;
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM submissions"),
    env.DB.prepare("DELETE FROM events"),
    env.DB.prepare("DELETE FROM listings"),
  ]);
  await env.STATE.delete("ENABLED");
});

describe("auth and routing", () => {
  it("rejects a wrong token", async () => {
    expect((await call("/api/claim", {}, NOW, "nope")).status).toBe(401);
  });
  it("ignores non-api paths", async () => {
    expect(await handleApi(new Request("https://w.example/"), e())).toBeNull();
  });
  it("validates input", async () => {
    expect((await call("/api/claim", { source: "cej" })).status).toBe(400);
  });
});

describe("claim", () => {
  it("allows the first claim and rejects a duplicate", async () => {
    const ref = { source: "cej", id: "a", max_per_day: 5 };
    expect((await call("/api/claim", ref)).body).toEqual({ ok: true });
    expect((await call("/api/claim", ref)).body).toEqual({ ok: false, reason: "duplicate" });
  });

  it("enforces the daily limit per Copenhagen day, not counting failures", async () => {
    for (const id of ["a", "b"]) expect((await call("/api/claim", { source: "k", id, max_per_day: 2 })).body.ok).toBe(true);
    expect((await call("/api/claim", { source: "k", id: "c", max_per_day: 2 })).body).toEqual({
      ok: false,
      reason: "daily_limit",
    });
    await call("/api/submission", { source: "k", id: "b", status: "failed", detail: "500" });
    expect((await call("/api/claim", { source: "k", id: "c", max_per_day: 2 })).body.ok).toBe(true);
    // 23:30 UTC on Nov 20 is already Nov 21 in Copenhagen
    const nextDay = new Date("2026-11-20T23:30:00Z");
    expect(copenhagenDay(nextDay)).toBe("2026-11-21");
    expect((await call("/api/claim", { source: "k", id: "d", max_per_day: 2 }, nextDay)).body.ok).toBe(true);
  });

  it("a failed submission still blocks a second attempt at the same listing", async () => {
    await call("/api/claim", { source: "cej", id: "a", max_per_day: 5 });
    await call("/api/submission", { source: "cej", id: "a", status: "failed" });
    expect((await call("/api/claim", { source: "cej", id: "a", max_per_day: 5 })).body.reason).toBe("duplicate");
  });

  it("respects the kill switch", async () => {
    await env.STATE.put("ENABLED", "false");
    expect((await call("/api/claim", { source: "cej", id: "a", max_per_day: 5 })).body).toEqual({
      ok: false,
      reason: "disabled",
    });
  });
});

describe("events", () => {
  const listing = { source: "kereby", id: "1", url: "https://x", title: "T", zip: "2100", rent: 15000, m2: 80, rooms: 3 };

  it("upserts the listing and appends events", async () => {
    await call("/api/event", { listing: { ...listing, detected_at: "2026-11-20T09:59:00Z" }, kind: "match", score: 80, reason: "ok" });
    await call("/api/event", { listing: { ...listing, total_rent: 15900 }, kind: "dry_run", data: { request: "x" } });
    const row = await env.DB.prepare("SELECT * FROM listings").first<Record<string, unknown>>();
    expect(row).toMatchObject({ outcome: "dry_run", score: 80, total_rent: 15900, detected_at: "2026-11-20T09:59:00Z" });
    const events = await env.DB.prepare("SELECT kind, data FROM events ORDER BY seq").all();
    expect(events.results.map((r) => r.kind)).toEqual(["match", "dry_run"]);
    expect(JSON.parse(events.results[1].data as string)).toEqual({ request: "x" });
  });

  it("marks the listing as submitted when the submission is sent", async () => {
    await call("/api/event", { listing, kind: "match", score: 90 });
    await call("/api/claim", { source: "kereby", id: "1", max_per_day: 5 });
    expect((await call("/api/submission", { source: "kereby", id: "1", status: "sent" })).body).toEqual({ ok: true });
    const row = await env.DB.prepare("SELECT submitted_at FROM listings").first<{ submitted_at: string }>();
    expect(row?.submitted_at).toBe(NOW.toISOString());
  });
});

describe("viewing slots", () => {
  const slot = "2026-11-23T16:00:00.000Z";

  it("refuses a second live booking at the same time, until the first fails", async () => {
    expect((await call("/api/claim", { source: "kereby", id: "a", max_per_day: 5, viewing_at: slot })).body).toEqual({ ok: true });
    expect((await call("/api/claim", { source: "kereby", id: "b", max_per_day: 5, viewing_at: slot })).body).toEqual({
      ok: false, reason: "slot_taken",
    });
    expect((await call("/api/claim", { source: "kereby", id: "b", max_per_day: 5, viewing_at: "2026-11-24T16:00:00.000Z" })).body.ok).toBe(true);
    await call("/api/submission", { source: "kereby", id: "a", status: "failed" });
    expect((await call("/api/claim", { source: "kereby", id: "c", max_per_day: 5, viewing_at: slot })).body.ok).toBe(true);
  });

  it("lists upcoming booked viewings", async () => {
    await call("/api/claim", { source: "kereby", id: "a", max_per_day: 5, viewing_at: slot });
    await call("/api/claim", { source: "kereby", id: "old", max_per_day: 5, viewing_at: "2026-11-01T16:00:00.000Z" });
    await call("/api/claim", { source: "cej", id: "x", max_per_day: 5 });
    const res = (await handleApi(new Request("https://w.example/api/viewings", { headers: { Authorization: `Bearer ${TOKEN}` } }), e(), NOW))!;
    expect(await res.json()).toEqual({ viewings: [slot] });
  });
});
