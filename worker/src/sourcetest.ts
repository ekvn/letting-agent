import { extractListings } from "./adapters";
import { validateSources } from "./settings";
import type { SourceConfig } from "./types";

const USER_AGENT = "bolig-agent/0.1 (adapter test)";

/** Fetches a source's list page once and runs its adapter. Used by the dashboard and the suggester. */
export async function testSource(source: SourceConfig, fetcher: typeof fetch = fetch) {
  const errors = validateSources([source]);
  if (errors.length) return { ok: false, errors };
  const started = Date.now();
  const res = await fetcher(source.discover.url, { headers: { "User-Agent": USER_AGENT, Accept: "*/*" } });
  if (!res.ok) return { ok: false, errors: [`siden svarede HTTP ${res.status}`] };
  const listings = await extractListings(await res.text(), source, new Date().toISOString());
  const missing: Record<string, number> = {};
  for (const k of ["url", "address", "zip", "rent", "m2", "rooms"] as const) {
    missing[k] = listings.filter((l) => l[k] === null || l[k] === undefined).length;
  }
  return {
    ok: listings.length > 0,
    errors: listings.length ? [] : ["adapteren fandt ingen annoncer"],
    count: listings.length,
    open: listings.filter((l) => l.open).length,
    missing,
    ms: Date.now() - started,
    listings: listings.slice(0, 25),
  };
}
