import { extractListings } from "./adapters";
import { handleApi } from "./api";
import { dispatchWorkflow } from "./github";
import { envFor } from "./mode";
import { push, pushErrorText, PUSH_ERROR_KEY, type PushError } from "./notify";
import { getSetting, loadSources, putSetting, validateSources } from "./settings";
import type { Env, Listing, SourceConfig } from "./types";

/**
 * Test mode ("Systemtjek"). Two parts:
 *
 * - Worker checks: storage, the real sources' list pages (read only), GitHub and,
 *   with real integrations, one ntfy push marked [TEST].
 * - End-to-end runs: the Worker seeds the test database with a synthetic profile,
 *   message and a "sandbox" source, then dispatches apply.yml (mode=test) with a
 *   listing whose pages live here under /sandbox/<run id>/. The agent refuses
 *   anything outside that prefix, so the form it posts can only reach this Worker.
 *
 * Nothing here reads or writes the live database.
 */

export const SANDBOX_SOURCE = "sandbox";
const RUN_TTL_MS = 2 * 60 * 60 * 1000; // sandbox pages answer for 2 hours per run
const MAX_BODY = 10_000;
const USER_AGENT = "bolig-agent/0.1 (systemtjek)";

export const TEST_PROFILE = {
  search: {
    zip_codes: ["1000-2999"],
    min_m2: 50,
    max_total_rent: 20000,
    min_rooms: 2,
    wishes: "Ældre herskabelig ejendom med højt til loft og altan.",
    wish_list: [
      { text: "Ældre herskabelig ejendom", weight: "important" },
      { text: "Højt til loft", weight: "important" },
      { text: "Altan", weight: "nice" },
    ],
    min_score: 40,
  },
  limits: { dry_run: false, live_sources: [SANDBOX_SOURCE], max_submissions_per_day: 50 },
  notify: {
    on_filtered: true,
    on_low_score: true,
    rules: [
      { name: "Alle nye boliger", enabled: false },
      { name: "Frederiksberg under 15.000", enabled: true, zip_codes: ["1800-2000"], areas: ["Frederiksberg"], max_rent: 15000 },
    ],
  },
  applicant: {
    name: "Test Person",
    email: "test@example.invalid",
    phone: "00000000",
    birth_date: "1990-01-01",
    adults: 1,
    kids: 0,
    household: "single",
    occupation: "employed",
    children: false,
    pets: false,
    move_in_from: "listing",
    language: "danish",
  },
};

export const TEST_MESSAGE = `Hej {udlejer}

Dette er en testansøgning til {adresse} i {område} fra Lejebolig agents systemtjek.
Vi kan flytte ind {indflytning}. Intet her er rigtigt.

Venlig hilsen
Test Person`;

const FACTS = {
  rent: 12500,
  heat: 650,
  water: 250,
  m2: 82,
  rooms: 3,
  year: 1902,
  energy: "D",
  description: "Herskabelig lejlighed i klassisk ejendom med højt til loft, stuk og altan mod gården.",
};

function availableFrom(now: Date): Date {
  return new Date(now.getTime() + 45 * 86_400_000);
}
const dk = (n: number) => n.toLocaleString("da-DK").replace(/ /g, ".");
const dmy = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;

export function sandboxBase(origin: string, runId: string): string {
  return `${origin}/sandbox/${runId}`;
}

