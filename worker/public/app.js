"use strict";
// Lejebolig agent (Letting Agent) dashboard. UI text is Danish; i18n.js translates it (tr).
// All text from listings comes from landlords' websites, so it
// is only ever inserted with textContent (via el()), never as HTML.

const OUTCOME = {
  submitted: ["Søgt", "ok"], dry_run: ["Ville søge", ""], match: ["Søg selv", "warn"],
  filtered: ["Opfylder ikke krav", "muted"], low_score: ["Lav score", "muted"], stopped: ["Stoppet", "warn"],
  skipped: ["Ikke sendt", "muted"], error: ["Fejl", "bad"], submit_failed: ["Afsendelse fejlede", "bad"],
};
const LANDLORD = { "": "–", applied_manually: "Søgt manuelt", viewing: "Fremvisning", offer: "Tilbud", rejected: "Afslag", declined: "Takket nej" };
const BUCKETS = [["submitted", "Søgt"], ["dry_run", "Ville søge"], ["manual", "Søg selv"], ["skipped", "Sprunget over"], ["errors", "Fejl"]];
const PLACEHOLDERS = ["adresse", "udlejer", "område", "indflytning"];
const MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"];

let state = { overview: null, settings: null, charts: {} };

// ---------------------------------------------------------------- mode
// live = your real data; demo = synthetic example data; test = sandbox for Systemtjek.
// The Worker picks the database from X-Bolig-Mode, so demo and test cannot touch live data.
// /demo is the public, read-only demo (no login).
const MODES = ["live", "demo", "test"];
const PUBLIC_DEMO = location.pathname.replace(/\/+$/, "") === "/demo";
const READONLY = PUBLIC_DEMO;
const API_BASE = PUBLIC_DEMO ? "/demo/ui/api" : "/ui/api";
function storedMode() {
  try { const m = localStorage.getItem("bolig-mode"); return MODES.includes(m) ? m : "live"; } catch { return "live"; }
}
let MODE = PUBLIC_DEMO ? "demo" : storedMode();

// ---------------------------------------------------------------- helpers
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  const noTr = attrs && attrs.translate === "no"; // never set on UI text, only on user/landlord content
  const noTrChildren = noTr || tag === "textarea";
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (!noTr && (k === "title" || k === "placeholder" || k === "aria-label") && typeof v === "string") { n.setAttribute(k, tr(v)); continue; }
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "value") n.value = v;
    else if (k === "checked") n.checked = !!v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : noTrChildren || typeof c !== "string" ? String(c) : tr(c));
  // The public demo only shows: every control is disabled unless marked data-ro-ok (view-only buttons).
  if (READONLY && ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(n.tagName) && !(attrs && "data-ro-ok" in attrs)) n.disabled = true;
  return n;
}
const $ = (id) => document.getElementById(id);
const kr = (v) => (v === null || v === undefined ? "–" : LANG === "da" ? Math.round(v).toLocaleString("da-DK") + " kr." : "DKK " + Math.round(v).toLocaleString(LOCALE));
const when = (iso) => (iso ? new Date(iso).toLocaleString(LOCALE, { dateStyle: "short", timeStyle: "short" }) : "–");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function toast(msg) {
  const t = $("toast");
  t.textContent = tr(msg);
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 3500);
}

async function api(path, opts = {}) {
  if (READONLY && opts.method && opts.method !== "GET") throw new Error("den offentlige demo kan kun vises");
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", "X-Bolig-Agent": "1", "X-Bolig-Mode": MODE, ...(opts.headers || {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (res.status === 401 && !PUBLIC_DEMO) { location.href = "/login"; throw new Error("login required"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data.errors) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function showErrors(box, errors) {
  box.textContent = errors && errors.length ? errors.map(tr).join("\n") : "";
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll("nav [data-tab]").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("nav [data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    document.querySelectorAll("main > section").forEach((s) => (s.hidden = s.id !== `tab-${b.dataset.tab}`));
    if (b.dataset.tab === "history") renderHistory();
    if (b.dataset.tab === "checks") renderChecks();
  }),
);
function showTab(name) { document.querySelector(`nav [data-tab="${name}"]`)?.click(); }

const BANNERS = {
  demo: () => PUBLIC_DEMO
    ? ["Offentlig demo · eksempeldata. ", "Alt her er opdigtet og lavet af den rigtige agent med falske udlejersider. Intet kan ændres, og intet sendes."]
    : ["Demo · eksempeldata. ", "Intet her er rigtigt, og intet sendes. Ændringer gemmes kun i demodatabasen."],
  test: () => ["Testtilstand · sandkasse. ", "Ingen rigtige data: testdatabasen, en syntetisk profil og Workerens egen testformular."],
};

function renderMode() {
  document.body.dataset.mode = MODE;
  document.body.classList.toggle("readonly", READONLY);
  document.querySelectorAll("#modes [data-mode]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === MODE)));
  $("modes").hidden = PUBLIC_DEMO;
  $("logout").hidden = PUBLIC_DEMO;
  $("enabled").disabled = READONLY;
  const banner = $("mode-banner");
  const text = BANNERS[MODE]?.();
  banner.hidden = !text;
  if (text) {
    banner.replaceChildren(...[el("strong", {}, text[0]), tr(text[1]),
      MODE === "demo" && !READONLY ? el("button", { class: "link", onclick: resetDemo }, "Lav nye demodata") : null,
      MODE === "demo" && !READONLY ? el("a", { href: "/demo", target: "_blank", rel: "noopener" }, "Offentligt demolink") : null,
      MODE === "test" ? el("button", { class: "link", onclick: () => showTab("checks") }, "Åbn Systemtjek") : null].filter(Boolean));
  }
  const checksTab = document.querySelector('nav [data-tab="checks"]');
  checksTab.hidden = MODE !== "test";
  if (MODE !== "test" && checksTab.getAttribute("aria-selected") === "true") showTab("overview");
  document.title = MODE === "live" ? tr("Lejebolig agent") : `${tr("Lejebolig agent")} · ${MODE === "demo" ? "demo" : "test"}`;
}

async function setMode(mode) {
  if (mode === MODE || !MODES.includes(mode)) return;
  MODE = mode;
  try { localStorage.setItem("bolig-mode", mode); } catch { /* per-viewer convenience only */ }
  state = { overview: null, settings: null, charts: state.charts };
  $("source-editor").hidden = true;
  delete $("checks").dataset.ready;
  $("checks").replaceChildren();
  renderMode();
  try { await load(); await loadSettings(); } catch (e) { toast(`Kunne ikke hente data: ${e.message}`); }
  if (document.querySelector('nav [data-tab="history"]').getAttribute("aria-selected") === "true") renderHistory();
}
document.querySelectorAll("#modes [data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

async function resetDemo() {
  if (!confirm("Lav nye demodata? Demodatabasen tømmes og fyldes igen af den rigtige agent med opdigtede boliger (tager 1–3 minutter i GitHub Actions). Dine rigtige data røres ikke.")) return;
  const res = await api("/demo/reset", { method: "POST", body: {} });
  toast(res.ok ? "Demodata laves nu. Siden opdateres om lidt." : (res.errors || ["Kunne ikke starte"]).join("; "));
  if (res.ok) setTimeout(() => load().catch(() => {}), 90_000);
}

// ---------------------------------------------------------------- overview
function renderKpis(o) {
  const t = o.totals;
  const open = o.active.reduce((s, a) => s + (a.enabled ? a.open : 0), 0);
  const primary = [
    [(t.submitted || 0) + (t.status_applied_manually || 0), "Søgt", `${t.submitted || 0} automatisk · ${t.status_applied_manually || 0} manuelt`],
    [t.dry_run || 0, "Ville søge", "prøvekørsel"],
    [t.manual || 0, "Søg selv", "kun push"],
    [t.status_viewing || 0, "Fremvisninger", null],
    [t.status_rejected || 0, "Afslag", null],
    [open, "Ledige nu", "på aktive hjemmesider"],
  ];
  $("kpis").replaceChildren(...primary.map(([n, l, sub]) => el("div", { class: "kpi" },
    el("div", { class: "n" }, n), el("div", { class: "l" }, l), sub ? el("div", { class: "s" }, sub) : null)));
  $("kpi-more").textContent = tr(`Tilbud ${t.status_offer || 0} · Takket nej ${t.status_declined || 0} · Sprunget over ${t.skipped || 0} · Fejl ${t.errors || 0}`);
  $("source-chips").replaceChildren(...o.active.map((a) => {
    const cls = !a.enabled ? "" : a.failures >= 5 ? "bad" : a.failures ? "warn" : "ok";
    const mode = a.mode === "http" ? (a.live ? "sender" : "prøvekørsel") : "kun push";
    return el("li", {}, el("span", { class: `dot ${cls}`, title: a.failures ? `${a.failures} fejl i træk` : "ok" }),
      el("a", { href: a.url, target: "_blank", rel: "noopener" }, a.landlord),
      el("span", { class: "muted" }, a.enabled ? `${a.open} ledige` : "slået fra"),
      el("span", { class: `badge ${a.mode === "http" ? (a.live ? "ok" : "") : "muted"}` }, mode));
  }));
}

function renderViewings(o) {
  const rows = o.viewings || [];
  $("viewings").replaceChildren(rows.length
    ? el("table", {}, ...rows.map((v) => el("tr", {},
        el("td", { class: "nowrap" }, new Date(v.viewing_at).toLocaleString(LOCALE, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })),
        el("td", {}, v.url ? el("a", { href: v.url, target: "_blank", rel: "noopener" }, v.address || v.title || v.listing_id) : v.listing_id),
        el("td", { class: "muted hide-sm" }, v.source),
        el("td", {}, v.status === "sent" ? el("span", { class: "badge ok" }, "booket") : el("span", { class: "badge warn" }, "sendes")))))
    : el("p", { class: "muted" }, "Ingen bookede fremvisninger."));
}

function weekLabels(weeks) { return weeks.map((w) => `uge ${Number(w.split("-")[1])}`); }

function chart(id, config) {
  if (!window.Chart) return;
  state.charts[id]?.destroy();
  const color = css("--muted"), grid = css("--line");
  config.options = Object.assign({ responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color } } },
    scales: { x: { ticks: { color }, grid: { color: grid }, stacked: config.stacked }, y: { ticks: { color, precision: 0 }, grid: { color: grid }, stacked: config.stacked, beginAtZero: true } } }, config.options || {});
  delete config.stacked;
  config.data.labels = (config.data.labels || []).map((x) => tr(String(x)));
  for (const d of config.data.datasets || []) d.label = tr(d.label);
  state.charts[id] = new Chart($(id), config);
}

const PALETTE = ["--ok", "--accent", "--warn", "--muted", "--bad"];

function renderCharts(o) {
  const weeks = [...new Set([...o.weekly.map((r) => r.week), ...o.rejected_weekly.map((r) => r.week)])].sort();
  const series = (bucket) => weeks.map((w) => o.weekly.find((r) => r.week === w && r.bucket === bucket)?.n || 0);
  chart("chart-weekly", {
    type: "bar", stacked: true,
    data: { labels: weekLabels(weeks), datasets: [
      ...BUCKETS.map(([b, label], i) => ({ label, data: series(b), backgroundColor: css(PALETTE[i]), stack: "a" })),
      { type: "line", label: "Afslag fra udlejer", data: weeks.map((w) => o.rejected_weekly.find((r) => r.week === w)?.n || 0), borderColor: css("--bad"), backgroundColor: css("--bad") },
    ] },
  });
  const bins = Array.from({ length: 10 }, (_, i) => o.scores.find((s) => s.bin === i)?.n || 0);
  chart("chart-scores", { type: "bar", data: { labels: bins.map((_, i) => `${i * 10}–${i * 10 + 9}`), datasets: [{ label: "Boliger", data: bins, backgroundColor: css("--accent") }] }, options: { plugins: { legend: { display: false } } } });

  const secs = o.timing.map((t) => t.seconds).sort((a, b) => a - b);
  const median = secs.length ? secs[Math.floor(secs.length / 2)] : null;
  const edges = [30, 60, 120, 180, 300, 600, Infinity];
  const labels = ["< 30 s", "30–60 s", "1–2 min", "2–3 min", "3–5 min", "5–10 min", "> 10 min"];
  const counts = edges.map((e, i) => secs.filter((s) => s < e && (i === 0 || s >= edges[i - 1])).length);
  chart("chart-timing", { type: "bar", data: { labels, datasets: [{ label: "Kørsler", data: counts, backgroundColor: css("--ok") }] }, options: { plugins: { legend: { display: false } } } });
  $("timing-summary").textContent = tr(median === null ? "Ingen målinger endnu." : `Median ${Math.round(median)} sek. over ${secs.length} kørsler.`);

  const sources = [...new Set(o.by_source.map((r) => r.source))].sort();
  chart("chart-sources", { type: "bar", stacked: true, data: { labels: sources, datasets: BUCKETS.map(([b, label], i) => ({ label, data: sources.map((s) => o.by_source.find((r) => r.source === s && r.bucket === b)?.n || 0), backgroundColor: css(PALETTE[i]) })) } });
}

