import type { Listing } from "./types";

/**
 * Per listing id: [open (1) / not open (0), last day (epoch days) it was written while present,
 * and 0 once it is no longer on the page]. A listing that disappears keeps its open flag for a
 * while, so it does not look new if it comes back; the third value says it is gone for now.
 * Entries written before the third value existed count as present.
 */
export type Entry = [0 | 1, number] | [0 | 1, number, 0];

/** Open and on the page right now (what the dashboard counts as "open now"). */
export const isOpenNow = (e: Entry) => e[0] === 1 && e[2] !== 0;
export type SourceState = Record<string, Entry>;

export const PRUNE_AFTER_DAYS = 30;
const REFRESH_AFTER_DAYS = 7;

export interface DiffResult {
  next: SourceState;
  /** Listings that are open now and were not open (or not known) before. */
  triggers: Listing[];
  /** Whether `next` differs enough from the stored state to be worth a KV write. */
  changed: boolean;
  /** First run for this source: state filled, nothing triggered. */
  seeded: boolean;
}

export function epochDay(date: Date): number {
  return Math.floor(date.getTime() / 86_400_000);
}

export function diff(prev: SourceState | null, listings: Listing[], today: number): DiffResult {
  const next: SourceState = {};
  for (const l of listings) next[l.id] = [l.open ? 1 : 0, today];

  if (prev === null) return { next, triggers: [], changed: true, seeded: true };

  const triggers: Listing[] = [];
  let changed = false;
  for (const l of listings) {
    const before = prev[l.id];
    if (l.open && (!before || before[0] === 0)) triggers.push(l);
    if (!before || before[0] !== next[l.id][0] || before[2] === 0 || today - before[1] >= REFRESH_AFTER_DAYS) changed = true;
  }
  // Keep listings that disappeared for a while, so a listing that briefly drops
  // off the page does not look new when it comes back.
  for (const [id, entry] of Object.entries(prev)) {
    if (id in next) continue;
    if (today - entry[1] > PRUNE_AFTER_DAYS) { changed = true; continue; }
    next[id] = [entry[0], entry[1], 0];
    if (entry[2] !== 0) changed = true; // just disappeared: one write, so "open now" is right
  }
  return { next, triggers, changed, seeded: false };
}