/** The sandbox source: list page, detail regexes and the form flow, like a real adapter. */
export function sandboxSource(origin: string, runId: string): SourceConfig {
  return {
    name: SANDBOX_SOURCE,
    landlord: "Sandkasse Udlejning",
    enabled: false, // never polled by the cron
    discover: {
      type: "html",
      url: `${sandboxBase(origin, runId)}/list`,
      item_selector: "article.listing",
      fields: {
        id: { attr: "data-id" },
        url: { selector: "a", attr: "href" },
        title: { selector: "h2", text: true },
        address: { selector: ".address", text: true },
        zip: { selector: ".zip", text: true },
        city: { selector: ".city", text: true },
        rent: { selector: ".rent", text: true },
        m2: { selector: ".m2", text: true },
        rooms: { selector: ".rooms", text: true },
      },
    },
    detail: {
      type: "text_regex",
      container: "main",
      fields: {
        description: { regex: "Om boligen (.*?) Fakta" },
        rent: { regex: "Husleje ([\\d.,]+) kr", number: true },
        utilities: { sum_regex: ["Aconto varme ([\\d.,]+) kr", "Aconto vand ([\\d.,]+) kr"] },
        deposit: { regex: "Depositum ([\\d.,]+) kr", number: true },
        available_from: { regex: "Ledig fra (\\d{2}-\\d{2}-\\d{4})", date: true },
        year_built: { regex: "Opført (\\d{4})", number: true },
        energy_label: { regex: "Energimærke ([A-G]\\d*)" },
      },
    },
    submit: {
      mode: "http",
      flow: "form_post",
      form_selector: "form#apply",
      fields: {
        name: "{applicant.name}",
        email: "{applicant.email}",
        phone: "{applicant.phone}",
        message: "{message}",
        consent: "1",
      },
      expect_text: "Tak for din henvendelse",
    },
  };
}

export function sandboxListing(origin: string, runId: string, now: Date): Listing {
  return {
    source: SANDBOX_SOURCE,
    landlord: "Sandkasse Udlejning",
    id: runId,
    url: `${sandboxBase(origin, runId)}/listing`,
    title: "Testvej 1, 2. th.",
    address: "Testvej 1, 2. th.",
    zip: "1360",
    city: "København K",
    m2: FACTS.m2,
    rooms: FACTS.rooms,
    rent: FACTS.rent,
    available_from: availableFrom(now).toISOString().slice(0, 10),
    status: "Ledig",
    status_detail: null,
    images: [],
    open: true,
    detected_at: now.toISOString(),
  };
}

function page(title: string, main: string): string {
  return `<!doctype html><html lang="da"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>${title}</title></head><body><header>Lejebolig agent sandkasse · ikke en rigtig udlejer</header>
<main>${main}</main><footer>Kun til systemtjek.</footer></body></html>`;
}

function listPage(listing: Listing): string {
  return page(
    "Ledige boliger (sandkasse)",
    `<h1>Ledige boliger</h1>
<article class="listing" data-id="${listing.id}"><a href="listing"><h2>${listing.title}</h2></a>
<span class="address">${listing.address}</span> <span class="zip">${listing.zip}</span> <span class="city">${listing.city}</span>
<span class="rent">${FACTS.rent}</span> kr · <span class="m2">${FACTS.m2}</span> m² · <span class="rooms">${FACTS.rooms}</span> vær.</article>`,
  );
}

function listingPage(listing: Listing, createdAt: Date): string {
  return page(
    listing.title ?? "Testbolig",
    `<h1>${listing.title}</h1>
<p>${listing.address}, ${listing.zip} ${listing.city}</p>
<h2>Om boligen</h2>
<p>${FACTS.description}</p>
<h2>Fakta</h2>
<ul>
<li>Husleje ${dk(FACTS.rent)} kr</li>
<li>Aconto varme ${dk(FACTS.heat)} kr</li>
<li>Aconto vand ${dk(FACTS.water)} kr</li>
<li>Depositum ${dk(FACTS.rent * 3)} kr</li>
<li>Ledig fra ${dmy(availableFrom(createdAt))}</li>
<li>Opført ${FACTS.year}</li>
<li>Energimærke ${FACTS.energy}</li>
</ul>
<form id="apply" method="post" action="apply">
<input type="hidden" name="listing" value="${listing.id}">
<label for="f-name">Navn</label><input id="f-name" name="name" required>
<label for="f-email">E-mail</label><input id="f-email" type="email" name="email" required>
<label for="f-phone">Telefon</label><input id="f-phone" name="phone">
<label for="f-msg">Besked</label><textarea id="f-msg" name="message" required></textarea>
<label><input type="checkbox" name="consent" value="1" required> Jeg accepterer vilkårene</label>
<button type="submit">Send</button>
</form>`,
  );
}

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });

/**
 * Public sandbox pages, /sandbox/<run id>/(list|listing|apply). They answer only for
 * test runs created in the last two hours; everything else is a 404.
 */