function outcomeBadge(outcome) {
  const [label, cls] = OUTCOME[outcome] || [outcome || "–", "muted"];
  return el("span", { class: `badge ${cls}` }, label);
}

function renderEvents(o) {
  $("events").replaceChildren(
    el("tr", {}, el("th", {}, "Tid"), el("th", {}, "Hjemmeside"), el("th", {}, "Bolig"), el("th", {}, "Hændelse")),
    ...o.events.map((e) => el("tr", {}, el("td", {}, when(e.at)), el("td", {}, e.source),
      el("td", {}, e.url ? el("a", { href: e.url, target: "_blank", rel: "noopener" }, e.title || e.listing_id) : e.listing_id),
      el("td", {}, outcomeBadge(e.kind)))),
  );
}

function renderListings() {
  const o = state.overview;
  if (!o) return;
  const f = $("listing-filter").value;
  const groups = { interesting: ["submitted", "dry_run", "match"], skipped: ["filtered", "low_score", "stopped", "skipped"], error: ["error", "submit_failed"] };
  const rows = o.listings.filter((l) => f === "all" || (groups[f] || [f]).includes(l.outcome));
  $("listings").replaceChildren(
    el("tr", {}, ...["Opdaget", "Bolig", "Område", "Pris i alt", "m²", "Vær.", "Score", "Resultat", "Udlejers svar"].map((h, i) => el("th", { class: i > 2 && i < 7 ? "num" : (i === 2 ? "hide-sm" : null) }, h))),
    ...rows.map((l) => {
      const select = el("select", { "aria-label": "Udlejers svar", onchange: async (ev) => {
        await api("/listings/status", { method: "POST", body: { source: l.source, id: l.id, status: ev.target.value || null } });
        toast("Status gemt");
        load();
      } }, ...Object.entries(LANDLORD).map(([v, t]) => el("option", { value: v, selected: (l.landlord_status || "") === v ? "" : null }, t)));
      select.value = l.landlord_status || "";
      const details = el("tr", { hidden: true }, el("td", { colspan: 9 }));
      const toggle = async () => {
        details.hidden = !details.hidden;
        if (details.hidden || details.dataset.loaded) return;
        const events = await api(`/listing?source=${encodeURIComponent(l.source)}&id=${encodeURIComponent(l.id)}`);
        details.dataset.loaded = "1";
        details.firstChild.replaceChildren(...events.map((e) => {
          const d = e.data || {};
          const proposal = d.proposal;
          return el("div", { style: "margin:6px 0" }, el("strong", {}, when(e.at)), " ", outcomeBadge(e.kind),
            d.seconds !== undefined ? el("span", { class: "muted" }, ` ${Math.round(d.seconds)} sek. efter opdagelse`) : null,
            d.summary ? el("div", { class: "preview" }, d.summary.join("\n")) : null,
            proposal ? el("div", {}, el("p", {}, `LLM-forslag (${proposal.confidence}/100): ${proposal.purpose}`),
              ...(proposal.problems || []).map((x) => el("p", { class: "errors" }, x)),
              proposal.summary?.length ? el("div", { class: "preview" }, proposal.summary.join("\n")) : null,
              el("pre", { class: "preview" }, JSON.stringify(proposal.submit, null, 2))) : null);
        }));
      };
      return [el("tr", {},
        el("td", {}, when(l.detected_at), el("div", {}, el("button", { class: "btn small", "data-ro-ok": true, onclick: toggle }, "Detaljer"))),
        el("td", {}, el("a", { href: l.url, target: "_blank", rel: "noopener" }, l.title || l.address || l.id), el("div", { class: "muted" }, l.source),
          l.reason ? el("div", { class: "muted", title: l.reason }, l.reason.length > 120 ? l.reason.slice(0, 117) + "…" : l.reason) : null),
        el("td", { class: "hide-sm" }, [l.zip, l.city].filter(Boolean).join(" ")),
        el("td", { class: "num" }, kr(l.total_rent ?? l.rent)), el("td", { class: "num" }, l.m2 ?? "–"), el("td", { class: "num" }, l.rooms ?? "–"),
        el("td", { class: "num" }, l.score ?? "–"),
        el("td", {}, outcomeBadge(l.outcome), l.submitted_at ? el("div", { class: "muted" }, when(l.submitted_at)) : null),
        el("td", {}, select)), details];
    }).flat(),
  );
  if (!rows.length) $("listings").append(el("tr", {}, el("td", { colspan: 9, class: "muted" }, "Ingen boliger her endnu.")));
}
$("listing-filter").addEventListener("change", renderListings);

$("enabled").addEventListener("change", async (ev) => {
  const enabled = ev.target.checked;
  if (MODE === "live" && !enabled && !confirm("Slå Lejebolig agent fra? Agenten holder op med at tjekke hjemmesiderne, og der sendes hverken ansøgninger eller push.")) { ev.target.checked = true; return; }
  await api("/switch", { method: "POST", body: { enabled } });
  $("enabled-label").textContent = tr(enabled ? "Aktiv" : "Slået fra");
  const where = MODE === "live" ? "" : ` (kun ${MODE === "demo" ? "demo" : "test"})`;
  toast(tr(enabled ? "Lejebolig agent er slået til" : "Lejebolig agent er slået fra") + tr(where));
});

// ---------------------------------------------------------------- settings: shared
function currentProfile() {
  return structuredClone(state.settings.profile?.value || { search: {}, limits: { dry_run: true, live_sources: [], max_submissions_per_day: 5 }, notify: {}, applicant: {}, booking: { time: "17:00", day: "earliest", confirmations: {} } });
}
function currentSources() { return structuredClone(state.settings.sources?.value || state.settings.default_sources); }

async function saveSetting(key, value, errBox) {
  const res = await api(`/settings/${key}`, { method: "PUT", body: { value } });
  if (!res.ok) { showErrors(errBox, res.errors); toast("Ikke gemt – se fejlene"); return false; }
  showErrors(errBox, []);
  toast(`Gemt (version ${res.version})`);
  await loadSettings();
  return true;
}

function notSavedNotice(key, what) {
  if (state.settings[key]) return null;
  if (MODE !== "live") return el("p", { class: "notice" }, `${what} findes ikke i ${MODE === "demo" ? "demodatabasen" : "testdatabasen"} endnu. ${MODE === "demo" ? "Lav nye demodata fra banneret øverst." : "Den lægges ind ved første testkørsel i Systemtjek."}`);
  return el("p", { class: "notice" }, `${what} er ikke gemt i dashboardet endnu. Indtil du gemmer her, bruger agenten ${key === "sources" ? "hjemmesiderne fra repoet (config/sources)" : "GitHub-secrets (PROFILE_YAML/MESSAGE_MD)"}.`);
}

const num = (v) => (v === "" || v === null || v === undefined ? undefined : Number(v));
const list = (v) => String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
function field(label, input, cls) { return el("label", { class: cls }, label, input); }

// ---------------------------------------------------------------- criteria
function renderCriteria() {
  const p = currentProfile(), s = p.search || {}, lim = p.limits || {};
  const errBox = el("p", { class: "errors full" });
  const f = el("form", { class: "settings" },
    field("Postnumre (komma, fx 1000-1499, 2100)", el("input", { name: "zip_codes", value: (s.zip_codes || []).join(", ") }), "full"),
    field("Områdenavne (komma)", el("input", { name: "areas", value: (s.areas || []).join(", ") }), "full"),
    field("Min. m²", el("input", { name: "min_m2", type: "number", min: 0, value: s.min_m2 ?? "" })),
    field("Maks. m²", el("input", { name: "max_m2", type: "number", min: 0, value: s.max_m2 ?? "" })),
    field("Min. værelser", el("input", { name: "min_rooms", type: "number", min: 0, value: s.min_rooms ?? "" })),
    field("Maks. værelser", el("input", { name: "max_rooms", type: "number", min: 0, value: s.max_rooms ?? "" })),
    field("Maks. husleje i alt inkl. aconto (kr./md.)", el("input", { name: "max_total_rent", type: "number", min: 0, value: s.max_total_rent ?? "" })),
    field("Maks. husleje uden aconto (kr./md., valgfri)", el("input", { name: "max_rent", type: "number", min: 0, value: s.max_rent ?? "" })),
    field("Maks. ansøgninger pr. døgn", el("input", { name: "max_submissions_per_day", type: "number", min: 0, value: lim.max_submissions_per_day ?? 5 })),
    errBox,
    el("div", { class: "actions full" }, el("button", { class: "btn primary", type: "submit" }, "Gem kriterier")),
  );
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const prof = currentProfile();
    const search = { ...prof.search, zip_codes: list(d.zip_codes), areas: list(d.areas) };
    for (const k of ["min_m2", "max_m2", "min_rooms", "max_rooms", "max_total_rent", "max_rent"]) {
      const v = num(d[k]);
      if (v === undefined) delete search[k]; else search[k] = v;
    }
    prof.search = search;
    prof.limits = { ...prof.limits, max_submissions_per_day: num(d.max_submissions_per_day) ?? 5 };
    await saveSetting("profile", prof, errBox);
  });
  $("criteria").replaceChildren(...[notSavedNotice("profile", "Profilen"), f].filter(Boolean));
}

// ---------------------------------------------------------------- LLM scoring (soft wishes)
// Must match agent/scoring.py (WEIGHTS, LLM_INPUTS, DEFAULT_LLM_INPUTS, build_prompt).
const WEIGHTS = { must: "Skal", important: "Vigtigt", nice: "Gerne", avoid: "Undgå" };
const WEIGHT_HELP = { must: "opfyldes den klart ikke, højst 30 point", important: "trækker meget", nice: "et lille plus", avoid: "har boligen det, trækker det meget ned" };
const LLM_INPUTS = {
  description: ["Annoncens beskrivelse", "den vigtigste kilde til stil, stand og beliggenhed", ["description"]],
  title: ["Titel", "", ["title"]],
  address: ["Adresse og etage", "fx “st. tv.” afslører stueetage", ["address"]],
  area: ["Postnummer og by", "", ["zip", "city"]],
  size: ["m² og værelser", "", ["m2", "rooms"]],
  rent: ["Husleje og aconto", "", ["rent", "utilities", "total_rent"]],
  rent_per_m2: ["Pris pr. m²", "beregnet; hjælper med at vurdere, om prisen er rimelig", ["rent_per_m2"]],
  available_from: ["Ledig fra", "", ["available_from"]],
  building: ["Byggeår og energimærke", "godt til “ældre ejendom” og “nyere byggeri”", ["year_built", "energy_label"]],
  facilities: ["Faciliteter", "altan, elevator, vaskemaskine … når udlejer oplyser dem", ["amenities", "facilities"]],
  terms: ["Vilkår", "fx tidsbegrænset kontrakt", ["terms"]],
  deposit: ["Depositum", "", ["deposit"]],
  pets: ["Husdyr tilladt", "kun relevant, hvis du har dyr", ["pets_allowed"]],
  landlord: ["Udlejer", "", ["landlord"]],
};
const DEFAULT_LLM_INPUTS = ["description", "title", "address", "area", "size", "rent", "rent_per_m2", "available_from", "building", "facilities", "terms"];
const FIELD_NAMES = { landlord: "Udlejer", title: "Titel", address: "Adresse", zip: "Postnummer", city: "By", m2: "Størrelse (m²)", rooms: "Værelser",
  rent: "Husleje (kr./md)", utilities: "Aconto (kr./md)", total_rent: "Husleje i alt inkl. aconto (kr./md)", rent_per_m2: "Husleje i alt pr. m² (kr./md)",
  deposit: "Depositum", available_from: "Ledig fra", year_built: "Opført", energy_label: "Energimærke", amenities: "Faciliteter", facilities: "Faciliteter",
  pets_allowed: "Husdyr tilladt", terms: "Vilkår" };
