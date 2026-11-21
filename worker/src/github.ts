import type { Env, Listing } from "./types";

/** Starts a workflow_dispatch run. Returns false on failure or when GitHub is not configured. */
export async function dispatchWorkflow(
  env: Env,
  workflow: string,
  inputs: Record<string, string>,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return false;
  const res = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "bolig-agent-worker",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ref: env.GITHUB_REF ?? "main", inputs }),
  });
  if (res.status !== 204) {
    console.error(`dispatch ${workflow} failed: ${res.status} ${await res.text()}`);
    return false;
  }
  return true;
}

/**
 * Starts the apply workflow with the listing as input. Returns false on failure,
 * including when GitHub is not configured yet, so the listing is retried later
 * instead of being marked as handled.
 */
export async function dispatch(env: Env, listing: Listing, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    console.log(`[dispatch skipped, no GITHUB_TOKEN/GITHUB_REPO] ${listing.source}:${listing.id} ${listing.url}`);
    return false;
  }
  // "false" hands the decision to the profile (limits.dry_run + live_sources, set in the
  // dashboard). FORCE_DRY_RUN="true" on the Worker keeps every run dry regardless.
  const ok = await dispatchWorkflow(env, env.GITHUB_WORKFLOW ?? "apply.yml", {
    listing: JSON.stringify(listing),
    dry_run: env.FORCE_DRY_RUN === "true" ? "true" : "false",
  }, fetcher);
  if (!ok) console.error(`dispatch failed for ${listing.source}:${listing.id}`);
  return ok;
}