export async function handleSandbox(request: Request, liveEnv: Env, now = new Date()): Promise<Response | null> {
  const url = new URL(request.url);
  const m = url.pathname.match(/^\/sandbox\/([0-9a-f-]{36})\/(list|listing|apply)$/);
  if (!url.pathname.startsWith("/sandbox/")) return null;
  if (!m || !liveEnv.TEST_DB) return html("Ikke fundet", 404);
  const env = envFor(liveEnv, "test");
  const [, runId, path] = m;
  const run = await env.DB.prepare("SELECT created_at FROM test_runs WHERE id = ?1").bind(runId).first<{ created_at: string }>();
  if (!run || now.getTime() - Date.parse(run.created_at) > RUN_TTL_MS) return html("Ikke fundet", 404);
  const createdAt = new Date(run.created_at);
  const listing = sandboxListing(url.origin, runId, createdAt);

  if (request.method === "GET" && path === "list") return html(listPage(listing));
  if (request.method === "GET" && path === "listing") return html(listingPage(listing, createdAt));
  if (request.method === "POST" && path === "apply") {
    const body = await request.text();
    if (body.length > MAX_BODY) return html("For stor", 413);
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM sandbox_requests WHERE run_id = ?1")
      .bind(runId)
      .first<{ n: number }>();
    if ((count?.n ?? 0) >= 5) return html("For mange henvendelser", 429);
    await env.DB.prepare("INSERT INTO sandbox_requests (run_id, path, body, at) VALUES (?1, ?2, ?3, ?4)")
      .bind(runId, path, body, now.toISOString())
      .run();
    return html(page("Tak", "<h1>Tak for din henvendelse</h1><p>Sandkassen har modtaget formularen.</p>"));
  }
  return html("Metode ikke tilladt", 405);
}

/** Puts the synthetic profile, message and this run's sandbox source in the test database. */
async function seedTestSettings(env: Env, origin: string, runId: string, now: Date) {
  const sources = [sandboxSource(origin, runId)];
  await putSetting(env, "profile", TEST_PROFILE, "systemtjek", now);
  await putSetting(env, "message", TEST_MESSAGE, "systemtjek", now);
  await putSetting(env, "sources", sources, "systemtjek", now);
}

/** Test mode's suggester gets the synthetic profile, never the real one (see suggest.yml). */
export async function ensureTestProfile(env: Env, now: Date) {
  if (!(await getSetting(env, "profile"))) await putSetting(env, "profile", TEST_PROFILE, "systemtjek", now);
  if (!(await getSetting(env, "message"))) await putSetting(env, "message", TEST_MESSAGE, "systemtjek", now);
}

/** Starts an end-to-end run. `env` must be the test Env. */
export async function startTestRun(env: Env, origin: string, mock: boolean, now: Date, fetcher: typeof fetch = fetch) {
  const id = crypto.randomUUID();
  const at = now.toISOString();
  await env.DB.prepare("INSERT INTO test_runs (id, mock, status, created_at) VALUES (?1, ?2, 'dispatched', ?3)")
    .bind(id, mock ? 1 : 0, at)
    .run();
  await seedTestSettings(env, origin, id, now);
  const listing = sandboxListing(origin, id, now);
  const ok = await dispatchWorkflow(
    env,
    env.GITHUB_WORKFLOW ?? "apply.yml",
    { listing: JSON.stringify(listing), dry_run: "false", mode: "test", mock: mock ? "true" : "false" },
    fetcher,
  );
  if (!ok) {
    await env.DB.prepare("UPDATE test_runs SET status = 'error', error = ?2 WHERE id = ?1")
      .bind(id, "kunne ikke starte GitHub-kørslen (GITHUB_TOKEN/GITHUB_REPO)")
      .run();
  }
  return { ok, id, listing };
}

interface GithubRun {
  html_url: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string;
  updated_at: string;
}