const WISH_SUGGESTIONS = [
  ["Ældre herskabelig ejendom (før 1940)", "important"], ["Højt til loft", "important"], ["Stuk, paneler og gamle trægulve", "nice"],
  ["Nyere byggeri (efter 2000)", "important"], ["God stand eller nyistandsat", "important"], ["Altan eller terrasse", "nice"],
  ["Elevator", "nice"], ["Lys lejlighed", "nice"], ["Stille gade eller mod gården", "nice"], ["Opvaskemaskine", "nice"],
  ["Vaskemaskine i lejligheden", "nice"], ["Tæt på metro eller S-tog", "nice"], ["Tæt på park eller grønt område", "nice"],
  ["Stueetage", "avoid"], ["Tidsbegrænset lejekontrakt", "avoid"], ["Trafikeret gade", "avoid"], ["Kælderlejlighed", "avoid"],
];

/** Older profiles have free text; split it into weighted wishes as a starting point. */
function wishesFromText(text) {
  return String(text || "").split(/[.;,\n]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(ikke|ingen)\s+(.+)/i.exec(x) || /^(gerne|helst)\s+(.+)/i.exec(x) || /^(skal|krav:?)\s+(.+)/i.exec(x);
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    if (!m) return { text: cap(x), weight: "important" };
    const kind = m[1].toLowerCase();
    return { text: cap(m[2]), weight: kind === "ikke" || kind === "ingen" ? "avoid" : kind === "gerne" || kind === "helst" ? "nice" : "must" };
  });
}

function wishesText(list) {
  const order = Object.keys(WEIGHTS);
  return [...list].filter((w) => w.text.trim()).sort((a, b) => order.indexOf(a.weight) - order.indexOf(b.weight))
    .map((w) => `- [${WEIGHTS[w.weight] || "Vigtigt"}] ${w.text.trim()}`).join("\n");
}

function renderScoring() {
  const p = currentProfile(), s = p.search || {}, nt = p.notify || {};
  const converted = !Array.isArray(s.wish_list) && s.wishes;
  const wishes = Array.isArray(s.wish_list) ? structuredClone(s.wish_list) : wishesFromText(s.wishes);
  const inputs = new Set(Array.isArray(s.llm_inputs) && s.llm_inputs.length ? s.llm_inputs : DEFAULT_LLM_INPUTS);
  const errBox = el("p", { class: "errors" });
  const preview = el("div", { class: "preview prompt" });

  // 1. wishes
  const rows = el("div", { class: "wishes" });
  const chips = el("div", { class: "chips" });
  const drawWishes = () => {
    rows.replaceChildren(...(wishes.length ? wishes.map((w, i) => {
      const weight = el("select", { "aria-label": "Vægt", onchange: (e) => { w.weight = e.target.value; update(); } },
        ...Object.entries(WEIGHTS).map(([v, t]) => el("option", { value: v }, t)));
      weight.value = w.weight || "important";
      return el("div", { class: `wish w-${w.weight}` }, weight,
        el("input", { value: w.text, maxlength: 200, "aria-label": "Ønske", placeholder: "fx Altan mod syd", oninput: (e) => { w.text = e.target.value; update(false); } }),
        el("button", { class: "btn small", type: "button", title: "Fjern", "aria-label": `Fjern ${w.text}`, onclick: () => { wishes.splice(i, 1); update(); } }, "×"));
    }) : [el("p", { class: "muted" }, "Ingen ønsker endnu. Uden ønsker har LLM'en intet at vurdere ud fra, så tilføj mindst ét.")]));
    const have = new Set(wishes.map((w) => w.text.trim().toLowerCase()));
    chips.replaceChildren(...WISH_SUGGESTIONS.filter(([t]) => !have.has(t.toLowerCase())).map(([t, wgt]) =>
      el("button", { type: "button", class: `chip-btn w-${wgt}`, title: `${tr(WEIGHTS[wgt])}: ${tr(WEIGHT_HELP[wgt])}`, onclick: () => { wishes.push({ text: tr(t), weight: wgt }); update(); } }, `+ ${tr(t)}`)));
  };

  // 2. inputs
  const inputBoxes = Object.entries(LLM_INPUTS).map(([key, [label, hint]]) =>
    el("label", { class: "check" }, el("input", { type: "checkbox", checked: inputs.has(key), onchange: (e) => { if (e.target.checked) inputs.add(key); else inputs.delete(key); update(false); } }),
      el("span", {}, label, hint ? el("span", { class: "muted small" }, ` · ${tr(hint)}`) : null)));

  // 3. thresholds
  const sendAt = el("input", { type: "number", min: 0, max: 100, value: s.min_score ?? 70, "aria-label": "Søg automatisk fra score" });
  const sendRange = el("input", { type: "range", min: 0, max: 100, step: 5, value: s.min_score ?? 70, "aria-label": "Søg automatisk fra score" });
  // The low-score push is set in the Notifikationer tab; the scale shows what is saved.
  const pushOn = { checked: nt.on_low_score ?? true }, pushAt = { value: s.notify_min_score ?? 0 };
  const scale = el("div", { class: "scale" });
  const scaleText = el("p", { class: "muted small" });
  sendRange.addEventListener("input", () => { sendAt.value = sendRange.value; update(false); });
  sendAt.addEventListener("input", () => { sendRange.value = sendAt.value; update(false); });

  function update(redraw = true) {
    if (redraw) drawWishes();
    const send = Math.max(0, Math.min(100, Number(sendAt.value) || 0));
    const from = pushOn.checked ? Math.max(0, Math.min(send, Number(pushAt.value) || 0)) : send;
    scale.replaceChildren(
      el("span", { class: "seg skip", style: `flex:${from}` }, from >= 12 ? "springes over" : ""),
      el("span", { class: "seg maybe", style: `flex:${send - from}` }, send - from >= 12 ? "push: søg selv" : ""),
      el("span", { class: "seg send", style: `flex:${100 - send}` }, 100 - send >= 12 ? "søges automatisk" : ""));
    scaleText.textContent = (from > 0 ? tr(`0–${from - 1}: springes over uden push. `) : "") +
      (send > from ? tr(`${from}–${send - 1}: push “Lav score”, du kan søge selv. `) : "") +
      tr(`${send}–100: søges automatisk (kun på hjemmesider med “Send for alvor”, og når prøvekørsel er slået fra; ellers får du en push med udkastet).`);
    preview.textContent = promptPreview(wishes, inputs);
  }

  const save = async () => {
    const prof = currentProfile();
    const list = wishes.map((w) => ({ text: w.text.trim(), weight: w.weight || "important" })).filter((w) => w.text);
    prof.search = { ...prof.search, wish_list: list, wishes: wishesText(list), llm_inputs: Object.keys(LLM_INPUTS).filter((k) => inputs.has(k)),
      min_score: num(sendAt.value) ?? 70 };
    // Keep the push threshold (Notifikationer tab) at or below the send threshold.
    if ((prof.search.notify_min_score ?? 0) > prof.search.min_score) prof.search.notify_min_score = prof.search.min_score;
    await saveSetting("profile", prof, errBox);
  };

  $("scoring").replaceChildren(...[
    converted ? el("p", { class: "notice" }, "Din fritekst er delt op i punkter med en gættet vægt. Tjek dem, og gem.") : null,
    el("div", { class: "section first" }, el("h3", {}, "1. Bløde ønsker"),
      el("p", { class: "muted" }, "Det, du gerne vil have, men som ikke kan tjekkes som et tal. LLM'en (en sprogmodel, fx Gemini) giver hver bolig en score fra 0 til 100 ud fra dem. Vægt: ",
        ...Object.entries(WEIGHTS).map(([k, t], i) => el("span", {}, i ? " · " : "", el("strong", {}, t), ` ${WEIGHT_HELP[k]}`)), "."),
      rows,
      el("div", { class: "actions" }, el("button", { class: "btn", type: "button", onclick: () => { wishes.push({ text: "", weight: "nice" }); update(); rows.querySelector(".wish:last-child input")?.focus(); } }, "Tilføj ønske")),
      el("p", { class: "muted small" }, "Forslag (klik for at tilføje):"), chips),
    el("div", { class: "section" }, el("h3", {}, "2. Det må LLM'en se"),
      el("p", { class: "muted" }, "Kun fakta om boligen. Dit navn, din kontaktinfo og din ansøgningstekst sendes aldrig til LLM'en. Færre felter giver mindre at tage fejl af. Beskrivelsen er den vigtigste."),
      el("div", { class: "input-grid" }, ...inputBoxes),
      el("div", { class: "actions" },
        el("button", { class: "btn small", type: "button", onclick: () => { inputs.clear(); DEFAULT_LLM_INPUTS.forEach((k) => inputs.add(k)); renderScoringKeep(); } }, "Anbefalet"))),
    el("div", { class: "section" }, el("h3", {}, "3. Hvornår agenten søger"),
      el("div", { class: "thresholds" },
        el("label", {}, "Søg automatisk fra score", el("div", { class: "range-row" }, sendRange, sendAt))),
      scale, scaleText,
      el("p", { class: "muted small" }, "Push ved lav score slås til og fra under ", el("button", { class: "link", type: "button", "data-ro-ok": true, onclick: () => showTab("notify") }, "Notifikationer"), ".")),
    el("details", { class: "section" }, el("summary", {}, "Sådan ser LLM'en en bolig (forhåndsvisning)"),
      el("p", { class: "muted small" }, "Med den nyeste bolig i oversigten. Beskrivelsen hentes fra annoncesiden, når agenten kører."), preview),
    errBox,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn primary", onclick: save }, "Gem LLM-vurdering")),
  ].filter(Boolean));
  // "Anbefalet" redraws the checkboxes with the defaults, keeping unsaved wishes and thresholds.
  function renderScoringKeep() { inputBoxes.forEach((b, i) => { b.querySelector("input").checked = inputs.has(Object.keys(LLM_INPUTS)[i]); }); update(false); }
  update();
}

function promptPreview(wishes, inputs) {
  const l = { ...(state.overview?.listings?.[0] || { title: "3 vær. lejlighed", address: "Eksempelvej 12, 2. th.", zip: "2100", city: "København Ø", m2: 82, rooms: 3, rent: 12500, total_rent: 13400 }) };
  l.description = "(beskrivelsen fra annoncesiden, op til 8.000 tegn)";
  const total = l.total_rent ?? l.rent;
  if (total && l.m2) l.rent_per_m2 = Math.round(total / l.m2);
  const keys = Object.keys(LLM_INPUTS).filter((k) => inputs.has(k)).flatMap((k) => LLM_INPUTS[k][2]);
  const facts = Object.keys(FIELD_NAMES).filter((k) => keys.includes(k) && l[k] !== null && l[k] !== undefined && l[k] !== "")
    .map((k) => `- ${FIELD_NAMES[k]}: ${l[k]}`);
  if (keys.includes("description")) facts.push(`\nBeskrivelse:\n${l.description}`);
  const w = wishesText(wishes) || "(ingen ønsker)";
  return `<wishes>\n${w}\n</wishes>\n\n<listing>\n${facts.join("\n") || "(ingen oplysninger)"}\n</listing>`;
}

// ---------------------------------------------------------------- applicant
const KNOWN_CONFIRMATIONS = {
  rki_not_present: "Jeg er ikke registreret i RKI",
  tenancy_takeover_by_date: "Kan overtage på datoen udlejer angiver",
  no_pet: "Jeg har ingen kæledyr",
  max_occupants: "Højst det antal personer, udlejer angiver (tjekkes mod voksne + børn)",
};
const CONFIRMATION_VALUE = { tenancy_takeover_by_date: "move_in_from", max_occupants: "household_size" };

