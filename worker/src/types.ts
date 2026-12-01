/**
 * JSON adapters: a dot path into the item.
 * HTML adapters: an object.
 *   {attr: X}                   attribute on the item element
 *   {text: true}                all text inside the item element
 *   {selector: S, attr: X}      attribute on a descendant
 *   {selector: S, text: true}   text of a descendant
 *   all: true                   collect every match into a list
 *   regex: R                    keep only regex group 1 (or the whole match) of the value
 */
export type FieldSpec =
  | string
  | { selector?: string; attr?: string; text?: boolean; all?: boolean; regex?: string };

export interface DiscoverConfig {
  type: "json" | "html";
  url: string;
  /** Cron expression this source is polled on (must be one of wrangler.jsonc's triggers). */
  cron?: string;
  /**
   * "github": the list page is fetched by GitHub Actions (.github/workflows/poll.yml, every 10
   * minutes) and posted to the Worker, for a site that limits Cloudflare's shared addresses.
   */
  via?: "worker" | "github";
  format?: "json" | "remix-deferred";
  items_path?: string;
  item_selector?: string;
  /** Keep only listings whose zip is in these codes/ranges ("1000-2999"). */
  include_zip?: string[];
  /** Leave out listings that are not homes: field (id, url, title, address) -> regex, case-insensitive. */
  skip_when?: Record<string, string>;
  url_template?: string;
  fields: Record<string, FieldSpec>;
  open_when?: Record<string, string | number | boolean | null>;
}

/** Dashboard suggestions: countries, each with ready adapters. */
export type Catalog = Record<string, {
  name: Record<string, string>;
  note?: Record<string, string>;
  sources: SourceConfig[];
}>;

export interface SourceConfig {
  name: string;
  landlord: string;
  enabled: boolean;
  discover: DiscoverConfig;
  /** Used by the agent (listing page and submission); opaque to the Worker. */
  detail?: Record<string, unknown>;
  submit?: Record<string, unknown>;
  /** Catalog metadata (country, website, area, description); only in config/catalog/. */
  catalog?: Record<string, unknown>;
}

/** Common listing format shared with the Python agent (see architecture.md). */
export interface Listing {
  source: string;
  landlord: string;
  id: string;
  url: string;
  title: string | null;
  address: string | null;
  zip: string | null;
  city: string | null;
  m2: number | null;
  rooms: number | null;
  rent: number | null;
  available_from: string | null;
  status: string | null;
  status_detail: string | null;
  images: string[];
  open: boolean;
  detected_at: string;
}

export interface Env {
  STATE: KVNamespace;
  DB: D1Database;
  DEMO_DB?: D1Database; // demo mode: synthetic example data
  TEST_DB?: D1Database; // test mode: sandbox runs
  AGENT_TOKEN?: string; // shared with GitHub Actions for /api/*
  ASSETS?: Fetcher; // dashboard files (public/)
  DASHBOARD_ENABLED?: string; // "false" turns the dashboard off even with a password
  DASHBOARD_PASSWORD?: string; // secret; setting it turns the dashboard on and signs session cookies
  GITHUB_REPO?: string; // "owner/repo"
  GITHUB_TOKEN?: string; // fine-grained, actions:write on the repo only
  GITHUB_WORKFLOW?: string;
  GITHUB_REF?: string;
  NTFY_TOPIC?: string;
  NTFY_TOKEN?: string; // secret, optional: an ntfy access token, so the quota is the account's, not the shared IP's
  NTFY_SERVER?: string;
  VAPID_PUBLIC_KEY?: string; // web push to the installed dashboard (src/webpush.ts): the public point, base64url
  VAPID_PRIVATE_KEY?: string; // secret: the private scalar, base64url
  VAPID_SUBJECT?: string; // optional contact for the push services (a URL or mailto:)
  USER_AGENT?: string;
  MAX_TRIGGERS_PER_RUN?: string;
  FORCE_DRY_RUN?: string; // "true": every dispatched run is a dry run, whatever the profile says
}