/** The apply.yml run that most likely belongs to this test (first dispatch after it). */
async function githubRunFor(env: Env, createdAt: string, fetcher: typeof fetch): Promise<GithubRun | null> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return null;
  const since = new Date(Date.parse(createdAt) - 10_000).toISOString().slice(0, 19) + "Z";
  const workflow = env.GITHUB_WORKFLOW ?? "apply.yml";
  try {
    const res = await fetcher(
      `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/runs?event=workflow_dispatch&created=%3E%3D${since}&per_page=10`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "bolig-agent-worker",
        },
      },
    );
    if (!res.ok) return null;
    const runs = ((await res.json()) as { workflow_runs?: GithubRun[] }).workflow_runs ?? [];
    return runs.sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
  } catch {
    return null;
  }
}

/** Everything the dashboard shows for a run. `env` must be the test Env. */
export async function testRunStatus(env: Env, id: string, fetcher: typeof fetch = fetch) {
  const run = await env.DB.prepare("SELECT id, mock, status, error, created_at FROM test_runs WHERE id = ?1")
    .bind(id)
    .first<{ id: string; mock: number; status: string; error: string | null; created_at: string }>();
  if (!run) return null;
  const [events, submissions, requests, github] = await Promise.all([
    env.DB.prepare("SELECT at, kind, data FROM events WHERE source = ?1 AND listing_id = ?2 ORDER BY seq")
      .bind(SANDBOX_SOURCE, id)
      .all<{ at: string; kind: string; data: string | null }>(),
    env.DB.prepare("SELECT status, detail, claimed_at, finished_at FROM submissions WHERE source = ?1 AND listing_id = ?2")
      .bind(SANDBOX_SOURCE, id)
      .all(),
    env.DB.prepare("SELECT path, body, at FROM sandbox_requests WHERE run_id = ?1 ORDER BY seq").bind(id).all<{
      path: string;
      body: string;
      at: string;
    }>(),
    githubRunFor(env, run.created_at, fetcher),
  ]);
  return {
    ...run,
    mock: !!run.mock,
    github,
    events: events.results.map((e) => ({ ...e, data: e.data ? JSON.parse(e.data) : null })),
    submissions: submissions.results,
    received: requests.results.map((r) => ({ path: r.path, at: r.at, fields: Object.fromEntries(new URLSearchParams(r.body)) })),
  };
}