function renderApplicant() {
  const p = currentProfile(), a = p.applicant || {}, b = p.booking || {}, conf = b.confirmations || {};
  const errBox = el("p", { class: "errors full" });
  const useListing = a.move_in_from === "listing" || !a.move_in_from;
  const confRows = Object.entries({ ...KNOWN_CONFIRMATIONS, ...Object.fromEntries(Object.keys(conf).map((k) => [k, KNOWN_CONFIRMATIONS[k] || k])) })
    .map(([id, text]) => el("label", { class: "check" }, el("input", { type: "checkbox", name: `conf_${id}`, checked: conf[id] !== undefined && conf[id] !== false }), `${text} `, el("span", { class: "muted" }, `(${id})`)));
  const f = el("form", { class: "settings" },
    field("Navn", el("input", { name: "name", value: a.name || "", autocomplete: "name" })),
    field("E-mail", el("input", { name: "email", type: "email", value: a.email || "", autocomplete: "email" })),
    field("Telefon", el("input", { name: "phone", value: a.phone || "", autocomplete: "tel" })),
    field("Fødselsdato", el("input", { name: "birth_date", type: "date", value: a.birth_date || "" })),
    field("Voksne i husstanden", el("input", { name: "adults", type: "number", min: 1, value: a.adults ?? 1 })),
    field("Børn i husstanden", el("input", { name: "kids", type: "number", min: 0, value: a.kids ?? 0 })),
    field("Husstand (CEJ)", el("select", { name: "household" }, ...[["single", "Enkeltperson"], ["couple", "Par"], ["family", "Familie"], ["group", "Gruppe"]].map(([v, t]) => el("option", { value: v, selected: a.household === v ? "" : null }, t)))),
    field("Beskæftigelse (CEJ)", el("select", { name: "occupation" }, ...[["employed", "I arbejde"], ["student", "Studerende"], ["unemployed", "Ledig"], ["retired", "Pensioneret"]].map(([v, t]) => el("option", { value: v, selected: a.occupation === v ? "" : null }, t)))),
    ...["children", "pets", "shareable", "parking"].map((k) => el("label", { class: "check" }, el("input", { type: "checkbox", name: k, checked: a[k] }), { children: "Hjemmeboende børn", pets: "Kæledyr", shareable: "Søger delebolig", parking: "Søger parkering" }[k])),
    el("label", { class: "check full" }, el("input", { type: "checkbox", name: "use_listing", checked: useListing }), "Overtagelsesdato: brug altid datoen i annoncen"),
    field("…ellers tidligst denne dato", el("input", { name: "move_in_from", type: "date", value: useListing ? "" : a.move_in_from })),
    field("Fremvisningstidspunkt (Kereby)", el("input", { name: "time", type: "time", step: 3600, value: b.time || "17:00" })),
    el("div", { class: "full" }, el("p", { class: "muted" }, "Bekræftelser agenten må give på dine vegne (Kereby). Et spørgsmål, der ikke er slået til her, stopper agenten med en push."), ...confRows),
    errBox,
    el("div", { class: "actions full" }, el("button", { class: "btn primary", type: "submit" }, "Gem ansøger")),
  );
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const prof = currentProfile();
    prof.applicant = { ...prof.applicant, name: d.name, email: d.email, phone: d.phone, birth_date: d.birth_date || undefined,
      adults: num(d.adults), kids: num(d.kids), household: d.household, occupation: d.occupation,
      children: f.elements.children.checked, pets: f.elements.pets.checked, shareable: f.elements.shareable.checked,
      parking: f.elements.parking.checked, move_in_from: f.elements.use_listing.checked ? "listing" : d.move_in_from || "listing" };
    const confirmations = {};
    for (const id of Object.keys({ ...KNOWN_CONFIRMATIONS, ...(prof.booking?.confirmations || {}) })) {
      if (f.elements[`conf_${id}`]?.checked) confirmations[id] = CONFIRMATION_VALUE[id] ?? true;
    }
    prof.booking = { ...prof.booking, time: d.time || "17:00", day: "earliest", confirmations };
    await saveSetting("profile", prof, errBox);
  });
  $("applicant").replaceChildren(...[notSavedNotice("profile", "Profilen"), f].filter(Boolean));
}

// ---------------------------------------------------------------- message
function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${Number(m[3])}. ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso || "efter aftale";
}
function renderPreview(text, listing) {
  const values = { adresse: listing.address || listing.title || "", udlejer: listing.landlord || listing.source || "", "område": listing.city || listing.zip || "", indflytning: formatDate(listing.available_from) };
  return text.replace(/\{([^{}\s]+)\}/g, (m, k) => (k in values ? values[k] : m)).trim();
}

// Several templates: the first is the default; each other one has a rule (its conditions)
// in profile.message_rules. Must match agent/message.py (choose, rule_matches).
function templatesFrom(value) {
  if (typeof value === "string") return value.trim() ? [{ name: "standard", text: value }] : [];
  return Array.isArray(value?.templates) ? value.templates.map((t) => ({ name: t.name, text: t.text })) : [];
}
function zipMatches(zip, patterns) {
  const z = Number(String(zip || "").replace(/\s/g, ""));
  if (!/^\d{4,5}$/.test(String(zip || "").replace(/\s/g, ""))) return false;
  return patterns.some((p) => { const [a, b] = String(p).split("-").map(Number); return b ? z >= a && z <= b : z === a; });
}
function ruleMatches(r, l) {
  const checks = [];
  if (r.sources?.length) checks.push(r.sources.includes(l.source));
  if (r.zip_codes?.length) checks.push(zipMatches(l.zip, r.zip_codes));
  if (r.min_rooms != null) checks.push(typeof l.rooms === "number" && l.rooms >= r.min_rooms);
  if (r.max_rooms != null) checks.push(typeof l.rooms === "number" && l.rooms <= r.max_rooms);
  return checks.length > 0 && checks.every(Boolean);
}
function chooseTemplate(templates, rules, l) {
  const names = new Set(templates.map((t) => t.name));
  const hit = (rules || []).find((r) => names.has(r.template) && ruleMatches(r, l));
  return hit ? hit.template : templates[0]?.name;
}

function renderMessage() {
  const templates = templatesFrom(state.settings.message?.value);
  if (!templates.length) templates.push({ name: "standard", text: "" });
  const prof = currentProfile();
  const rules = {};
  for (const r of prof.message_rules || []) if (!rules[r.template]) rules[r.template] = { ...r };
  const sources = currentSources();
  const listings = state.overview?.listings || [];
  const fallback = { address: "Eksempelvej 1, 2. th", landlord: "Kereby", source: "kereby", city: "København Ø", rooms: 3, available_from: "2027-01-01" };
  let current = 0;
  const errBox = el("p", { class: "errors" });
  const strip = el("div", { class: "template-strip", role: "tablist" });
  const editor = el("div");
  const usage = el("div");

  const ruleList = () => templates.slice(1).map((t) => ({ template: t.name, ...(rules[t.name] || {}) }))
    .map(({ template, sources: src, zip_codes, min_rooms, max_rooms }) => Object.fromEntries(Object.entries({ template, sources: src, zip_codes, min_rooms, max_rooms })
      .filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length))));

  function drawStrip() {
    strip.replaceChildren(...templates.map((t, i) => el("button", { type: "button", role: "tab", class: "tpl", "aria-selected": String(i === current), "data-ro-ok": true,
      onclick: () => { current = i; draw(); } }, t.name || "(uden navn)", i === 0 && t.name !== "standard" ? el("span", { class: "muted small" }, " · standard") : null)),
      templates.length < 10 ? el("button", { type: "button", class: "tpl add", onclick: () => {
        let n = 2; while (templates.some((t) => t.name === `skabelon ${n}`)) n++;
        templates.push({ name: `skabelon ${n}`, text: templates[0].text });
        current = templates.length - 1; draw();
      } }, "+ Ny skabelon") : null);
  }

  function drawUsage() {
    const rows = listings.slice(0, 8);
    if (templates.length < 2 || !rows.length) { usage.replaceChildren(); return; }
    const rl = ruleList();
    usage.replaceChildren(el("h3", {}, "Hvilken tekst får de seneste boliger?"),
      el("div", { class: "table-wrap" }, el("table", {}, ...rows.map((l) => el("tr", {},
        el("td", {}, l.title || l.address || l.id), el("td", { class: "muted" }, l.source),
        el("td", {}, el("span", { class: "badge" }, chooseTemplate(templates, rl, l))))))));
  }

  function draw() {
    drawStrip();
    const t = templates[current];
    const isDefault = current === 0;
    const r = rules[t.name] || (rules[t.name] = {});
    const limitsFor = () => sources.filter((s) => s.submit?.max_message_length && (isDefault || !r.sources?.length || r.sources.includes(s.name)))
      .map((s) => [s.landlord, s.submit.max_message_length]);
    const withLandlord = (l) => ({ ...l, landlord: l.landlord || sources.find((x) => x.name === l.source)?.landlord || l.source });
    const sample = () => withLandlord(listings.find((l) => (isDefault ? true : ruleMatches(r, l))) || listings[0] || fallback);
    const counter = el("p", { class: "muted" });
    const preview = el("div", { class: "preview", translate: "no" });
    const sampleNote = el("p", { class: "muted small" });
    const ta = el("textarea", { rows: 14, "aria-label": "Ansøgningstekst" }, t.text);
    const update = () => {
      t.text = ta.value;
      const l = sample();
      const rendered = renderPreview(ta.value, l);
      const over = limitsFor().filter(([, n]) => rendered.length > n).map(([ll, n]) => `${ll} maks. ${n}`);
      counter.textContent = `${rendered.length} ${tr("tegn")}` + (over.length ? ` · ${tr("for lang til")}: ${over.join(", ")}` : "");
      counter.className = over.length ? "errors" : "muted";
      preview.textContent = rendered;
      sampleNote.textContent = `${tr("Med boligen")}: ${l.title || l.address}`;
      drawUsage();
    };
    ta.addEventListener("input", update);
    const name = el("input", { value: t.name, maxlength: 40, "aria-label": "Navn på skabelonen", oninput: (e) => {
      const old = t.name; t.name = e.target.value.trim(); if (rules[old]) { rules[t.name] = rules[old]; delete rules[old]; } drawStrip(); drawUsage(); } });
    const srcBoxes = sources.map((s) => el("label", { class: "check" }, el("input", { type: "checkbox", checked: (r.sources || []).includes(s.name), onchange: (e) => {
      const set = new Set(r.sources || []); if (e.target.checked) set.add(s.name); else set.delete(s.name); r.sources = [...set]; update(); } }), s.landlord || s.name));
    const zips = el("input", { value: (r.zip_codes || []).join(", "), placeholder: "fx 2100, 1000-1499", oninput: (e) => { r.zip_codes = list(e.target.value); update(); } });
    const minR = el("input", { type: "number", min: 0, value: r.min_rooms ?? "", oninput: (e) => { r.min_rooms = num(e.target.value); update(); } });
    const maxR = el("input", { type: "number", min: 0, value: r.max_rooms ?? "", oninput: (e) => { r.max_rooms = num(e.target.value); update(); } });
    editor.replaceChildren(...[
      el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Navn", name),
        isDefault ? el("p", { class: "muted full" }, "Standardteksten bruges, når ingen anden skabelons regel passer.") : null),
      isDefault ? null : el("div", { class: "section" }, el("h3", {}, "Bruges når"),
        el("p", { class: "muted small" }, "Alle udfyldte betingelser skal passe. Skabelonerne prøves i rækkefølge fra venstre; ellers bruges standard."),
        el("div", { class: "input-grid" }, ...srcBoxes),
        el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Postnumre (komma)", zips), field("Min. værelser", minR), field("Maks. værelser", maxR))),
      el("div", { class: "section" }, el("h3", {}, "Tekst"),
        el("p", { class: "muted" }, "Pladsholdere: ", ...PLACEHOLDERS.map((p) => el("code", { translate: "no" }, `{${p}} `)), " LLM'en ændrer aldrig teksten."),
        ta, counter),
      el("div", { class: "section" }, el("h3", {}, "Forhåndsvisning"), sampleNote, preview),
      isDefault ? null : el("div", { class: "actions section" }, el("button", { class: "btn danger", type: "button", onclick: () => {
        if (!confirm(tr("Fjern skabelonen?"))) return; delete rules[t.name]; templates.splice(current, 1); current = 0; draw(); } }, "Fjern skabelon")),
    ].filter(Boolean));
    update();
  }

  const save = async () => {
    const clean = templates.map((t) => ({ name: t.name.trim(), text: t.text }));
    const value = clean.length === 1 && clean[0].name === "standard" ? clean[0].text : { templates: clean };
    if (!(await saveSetting("message", value, errBox))) return;
    const p = currentProfile();
    const next = ruleList();
    if (JSON.stringify(next) !== JSON.stringify(p.message_rules || [])) {
      p.message_rules = next;
      await saveSetting("profile", p, errBox);
    }
  };

  draw();
  $("message").replaceChildren(...[
    notSavedNotice("message", "Teksten"),
    el("p", { class: "muted" }, "Du kan have flere tekster, fx en kort til udlejere med tegngrænse eller en til større lejligheder. Agenten vælger skabelon ud fra reglerne, og LLM'en skriver aldrig teksten."),
    strip, editor, usage, errBox,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn primary", onclick: save }, "Gem tekster")),
  ].filter(Boolean));
}

