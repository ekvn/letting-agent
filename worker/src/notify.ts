import type { Env } from "./types";

export interface Push {
  title: string;
  message: string;
  click?: string;
  tags?: string[];
  priority?: 1 | 2 | 3 | 4 | 5;
}

/** Sends a push via ntfy's JSON API (UTF-8 safe, unlike header-based publishing). */
export async function push(env: Env, msg: Push, fetcher: typeof fetch = fetch): Promise<void> {
  if (!env.NTFY_TOPIC) {
    console.log(`[push skipped, no NTFY_TOPIC] ${msg.title}: ${msg.message}`);
    return;
  }
  const res = await fetcher(env.NTFY_SERVER ?? "https://ntfy.sh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: env.NTFY_TOPIC, ...msg }),
  });
  if (!res.ok) console.error(`ntfy failed: ${res.status}`);
}