export interface Check {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

async function timed(name: string, fn: () => Promise<string>): Promise<Check> {
  const t = Date.now();
  try {
    return { name, ok: true, ms: Date.now() - t, detail: await fn() };
  } catch (e) {
    return { name, ok: false, ms: Date.now() - t, detail: (e as Error).message || String(e) };
  }
}

/**
 * Synchronous Worker checks. `liveEnv` is only used read-only: to list the real
 * sources (so their pages can be fetched once) and for the GitHub token.
 */
export async function runChecks(liveEnv: Env, origin: string, real: boolean, now: Date, fetcher: typeof fetch = fetch) {
  const env = envFor(liveEnv, "test");
  const checks: Check[] = [];
  const key = `check-${crypto.randomUUID()}`;

  checks.push(await timed("Login og session", async () => "du er logget ind (ellers var kaldet afvist)"));
  checks.push(
    await timed("D1 testdatabase: skriv, læs, slet", async () => {
      await env.DB.prepare("INSERT INTO sandbox_requests (run_id, path, body, at) VALUES (?1, 'check', 'ok', ?2)")
        .bind(key, now.toISOString())
        .run();
      const row = await env.DB.prepare("SELECT body FROM sandbox_requests WHERE run_id = ?1").bind(key).first<{ body: string }>();
      await env.DB.prepare("DELETE FROM sandbox_requests WHERE run_id = ?1").bind(key).run();
      if (row?.body !== "ok") throw new Error("læste ikke det skrevne tilbage");
      return "bolig-agent-test svarer";
    }),
  );
  checks.push(
    await timed("KV (test:-nøgler): skriv, læs, slet", async () => {
      await env.STATE.put(key, "ok", { expirationTtl: 60 });
      const v = await env.STATE.get(key);
      await env.STATE.delete(key);
      if (v !== "ok") throw new Error("læste ikke det skrevne tilbage");
      return "test:-præfiks virker";
    }),
  );
  checks.push(
    await timed("Sandkasse: liste og adapter", async () => {
      // Parses a generated list page with the real extractor (no network).
      const listing = sandboxListing(origin, "00000000-0000-0000-0000-000000000000", now);
      const source = sandboxSource(origin, listing.id);
      const errors = validateSources([{ ...source, discover: { ...source.discover, url: source.discover.url.replace(/^http:/, "https:") } }]);
      if (errors.length) throw new Error(errors.join("; "));
      const found = await extractListings(listPage(listing), source, now.toISOString());
      if (found.length !== 1 || found[0].rent !== FACTS.rent || found[0].url !== listing.url) {
        throw new Error(`forventede 1 annonce med husleje ${FACTS.rent}, fik ${JSON.stringify(found[0] ?? null)}`);
      }
      return "1 annonce læst med husleje, m², værelser og link";
    }),
  );

  const sources = (await loadSources(liveEnv)).filter((s) => s.enabled);
  const fetched = await Promise.all(
    sources.map((s) =>
      timed(`Kilde ${s.landlord}: hent listeside (kun læsning)`, async () => {
        const res = await fetcher(s.discover.url, { headers: { "User-Agent": USER_AGENT, Accept: "*/*" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const listings = await extractListings(await res.text(), s, now.toISOString());
        if (!listings.length) throw new Error("adapteren fandt ingen annoncer");
        return `${listings.length} annoncer, ${listings.filter((l) => l.open).length} ledige`;
      }),
    ),
  );
  checks.push(...fetched);

  checks.push(
    await timed("GitHub: token kan læse workflows", async () => {
      if (!liveEnv.GITHUB_TOKEN || !liveEnv.GITHUB_REPO) throw new Error("GITHUB_TOKEN eller GITHUB_REPO mangler");
      const res = await fetcher(`https://api.github.com/repos/${liveEnv.GITHUB_REPO}/actions/workflows`, {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${liveEnv.GITHUB_TOKEN}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "bolig-agent-worker",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const names = ((await res.json()) as { workflows?: { path: string }[] }).workflows?.map((w) => w.path.split("/").pop()) ?? [];
      const missing = ["apply.yml", "suggest.yml", "demo.yml"].filter((w) => !names.includes(w));
      if (missing.length) throw new Error(`mangler ${missing.join(", ")}`);
      return `${names.length} workflows, apply/suggest/demo findes (intet startet)`;
    }),
  );
  checks.push(
    await timed("Agent-API i testtilstand (/api/config)", async () => {
      if (!liveEnv.AGENT_TOKEN) throw new Error("AGENT_TOKEN mangler");
      // The same handler GitHub Actions calls, with the agent's token and the test header.
      const res = await handleApi(
        new Request(`${origin}/api/config`, {
          headers: { Authorization: `Bearer ${liveEnv.AGENT_TOKEN}`, "X-Bolig-Mode": "test" },
        }),
        liveEnv,
        now,
      );
      if (!res || res.status !== 200) throw new Error(`svarede ${res?.status ?? "ingenting"}`);
      const body = (await res.json()) as { mode?: string; profile?: { applicant?: { name?: string } } | null };
      if (body.mode !== "test") throw new Error(`forventede mode test, fik ${body.mode}`);
      return body.profile
        ? `svarer i testtilstand med testprofilen (${body.profile.applicant?.name ?? "uden navn"})`
        : "svarer i testtilstand (testprofilen lægges ind ved første testkørsel)";
    }),
  );
  if (real) {
    checks.push(
      await timed("ntfy: push [TEST]", async () => {
        if (!liveEnv.NTFY_TOPIC) throw new Error("NTFY_TOPIC mangler");
        let status = 0;
        const spy: typeof fetch = async (input, init) => {
          const res = await fetcher(input, init);
          status = res.status;
          return res;
        };
        const sent = await push(liveEnv, { title: "[TEST] Systemtjek", message: "Push virker. Intet er sendt til en udlejer.", tags: ["test_tube"] }, spy);
        if (!sent) {
          const e = await liveEnv.STATE.get<PushError>(PUSH_ERROR_KEY, "json");
          throw new Error(e ? pushErrorText(e) : `ntfy svarede ${status}`);
        }
        return "sendt; tjek telefonen";
      }),
    );
  }
  return { ok: checks.every((c) => c.ok), real, checks };
}