// ---------------------------------------------------------------- notifications
// Rules for "Ny bolig" pushes (profile.notify.rules). The Worker sends them when it finds a
// new listing. Must match worker/src/notifyRules.ts (ruleMatches, areaMatches).
const NOTIFY_BOUNDS = [["rent", "Husleje (kr./md.)"], ["rooms", "Værelser"], ["m2", "m²"]];
function areaMatches(l, areas) {
  const hay = `${l.city || ""} ${l.address || ""}`.toLocaleLowerCase("da");
  return areas.some((a) => {
    const w = String(a).trim().toLocaleLowerCase("da");
    return w && new RegExp(`(?<![\\p{L}\\p{N}_])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "u").test(hay);
  });
}
function notifyRuleMatches(r, l) {
  if (r.enabled === false) return false;
  if (r.sources?.length && !r.sources.includes(l.source)) return false;
  const zips = r.zip_codes || [], areas = (r.areas || []).filter((a) => String(a).trim());
  if ((zips.length || areas.length) && !zipMatches(l.zip, zips) && !areaMatches(l, areas)) return false;
  for (const [k] of NOTIFY_BOUNDS) {
    const v = l[k];
    if (typeof v !== "number") continue;
    if (typeof r[`min_${k}`] === "number" && v < r[`min_${k}`]) return false;
    if (typeof r[`max_${k}`] === "number" && v > r[`max_${k}`]) return false;
  }
  return true;
}
const NOTIFY_PRESETS = [
  ["Alle nye boliger", { name: "Alle nye boliger" }],
  ["Kun Frederiksberg", { name: "Frederiksberg", zip_codes: ["1800-2000"], areas: ["Frederiksberg"] }],
  ["Tom regel", { name: "" }],
];

function renderNotify() {
  const prof = currentProfile(), nt = prof.notify || {}, s = prof.search || {};
  const rules = structuredClone(Array.isArray(nt.rules) ? nt.rules : []);
  const sources = currentSources();
  const listings = state.overview?.listings || [];
  const errBox = el("p", { class: "errors" });
  const box = el("div", { class: "nrules" });
  const usage = el("div");

  const cleanRules = () => rules.map((r) => Object.fromEntries(Object.entries({
    name: (r.name || "").trim(), enabled: r.enabled !== false, sources: r.sources, zip_codes: r.zip_codes, areas: r.areas,
    ...Object.fromEntries(NOTIFY_BOUNDS.flatMap(([k]) => [[`min_${k}`, r[`min_${k}`]], [`max_${k}`, r[`max_${k}`]]])),
  }).filter(([, v]) => v !== undefined && v !== null && !(typeof v === "number" && Number.isNaN(v)) && !(Array.isArray(v) && !v.length))));

  function drawUsage() {
    const rl = cleanRules();
    if (!listings.length) { usage.replaceChildren(); return; }
    const hits = listings.filter((l) => rl.some((r) => notifyRuleMatches(r, l)));
    const rows = listings.slice(0, 10);
    usage.replaceChildren(el("div", { class: "section" }, el("h3", {}, "Hvilke af de seneste boliger ville have givet push?"),
      el("p", { class: "muted small" }, `${hits.length} af de seneste ${listings.length} boliger passer til mindst én aktiv regel.`),
      el("div", { class: "table-wrap" }, el("table", {}, ...rows.map((l) => {
        const names = rl.filter((r) => notifyRuleMatches(r, l)).map((r) => r.name || tr("uden navn"));
        return el("tr", {},
          el("td", { translate: "no" }, l.title || l.address || l.id),
          el("td", { class: "muted", translate: "no" }, [l.zip, l.city].filter(Boolean).join(" ")),
          el("td", { class: "muted" }, l.rent == null ? "–" : kr(l.rent)),
          el("td", {}, names.length ? el("span", { class: "badge ok", translate: "no" }, names.join(", ")) : el("span", { class: "badge muted" }, "ingen push")));
      })))));
  }

  function drawRule(r, i) {
    const all = !r.sources?.length;
    const siteBoxes = el("div", { class: "input-grid", hidden: all }, ...sources.map((src) => el("label", { class: "check" },
      el("input", { type: "checkbox", checked: (r.sources || []).includes(src.name), onchange: (e) => {
        const set = new Set(r.sources || []); if (e.target.checked) set.add(src.name); else set.delete(src.name); r.sources = [...set]; drawUsage(); } }),
      el("span", { translate: "no" }, src.landlord || src.name), src.enabled ? null : el("span", { class: "muted small" }, " · slået fra"))));
    const allBox = el("input", { type: "checkbox", checked: all, onchange: (e) => {
      if (e.target.checked) { r.sources = []; siteBoxes.querySelectorAll("input").forEach((x) => { x.checked = false; }); }
      siteBoxes.hidden = e.target.checked; drawUsage(); } });
    const bound = (k, side) => el("input", { type: "number", min: 0, value: r[`${side}_${k}`] ?? "", "aria-label": `${side === "min" ? "Fra" : "Til"}`,
      placeholder: side === "min" ? "fra" : "til", oninput: (e) => { r[`${side}_${k}`] = num(e.target.value); drawUsage(); } });
    return el("div", { class: `nrule${r.enabled === false ? " off" : ""}` },
      el("div", { class: "nrule-head" },
        el("label", { class: "check", title: "Aktiv" }, el("input", { type: "checkbox", checked: r.enabled !== false, "aria-label": "Aktiv",
          onchange: (e) => { r.enabled = e.target.checked; drawRule.redraw(); } })),
        el("input", { value: r.name || "", maxlength: 60, placeholder: "Navn, fx Frederiksberg under 15.000", "aria-label": "Navn på reglen",
          oninput: (e) => { r.name = e.target.value; drawUsage(); } }),
        el("button", { class: "btn small danger", type: "button", title: "Fjern regel", "aria-label": "Fjern regel",
          onclick: () => { if (confirm(tr("Fjern reglen?"))) { rules.splice(i, 1); drawRule.redraw(); } } }, "×")),
      el("div", { class: "section" }, el("h3", {}, "Hjemmesider"),
        el("label", { class: "check" }, allBox, "Alle hjemmesider, du følger"), siteBoxes),
      el("form", { class: "settings section", onsubmit: (e) => e.preventDefault() },
        field("Postnumre (komma, fx 1800-2000, 2100)", el("input", { value: (r.zip_codes || []).join(", "), oninput: (e) => { r.zip_codes = list(e.target.value); drawUsage(); } })),
        field("Områdenavne (komma, fx Frederiksberg)", el("input", { value: (r.areas || []).join(", "), oninput: (e) => { r.areas = list(e.target.value); drawUsage(); } })),
        ...NOTIFY_BOUNDS.map(([k, label]) => el("label", {}, label, el("div", { class: "pair" }, bound(k, "min"), bound(k, "max"))))));
  }
  drawRule.redraw = () => {
    box.replaceChildren(...(rules.length ? rules.map(drawRule)
      : [el("p", { class: "muted" }, "Ingen regler endnu, så du får ingen push for nye boliger. Tilføj en regel nedenfor.")]));
    drawUsage();
  };

  const testBtn = el("button", { class: "btn", type: "button", onclick: async () => {
    const res = await api("/notify/test", { method: "POST", body: {} });
    if (res.ok) toast("Testbesked sendt. Tjek ntfy-appen."); else { showErrors(errBox, res.errors); toast("Testbeskeden blev ikke sendt"); }
  } }, "Send testbesked");
  if (MODE !== "live") testBtn.disabled = true;

  const saveRules = async () => {
    const p = currentProfile();
    p.notify = { ...p.notify, rules: cleanRules() };
    await saveSetting("profile", p, errBox);
  };

  drawRule.redraw();
  $("notify-rules").replaceChildren(...[
    notSavedNotice("profile", "Profilen"),
    el("p", { class: "muted" }, "Få en push i ntfy-appen, når en ny bolig dukker op, der passer til mindst én regel. Det kommer typisk inden for et minut, uanset om agenten søger boligen. Udfylder du intet i en regel, får du push for alle nye boliger."),
    box,
    el("div", { class: "actions" }, el("span", { class: "muted small" }, "Tilføj:"),
      ...NOTIFY_PRESETS.map(([label, preset]) => el("button", { class: "btn small", type: "button", onclick: () => {
        if (rules.length >= 20) return toast("Højst 20 regler");
        rules.push({ enabled: true, ...structuredClone(preset), name: preset.name ? tr(preset.name) : "" }); drawRule.redraw();
        box.querySelector(".nrule:last-child input:not([type])")?.focus();
      } }, `+ ${tr(label)}`))),
    usage,
    el("p", { class: "muted small" }, "Husleje er prisen på hjemmesidens liste uden aconto. Mangler en værdi (fx husleje), tæller den som opfyldt. Slår du Aktiv fra øverst, stopper disse push også. Dukker mange nye boliger op på én gang, sendes kun en advarsel."),
    errBox,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn primary", onclick: saveRules }, "Gem regler"), testBtn,
      MODE !== "live" ? el("span", { class: "muted small" }, "Testbeskeden kan kun sendes i Live-tilstand.") : null),
  ].filter(Boolean));

  // Pushes from the agent after it has looked at a listing (agent/run.py).
  const agentErr = el("p", { class: "errors" });
  const onFiltered = el("input", { type: "checkbox", checked: nt.on_filtered });
  const onLow = el("input", { type: "checkbox", checked: nt.on_low_score ?? true });
  const lowAt = el("input", { type: "number", min: 0, max: 100, value: s.notify_min_score ?? 0, "aria-label": "Push fra score" });
  const sendAt = s.min_score ?? 70;
  const syncLow = () => { lowAt.disabled = READONLY || !onLow.checked; };
  onLow.addEventListener("change", syncLow); syncLow();
  const saveAgent = async () => {
    const p = currentProfile();
    p.notify = { ...p.notify, on_filtered: onFiltered.checked, on_low_score: onLow.checked };
    p.search = { ...p.search, notify_min_score: onLow.checked ? Math.min(num(lowAt.value) ?? 0, p.search?.min_score ?? 70) : 0 };
    await saveSetting("profile", p, agentErr);
  };
  $("notify-agent").replaceChildren(
    el("p", { class: "muted" }, "Når agenten har vurderet en bolig, kan den også sende en push."),
    el("label", { class: "check" }, onFiltered, "Push for boliger, der ikke opfylder de faste krav"),
    el("div", { class: "low-push section" },
      el("label", { class: "check" }, onLow, el("span", {}, "Push ved lav score, fra score")), lowAt),
    el("p", { class: "muted small" }, `Boliger med score fra ${sendAt} søges automatisk, så lav score betyder under ${sendAt}. Grænsen ændres under Kriterier → LLM-vurdering.`),
    el("div", { class: "section" }, el("h3", {}, "Sendes altid"),
      el("p", { class: "muted small" }, "En push, når du skal søge selv, når agenten har søgt eller ville have søgt (prøvekørsel), når en ansøgning ikke blev sendt, og når agenten stoppede (fx ved en captcha) eller fejlede. De kan ikke slås fra, så du altid ved, hvad agenten har gjort.")),
    agentErr,
    el("div", { class: "actions" }, el("button", { class: "btn primary", onclick: saveAgent }, "Gem")));
}

// ---------------------------------------------------------------- sources
const FIELD_LABELS = { id: "Id (stabil)", url: "Link til boligen", title: "Titel", address: "Adresse", zip: "Postnr.", city: "By",
  rent: "Husleje", m2: "m²", rooms: "Værelser", available_from: "Ledig fra", status: "Status", status_detail: "Status-detalje", images: "Billeder" };
const READ_FROM = { "": "– bruges ikke", attr_item: "attribut på kortet", text_item: "kortets tekst", attr_el: "attribut på element i kortet",
  text_el: "tekst i element i kortet", json: "JSON-sti" };
const DETAIL_FIELDS = { description: "Beskrivelse", rent: "Husleje", utilities: "Aconto (én regex pr. linje, lægges sammen)",
  available_from: "Ledig fra (dato)", deposit: "Depositum" };
const VALUE_SOURCES = { "applicant.name": "Navn", "applicant.email": "E-mail", "applicant.phone": "Telefon", "applicant.birth_date": "Fødselsdato",
  "applicant.adults": "Antal voksne", "applicant.kids": "Antal børn", message: "Din ansøgningstekst", takeover_date: "Overtagelsesdato",
  "listing.id": "Annoncens id", "listing.address": "Annoncens adresse" };
const FLOWS = { form_post: "Almindelig HTML-formular", cf7_form: "Contact Form 7 (WordPress)", boligio_contact: "boligio (som CEJ)", jorato_booking: "Jorato-fremvisning (som Kereby)" };

function renderSources() {
  const sources = currentSources();
  const prof = currentProfile();
  const live = new Set(prof.limits?.live_sources || []);
  const active = Object.fromEntries((state.overview?.active || []).map((a) => [a.source, a]));
  const errBox = el("p", { class: "errors" });
  const rows = sources.map((s, i) => {
    const a = active[s.name] || {};
    const problem = submitProblem(s);
    const auto = s.submit?.mode === "http" && !problem;
    const mode = auto ? el("span", { class: "badge" }, FLOWS[s.submit.flow] || s.submit.flow)
      : s.submit?.mode === "http" ? el("span", { class: "badge bad", title: problem }, `ufuldstændig: ${problem}`)
      : s.submit?.mode === "llm" ? el("span", { class: "badge warn" }, "LLM-forslag") : el("span", { class: "badge muted" }, "kun push");
    return el("tr", {},
      el("td", {}, el("strong", {}, s.landlord || s.name), el("div", { class: "muted" }, s.name), el("a", { href: s.discover.url, target: "_blank", rel: "noopener", class: "muted" }, new URL(s.discover.url).host)),
      el("td", {}, mode),
      el("td", { class: "num" }, a.open ?? "–"),
      el("td", {}, s.discover.cron === "*/5 * * * *" ? "hvert 5. min" : "hvert minut"),
      el("td", {}, el("label", { class: "check" }, el("input", { type: "checkbox", checked: s.enabled, onchange: async (ev) => { sources[i].enabled = ev.target.checked; await saveSetting("sources", sources, errBox); } }), "Aktiv")),
      el("td", {}, auto ? el("label", { class: "check" }, el("input", { type: "checkbox", checked: live.has(s.name), onchange: async (ev) => {
        const p = currentProfile(); const set = new Set(p.limits?.live_sources || []);
        if (ev.target.checked) { if (!confirm(`Tillad rigtige ansøgninger til ${s.landlord}? (Prøvekørsel skal også være slået fra nedenfor.)`)) { ev.target.checked = false; return; } set.add(s.name); } else set.delete(s.name);
        p.limits = { ...p.limits, live_sources: [...set] }; await saveSetting("profile", p, errBox);
      } }), el("span", { title: "Agenten læser annoncesiden før hver afsendelse og stopper med en push, hvis der er captcha, eller formularen har ændret sig." }, "Send for alvor"))
        : el("span", { class: "muted", title: problem || "" }, "–")),
      el("td", {}, el("button", { class: "btn", "data-ro-ok": true, onclick: () => openSourceEditor(i, sources[i]) }, READONLY ? "Vis" : "Rediger")));
  });
  const dryRun = prof.limits?.dry_run !== false;
  const catalogList = el("div");
  $("sources").replaceChildren(...[
    sources.length ? null : el("div", { class: "onboarding" },
      el("h3", {}, "Vælg de hjemmesider, du vil følge"),
      el("p", { class: "muted" }, "Der er ingen hjemmesider endnu. Vælg dit land og tilføj forslag med ét klik, eller tilføj en hvilken som helst side fra dens adresse."),
      catalogList),
    sources.length ? el("div", { class: "table-wrap" }, el("table", {}, el("tr", {}, ...["Hjemmeside", "Afsendelse", "Ledige", "Hentes", "", "", ""].map((h) => el("th", {}, h))), ...rows)) : null,
    el("div", { class: "actions", style: "margin-top:12px" },
      el("label", { class: "check" }, el("input", { type: "checkbox", checked: dryRun, onchange: async (ev) => {
        const p = currentProfile();
        if (!ev.target.checked && !confirm("Slå prøvekørsel fra? Hjemmesider med “Send for alvor” kan så sende rigtige ansøgninger.")) { ev.target.checked = true; return; }
        p.limits = { ...p.limits, dry_run: ev.target.checked }; await saveSetting("profile", p, errBox);
      } }), "Prøvekørsel for alle (intet sendes)"),
      el("button", { class: "btn", onclick: openCatalog }, "Vælg fra forslag"),
      el("button", { class: "btn primary", onclick: openAddSite }, "Tilføj hjemmeside")),
    errBox,
  ].filter(Boolean));
  if (!sources.length) renderCatalog(catalogList);
}

// ---- suggestions: ready adapters per country (config/catalog/<code>/)
function openCatalog() {
  const box = $("source-editor");
  const body = el("div");
  box.replaceChildren(el("h2", {}, "Forslag til hjemmesider"), body,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn", "data-ro-ok": true, onclick: () => (box.hidden = true) }, "Luk")));
  renderCatalog(body);
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth" });
}

function renderCatalog(target) {
  const catalog = state.settings.catalog || {};
  const codes = Object.keys(catalog);
  const prof = currentProfile();
  const localName = (c) => catalog[c]?.name?.[LANG] || catalog[c]?.name?.en || c;
  let country = codes.includes(prof.country) ? prof.country : codes.includes("dk") && LANG === "da" ? "dk" : prof.country || codes[0] || "";
  const select = el("select", { "aria-label": "Land", onchange: (e) => { country = e.target.value; draw(); } },
    ...codes.map((c) => el("option", { value: c, translate: "no" }, localName(c))), el("option", { value: "other" }, "Andet land"));
  select.value = codes.includes(country) ? country : "other";
  const list = el("div", { class: "catalog" });
  const errBox = el("p", { class: "errors" });
  function draw() {
    const entry = catalog[country];
    if (!entry) {
      list.replaceChildren(el("p", { class: "muted" }, "Der er ingen forslag for dette land endnu. Tilføj en side fra dens adresse med “Tilføj hjemmeside”: agenten bygger adapteren og tester den. Forslag til et nyt land kan bidrages i repoet (config/catalog/)."));
      return;
    }
    const have = new Set(currentSources().map((x) => x.name));
    list.replaceChildren(
      entry.note ? el("p", { class: "muted small", translate: "no" }, entry.note[LANG] || entry.note.en) : null,
      ...entry.sources.map((src) => {
        const meta = src.catalog || {};
        const auto = src.submit?.mode === "http";
        const added = have.has(src.name);
        return el("div", { class: "catalog-item" },
          el("div", {},
            el("strong", { translate: "no" }, src.landlord || src.name), " ",
            el("span", { class: `badge ${auto ? "ok" : "muted"}` }, auto ? "kan søge automatisk" : "kun push"),
            meta.area ? el("span", { class: "muted small", translate: "no" }, ` · ${meta.area[LANG] || meta.area.en}`) : null,
            el("div", { class: "muted small desc", translate: "no" }, meta.description?.[LANG] || meta.description?.en || ""),
            meta.website ? el("a", { href: meta.website, target: "_blank", rel: "noopener", class: "small", translate: "no" }, new URL(meta.website).host) : null),
          added ? el("span", { class: "badge ok" }, "tilføjet")
            : el("button", { class: "btn", onclick: async () => {
              const { catalog: _meta, ...adapter } = structuredClone(src);
              const next = [...currentSources(), { ...adapter, enabled: true }];
              if (!(await saveSetting("sources", next, errBox))) return;
              const p = currentProfile();
              if (p.country !== country) { p.country = country; await saveSetting("profile", p, errBox); }
              toast(tr("Tilføjet. Den tjekkes fra næste minut, men der sendes ingen ansøgninger, før du slår “Send for alvor” til."));
              if (target.isConnected) renderCatalog(target);
            } }, "Tilføj"));
      }));
  }
  target.replaceChildren(field("Land", select), list, errBox);
  draw();
}

/** Why a source cannot send by itself, or null. Must match submitProblem() in src/settings.ts. */
function submitProblem(s) {
  const sub = s.submit || {};
  if (sub.mode !== "http") return "sender ikke selv (kun push)";
  const filled = (v) => typeof v === "string" && v.trim() !== "";
  const hasFields = sub.fields && typeof sub.fields === "object" && Object.keys(sub.fields).length > 0;
  if (sub.flow === "form_post") {
    if (!filled(sub.form_selector)) return "mangler formularens CSS-selector";
    if (!hasFields) return "mangler felter at udfylde";
  }
  if (sub.flow === "cf7_form" && !filled(sub.form_id)) return "mangler formularens id (form_id)";
  return null;
}

// ---- add a site: paste a URL (or an adapter) and let the agent build it
function blankSource(url = "https://") {
  let host = "ny-kilde";
  try { host = new URL(url).host.replace(/^www\./, "").split(".")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "") || host; } catch { /* keep default */ }
  return { name: host, landlord: "", enabled: true,
    discover: { type: "html", url, item_selector: "", fields: { id: { selector: "a", attr: "href" }, url: { selector: "a", attr: "href" } } },
    detail: { type: "text_regex", url: "{url}", fields: { description: { regex: "^(.{100,4000})" } } },
    submit: { mode: "manual", reason: "Søg selv via linket." } };
}

function openAddSite() {
  const box = $("source-editor");
  const input = el("input", { type: "text", placeholder: "https://udlejer.dk/ledige-boliger", "aria-label": "Adresse på udlejerens side" });
  const status = el("div", { class: "muted" });
  const errBox = el("p", { class: "errors" });
  const go = async () => {
    const value = input.value.trim();
    showErrors(errBox, []);
    if (value.startsWith("{")) { // a pasted adapter
      try { openSourceEditor(null, JSON.parse(value)); } catch (e) { showErrors(errBox, [`Kunne ikke læse den indsatte adapter: ${e.message}`]); }
      return;
    }
    let url;
    try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).toString(); } catch { showErrors(errBox, ["Indsæt en adresse, fx https://udlejer.dk/ledige-boliger"]); return; }
    const res = await api("/suggest", { method: "POST", body: { url } });
    if (!res.ok) { showErrors(errBox, res.errors); return; }
    pollSuggestion(res.id, url, status, errBox);
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  box.replaceChildren(
    el("h2", {}, "Tilføj hjemmeside"),
    el("p", { class: "muted" }, "Indsæt adressen på udlejerens side med ledige boliger. Agenten henter siden én gang, finder annoncerne, bygger adapteren og tester den. Du godkender den bagefter. Du kan også indsætte en adapter (JSON) eller udfylde felterne selv."),
    el("div", { class: "actions" }, input),
    el("div", { class: "actions", style: "margin:10px 0" },
      el("button", { class: "btn primary", onclick: go }, "Byg automatisk"),
      el("button", { class: "btn", onclick: () => openSourceEditor(null, blankSource(input.value.trim() || "https://")) }, "Udfyld selv"),
      el("button", { class: "btn", onclick: () => (box.hidden = true) }, "Luk")),
    status, errBox);
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth" });
  input.focus();
}

async function pollSuggestion(id, url, status, errBox) {
  const started = Date.now();
  const steps = ["Starter en kørsel i GitHub Actions…", "Henter siden og finder annoncekortene…", "LLM'en foreslår felterne, og forslaget testes mod siden…", "Læser en annonceside og formularen…"];
  for (;;) {
    const secs = Math.round((Date.now() - started) / 1000);
    const job = await api(`/suggest/${id}`);
    if (job.status === "done") { status.textContent = ""; openSourceEditor(null, job.result.source, job.result); return; }
    if (job.status === "error") {
      status.textContent = "";
      showErrors(errBox, [`Kunne ikke bygge adapteren: ${job.error}`]);
      errBox.append(el("div", {}, el("button", { class: "btn", onclick: () => openSourceEditor(null, blankSource(url)) }, "Udfyld selv i stedet")));
      return;
    }
    if (secs > 600) { showErrors(errBox, ["Det tog for lang tid. Se kørslen 'suggest' på GitHub."]); return; }
    status.textContent = tr(`${steps[Math.min(steps.length - 1, Math.floor(secs / 25))]} (${secs} sek.)`);
    await new Promise((r) => setTimeout(r, 4000));
  }
}

// ---- field-based adapter editor
function specKind(spec) {
  if (spec === undefined || spec === null) return "";
  if (typeof spec === "string") return "json";
  if (spec.selector !== undefined) return spec.attr ? "attr_el" : "text_el";
  return spec.attr ? "attr_item" : "text_item";
}

function openSourceEditor(index, original, suggestion) {
  const src = structuredClone(original);
  const box = $("source-editor");
  const errBox = el("p", { class: "errors" });
  const result = el("div");
  const inp = (value, attrs = {}) => el("input", { value: value ?? "", ...attrs });
  const sel = (options, value, attrs = {}) => { const s = el("select", attrs, ...Object.entries(options).map(([v, t]) => el("option", { value: v }, t))); s.value = value ?? ""; return s; };
  const d = src.discover || (src.discover = { type: "html", url: "https://", fields: {} });

  // 1. basics
  const f = {
    landlord: inp(src.landlord), name: inp(src.name, { pattern: "[a-z0-9_-]+" }), url: inp(d.url),
    cron: sel({ "* * * * *": "hvert minut", "*/5 * * * *": "hvert 5. minut (tunge sider)" }, d.cron || "* * * * *"),
    zips: inp((d.include_zip || []).join(", "), { placeholder: "fx 1000-2999 (tom = alle)" }),
    enabled: el("input", { type: "checkbox", checked: src.enabled !== false }),
    type: sel({ html: "HTML-kort", json: "JSON" }, d.type || "html"),
    item: inp(d.item_selector, { placeholder: "fx article.listing" }),
    itemsPath: inp(d.items_path, { placeholder: "fx data.items" }), urlTemplate: inp(d.url_template, { placeholder: "https://…/{id}" }),
    format: sel({ json: "JSON", "remix-deferred": "Remix (deferred)" }, d.format || "json"),
    openStatus: inp(d.open_when?.status ?? "", { placeholder: "fx available (tom = alle er ledige)" }),
  };

  // 2. card fields
  const fieldRows = Object.keys(FIELD_LABELS).map((name) => {
    const spec = d.fields?.[name];
    const kind = sel(READ_FROM, specKind(spec));
    const selector = inp(typeof spec === "object" ? spec?.selector : "", { placeholder: "CSS-selector" });
    const attr = inp(typeof spec === "object" ? spec?.attr : "", { placeholder: "fx href" });
    const path = inp(typeof spec === "string" ? spec : "", { placeholder: "fx price.amount" });
    const regex = inp(typeof spec === "object" ? spec?.regex : "", { placeholder: "(\\d+) m²" });
    const sync = () => {
      const k = kind.value;
      selector.disabled = !["attr_el", "text_el"].includes(k);
      attr.disabled = !["attr_item", "attr_el"].includes(k);
      path.disabled = k !== "json";
      regex.disabled = !k || k === "json";
    };
    kind.addEventListener("change", sync); sync();
    return { name, kind, selector, attr, path, regex, row: el("tr", {}, el("td", {}, FIELD_LABELS[name]), el("td", {}, kind), el("td", {}, selector), el("td", {}, attr), el("td", {}, path), el("td", {}, regex)) };
  });

  // 3. listing page
  const det = src.detail || {};
  const detType = sel({ "": "– læses ikke", text_regex: "Sidens tekst + regex", embedded_json: "JSON i siden (avanceret)" }, det.type || "");
  const container = inp(det.container, { placeholder: "fx main (tom = hele siden)" });
  const remove = inp((det.remove || []).join(", "), { placeholder: "fx .contact-person (fjernes, før LLM'en ser siden)" });
  const detRows = Object.entries(DETAIL_FIELDS).map(([name, label]) => {
    const spec = det.fields?.[name] || {};
    const value = name === "utilities" ? (spec.sum_regex || []).join("\n") : (spec.regex || "");
    const input = name === "utilities" ? el("textarea", { rows: 2 }, value) : inp(value);
    return { name, input, row: el("tr", {}, el("td", {}, label), el("td", { colspan: 5 }, input)) };
  });

  // 4. applying
  const sub = src.submit || {};
  const mode = sel({ manual: "Kun push (du søger selv)", http: "Udfyld og send formularen", llm: "LLM foreslår felter (kun prøvekørsel)" }, sub.mode || "manual");
  const flow = sel(FLOWS, sub.flow || "form_post");
  const reason = inp(sub.reason, { placeholder: "Vises i pushen, fx: formularen har captcha" });
  const formSel = inp(sub.form_selector || (sub.form_id ? `form#${sub.form_id}` : ""), { placeholder: "fx form#apply" });
  const maxLen = inp(sub.max_message_length, { type: "number", min: 0, placeholder: "tom = ingen grænse" });
  const mapBody = el("tbody");
  const addMapRow = (name = "", value = "") => {
    const m = /^\{([a-z_.]+)\}$/.exec(value);
    const source = sel({ ...VALUE_SOURCES, custom: "Fast værdi" }, m && VALUE_SOURCES[m[1]] ? m[1] : "custom");
    const fixed = inp(m && VALUE_SOURCES[m[1]] ? "" : value, { placeholder: "fx 1" });
    const nameIn = inp(name, { placeholder: "formularens feltnavn" });
    const sync = () => (fixed.disabled = source.value !== "custom");
    source.addEventListener("change", sync); sync();
    const tr = el("tr", {}, el("td", {}, nameIn), el("td", {}, source), el("td", {}, fixed), el("td", {}, el("button", { class: "btn", type: "button", onclick: () => tr.remove() }, "Fjern")));
    tr._read = () => (nameIn.value.trim() ? [nameIn.value.trim(), source.value === "custom" ? fixed.value : `{${source.value}}`] : null);
    mapBody.append(tr);
  };
  for (const [k, v] of Object.entries(sub.fields || {})) addMapRow(k, String(v));

  const syncTypes = () => {
    const json = f.type.value === "json";
    for (const x of [f.item]) x.disabled = json;
    for (const x of [f.itemsPath, f.urlTemplate, f.format]) x.disabled = !json;
    const http = mode.value === "http";
    flow.disabled = !http; formSel.disabled = !http || !["form_post", "cf7_form"].includes(flow.value);
    reason.disabled = mode.value !== "manual";
    for (const r of detRows) r.input.disabled = detType.value !== "text_regex";
    container.disabled = remove.disabled = detType.value !== "text_regex";
  };
  [f.type, mode, flow, detType].forEach((x) => x.addEventListener("change", syncTypes));

  const build = () => {
    const out = structuredClone(src);
    out.name = f.name.value.trim(); out.landlord = f.landlord.value.trim(); out.enabled = f.enabled.checked;
    const disc = { ...out.discover, type: f.type.value, url: f.url.value.trim(), fields: {} };
    if (f.cron.value === "* * * * *") delete disc.cron; else disc.cron = f.cron.value;
    const zips = list(f.zips.value); if (zips.length) disc.include_zip = zips; else delete disc.include_zip;
    if (f.type.value === "json") {
      delete disc.item_selector; disc.items_path = f.itemsPath.value.trim(); disc.format = f.format.value;
      if (f.urlTemplate.value.trim()) disc.url_template = f.urlTemplate.value.trim(); else delete disc.url_template;
    } else {
      disc.item_selector = f.item.value.trim(); delete disc.items_path; delete disc.format; delete disc.url_template;
    }
    for (const r of fieldRows) {
      const k = r.kind.value;
      if (!k) continue;
      let spec;
      if (k === "json") spec = r.path.value.trim();
      else {
        spec = k === "attr_item" ? { attr: r.attr.value.trim() } : k === "text_item" ? { text: true }
          : k === "attr_el" ? { selector: r.selector.value.trim(), attr: r.attr.value.trim() } : { selector: r.selector.value.trim(), text: true };
        if (r.regex.value.trim()) spec.regex = r.regex.value.trim();
        if (r.name === "images") spec.all = true;
      }
      disc.fields[r.name] = spec;
    }
    const st = f.openStatus.value.trim();
    if (st) disc.open_when = { ...(disc.open_when || {}), status: st }; else if (disc.open_when) delete disc.open_when.status;
    if (disc.open_when && !Object.keys(disc.open_when).length) delete disc.open_when;
    out.discover = disc;

    if (detType.value === "text_regex") {
      const fields = {};
      for (const r of detRows) {
        const v = r.input.value.trim(); if (!v) continue;
        if (r.name === "utilities") fields.utilities = { sum_regex: v.split("\n").map((x) => x.trim()).filter(Boolean) };
        else fields[r.name] = { regex: v, ...(["rent", "deposit"].includes(r.name) ? { number: true } : {}), ...(r.name === "available_from" ? { date: true } : {}) };
      }
      out.detail = { ...(src.detail?.type === "text_regex" ? src.detail : {}), type: "text_regex", url: "{url}", fields };
      if (container.value.trim()) out.detail.container = container.value.trim(); else delete out.detail.container;
      const rm = list(remove.value); if (rm.length) out.detail.remove = rm; else delete out.detail.remove;
    } else if (!detType.value) delete out.detail;

    if (mode.value === "manual") out.submit = { mode: "manual", reason: reason.value.trim() || "Søg selv via linket." };
    else if (mode.value === "llm") out.submit = { mode: "llm" };
    else {
      const fields = Object.fromEntries([...mapBody.children].map((tr) => tr._read()).filter(Boolean));
      out.submit = { ...(src.submit?.mode === "http" && src.submit.flow === flow.value ? src.submit : {}), mode: "http", flow: flow.value };
      if (flow.value === "form_post") { out.submit.form_selector = formSel.value.trim(); out.submit.fields = fields; delete out.submit.form_id; }
      if (flow.value === "cf7_form") { out.submit.form_id = formSel.value.trim().replace(/^form#/, ""); out.submit.fields = fields; delete out.submit.form_selector; }
      if (maxLen.value) out.submit.max_message_length = Number(maxLen.value); else delete out.submit.max_message_length;
    }
    return out;
  };

  const showTest = (r) => {
    if (!r || !r.listings) { result.replaceChildren(); return; }
    const missing = Object.entries(r.missing || {}).filter(([, n]) => n).map(([k, n]) => `${k} mangler på ${n}`).join(", ");
    result.replaceChildren(
      el("p", {}, el("strong", {}, `Fandt ${r.count} boliger (${r.open} ledige).`), " ", missing || "Alle felter fundet."),
      el("div", { class: "table-wrap" }, el("table", {}, el("tr", {}, ...["Id", "Adresse", "Postnr.", "Husleje", "m²", "Vær.", "Ledig fra", "Åben"].map((h) => el("th", {}, h))),
        ...r.listings.map((l) => el("tr", {}, el("td", {}, el("a", { href: l.url, target: "_blank", rel: "noopener" }, String(l.id).slice(0, 40))), el("td", {}, l.address || "–"), el("td", {}, l.zip || "–"),
          el("td", { class: "num" }, kr(l.rent)), el("td", { class: "num" }, l.m2 ?? "–"), el("td", { class: "num" }, l.rooms ?? "–"), el("td", {}, l.available_from || "–"), el("td", {}, l.open ? "ja" : "nej"))))));
  };
  const test = async () => {
    result.replaceChildren(el("p", { class: "muted" }, "Henter siden én gang…"));
    const r = await api("/test-source", { method: "POST", body: { source: build() } });
    showErrors(errBox, r.errors); showTest(r);
  };
  const save = async () => {
    const s = build();
    const next = currentSources();
    if (index === null) {
      if (next.some((x) => x.name === s.name)) { showErrors(errBox, [`Navnet "${s.name}" er allerede brugt. Vælg et andet id.`]); return; }
      next.push(s);
    } else next[index] = s;
    if (await saveSetting("sources", next, errBox)) box.hidden = true;
  };
  const removeSource = async () => {
    if (!confirm(`Fjern ${src.landlord || src.name}?`)) return;
    const next = currentSources(); next.splice(index, 1);
    if (await saveSetting("sources", next, errBox)) box.hidden = true;
  };
  const jsonBox = el("textarea", { class: "code", spellcheck: "false", "aria-label": "Adapter (JSON)" });
  const advanced = el("details", { ontoggle: (e) => { if (e.target.open) jsonBox.value = JSON.stringify(build(), null, 2); } },
    el("summary", {}, "Avanceret: adapteren som JSON"), jsonBox,
    el("div", { class: "actions", style: "margin-top:8px" }, el("button", { class: "btn", type: "button", onclick: () => {
      try { openSourceEditor(index, JSON.parse(jsonBox.value), suggestion); } catch (e) { showErrors(errBox, [`Ugyldig JSON: ${e.message}`]); }
    } }, "Brug JSON")));

  const section = (title, ...kids) => el("div", { class: "section" }, el("h3", {}, title), ...kids);
  const intro = suggestion ? el("div", { class: "notice" },
    el("strong", {}, `Forslag bygget automatisk (kvalitet ${Math.round((suggestion.quality || 0) * 100)} %). `),
    "Tjek felterne og testresultatet nedenfor, og gem kun hvis annoncerne ser rigtige ud.",
    ...(suggestion.notes || []).map((n) => el("div", { class: "muted" }, `• ${n}`)),
    Object.keys(suggestion.detail_values || {}).length ? el("div", { class: "muted" }, "Fra en annonceside: " + Object.entries(suggestion.detail_values).filter(([k]) => k !== "description").map(([k, v]) => `${k} = ${v}`).join(", ")) : null,
    suggestion.submit_info?.summary?.length ? el("div", { class: "preview", style: "margin-top:6px" }, suggestion.submit_info.summary.join("\n")) : null) : null;

  box.replaceChildren(...[
    el("h2", {}, index === null ? "Ny hjemmeside" : `Rediger ${src.landlord || src.name}`),
    intro,
    section("1. Grundoplysninger", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() },
      field("Udlejer", f.landlord), field("Id (små bogstaver, uden mellemrum)", f.name), field("Side med ledige boliger", f.url, "full"),
      field("Hentes", f.cron), field("Kun postnumre", f.zips), el("label", { class: "check" }, f.enabled, "Aktiv"))),
    section("2. Annoncer på listen", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() },
      field("Siden er", f.type), field("Et kort pr. bolig (CSS-selector)", f.item), field("Ledig når status er", f.openStatus),
      field("JSON: sti til listen", f.itemsPath), field("JSON: format", f.format), field("JSON: link-skabelon", f.urlTemplate)),
      el("div", { class: "table-wrap", style: "margin-top:8px" }, el("table", {}, el("tr", {}, ...["Felt", "Læses fra", "Selector", "Attribut", "JSON-sti", "Regex (1 gruppe)"].map((h) => el("th", {}, h))), ...fieldRows.map((r) => r.row)))),
    section("3. Annoncesiden", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Læses som", detType), field("Kun inden for (selector)", container), field("Fjern før læsning", remove)),
      el("div", { class: "table-wrap" }, el("table", {}, ...detRows.map((r) => r.row)))),
    section("4. Ansøgning", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() },
      field("Når en bolig matcher", mode), field("Formulartype", flow), field("Formularen (CSS-selector)", formSel), field("Maks. tegn i teksten", maxLen), field("Begrundelse (kun push)", reason, "full")),
      el("div", { class: "table-wrap" }, el("table", {}, el("tr", {}, ...["Formularfelt", "Udfyldes med", "Fast værdi", ""].map((h) => el("th", {}, h))), mapBody)),
      el("div", { class: "actions", style: "margin-top:6px" }, el("button", { class: "btn", type: "button", onclick: () => addMapRow() }, "Tilføj felt")),
      el("p", { class: "muted" }, "“Udfyld og send formularen” kræver formularens CSS-selector og mindst ét felt. Rigtig afsendelse kræver derudover “Send for alvor” i tabellen ovenfor. Har siden captcha (fx reCAPTCHA), stopper agenten altid før afsendelse og sender en push i stedet; vælg så “Kun push”.")),
    el("div", { style: "margin-top:12px" }, advanced),
    errBox,
    result,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn", onclick: test }, "Test"), el("button", { class: "btn primary", onclick: save }, index === null ? "Godkend og gem" : "Gem"),
      index !== null ? el("button", { class: "btn danger", onclick: removeSource }, "Fjern") : null, el("button", { class: "btn", "data-ro-ok": true, onclick: () => (box.hidden = true) }, "Luk")),
  ].filter(Boolean));
  syncTypes();
  if (suggestion?.test) showTest(suggestion.test);
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth" });
}

