import type { Env } from "./types";

/**
 * Live, demo and test each get their own storage: demo and test use their own D1
 * database and KV keys under "demo:"/"test:", so those modes physically cannot read
 * or change real data. Handlers receive an Env built here and need no mode checks
 * for storage. The cron path always uses live.
 */
export type Mode = "live" | "demo" | "test";
export const MODES: Mode[] = ["live", "demo", "test"];

/** Mode from the X-Bolig-Mode header. Anything missing or unknown is live. */
export function modeFrom(request: Request): Mode {
  const m = (request.headers.get("X-Bolig-Mode") ?? "").trim().toLowerCase();
  return m === "demo" || m === "test" ? m : "live";
}

/** KV namespace view that stores every key under a prefix. */
function prefixedKv(kv: KVNamespace, prefix: string): KVNamespace {
  const view = {
    get: (key: string, options?: unknown) => (kv.get as (k: string, o?: unknown) => unknown)(prefix + key, options),
    put: (key: string, value: string, options?: KVNamespacePutOptions) => kv.put(prefix + key, value, options),
    delete: (key: string) => kv.delete(prefix + key),
    list: async (options?: KVNamespaceListOptions) => {
      const res = await kv.list({ ...options, prefix: prefix + (options?.prefix ?? "") });
      return { ...res, keys: res.keys.map((k) => ({ ...k, name: k.name.slice(prefix.length) })) };
    },
    getWithMetadata: (key: string, options?: unknown) =>
      (kv.getWithMetadata as (k: string, o?: unknown) => unknown)(prefix + key, options),
  };
  return view as unknown as KVNamespace;
}

/** The Env a request in this mode works with. Throws if the mode's database is not bound. */
export function envFor(env: Env, mode: Mode): Env {
  if (mode === "live") return env;
  const db = mode === "demo" ? env.DEMO_DB : env.TEST_DB;
  if (!db) throw new Error(`${mode} database is not configured`);
  return { ...env, DB: db, STATE: prefixedKv(env.STATE, `${mode}:`) };
}
