import { describe, expect, it } from "vitest";
import { diff, isOpenNow, PRUNE_AFTER_DAYS } from "../src/state";
import type { Listing } from "../src/types";

function listing(id: string, open = true): Listing {
  return {
    source: "t", landlord: "T", id, url: `https://x/${id}`, title: null, address: null, zip: null,
    city: null, m2: null, rooms: null, rent: null, available_from: null, status: null,
    status_detail: null, images: [], open, detected_at: "",
  };
}

describe("diff", () => {
  it("seeds on first run without triggering", () => {
    const r = diff(null, [listing("a"), listing("b", false)], 100);
    expect(r.seeded).toBe(true);
    expect(r.triggers).toEqual([]);
    expect(r.next).toEqual({ a: [1, 100], b: [0, 100] });
  });

  it("triggers new open listings only", () => {
    const r = diff({ a: [1, 100] }, [listing("a"), listing("b"), listing("c", false)], 100);
    expect(r.triggers.map((l) => l.id)).toEqual(["b"]);
    expect(r.changed).toBe(true);
  });

  it("triggers when a known listing opens", () => {
    const r = diff({ a: [0, 100] }, [listing("a")], 101);
    expect(r.triggers.map((l) => l.id)).toEqual(["a"]);
  });

  it("does not trigger or write when nothing changed", () => {
    const r = diff({ a: [1, 100] }, [listing("a")], 101);
    expect(r.triggers).toEqual([]);
    expect(r.changed).toBe(false);
  });

  it("keeps vanished listings for a while, then prunes them", () => {
    const kept = diff({ a: [1, 100], gone: [1, 100] }, [listing("a")], 100 + PRUNE_AFTER_DAYS);
    expect(kept.next.gone).toEqual([1, 100, 0]);
    const back = diff(kept.next, [listing("a"), listing("gone")], 100 + PRUNE_AFTER_DAYS);
    expect(back.triggers).toEqual([]);
    const pruned = diff({ a: [1, 200], gone: [1, 100] }, [listing("a")], 101 + PRUNE_AFTER_DAYS);
    expect(pruned.next.gone).toBeUndefined();
    expect(pruned.changed).toBe(true);
  });

  it("refreshes last-seen weekly so present listings are not pruned", () => {
    expect(diff({ a: [1, 100] }, [listing("a")], 106).changed).toBe(false);
    expect(diff({ a: [1, 100] }, [listing("a")], 107).changed).toBe(true);
  });

  it("counts only listings on the page as open now, and writes once when one disappears", () => {
    const gone = diff({ a: [1, 100], b: [1, 100] }, [listing("a")], 101);
    expect(gone.changed).toBe(true);
    expect(gone.next.b).toEqual([1, 100, 0]);
    expect(Object.values(gone.next).filter(isOpenNow)).toHaveLength(1);
    const still = diff(gone.next, [listing("a")], 102);
    expect(still.changed).toBe(false); // no write every minute while it stays away
    const back = diff(still.next, [listing("a"), listing("b")], 103);
    expect(back.triggers).toEqual([]); // coming back is not a new listing
    expect(back.changed).toBe(true);
    expect(back.next.b).toEqual([1, 103]);
    expect(isOpenNow([1, 100])).toBe(true); // entries from before count as present
  });
});