// ---------------------------------------------------------------- history
async function renderHistory() {
  const names = { profile: "Profil", message: "Ansøgningstekst", sources: "Hjemmesider" };
  const parts = [];
  for (const key of Object.keys(names)) {
    const rows = await api(`/settings/${key}/history`);
    parts.push(el("h2", { style: "margin-top:12px" }, names[key]));
    if (!rows.length) { parts.push(el("p", { class: "muted" }, "Ingen ændringer endnu.")); continue; }
    const current = state.settings[key]?.version;
    parts.push(el("div", { class: "table-wrap" }, el("table", {}, ...rows.map((r) => el("tr", {},
      el("td", {}, `v${r.version}`), el("td", {}, when(r.updated_at)), el("td", { class: "muted" }, r.updated_by || ""),
      el("td", {}, r.version === current ? el("span", { class: "badge ok" }, "aktiv") : el("button", { class: "btn", onclick: async () => {
        if (!confirm(`Gå tilbage til ${names[key].toLowerCase()} v${r.version}?`)) return;
        const res = await api(`/settings/${key}/rollback`, { method: "POST", body: { version: r.version } });
        if (res.ok) { toast(`Gendannet som v${res.version}`); await loadSettings(); renderHistory(); } else toast(res.errors.join("; "));
      } }, "Gendan")))))));
  }
  $("history").replaceChildren(...parts);
}

// ---------------------------------------------------------------- Systemtjek (test mode)
const checkState = { real: false, runId: null, runBox: null };
const TIMING_STEPS = [["started", "Agenten startede"], ["filtered", "Faste krav"], ["scored", "Score"], ["prepared", "Ansøgning forberedt"],
  ["submitted", "Formular sendt"], ["notified", "Push"]];
const FINAL_KINDS = ["submitted", "submit_failed", "error", "stopped", "filtered", "low_score", "skipped", "dry_run", "match"];
const secsBetween = (a, b) => (a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null);

function stepRow(ok, title, detail, extra) {
  const icon = ok === true ? "✓" : ok === false ? "✗" : ok === "wait" ? "…" : "–";
  const cls = ok === true ? "ok" : ok === false ? "bad" : "muted";
  return el("li", { class: `step ${cls}` }, el("span", { class: "icon", "aria-hidden": "true" }, icon),
    el("div", {}, el("strong", {}, title), detail ? el("span", { class: "muted" }, ` · ${detail}`) : null, extra || null));
}

function renderChecks() {
  if (MODE !== "test") return;
  const box = $("checks");
  if (box.dataset.ready) return;
  box.dataset.ready = "1";
  const toggle = el("div", { class: "modes small", role: "radiogroup", "aria-label": "Integrationer" },
    ...[[false, "Mock"], [true, "Rigtige integrationer"]].map(([real, label]) => el("button", { type: "button", role: "radio", "aria-checked": String(checkState.real === real),
      onclick: (e) => { checkState.real = real; toggle.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === e.currentTarget))); explain.textContent = tr(EXPLAIN[real]); } }, label)));
  const EXPLAIN = {
    false: "Mock: regelbaseret score i stedet for LLM, og push skrives kun i GitHub-loggen. Koster intet.",
    true: "Rigtige integrationer: ét rigtigt Gemini-kald på testannoncen og en rigtig push med [TEST] i titlen. Stadig kun syntetiske data og Workerens egen testformular.",
  };
  const explain = el("p", { class: "muted" }, EXPLAIN[checkState.real]);
  const checkList = el("ul", { class: "steps" });
  const runBox = el("div");
  checkState.runBox = runBox;
  const runs = el("div");
  const checkBtn = el("button", { class: "btn", onclick: async () => {
    checkBtn.disabled = true;
    checkList.replaceChildren(stepRow("wait", "Kører Worker-tjek…"));
    try {
      const r = await api("/test/checks", { method: "POST", body: { real: checkState.real } });
      checkList.replaceChildren(...r.checks.map((c) => stepRow(c.ok, c.name, c.ms ? `${c.detail} (${c.ms} ms)` : c.detail)));
    } catch (e) { checkList.replaceChildren(stepRow(false, "Worker-tjek", e.message)); }
    checkBtn.disabled = false;
  } }, "Kør Worker-tjek");
  const runBtn = el("button", { class: "btn primary", onclick: async () => {
    runBtn.disabled = true;
    try {
      const r = await api("/test/run", { method: "POST", body: { mock: !checkState.real } });
      if (!r.ok) throw new Error(r.error || "kunne ikke starte");
      checkState.runId = r.id;
      await pollRun(runBox, r.id);
      loadRuns(runs);
    } catch (e) { runBox.replaceChildren(el("p", { class: "errors" }, e.message)); }
    runBtn.disabled = false;
  } }, "Start testkørsel");
  box.replaceChildren(
    el("div", { class: "card" }, el("h2", {}, "Systemtjek"),
      el("p", { class: "muted" }, "Tjekker hver integration for sig og kører derefter hele kæden fra annonce til afsendt formular gennem GitHub Actions, mod Workerens egen sandkasse. Ingen udlejer kontaktes, og dine rigtige data røres ikke."),
      toggle, explain),
    el("div", { class: "card" }, el("h2", {}, "1. Worker-tjek"), el("p", { class: "muted" }, "Database, KV, hjemmesiderne (kun læsning), GitHub og agent-API. Med rigtige integrationer også en push."),
      el("div", { class: "actions" }, checkBtn), checkList),
    el("div", { class: "card" }, el("h2", {}, "2. Hele kæden"), el("p", { class: "muted" }, "Starter apply-workflowet med en testannonce. Det tager typisk 1–2 minutter, mest opstart af GitHub-runneren."),
      el("div", { class: "actions" }, runBtn), runBox),
    el("div", { class: "card" }, el("h2", {}, "Seneste testkørsler"), runs));
  loadRuns(runs);
}

async function loadRuns(box) {
  const rows = await api("/test/runs").catch(() => []);
  box.replaceChildren(rows.length ? el("div", { class: "table-wrap" }, el("table", {}, ...rows.map((r) => el("tr", {},
    el("td", {}, when(r.created_at)), el("td", {}, r.mock ? "Mock" : "Rigtige integrationer"),
    el("td", {}, r.status === "error" ? el("span", { class: "badge bad" }, "fejl") : el("span", { class: "badge" }, "startet")),
    el("td", {}, el("button", { class: "btn small", onclick: () => { checkState.runBox.scrollIntoView({ behavior: "smooth", block: "center" }); pollRun(checkState.runBox, r.id); } }, "Vis")))))) : el("p", { class: "muted" }, "Ingen endnu."));
}

function renderRun(box, r) {
  const last = r.events[r.events.length - 1];
  const t = last?.data?.timings || {};
  const gh = r.github;
  const final = last && FINAL_KINDS.includes(last.kind);
  const steps = [
    stepRow(r.status === "error" ? false : true, "Startet fra Workeren", r.status === "error" ? r.error : `${when(r.created_at)} · ${r.mock ? "mock" : "rigtige integrationer"}`),
    stepRow(gh ? (gh.conclusion && gh.conclusion !== "success" ? false : gh.status === "completed" ? true : "wait") : r.status === "error" ? null : "wait",
      "GitHub Actions", gh ? `${gh.status}${gh.conclusion ? ` (${gh.conclusion})` : ""}` : r.status === "error" ? "ikke startet" : "venter på runneren",
      gh ? el("a", { href: gh.html_url, target: "_blank", rel: "noopener" }, " Åbn kørslen") : null),
  ];
  for (const [key, label] of TIMING_STEPS) {
    if (key === "notified" || !t[key]) continue;
    let detail = `${secsBetween(r.created_at, t[key])} sek. efter start`;
    if (key === "scored") detail += r.mock ? " · regelbaseret (mock)" : " · LLM (Gemini)";
    steps.push(stepRow(true, label, detail));
  }
  if (r.submissions.length) steps.push(stepRow(true, "Claim (dedup + døgnloft)", `status ${r.submissions[0].status}`));
  if (r.received.length) {
    const f = r.received[0].fields;
    steps.push(stepRow(true, "Sandkassen modtog formularen", when(r.received[0].at),
      el("div", { class: "preview small" }, Object.entries(f).map(([k, v]) => `${k}: ${String(v).length > 80 ? String(v).slice(0, 77) + "…" : v}`).join("\n"))));
  }
  if (last) {
    const ok = last.kind === "submitted";
    steps.push(stepRow(final ? ok : "wait", "Resultat", null, el("span", {}, " ", outcomeBadge(last.kind),
      last.data?.seconds !== undefined ? el("span", { class: "muted" }, ` ${Math.round(last.data.seconds)} sek. fra opdagelse`) : null)));
    if (final) steps.push(stepRow(true, "Push", r.mock ? "kun skrevet i GitHub-loggen (mock)" : "sendt med [TEST] i titlen; tjek telefonen"));
  }
  box.replaceChildren(el("ul", { class: "steps" }, ...steps));
  return (final && (!gh || gh.status === "completed")) || r.status === "error";
}

async function pollRun(box, id, once = false) {
  const started = Date.now();
  for (;;) {
    const r = await api(`/test/run/${id}`);
    const done = renderRun(box, r);
    if (done || once || Date.now() - started > 8 * 60_000) return r;
    await new Promise((res) => setTimeout(res, 4000));
  }
}

// ---------------------------------------------------------------- load
async function loadSettings() {
  state.settings = await api("/settings");
  renderCriteria(); renderScoring(); renderNotify(); renderApplicant(); renderMessage(); renderSources();
}

async function load() {
  state.overview = await api("/overview");
  const o = state.overview;
  $("enabled").checked = o.enabled;
  $("enabled-label").textContent = tr(o.enabled ? "Aktiv" : "Slået fra");
  renderKpis(o); renderViewings(o); renderEvents(o); renderListings();
  if (window.Chart) renderCharts(o); else window.addEventListener("load", () => renderCharts(o), { once: true });
}

translateDom(document.body);
document.querySelector("header .right").prepend(langSwitch());

(async () => {
  renderMode();
  try {
    await load();
    await loadSettings();
  } catch (e) {
    toast(`Kunne ikke hente data: ${e.message}`);
  }
  setInterval(() => { if (!document.hidden) load().catch(() => {}); }, 60_000);
})();
