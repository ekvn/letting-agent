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

function toast(msg, action) {
  const t = $("toast");
  t.replaceChildren(tr(msg));
  if (action) t.append(" ", el("button", { class: "link", type: "button", "data-ro-ok": true, onclick: () => { t.classList.remove("show", "act"); action.onclick(); } }, action.label));
  t.classList.toggle("act", !!action);
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show", "act"), action ? 6000 : 3500);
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

// ---------------------------------------------------------------- icons and sheets
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  inbox: '<path d="M4 13l2-8h12l2 8v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  hide: '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.7 9.7 0 0 1 12 6c5 0 8.5 4.2 9.5 6-.4.8-1.3 2.1-2.6 3.3M6.5 7.6C4.6 8.9 3.2 10.7 2.5 12c1 1.8 4.5 6 9.5 6 1.6 0 3-.4 4.3-1"/><path d="M9.9 10a3 3 0 0 0 4.1 4.1"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>',
};
function icon(name, cls = "icon") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", cls);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name] || ""; // constant markup above, never data
  return s;
}

const sheet = $("sheet");
sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); }); // click on the backdrop
/** A dialog: a bottom sheet on a phone, centred on a computer. Replaces confirm() and the old inline details. */
function openSheet(title, body, actions = [], opts = {}) {
  sheet.className = [opts.wide ? "wide" : "", opts.cls || ""].join(" ").trim();
  sheet.replaceChildren(...[
    opts.noHead ? null : el("div", { class: "sheet-head" }, el("h2", { id: "sheet-title", translate: opts.titleNoTr ? "no" : null }, title),
      el("button", { class: "x", type: "button", "aria-label": "Luk", "data-ro-ok": true, onclick: () => sheet.close() }, "×")),
    el("div", { class: "sheet-body" }, ...[body].flat().filter(Boolean)),
    actions.length ? el("div", { class: "sheet-foot" }, ...actions) : null].filter(Boolean));
  if (!sheet.open) sheet.showModal();
  sheet.querySelector(".sheet-body").scrollTop = 0;
}
/** Asks before an important step. Resolves true only if the user chose the action. */
function ask(text, { ok = "Fortsæt", danger = false, title = "Er du sikker?" } = {}) {
  return new Promise((resolve) => {
    let answer = false;
    const done = () => { sheet.removeEventListener("close", done); resolve(answer); };
    openSheet(title, el("p", { style: "margin:0" }, text), [
      el("button", { class: "btn", type: "button", "data-ro-ok": true, onclick: () => sheet.close() }, "Annuller"),
      el("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "button", onclick: () => { answer = true; sheet.close(); } }, ok)]);
    sheet.addEventListener("close", done);
  });
}

// ---------------------------------------------------------------- navigation
// Four sections; Settings has its own menu. The address keeps the place (#criteria, #settings/notify),
// so a reload or the phone's back gesture works.
const TABS = ["feed", "applications", "criteria", "settings"];
const SUBS = ["applicant", "message", "sources", "notify", "history", "checks", "general"];
const LEGACY = { overview: "feed", listings: "feed", notify: "settings/notify", applicant: "settings/applicant", message: "settings/message",
  sources: "settings/sources", history: "settings/history", checks: "settings/checks" };
let currentSub = "applicant";

function showTab(route) {
  const target = `#${LEGACY[route] || route}`;
  if (location.hash === target) applyRoute(); else location.hash = target;
}
function applyRoute() {
  let [tab, sub] = (LEGACY[location.hash.slice(1)] || location.hash.slice(1)).split("/");
  if (!TABS.includes(tab)) tab = "feed";
  document.querySelectorAll("#tabs [data-tab]").forEach((b) => {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const changed = $(`tab-${tab}`).hidden || (tab === "settings" && sub && sub !== currentSub);
  for (const t of TABS) $(`tab-${t}`).hidden = t !== tab;
  if (tab === "settings") showSub(sub || currentSub);
  if (changed) window.scrollTo(0, 0);
  if (tab === "applications" && appsView === "insights" && state.overview) renderCharts(state.overview);
  if (tab === "criteria" && criteriaZip) showMap("map-criteria", criteriaZip);
  if (tab === "feed" && feedView === "map") showMap("map-feed");
}
function showSub(sub) {
  const btn = document.querySelector(`#subnav [data-sub="${sub}"]`);
  if (!SUBS.includes(sub) || !btn || btn.hidden) sub = "applicant";
  currentSub = sub;
  document.querySelectorAll("#subnav [data-sub]").forEach((b) => (b.dataset.sub === sub ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
  for (const x of SUBS) $(`sub-${x}`).hidden = x !== sub;
  if (sub === "history") renderHistory();
  if (sub === "checks") renderChecks();
  if (sub === "notify" && state.settings) renderNotifyConnect();
}
window.addEventListener("hashchange", applyRoute);
document.querySelectorAll("#tabs [data-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
document.querySelectorAll("#subnav [data-sub]").forEach((b) => b.addEventListener("click", () => showTab(`settings/${b.dataset.sub}`)));
// Arrow keys move between the main tabs (WAI-ARIA tabs pattern).
$("tabs").addEventListener("keydown", (e) => {
  const tabs = [...document.querySelectorAll("#tabs [data-tab]")];
  const i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const b = tabs[(next + tabs.length) % tabs.length];
  b.focus();
  showTab(b.dataset.tab);
});

let feedView = "list";
document.querySelectorAll("#feed-view [data-view]").forEach((b) => b.addEventListener("click", () => {
  feedView = b.dataset.view;
  document.querySelectorAll("#feed-view [data-view]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  $("feed-list").hidden = feedView !== "list";
  $("feed-mapbox").hidden = feedView !== "map";
  if (feedView === "map") showMap("map-feed");
}));

$("found-home").addEventListener("click", () => openFoundHome());
let appsView = "board";
document.querySelectorAll("#apps-view [data-view]").forEach((b) => b.addEventListener("click", () => {
  appsView = b.dataset.view;
  document.querySelectorAll("#apps-view [data-view]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  $("apps-board").hidden = appsView !== "board";
  $("apps-insights").hidden = appsView !== "insights";
  if (appsView === "insights" && state.overview) renderCharts(state.overview);
}));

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
  $("enabled").disabled = READONLY;
  const banner = $("mode-banner");
  const text = BANNERS[MODE]?.();
  banner.hidden = !text;
  if (text) {
    banner.replaceChildren(...[el("strong", {}, text[0]), tr(text[1]),
      MODE === "demo" && !READONLY ? el("button", { class: "link", onclick: resetDemo }, "Lav nye demodata") : null,
      MODE === "demo" && !READONLY ? el("a", { href: "/demo", target: "_blank", rel: "noopener" }, "Offentligt demolink") : null,
      MODE === "test" ? el("button", { class: "link", onclick: () => showTab("settings/checks") }, "Åbn Systemtjek") : null,
      !PUBLIC_DEMO ? el("button", { class: "link", onclick: () => setMode("live") }, "Tilbage til Live") : null].filter(Boolean));
  }
  document.querySelector('#subnav [data-sub="checks"]').hidden = MODE !== "test";
  if (MODE !== "test" && currentSub === "checks") showTab("settings/general");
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
  await refresh();
  if (currentSub === "history" && !$("tab-settings").hidden) renderHistory();
}

async function resetDemo() {
  if (!(await ask("Lav nye demodata? Demodatabasen tømmes og fyldes igen af den rigtige agent med opdigtede boliger (tager 1–3 minutter i GitHub Actions). Dine rigtige data røres ikke.", { ok: "Lav nye demodata" }))) return;
  const res = await api("/demo/reset", { method: "POST", body: {} });
  toast(res.ok ? "Demodata laves nu. Siden opdateres om lidt." : (res.errors || ["Kunne ikke starte"]).join("; "));
  if (res.ok) setTimeout(() => refresh(), 90_000);
}

// ---------------------------------------------------------------- overview
function renderKpis(o) {
  const t = o.totals;
  const open = o.active.reduce((s, a) => s + (a.enabled ? a.open : 0), 0);
  // The same count as "Fra ansøgning til bolig": sent by the agent, or any answer you recorded.
  const applied = appliedListings(o), auto = applied.filter((l) => l.outcome === "submitted").length;
  const primary = [
    [applied.length, "Søgt", `${auto} automatisk · ${applied.length - auto} selv`],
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
    const paused = a.enabled && a.paused_until;
    const cls = !a.enabled ? "" : paused ? "warn" : a.failures >= 5 ? "bad" : a.failures ? "warn" : "ok";
    const mode = a.mode === "http" ? (a.live ? "sender" : "prøvekørsel") : "kun push";
    return el("li", {}, el("span", { class: `dot ${cls}`, "aria-hidden": "true" }),
      el("span", {}, el("a", { href: a.url, target: "_blank", rel: "noopener", translate: "no" }, a.landlord), " ",
        el("span", { class: `small ${a.failures && !paused ? "errors" : "muted"}`, title: paused ? tr("Hjemmesiden har bedt om færre forespørgsler. Agenten venter og tjekker igen bagefter.") : null },
          !a.enabled ? "" : paused ? pauseText(a.paused_until) : a.failures ? `${a.failures} fejl i træk` : "OK")),
      el("span", { class: "muted" }, a.enabled ? `${a.open} ledige` : "slået fra"),
      el("span", { class: `badge ${a.mode === "http" ? (a.live ? "ok" : "") : "muted"}` }, mode));
  }));
}

/** One viewing as an .ics file: opens in the phone's or computer's calendar. */
function downloadIcs(v) {
  const utc = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  const start = new Date(v.viewing_at), end = new Date(start.getTime() + 30 * 60_000);
  const where = v.address || v.title || v.listing_id;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lejebolig agent//DA", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${esc(`${v.source}-${v.listing_id}-${utc(start)}`)}@lejebolig-agent`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(start)}`, `DTEND:${utc(end)}`,
    `SUMMARY:${esc(`${tr("Fremvisning")}: ${where}`)}`, `LOCATION:${esc(where)}`, v.url ? `URL:${esc(v.url)}` : null,
    "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `fremvisning-${start.toISOString().slice(0, 10)}.ics` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function renderViewings(o) {
  const rows = o.viewings || [];
  $("viewings").replaceChildren(rows.length
    ? el("table", {}, ...rows.map((v) => el("tr", {},
        el("td", { class: "nowrap" }, el("span", { class: "date-chip" },
          el("span", { class: "d" }, String(new Date(v.viewing_at).getDate())),
          el("span", { class: "m" }, new Date(v.viewing_at).toLocaleString(LOCALE, { month: "short" }).replace(".", ""))),
          el("span", { class: "when-t" }, new Date(v.viewing_at).toLocaleString(LOCALE, { weekday: "long", hour: "2-digit", minute: "2-digit" }))),
        el("td", { translate: "no" }, v.url ? el("a", { href: v.url, target: "_blank", rel: "noopener" }, v.address || v.title || v.listing_id) : v.listing_id),
        el("td", { class: "muted hide-sm", translate: "no" }, v.source),
        el("td", {}, v.status === "sent" ? el("span", { class: "badge ok" }, "booket") : el("span", { class: "badge warn" }, "sendes")),
        el("td", {}, el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: () => downloadIcs(v), title: "Tilføj til kalender" }, icon("calendar"), "Kalender")))))
    : el("p", { class: "muted" }, "Ingen bookede fremvisninger."));
}

function weekLabels(weeks) { return weeks.map((w) => `uge ${Number(w.split("-")[1])}`); }

/** Shows the chart, or a short text when there is nothing to show yet. The text also labels the canvas for screen readers. */
function chartState(id, hasData, label) {
  const canvas = $(id), box = canvas.parentElement;
  canvas.hidden = !hasData;
  canvas.setAttribute("aria-label", tr(label));
  let empty = box.querySelector(".chart-empty");
  if (!hasData && !empty) box.append(empty = el("div", { class: "chart-empty" }, "Ingen data endnu. Grafen fyldes, når agenten har set nogle boliger."));
  if (empty) empty.hidden = hasData;
  return hasData;
}

/** Shared look for every chart: the page's font, hairline grid on the value axis only, no axis lines,
 *  thin bars with a rounded data end, a quiet tooltip, and the legend in HTML beside the chart. */
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = isObj(v) && isObj(a[k]) ? merge(a[k], v) : v; return a; };
function chart(id, config) {
  if (!window.Chart) return;
  state.charts[id]?.destroy();
  const muted = css("--muted"), text = css("--text"), panel = css("--panel");
  Chart.defaults.font.family = css("--font");
  Chart.defaults.font.size = 12;
  Chart.defaults.color = muted;
  const stacked = !!config.stacked, horizontal = config.options?.indexAxis === "y";
  delete config.stacked;
  const valueAxis = { beginAtZero: true, stacked, border: { display: false }, grid: { color: css("--line-soft"), drawTicks: false },
    ticks: { color: muted, precision: 0, padding: 8, maxTicksLimit: 5 } };
  const categoryAxis = { stacked, border: { display: false }, grid: { display: false }, ticks: { color: muted, padding: 6 } };
  const base = {
    responsive: true, maintainAspectRatio: false,
    animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 350 },
    layout: { padding: { top: 6, right: 4 } },
    interaction: { mode: "index", intersect: false, axis: horizontal ? "y" : "x" },
    plugins: {
      legend: { display: false },
      // Green, like the chosen tab: white text on the deep green.
      tooltip: { backgroundColor: css("--accent-deep"), titleColor: "#ffffff", bodyColor: "rgba(255,255,255,.88)", borderColor: "rgba(255,255,255,.18)", borderWidth: 1,
        padding: 12, cornerRadius: 12, usePointStyle: true, boxWidth: 8, boxHeight: 8, boxPadding: 4, titleFont: { weight: "650" }, caretSize: 6,
        multiKeyBackground: "transparent",
        filter: (item) => item.raw !== 0 },
    },
    scales: horizontal ? { x: valueAxis, y: categoryAxis } : { x: categoryAxis, y: valueAxis },
  };
  config.options = merge(base, config.options || {});
  config.data.labels = (config.data.labels || []).map((x) => tr(String(x)));
  for (const d of config.data.datasets || []) {
    d.label = tr(d.label);
    if ((d.type || config.type) === "bar") {
      // A 2px gap in the surface colour between stacked parts; the rounded end only away from the baseline.
      Object.assign(d, { maxBarThickness: horizontal ? 18 : 28, borderRadius: stacked ? 4 : 8, borderSkipped: "start", borderColor: panel,
        borderWidth: stacked ? (horizontal ? { right: 2 } : { top: 2 }) : 0, pointStyle: "circle" }, d);
    }
  }
  state.charts[id] = new Chart($(id), config);
}
/** A bar fill that fades from the colour at the top to almost nothing at the baseline, as in the reference. */
function fade(colour, bottom = 0.12) {
  const probe = el("span", { style: `color:${colour};display:none` });
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g)?.slice(0, 3).join(", ");
  probe.remove();
  return (ctx) => {
    const area = ctx.chart.chartArea;
    if (!area || !rgb) return colour;
    const g = ctx.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    g.addColorStop(0, `rgba(${rgb}, 1)`);
    g.addColorStop(1, `rgba(${rgb}, ${bottom})`);
    return g;
  };
}
/** A legend in HTML: a dot in the series colour, the name and its total in text colours. */
function chartLegend(id, items) {
  $(id).replaceChildren(...items.map(([label, colour, n]) => el("span", { class: "key" },
    el("span", { class: "swatch", style: `background:${colour}`, "aria-hidden": "true" }), label, n !== undefined ? el("span", { class: "muted" }, String(n)) : null)));
}

// The results, bottom of the stack first: what the agent did is solid colour, "skipped" a quiet grey on top.
const BUCKET_STYLE = { submitted: "--accent", dry_run: "--accent-soft", manual: "--warn", errors: "--bad", skipped: null };
const STACK_ORDER = ["submitted", "dry_run", "manual", "errors", "skipped"];
const bucketColour = (b) => BUCKET_STYLE[b] ? css(BUCKET_STYLE[b]) : `color-mix(in srgb, ${css("--accent")} 13%, ${css("--panel")})`;
// Chart.js cannot read color-mix(); resolve it to rgb once through the browser.
function resolveColour(c) {
  if (!c.startsWith("color-mix")) return c;
  const probe = el("span", { style: `color:${c};display:none` });
  document.body.append(probe);
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  return rgb;
}

/** Vertical rule at the score threshold, with its label: everything right of it is applied to. */
const thresholdLine = (minScore) => ({
  id: "threshold",
  afterDatasetsDraw(c) {
    const x = c.scales.x, area = c.chartArea, i = Math.floor(minScore / 10);
    if (i <= 0 || i > 9) return;
    const px = (x.getPixelForValue(i - 1) + x.getPixelForValue(i)) / 2;
    const g = c.ctx;
    g.save();
    g.strokeStyle = css("--accent-text"); g.lineWidth = 1.5; g.setLineDash([4, 3]);
    g.beginPath(); g.moveTo(px, area.top + 14); g.lineTo(px, area.bottom); g.stroke(); g.setLineDash([]);
    g.fillStyle = css("--accent-text"); g.font = `600 12px ${css("--font")}`;
    const label = tr(`Din grænse ${minScore}`), fits = px + 6 + g.measureText(label).width <= area.right;
    g.textAlign = fits ? "left" : "right"; // on a phone the label goes left of the line, so it is not cut off
    g.fillText(label, fits ? px + 6 : px - 6, area.top + 10);
    g.restore();
  },
});

function renderCharts(o) {
  const name = Object.fromEntries(o.active.map((a) => [a.source, a.landlord]));
  const label = Object.fromEntries(BUCKETS);
  const weeks = [...new Set(o.weekly.map((r) => r.week))].sort();
  const series = (bucket) => weeks.map((w) => o.weekly.find((r) => r.week === w && r.bucket === bucket)?.n || 0);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const totals = Object.fromEntries(STACK_ORDER.map((b) => [b, sum(series(b))]));
  const shown = STACK_ORDER.filter((b) => totals[b] > 0 || b === "submitted");
  $("weekly-sub").textContent = weeks.length ? tr(`De seneste ${weeks.length} uger: ${totals.submitted} søgt, ${sum(Object.values(totals))} nye boliger i alt.`) : "";
  chartLegend("weekly-legend", shown.map((b) => [tr(label[b]), resolveColour(bucketColour(b)), totals[b]]));
  if (chartState("chart-weekly", weeks.length > 0, `Boliger pr. uge de seneste ${weeks.length} uger, fordelt på resultat.`)) chart("chart-weekly", {
    type: "bar", stacked: true,
    data: { labels: weekLabels(weeks), datasets: shown.map((b) => ({ label: label[b], data: series(b), backgroundColor: resolveColour(bucketColour(b)) })) },
    // On a phone only the week number fits under each bar.
    options: { scales: { x: { ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 8,
      callback(v) { const t = this.getLabelForValue(v); return innerWidth < 560 ? t.replace(/\D+/g, "") : t; } } } } },
  });

  const minScore = state.settings?.profile?.value?.search?.min_score ?? 70;
  const bins = Array.from({ length: 10 }, (_, i) => o.scores.find((s) => s.bin === i)?.n || 0);
  const scored = sum(bins), over = sum(bins.filter((_, i) => i * 10 >= minScore));
  $("scores-sub").textContent = scored ? tr(`${over} af ${scored} vurderede boliger nåede din grænse på ${minScore}.`) : "";
  if (chartState("chart-scores", scored > 0, `Score-fordeling for ${scored} vurderede boliger.`)) chart("chart-scores", {
    type: "bar",
    data: { labels: bins.map((_, i) => `${i * 10}–${i * 10 + 9}`), datasets: [{ label: "Boliger", data: bins,
      backgroundColor: ((hi, lo) => (ctx) => (ctx.dataIndex * 10 >= minScore ? hi : lo)(ctx))(fade(css("--accent"), 0.35), fade(css("--accent-soft"), 0.25)) }] },
    options: { interaction: { mode: "nearest", intersect: true }, scales: { x: { ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 6 } } } },
    plugins: [thresholdLine(minScore)],
  });

  const secs = o.timing.map((t) => t.seconds).sort((a, b) => a - b);
  const median = secs.length ? secs[Math.floor(secs.length / 2)] : null;
  const edges = [30, 60, 120, 180, 300, 600, Infinity];
  const labels = ["< 30 s", "30–60 s", "1–2 min", "2–3 min", "3–5 min", "5–10 min", "> 10 min"];
  const counts = edges.map((e, i) => secs.filter((s) => s < e && (i === 0 || s >= edges[i - 1])).length);
  $("timing-hero").replaceChildren(...(median === null ? [] : [el("span", { class: "n" }, median < 120 ? `${Math.round(median)} sek.` : `${(median / 60).toFixed(1).replace(".", ",")} min.`),
    el("span", { class: "l" }, "median fra ny bolig til ansøgning eller push")]));
  $("timing-sub").textContent = tr(median === null ? "Ingen målinger endnu." : `Målt over ${secs.length} kørsler.`);
  if (chartState("chart-timing", secs.length > 0, median === null ? "Ingen målinger endnu." : `Median ${Math.round(median)} sek. over ${secs.length} kørsler.`)) chart("chart-timing", {
    type: "bar", data: { labels, datasets: [{ label: "Kørsler", data: counts, backgroundColor: fade(css("--accent"), 0.3) }] },
    options: { interaction: { mode: "nearest", intersect: true }, scales: { x: { ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 4 } } } },
  });

  const sources = [...new Set(o.by_source.map((r) => r.source))];
  const per = (s, b) => o.by_source.find((r) => r.source === s && r.bucket === b)?.n || 0;
  sources.sort((a, b) => sum(STACK_ORDER.map((x) => per(b, x))) - sum(STACK_ORDER.map((x) => per(a, x))));
  const srcShown = STACK_ORDER.filter((b) => sources.some((s) => per(s, b) > 0));
  chartLegend("sources-legend", srcShown.map((b) => [tr(label[b]), resolveColour(bucketColour(b))]));
  $("sources-box").style.height = `${Math.max(140, sources.length * 40 + 40)}px`;
  if (chartState("chart-sources", sources.length > 0, `Resultater pr. hjemmeside for ${sources.length} hjemmesider.`)) chart("chart-sources", {
    type: "bar", stacked: true,
    data: { labels: sources.map((s) => name[s] || s), datasets: srcShown.map((b) => ({ label: label[b], data: sources.map((s) => per(s, b)), backgroundColor: resolveColour(bucketColour(b)) })) },
    options: { indexAxis: "y", scales: { y: { ticks: { color: css("--text"), font: { size: 13 } } } } },
  });
}

/** From application to home: applied, answered, viewing, offer. Plain HTML bars, the steps in shades of one green. */
const appliedListings = (o) => o.listings.filter((l) => l.outcome === "submitted" || l.landlord_status);
function renderFunnel(o) {
  const applied = appliedListings(o);
  const has = (...st) => applied.filter((l) => st.includes(l.landlord_status)).length;
  const steps = [["Søgt", applied.length], ["Fik svar", has("viewing", "offer", "rejected", "declined")],
    ["Fremvisning", has("viewing", "offer", "declined")], ["Tilbud", has("offer", "declined")]];
  const first = steps[0][1];
  $("funnel-sub").textContent = first ? tr("Bygger på de svar, du registrerer på boligerne.") : "";
  if (!first) {
    $("funnel").replaceChildren(el("p", { class: "muted", style: "margin:0" }, "Ingen ansøgninger endnu. Når agenten har søgt, kan du følge dem herfra til et tilbud."));
    return;
  }
  const shade = [100, 78, 58, 40];
  $("funnel").replaceChildren(el("ol", { class: "funnel" }, ...steps.map(([label, n], i) => el("li", {},
    el("span", { class: "f-label" }, label),
    el("span", { class: "f-track" }, el("span", { class: "f-bar", style: `width:${Math.max(n ? 2 : 0, (n / first) * 100)}%;background:color-mix(in srgb, var(--accent) ${shade[i]}%, var(--panel))` })),
    el("span", { class: "f-n" }, String(n)),
    el("span", { class: "f-pct muted" }, i ? `${Math.round((n / first) * 100)} %` : "")))));
}

function outcomeBadge(outcome) {
  const [label, cls] = OUTCOME[outcome] || [outcome || "–", "muted"];
  return el("span", { class: `badge ${cls}` }, label);
}

/** How landlords answered: per website and per application text, from the answers you record. */
function renderReplies(o) {
  const applied = o.listings.filter((l) => l.outcome === "submitted" || l.landlord_status);
  const row = (name, rows) => {
    const n = (st) => rows.filter((l) => st.includes(l.landlord_status)).length;
    const answered = n(["viewing", "offer", "rejected", "declined"]);
    return el("tr", {}, el("td", { translate: "no" }, name), el("td", { class: "num" }, String(rows.length)),
      el("td", { class: "num" }, String(n(["viewing", "offer", "declined"]))), el("td", { class: "num" }, String(n(["rejected"]))),
      el("td", { class: "num" }, String(rows.length - answered)), el("td", { class: "num" }, rows.length ? el("span", { class: "rate" }, el("span", { class: "meter", "aria-hidden": "true" },
        el("span", { style: `width:${Math.round((answered / rows.length) * 100)}%` })), `${Math.round((answered / rows.length) * 100)} %`) : "–"));
  };
  const table = (title, key) => {
    const groups = {};
    for (const l of applied) (groups[key(l) || "–"] ??= []).push(l);
    const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
    return el("div", {}, el("h3", { class: "small muted", style: "margin:12px 0 4px" }, title),
      el("div", { class: "table-wrap" }, el("table", {}, el("tr", {}, ...["", "Søgt", "Fremvisning eller tilbud", "Afslag", "Intet svar", "Svarprocent"].map((h, i) => el("th", { class: i ? "num" : null }, h))),
        ...names.map((nm) => row(nm, groups[nm])))));
  };
  const sourceName = Object.fromEntries(o.active.map((a) => [a.source, a.landlord]));
  $("replies").replaceChildren(applied.length
    ? el("div", {}, el("p", { class: "muted small", style: "margin:0" }, "Bygger på de svar, du registrerer på boligerne. Afslag og fremvisninger tæller som svar."),
      table("Pr. hjemmeside", (l) => sourceName[l.source] || l.source), table("Pr. ansøgningstekst", (l) => l.template))
    : el("p", { class: "muted" }, "Ingen ansøgninger endnu."));
}

function renderEvents(o) {
  $("events").replaceChildren(
    el("tr", {}, el("th", {}, "Tid"), el("th", {}, "Hjemmeside"), el("th", {}, "Bolig"), el("th", {}, "Hændelse")),
    ...o.events.map((e) => el("tr", {}, el("td", {}, when(e.at)), el("td", { translate: "no" }, e.source),
      el("td", { translate: "no" }, e.url ? el("a", { href: e.url, target: "_blank", rel: "noopener" }, e.title || e.listing_id) : e.listing_id),
      el("td", {}, outcomeBadge(e.kind)))),
  );
}

// ---------------------------------------------------------------- feed: status, "needs you", listing cards
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function ago(iso) {
  if (!iso) return null;
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return min < 1 ? "lige nu" : min < 60 ? `for ${min} min. siden` : min < 48 * 60 ? `for ${Math.round(min / 60)} t. siden` : `for ${Math.round(min / 1440)} dage siden`;
}
const sendingSources = (o) => o.active.filter((a) => a.enabled && a.live && a.mode === "http");
const sendsForReal = (o) => o.enabled && !o.dry_run && !o.force_dry_run && sendingSources(o).length > 0;

/** "Pause til kl. 14:05": a site asked the agent to wait (HTTP 429/503 with Retry-After). */
const pauseText = (until) => `Pause til kl. ${new Date(until).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }).replace(".", ":")}`;
const isBroken = (a) => a.enabled && !a.paused_until && a.failures >= 5;

function renderStatus(o) {
  const followed = o.active.filter((a) => a.enabled);
  const broken = followed.filter(isBroken).length;
  const minutes = o.last_check ? (Date.now() - Date.parse(o.last_check)) / 60_000 : Infinity;
  const healthy = o.enabled && minutes < 10 && !broken;
  const live = sendingSources(o).length;
  const items = readiness(o), missing = blocking(items);
  const ready = items && !missing.length;
  // With the checklist known: "Klar …" or "Mangler 2 ting …"; before the settings are loaded, the switches alone.
  const sending = !o.enabled ? "Agenten er slået fra"
    : items && missing.length && !(missing.length === 1 && missing[0].key === "dry") ? `Mangler ${plural(missing.length, "ting", "ting")} før automatisk søgning`
    : o.dry_run || o.force_dry_run ? (items ? "Prøvekørsel: alt er klar, men intet sendes" : "Prøvekørsel: intet sendes")
    : sendsForReal(o) ? `${ready ? "Klar: s" : "S"}øger automatisk på ${plural(live, "hjemmeside", "hjemmesider")}` : "Prøvekørsel: intet sendes";
  const checked = !o.enabled ? "Tjekker ikke" : o.last_check ? `Tjekket ${ago(o.last_check)}` : "Ikke tjekket endnu";
  $("status").replaceChildren(el("button", { class: "status", type: "button", "data-ro-ok": true, onclick: openSendingSheet, "aria-haspopup": "dialog" },
    el("span", { class: "part" }, el("span", { class: `dot ${healthy ? "ok" : o.enabled ? "warn" : ""}`, "aria-hidden": "true" }),
      `Følger ${plural(followed.length, "hjemmeside", "hjemmesider")}`, broken ? el("span", { class: "badge bad" }, `${broken} fejler`) : null),
    el("span", { class: "sep", "aria-hidden": "true" }, "·"),
    el("span", { class: "part" }, icon("clock"), checked),
    el("span", { class: "sep", "aria-hidden": "true" }, "·"),
    el("span", { class: `part ${items && missing.length ? "needs-fix" : ""}` }, icon("shield"), sending),
    el("span", { class: "more" }, "Klar til at søge? ›")));
}

/**
 * Is the agent ready to apply by itself? Everything it needs, from the switches to the text, in one list.
 * Each item: ok true (✓), false (✗, blocks applying), or null (cannot be seen here, e.g. a GitHub secret).
 * `info` items never block. Computed from data the dashboard already has.
 */
function readiness(o) {
  if (!state.settings) return null;
  const prof = currentProfile(), sources = currentSources().filter((s) => s.enabled !== false);
  const limits = prof.limits || {};
  const live = new Set(limits.live_sources || []);
  const auto = sources.filter((s) => s.submit?.mode === "http" && !submitProblem(s));
  const manual = sources.filter((s) => !auto.includes(s));
  const sending = auto.filter((s) => live.has(s.name));
  const a = prof.applicant;
  // Name, email and phone always; plus whatever the websites that send for real still miss (Ansøger's tabs).
  const missingApplicant = a ? [...new Set([
    ...[["name", "navn"], ["email", "e-mail"], ["phone", "telefon"]].filter(([k]) => !String(a[k] || "").trim()).map(([, t]) => t),
    ...sending.flatMap((s) => missingFor(s, prof).filter((m) => !["Navn", "E-mail", "Telefon"].includes(m)).map((m) => `${m.toLowerCase()} (${s.landlord || s.name})`)),
  ])] : null;
  const templates = templatesFrom(state.settings.message?.value);
  const placeholders = [...new Set(templates.flatMap((t) => t.text.match(/\[[^\]\n]{1,40}\]/g) || []))];
  const rules = prof.message_rules || [];
  const sample = (src) => (state.overview?.listings || []).find((l) => l.source === src.name)
    || { address: "Eksempelvej 12, 2. th.", city: "København Ø", available_from: "2027-01-01", source: src.name };
  const tooLong = sending.filter((src) => src.submit?.max_message_length).filter((src) => {
    const t = templates.find((x) => rules.some((r) => r.template === x.name && r.sources?.includes(src.name))) || templates[0];
    return t && renderPreview(t.text, { ...sample(src), landlord: src.landlord }).length > src.submit.max_message_length;
  });
  const today = new Date().toDateString();
  const used = (o.listings || []).filter((l) => l.submitted_at && new Date(l.submitted_at).toDateString() === today).length;
  const perDay = limits.max_submissions_per_day ?? 5;
  const minScore = prof.search?.min_score ?? 70; // agent/run.py's default
  const name = (s) => s.landlord || s.name;
  const why = (s) => s.submit?.reason || submitProblem(s) || "sender ikke selv";
  return [
    { key: "active", ok: o.enabled, title: "Agenten er aktiv",
      text: o.enabled ? "Kontakten Aktiv øverst er slået til." : "Kontakten Aktiv øverst er slået fra. Intet tjekkes, og intet sendes." },
    { key: "dry", ok: !o.dry_run && !o.force_dry_run, title: "Prøvekørsel er slået fra",
      text: o.force_dry_run ? "FORCE_DRY_RUN er sat på Workeren, så intet sendes, uanset hvad der står her."
        : o.dry_run ? "Agenten forbereder ansøgningen og viser den i en push, men sender ikke." : "Agenten må sende rigtige ansøgninger." },
    { key: "sites", ok: sending.length > 0, title: "Hjemmesider, der sender selv",
      text: sending.length ? `Sender for alvor til ${sending.map(name).join(", ")}.` : auto.length ? "Ingen hjemmeside har “Send for alvor”. Vælg dem herunder." : "Ingen af dine hjemmesider kan sende selv. Du får en push og søger selv.",
      auto, live, manual: manual.map((s) => `${name(s)}: ${why(s).replace(/\.$/, "")}`) },
    { key: "applicant", ok: missingApplicant === null ? null : missingApplicant.length === 0, title: "Ansøger er udfyldt", fix: "settings/applicant",
      text: missingApplicant === null ? "Ikke udfyldt i dashboardet. Agenten bruger din GitHub-secret, hvis den findes."
        : missingApplicant.length ? `Mangler: ${missingApplicant.join(", ")}.` : "Stamdata og felterne til dine hjemmesider er udfyldt." },
    { key: "text", ok: !templates.length ? null : !placeholders.length && !tooLong.length, title: "Ansøgningsteksten er klar", fix: "settings/message",
      text: !templates.length ? "Ikke skrevet i dashboardet. Agenten bruger din GitHub-secret, hvis den findes; eksempelteksten sendes aldrig."
        : placeholders.length ? `Teksten har stadig pladsholdere: ${placeholders.join(", ")}.`
        : tooLong.length ? `For lang til ${tooLong.map((s) => `${name(s)} (maks. ${s.submit.max_message_length} tegn)`).join(", ")}.`
        : templates.length === 1 ? "Din tekst er klar." : `Dine ${templates.length} tekster er klar.` },
    { key: "score", info: true, ok: true, title: "Scoregrænse", fix: "criteria",
      text: `Søger, når LLM'en giver ${minScore} eller mere.` },
    { key: "daily", info: true, ok: used < perDay, title: "Dagsgrænse", fix: "criteria",
      text: used >= perDay ? `${used} af ${perDay} brugt i dag. Resten af dagen får du en push i stedet.` : `${used} af ${perDay} brugt i dag.` },
  ];
}
const blocking = (items) => (items || []).filter((x) => !x.info && x.ok === false);

/** The one place that explains (and changes) whether applications really go out: the readiness checklist. */
function openSendingSheet() {
  const o = state.overview;
  if (!o) return;
  const items = readiness(o);
  if (!items) { toast("Indstillingerne hentes stadig. Prøv igen om et øjeblik."); return; }
  const edit = !READONLY;
  const dryBox = el("label", { class: "check", style: "margin-top:6px" }, el("input", { type: "checkbox", checked: o.dry_run, onchange: async (e) => {
    e.target.checked = o.dry_run;
    await setDryRun(!o.dry_run);
    openSendingSheet(); // with the saved value, or back from the question if it was cancelled
  } }), "Prøvekørsel for alle (intet sendes)");
  const activeBox = el("label", { class: "check", style: "margin-top:6px" }, el("input", { type: "checkbox", checked: o.enabled, onchange: async (e) => {
    e.target.checked = o.enabled;
    await setEnabled(!o.enabled);
    openSendingSheet(); // also after "Slå fra" was cancelled, since that question used the same sheet
  } }), "Aktiv");
  const sites = items.find((x) => x.key === "sites");
  const siteList = el("div", { style: "margin-top:6px" },
    sites.auto.length ? el("div", { class: "small muted" }, "Send for alvor:") : null,
    ...sites.auto.map((src) => el("label", { class: "check" },
      el("input", { type: "checkbox", checked: sites.live.has(src.name), disabled: !edit, onchange: async (e) => {
        e.target.checked = sites.live.has(src.name);
        await setLiveSource(src, !sites.live.has(src.name));
        openSendingSheet();
      } }), el("span", { translate: "no" }, src.landlord || src.name))),
    sites.manual.length ? el("div", { class: "small muted", style: "margin-top:8px" }, "Kun push, du søger selv:") : null,
    sites.manual.length ? el("ul", { class: "plain-list small muted", translate: "no", style: "gap:2px" }, ...sites.manual.map((m) => el("li", {}, m))) : null);
  const fixBtn = (route) => el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: () => { sheet.close(); showTab(route); } }, "Ret");
  const mark = (x) => x.info ? "i" : x.ok === true ? "✓" : x.ok === false ? "✗" : "?";
  const cls = (x) => x.info ? (x.ok ? "off" : "warn") : x.ok === true ? "ok" : x.ok === false ? "bad" : "warn";
  const row = (x) => el("li", {}, el("span", { class: `n ${cls(x)}`, "aria-hidden": "true" }, mark(x)),
    el("div", {}, el("div", { class: "row-head" }, el("strong", {}, x.title), x.fix && edit && x.ok !== true ? fixBtn(x.fix) : x.fix && x.info && edit ? fixBtn(x.fix) : null),
      el("div", { class: "muted" }, x.text),
      x.key === "active" && edit ? activeBox : x.key === "dry" && edit && !o.force_dry_run ? dryBox : x.key === "sites" && (sites.auto.length || sites.manual.length) ? siteList : null));
  const missing = blocking(items);
  const summary = missing.length
    ? `Agenten søger ikke automatisk endnu. ${missing.length === 1 ? "Ét punkt mangler" : `${missing.length} punkter mangler`}; indtil da får du en push og søger selv.`
    : `Klar. Agenten søger automatisk på ${plural(items.find((x) => x.key === "sites").auto.filter((s) => sites.live.has(s.name)).length, "hjemmeside", "hjemmesider")}. Andre steder får du en push og søger selv.`;
  openSheet("Klar til at søge?", [
    el("p", { class: `notice ${missing.length ? "" : "good"}`, style: "margin:0" }, summary),
    el("ol", { class: "layers" }, ...items.filter((x) => !x.info).map(row)),
    el("h3", { class: "sheet-h", style: "margin:0" }, "Grænser"),
    el("ol", { class: "layers" }, ...items.filter((x) => x.info).map(row)),
    el("p", { class: "muted small", style: "margin:0" }, "Før hver afsendelse læser agenten annoncesiden igen og stopper med en push ved captcha eller en ændret formular."),
  ], [el("button", { class: "btn", type: "button", "data-ro-ok": true, onclick: () => sheet.close() }, "Luk")]);
}

async function setDryRun(on) {
  if (!on && !(await ask("Slå prøvekørsel fra? Hjemmesider med “Send for alvor” kan så sende rigtige ansøgninger.", { ok: "Slå prøvekørsel fra", danger: true }))) return false;
  const p = currentProfile();
  p.limits = { ...p.limits, dry_run: on };
  return saveSetting("profile", p, $("toast"));
}
async function setLiveSource(src, on) {
  if (on && !(await ask(`Tillad rigtige ansøgninger til ${src.landlord || src.name}? (Prøvekørsel skal også være slået fra.)`, { ok: "Tillad", danger: true }))) return false;
  const p = currentProfile();
  const set = new Set(p.limits?.live_sources || []);
  if (on) set.add(src.name); else set.delete(src.name);
  p.limits = { ...p.limits, live_sources: [...set] };
  return saveSetting("profile", p, $("toast"));
}

async function setStatus(l, status) {
  try {
    await api("/listings/status", { method: "POST", body: { source: l.source, id: l.id, status: status || null } });
    toast("Status gemt");
    await load();
    return true;
  } catch (e) {
    toast(`Status blev ikke gemt: ${e.message}`);
    return false;
  }
}
function statusSelect(l) {
  const select = el("select", { "aria-label": "Udlejers svar", onchange: (ev) => setStatus(l, ev.target.value) },
    ...Object.entries(LANDLORD).map(([v, t]) => el("option", { value: v }, v ? t : "Intet svar endnu")));
  select.value = l.landlord_status || "";
  return select;
}

const NEEDS_YOU = ["match", "stopped", "submit_failed"];
function renderNeeds(o) {
  const since = Date.now() - 7 * 86_400_000;
  const apply = o.listings.filter((l) => NEEDS_YOU.includes(l.outcome) && !l.landlord_status && !l.dismissed && Date.parse(l.detected_at || l.updated_at) > since);
  const broken = o.active.filter(isBroken);
  const soon = (o.viewings || []).filter((v) => { const t = Date.parse(v.viewing_at) - Date.now(); return t > 0 && t < 2 * 86_400_000; });
  const items = [
    ...soon.map((v) => el("li", {}, icon("calendar"), el("div", { class: "what" },
      el("strong", { translate: "no" }, v.address || v.title || v.listing_id),
      el("span", { class: "muted" }, `Fremvisning ${new Date(v.viewing_at).toLocaleString(LOCALE, { weekday: "long", hour: "2-digit", minute: "2-digit" })}`)),
      v.url ? el("a", { class: "btn small", href: v.url, target: "_blank", rel: "noopener" }, "Åbn annoncen") : null,
      el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: () => downloadIcs(v) }, "Tilføj til kalender"))),
    ...apply.slice(0, 6).map((l) => el("li", {}, icon("alert"), el("div", { class: "what" },
      el("strong", { translate: "no" }, l.title || l.address || l.id),
      el("span", { class: "muted" }, l.outcome === "match" ? "Søg selv: hjemmesiden sender ikke automatisk" : l.outcome === "stopped" ? "Søg selv: agenten stoppede (fx captcha)" : "Søg selv: afsendelsen fejlede")),
      el("a", { class: "btn small primary", href: l.url, target: "_blank", rel: "noopener" }, "Åbn annoncen"),
      READONLY ? null : el("button", { class: "btn small", type: "button", onclick: () => setStatus(l, "applied_manually") }, "Jeg har søgt"))),
    ...(o.push_error || o.push_waiting ? [el("li", {}, icon("bell"), el("div", { class: "what" },
      el("strong", {}, "Push kommer ikke frem"),
      o.push_error ? el("span", { class: "muted" }, o.push_error.text) : null,
      o.push_waiting ? el("span", { class: "muted", style: "display:block" }, `${o.push_waiting} push venter og sendes igen hvert minut`) : null),
      el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: () => showTab("settings/notify") }, "Se notifikationer"))] : []),
    ...broken.map((a) => el("li", {}, icon("alert"), el("div", { class: "what" },
      el("strong", { translate: "no" }, a.landlord), el("span", { class: "muted" }, `Hjemmesiden fejler: ${a.failures} fejl i træk`)),
      el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: () => showTab("settings/sources") }, "Se hjemmesider"))),
  ];
  $("needs").replaceChildren(items.length ? el("div", { class: "needs" }, el("h2", {}, `Kræver dig (${items.length})`), el("ul", {}, ...items)) : "");
}

const outcomeIn = (...kinds) => (l) => !l.dismissed && kinds.includes(l.outcome);
const FEED_FILTERS = [
  ["relevant", "Relevante", outcomeIn("submitted", "dry_run", "match", "stopped", "submit_failed")],
  ["starred", "★ Stjernemarkerede", (l) => !!l.starred],
  ["all", "Alle", (l) => !l.dismissed],
  ["submitted", "Søgt", outcomeIn("submitted")],
  ["dry_run", "Ville søge", outcomeIn("dry_run")],
  ["match", "Søg selv", outcomeIn("match", "stopped")],
  ["skipped", "Sprunget over", outcomeIn("filtered", "low_score", "skipped")],
  ["error", "Fejl", outcomeIn("error", "submit_failed")],
  ["hidden", "Skjulte", (l) => !!l.dismissed],
];

/** Star or hide a listing (also by swiping a card right or left). Hiding can be undone from the toast. */
async function markListing(l, patch) {
  const before = { starred: l.starred, dismissed: l.dismissed };
  Object.assign(l, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ? 1 : 0])));
  renderFeed(); renderNeeds(state.overview);
  try {
    await api("/listings/mark", { method: "POST", body: { source: l.source, id: l.id, ...patch } });
  } catch (e) {
    Object.assign(l, before); renderFeed(); renderNeeds(state.overview);
    toast(`Kunne ikke gemme: ${e.message}`);
    return;
  }
  if (patch.dismissed) toast("Boligen er skjult", { label: tr("Fortryd"), onclick: () => markListing(l, { dismissed: false }) });
  else if (patch.starred) toast("Stjernemarkeret");
}

/** Swipe right to star, left to hide (touch only; buttons do the same with a mouse). */
function swipeable(card, l) {
  if (READONLY) return;
  let x0 = null, y0 = 0, dx = 0, id = null;
  card.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") return; x0 = e.clientX; y0 = e.clientY; dx = 0; id = e.pointerId; });
  card.addEventListener("pointermove", (e) => {
    if (x0 === null || e.pointerId !== id) return;
    dx = e.clientX - x0;
    if (Math.abs(e.clientY - y0) > Math.abs(dx) && Math.abs(dx) < 12) { x0 = null; return; } // a vertical scroll
    if (Math.abs(dx) > 12) { card.classList.add("swiping"); card.style.transform = `translateX(${dx}px)`; card.dataset.swipe = dx > 0 ? "star" : "hide"; }
  });
  const end = () => {
    if (x0 === null) return;
    x0 = null;
    card.classList.remove("swiping");
    card.style.transform = "";
    delete card.dataset.swipe;
    if (dx > 90) markListing(l, { starred: !l.starred });
    else if (dx < -90) markListing(l, { dismissed: true });
    if (Math.abs(dx) > 12) card.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true });
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
}
let feedFilter = (() => { try { return localStorage.getItem("bolig-feed") || "relevant"; } catch { return "relevant"; } })();
let feedLimit = 30;

/** Price check: rent per m² against the median for the postcode (or the postcodes around it), like src/price.ts. */
function priceCheck(l) {
  const ref = state.overview?.price_ref;
  if (!ref || !l.zip || !l.m2 || !l.rent || l.m2 <= 0) return null;
  const ppm = l.rent / l.m2;
  if (!(ppm >= 50 && ppm <= 600)) return null;
  const area = l.zip.slice(0, Math.max(1, l.zip.length - 2));
  const stat = ref.zip[l.zip] ?? ref.area[area];
  if (!stat) return null;
  const pct = Math.round((ppm / stat.median - 1) * 100);
  return { ppm: Math.round(ppm), typical: stat.median, count: stat.count, where: ref.zip[l.zip] ? l.zip : area + "x".repeat(l.zip.length - area.length),
    pct, level: pct <= -10 ? "under" : pct >= 10 ? "over" : "typical" };
}
const priceLevel = (c) => c.level === "under" ? `${-c.pct} % under normalen` : c.level === "over" ? `${c.pct} % over normalen` : "Normal pris";
/** "176 kr. pr. m² (typisk 200 kr. i 2100, 14 boliger)" */
const priceDetail = (c) => `${kr(c.ppm)} pr. m² (typisk ${kr(c.typical)} i ${c.where}, ${c.count} boliger)`;
function priceTag(l) {
  const c = priceCheck(l);
  return c ? el("span", { class: `price-check ${c.level}`, title: tr(priceDetail(c)) }, priceLevel(c)) : null;
}

function listingFacts(l) {
  return [l.m2 ? `${l.m2} m²` : null, l.rooms ? `${l.rooms} ${tr("vær.")}` : null, [l.zip, l.city].filter(Boolean).join(" ") || null].filter(Boolean).join(" · ");
}
function priceNode(l) {
  const total = l.total_rent ?? null, price = total ?? l.rent;
  if (price === null || price === undefined) return el("div", { class: "price" }, el("small", {}, "Husleje ukendt"));
  return el("div", { class: "price" }, kr(price), el("small", {}, total !== null ? " / md. i alt" : " / md. + aconto"));
}
function stateLine(l) {
  const parts = [outcomeBadge(l.outcome)];
  if (l.outcome === "submitted") parts.push(el("span", { class: "muted" }, l.seconds ? `${Math.round(l.seconds)} sek. efter opdagelse` : when(l.submitted_at)));
  else if (l.reason && ["filtered", "low_score", "stopped", "skipped", "error", "submit_failed"].includes(l.outcome)) parts.push(el("span", { class: "muted", translate: "no" }, l.reason.length > 90 ? l.reason.slice(0, 87) + "…" : l.reason));
  if (l.landlord_status) parts.push(el("span", { class: "badge" }, LANDLORD[l.landlord_status] || l.landlord_status));
  return parts;
}
function photo(l, cls) {
  const ph = el("div", { class: cls || "photo" }, icon("home"));
  if (l.image) {
    const img = el("img", { src: l.image, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    ph.prepend(img);
    img.addEventListener("load", () => ph.querySelector("svg")?.remove());
  }
  return ph;
}
/**
 * When the agent found the listing, as a short label: minutes under an hour ("12 min."), hours up to
 * and including 24 hours ("3 t."),
 * then days up to 30 ("4 dage"), then the date ("12. okt."). Fresh (≤ 24 hours) is marked as such.
 */
function foundLabel(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const hours = Math.max(0, (now - t) / 3_600_000);
  const full = new Date(t).toLocaleString(LOCALE, { dateStyle: "long", timeStyle: "short" });
  if (hours < 1) { const min = Math.floor(hours * 60); return { text: min < 1 ? "< 1 min." : `${min} min.`, fresh: true, full }; }
  if (hours <= 24) return { text: `${Math.floor(hours)} t.`, fresh: true, full };
  const days = Math.floor(hours / 24);
  if (days <= 30) return { text: `${days} ${days === 1 ? "dag" : "dage"}`, fresh: false, full };
  const d = new Date(t);
  const opts = d.getFullYear() === new Date(now).getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" };
  return { text: d.toLocaleDateString(LOCALE, opts), fresh: false, full };
}
function foundBadge(l, onPhoto) {
  const f = foundLabel(l.detected_at || l.updated_at);
  if (!f) return null;
  return el("span", { class: `found${f.fresh ? " fresh" : ""}${onPhoto ? " on-photo" : ""}`, title: `${tr("Fundet")} ${f.full}`, "aria-label": `${tr("Fundet")} ${f.full}` },
    el("span", { "aria-hidden": "true" }, f.text));
}

/**
 * "Ny" on listings you have not seen yet, remembered per device (localStorage) and per mode.
 * A card counts as seen once at least half of it has been on screen, or when you open it. The
 * label stays while the page is open, so you see it, and is gone the next time you come back.
 * On the first visit, listings found more than a day before count as seen, so not everything is new.
 */
const SEEN_KEY = `bolig-seen-${MODE}`;
const seenKey = (l) => `${l.source}:${l.id}`;
const seen = (() => {
  let data = null;
  try { data = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); } catch { /* ignore */ }
  if (!data || typeof data.since !== "string" || !Array.isArray(data.keys)) data = { since: new Date(Date.now() - 86_400_000).toISOString(), keys: [] };
  return { since: Date.parse(data.since), keys: new Set(data.keys), showing: new Set() };
})();
function saveSeen() {
  // Only keep what is still listed, so the list does not grow forever.
  const listed = new Set((state.overview?.listings || []).map(seenKey));
  const keys = listed.size ? [...seen.keys].filter((k) => listed.has(k)) : [...seen.keys];
  try { localStorage.setItem(SEEN_KEY, JSON.stringify({ since: new Date(seen.since).toISOString(), keys: keys.slice(-3000) })); } catch { /* per-device convenience only */ }
}
function isNew(l) {
  const k = seenKey(l);
  if (seen.showing.has(k)) return true;
  return !seen.keys.has(k) && Date.parse(l.detected_at || l.updated_at) > seen.since;
}
function markSeen(l, now) {
  const k = seenKey(l);
  if (seen.keys.has(k)) return;
  seen.keys.add(k);
  if (now) seen.showing.delete(k); else seen.showing.add(k);
  saveSeen();
}
const seenObserver = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting && e.target._listing) { markSeen(e.target._listing, false); seenObserver.unobserve(e.target); }
}, { threshold: 0.5 }) : null;
// Leaving the page (another app, another tab) ends the visit: next time, what you saw is no longer new.
document.addEventListener("visibilitychange", () => { if (document.hidden) seen.showing.clear(); });
function newTag(onPhoto) {
  return el("span", { class: `new-tag${onPhoto ? " on-photo" : ""}`, title: "Ny bolig, du ikke har set før" }, "Ny");
}

function listingCard(l) {
  const ph = l.image ? photo(l) : null;
  const fresh = isNew(l);
  if (ph) ph.append(foundBadge(l, true) || "", fresh ? newTag(true) : "");
  const score = l.score !== null && l.score !== undefined ? el("span", { class: "score-chip", title: "LLM-score fra 0 til 100" }, `Score ${l.score}`) : null;
  const corner = el("span", { class: "corner" }, ph || !fresh ? null : newTag(false), score, ph ? null : foundBadge(l, false));
  const open = el("button", { type: "button", class: "open", "data-ro-ok": true, onclick: () => { markSeen(l, true); card.querySelectorAll(".new-tag").forEach((n) => n.remove()); openListing(l); }, "aria-label": `${tr("Detaljer")}: ${l.title || l.address || l.id}` }, ph,
    el("div", { class: "body" }, el("div", { class: "price-row" }, priceNode(l), corner),
      priceTag(l),
      el("div", { class: "title", translate: "no" }, l.title || l.address || l.id),
      el("div", { class: "where", translate: "no" },
        l.zip || l.city ? el("span", { class: "plate" }, [l.zip, l.city].filter(Boolean).join(" ")) : null,
        l.m2 ? el("span", { class: "size" }, `${l.m2} m²`) : null,
        l.rooms ? el("span", { class: "size" }, `${l.rooms} ${tr("vær.")}`) : null),
      el("div", { class: "when" }, l.available_from ? `Ledig fra ${displayDate(l.available_from)}` : `Opdaget ${ago(l.detected_at || l.updated_at)}`)));
  const act = NEEDS_YOU.includes(l.outcome) && !l.landlord_status ? el("a", { class: "btn small primary", href: l.url, target: "_blank", rel: "noopener" }, "Åbn annoncen") : null;
  const marks = READONLY ? null : el("div", { class: "marks" },
    el("button", { class: `btn small icon-btn${l.starred ? " on" : ""}`, type: "button", "aria-pressed": String(!!l.starred), title: l.starred ? "Fjern stjerne" : "Stjernemarkér",
      "aria-label": l.starred ? "Fjern stjerne" : "Stjernemarkér", onclick: () => markListing(l, { starred: !l.starred }) }, l.starred ? "★" : "☆"),
    el("button", { class: "btn small icon-btn", type: "button", title: l.dismissed ? "Vis igen" : "Skjul", "aria-label": l.dismissed ? "Vis igen" : "Skjul",
      onclick: () => markListing(l, { dismissed: !l.dismissed }) }, l.dismissed ? "↺" : "×"));
  const card = el("article", { class: `lcard${l.starred ? " starred" : ""}` }, open, el("div", { class: "state" }, ...stateLine(l), act, marks));
  swipeable(card, l);
  if (fresh && seenObserver && !seen.keys.has(seenKey(l))) { card._listing = l; seenObserver.observe(card); }
  return card;
}

function renderFeed() {
  const o = state.overview;
  if (!o) return;
  const groups = Object.fromEntries(FEED_FILTERS.map(([k, , g]) => [k, g]));
  if (!(feedFilter in groups)) feedFilter = "relevant";
  const count = (k) => o.listings.filter(groups[k]).length;
  $("feed-filter").replaceChildren(...FEED_FILTERS.map(([k, label]) => el("button", { class: "chip", type: "button", "aria-pressed": String(k === feedFilter), "data-ro-ok": true,
    onclick: () => { feedFilter = k; feedLimit = 30; try { localStorage.setItem("bolig-feed", k); } catch { /* ignore */ } renderFeed(); } },
    label, el("span", { class: "n" }, String(count(k))))));
  const rows = o.listings.filter(groups[feedFilter])
    .sort((a, b) => Date.parse(b.detected_at || b.updated_at) - Date.parse(a.detected_at || a.updated_at));
  if (!rows.length) {
    const noSites = !o.active.length;
    $("feed").replaceChildren(el("div", { class: "empty" }, icon("home"),
      el("h3", {}, o.listings.length ? "Ingen boliger i dette filter" : noSites ? "Du følger ingen hjemmesider endnu" : "Ingen boliger endnu"),
      el("p", {}, o.listings.length ? "Vælg et andet filter ovenfor." : noSites ? "Vælg de udlejere, du vil følge, så dukker nye boliger op her." : "Agenten tjekker dine hjemmesider hvert minut. Nye boliger dukker op her."),
      !o.listings.length && !READONLY ? el("div", { class: "actions", style: "justify-content:center" },
        noSites ? el("button", { class: "btn primary", type: "button", onclick: () => showTab("settings/sources") }, "Vælg hjemmesider") : null,
        el("button", { class: "btn", type: "button", onclick: openWizard }, "Start opsætningsguiden")) : null));
    return;
  }
  $("feed").replaceChildren(...rows.slice(0, feedLimit).map(listingCard),
    rows.length > feedLimit ? el("div", { class: "empty", style: "border-style:solid;padding:12px" },
      el("button", { class: "btn", type: "button", "data-ro-ok": true, onclick: () => { feedLimit += 30; renderFeed(); } }, `Vis flere (${rows.length - feedLimit} mere)`)) : null);
}

/**
 * The listing sheet: the photo as a hero with the street sign laid on it, then the price, the
 * key facts, the agent's verdict (score against your threshold, your wishes), your own status as
 * one-tap buttons, and the agent's history. Opened from a card, the map and the event list.
 */
async function openListing(l) {
  const timeline = el("ol", { class: "timeline" }, el("li", { class: "muted" }, "Henter forløbet…"));
  const wishBox = el("div", { class: "ls-sec", hidden: true });
  const place = [l.zip, l.city].filter(Boolean).join(" ");
  const plate = place ? el("span", { class: "plate", translate: "no" }, place) : null;
  const close = el("button", { class: "ls-close", type: "button", "aria-label": "Luk", "data-ro-ok": true, onclick: () => sheet.close() }, icon("x"));
  const found = foundLabel(l.detected_at || l.updated_at);
  const landlord = state.overview?.active?.find((a) => a.source === l.source)?.landlord || l.source;

  // Hero: the photo with the sign on it, or a quiet band with the sign when there is no photo.
  const hero = l.image
    ? el("div", { class: "ls-hero" }, photo(l, "ls-photo"), close, plate)
    : el("div", { class: "ls-hero bare" }, plate || el("span"), close);

  // Price: the big number, what it covers, and how it compares.
  const total = l.total_rent ?? null, price = total ?? l.rent;
  const aconto = total !== null && l.rent ? total - l.rent : null;
  const pc = priceCheck(l);
  const priceBlock = el("div", { class: "ls-price" },
    price == null ? el("span", { class: "big muted" }, "Husleje ukendt")
      : el("span", { class: "big" }, kr(price), el("small", {}, total !== null ? " / md. i alt" : " / md. + aconto")),
    aconto > 0 ? el("span", { class: "muted small" }, `${kr(l.rent)} ${tr("husleje")} + ${kr(aconto)} ${tr("aconto")}`) : null,
    pc ? el("span", { class: "ls-pc" }, el("span", { class: `price-check ${pc.level}` }, priceLevel(pc)), " ", el("span", { class: "muted small" }, priceDetail(pc))) : null);

  // "19. dec. 2026": short enough for a fact box.
  const shortDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }); };
  // Key facts, label under the value.
  const fact = (value, label) => value ? el("div", { class: "ls-fact" }, el("strong", { translate: "no" }, value), el("span", {}, label)) : null;
  const facts = el("div", { class: "ls-facts" },
    fact(l.m2 ? `${l.m2} m²` : null, "Størrelse"),
    fact(l.rooms ? String(l.rooms) : null, "Værelser"),
    fact(l.available_from ? shortDate(l.available_from) : null, "Ledig fra"));

  const mapLink = l.address || place ? el("a", { class: "ls-link", href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.address, place].filter(Boolean).join(", "))}`,
    target: "_blank", rel: "noopener noreferrer" }, icon("pin"), "Vis på kort") : null;
  const head = el("div", { class: "ls-sec ls-head" },
    el("h2", { id: "sheet-title", translate: "no" }, l.title || l.address || l.id),
    l.address && l.address !== l.title ? el("p", { class: "ls-addr", translate: "no" }, l.address) : null,
    el("p", { class: "ls-meta muted small" }, el("span", { translate: "no" }, landlord),
      found ? el("span", { title: `${tr("Fundet")} ${found.full}` }, `${tr("Fundet")} ${when(l.detected_at || l.updated_at)}`) : null, mapLink),
    priceBlock, facts.childElementCount ? facts : null);
  facts.style.setProperty("--n", String(facts.childElementCount || 1));

  // The agent's verdict: outcome, score against the threshold for applying, and why.
  const minScore = state.settings?.profile?.value?.search?.min_score ?? 70;
  const meter = l.score != null ? el("div", { class: "ls-score" },
    el("div", { class: "ls-score-n" }, el("strong", {}, String(l.score)), el("span", { class: "muted" }, " / 100")),
    el("div", { class: "ls-meter", role: "img", "aria-label": `${tr("Score")} ${l.score} ${tr("af 100. Søger automatisk fra")} ${minScore}` },
      el("span", { class: `fill${l.score >= minScore ? " pass" : ""}`, style: `width:${Math.max(0, Math.min(100, l.score))}%` }),
      el("span", { class: "mark", style: `left:${minScore}%`, title: `${tr("Søger automatisk fra")} ${minScore}` })),
    el("span", { class: "muted small" }, `${tr("Søger automatisk fra")} ${minScore}`)) : null;
  const verdict = el("div", { class: "ls-sec" }, el("h3", { class: "sheet-h" }, "Agentens vurdering"),
    el("div", { class: "actions" }, ...stateLine(l).slice(0, 1),
      l.outcome === "submitted" && l.seconds ? el("span", { class: "muted small" }, `${Math.round(l.seconds)} sek. efter opdagelse`) : null),
    meter,
    l.reason ? el("p", { class: "ls-reason", translate: "no" }, l.reason) : null);

  // Your own status: one tap, saved at once.
  const statusRow = READONLY ? null : el("div", { class: "chips ls-status", role: "group", "aria-label": "Udlejers svar" });
  const drawStatus = () => statusRow?.replaceChildren(...Object.entries(LANDLORD).map(([v, t]) =>
    el("button", { type: "button", class: "chip", "aria-pressed": String((l.landlord_status || "") === v),
      onclick: async () => { const prev = l.landlord_status; l.landlord_status = v || null; drawStatus(); if (!(await setStatus(l, v))) { l.landlord_status = prev; drawStatus(); } } },
      v ? t : "Intet svar endnu")));
  drawStatus();

  openSheet(l.title || l.address || l.id, [
    hero, head, verdict, wishBox,
    statusRow ? el("div", { class: "ls-sec" }, el("h3", { class: "sheet-h" }, "Udlejers svar"), statusRow) : null,
    el("div", { class: "ls-sec" }, el("h3", { class: "sheet-h" }, "Forløb"), timeline),
  ], [el("a", { class: "btn primary ls-main", href: l.url, target: "_blank", rel: "noopener" }, icon("ext"), "Åbn annoncen"),
    canSendNow(l) ? el("button", { class: "btn", type: "button", onclick: () => sendNow(l) }, "Send ansøgning nu") : null,
    READONLY ? null : el("button", { class: `btn icon-label${l.starred ? " on" : ""}`, type: "button", "aria-pressed": String(!!l.starred),
      onclick: () => { sheet.close(); markListing(l, { starred: !l.starred }); } }, icon("star"), l.starred ? "Fjern stjerne" : "Stjernemarkér"),
    READONLY ? null : el("button", { class: "btn icon-label", type: "button", onclick: () => { sheet.close(); markListing(l, { dismissed: !l.dismissed }); } },
      icon("hide"), l.dismissed ? "Vis igen" : "Skjul"),
  ].filter(Boolean), { titleNoTr: true, noHead: true, cls: "listing" });
  try {
    const events = await api(`/listing?source=${encodeURIComponent(l.source)}&id=${encodeURIComponent(l.id)}`);
    timeline.replaceChildren(...(events.length ? events : []).map((e) => {
      const d = e.data || {};
      const proposal = d.proposal;
      return el("li", {}, el("div", { class: "actions" }, el("strong", {}, when(e.at)), outcomeBadge(e.kind),
          d.seconds !== undefined ? el("span", { class: "muted" }, `${Math.round(d.seconds)} sek. efter opdagelse`) : null),
        d.summary ? el("div", { class: "preview small", translate: "no" }, d.summary.join("\n")) : null,
        proposal ? el("div", {}, el("p", {}, `LLM-forslag (${proposal.confidence}/100): ${proposal.purpose}`),
          ...(proposal.problems || []).map((x) => el("p", { class: "errors" }, x)),
          proposal.summary?.length ? el("div", { class: "preview small", translate: "no" }, proposal.summary.join("\n")) : null,
          el("details", {}, el("summary", {}, "Tekniske detaljer"), el("pre", { class: "preview small", translate: "no" }, JSON.stringify(proposal.submit, null, 2)))) : null);
    }));
    if (!events.length) timeline.replaceChildren(el("li", { class: "muted" }, "Ingen hændelser endnu."));
    const wishes = [...events].reverse().find((e) => Array.isArray(e.data?.wishes) && e.data.wishes.length)?.data.wishes;
    if (wishes) {
      const mark = { yes: ["✓", "Opfyldt"], no: ["✗", "Ikke opfyldt"], unknown: ["?", "Ukendt"] };
      wishBox.hidden = false;
      wishBox.replaceChildren(el("h3", { class: "sheet-h" }, "Dine ønsker"),
        el("ul", { class: "wish-results" }, ...wishes.map((w) => {
          const [sym, label] = mark[w.met] || mark.unknown;
          return el("li", { class: `w-${w.met}` }, el("span", { class: "tick", "aria-label": label, title: label }, sym),
            el("span", {}, el("span", { translate: "no" }, w.wish), w.note ? el("span", { class: "muted", translate: "no" }, ` · ${w.note}`) : null));
        })));
    }
  } catch (e) {
    timeline.replaceChildren(el("li", { class: "errors" }, `Kunne ikke hente forløbet: ${e.message}`));
  }
}

/** The user approves one listing that the agent did not send (dry run or a low score). Same path as the push button. */
function canSendNow(l) {
  if (READONLY || MODE !== "live" || l.submitted_at || !["dry_run", "low_score"].includes(l.outcome)) return false;
  const src = state.settings && currentSources().find((x) => x.name === l.source);
  return !!src && src.submit?.mode === "http" && !submitProblem(src);
}
async function sendNow(l) {
  if (!(await ask("Agenten sender din egen ansøgningstekst til denne bolig nu, også selvom prøvekørsel er slået til. Den tjekker annoncesiden igen først og stopper ved captcha eller en ændret formular.",
    { ok: "Send ansøgning", title: "Send ansøgning nu?" }))) return;
  try {
    const r = await api("/apply-now", { method: "POST", body: { source: l.source, id: l.id } });
    toast(r.ok ? "Agenten sender ansøgningen nu. Du får en push, når den er sendt." : (r.errors || [r.message]).join("; "));
  } catch (e) { toast(`Kunne ikke starte: ${e.message}`); }
}

/** "Jeg har fundet en bolig": turn the agent off and list what is still open, so you can withdraw. */
function openFoundHome() {
  const o = state.overview;
  if (!o) return;
  const open = o.listings.filter((l) => l.landlord_status === "viewing" || l.landlord_status === "offer" || l.landlord_status === "applied_manually"
    || (l.outcome === "submitted" && !l.landlord_status));
  const viewings = o.viewings || [];
  openSheet("Tillykke med boligen!", [
    el("p", { style: "margin:0" }, "Slå agenten fra, så den ikke søger flere boliger. Den trækker ikke selv ansøgninger tilbage, så meld fra hos udlejerne via linkene herunder."),
    viewings.length ? el("div", {}, el("h3", { class: "small muted", style: "margin:0 0 6px" }, "Kommende fremvisninger"),
      el("ul", { class: "plain-list" }, ...viewings.map((v) => el("li", {}, el("span", { translate: "no" }, `${when(v.viewing_at)} · ${v.address || v.title || v.listing_id}`),
        v.url ? el("a", { href: v.url, target: "_blank", rel: "noopener" }, " Åbn") : null)))) : null,
    el("div", {}, el("h3", { class: "small muted", style: "margin:0 0 6px" }, `Åbne ansøgninger (${open.length})`),
      open.length ? el("ul", { class: "plain-list" }, ...open.map((l) => el("li", {}, el("span", { translate: "no" }, l.title || l.address || l.id), " ",
        el("span", { class: "badge" }, LANDLORD[l.landlord_status] || "Søgt"), " ", el("a", { href: l.url, target: "_blank", rel: "noopener" }, "Åbn"))))
        : el("p", { class: "muted", style: "margin:0" }, "Ingen åbne ansøgninger.")),
  ], [
    el("button", { class: "btn", type: "button", "data-ro-ok": true, onclick: () => sheet.close() }, "Ikke nu"),
    o.enabled && !READONLY ? el("button", { class: "btn primary", type: "button", onclick: async () => {
      try { await api("/switch", { method: "POST", body: { enabled: false } }); } catch (e) { toast(`Kunne ikke gemme: ${e.message}`); return; }
      sheet.close(); toast("Agenten er slået fra. Held og lykke med flytningen!"); load().catch(showLoadError);
    } }, "Slå agenten fra") : null,
  ].filter(Boolean));
}

// ---------------------------------------------------------------- applications board
function renderBoard(o) {
  const cols = [
    ["Søgt", (l) => l.landlord_status === "applied_manually" || (l.outcome === "submitted" && !l.landlord_status)],
    ["Fremvisning", (l) => l.landlord_status === "viewing"],
    ["Tilbud", (l) => l.landlord_status === "offer"],
    ["Afslag og takket nej", (l) => ["rejected", "declined"].includes(l.landlord_status)],
  ];
  $("board").replaceChildren(...cols.map(([label, test]) => {
    const rows = o.listings.filter(test);
    return el("div", { class: "col" }, el("h3", {}, label, el("span", { class: "n" }, String(rows.length))),
      rows.length ? null : el("p", { class: "muted none" }, "Ingen endnu."),
      ...rows.slice(0, 40).map((l) => el("div", { class: "mini" },
        el("a", { href: "#", translate: "no", onclick: (e) => { e.preventDefault(); openListing(l); } }, l.title || l.address || l.id),
        el("span", { class: "muted", translate: "no" }, [kr(l.total_rent ?? l.rent), listingFacts(l)].filter((x) => x && x !== "–").join(" · ")),
        el("span", { class: "muted" }, when(l.landlord_status_at || l.submitted_at || l.detected_at)),
        READONLY ? null : statusSelect(l))));
  }));
}

/** The Aktiv switch (header and the "Klar til at søge?" sheet). Returns whether it changed. */
async function setEnabled(enabled) {
  const box = $("enabled");
  box.checked = !enabled;
  if (MODE === "live" && !enabled
    && !(await ask("Slå Lejebolig agent fra? Agenten holder op med at tjekke hjemmesiderne, og der sendes hverken ansøgninger eller push.", { ok: "Slå fra", danger: true }))) return false;
  try { await api("/switch", { method: "POST", body: { enabled } }); } catch (e) { toast(`Kunne ikke gemme: ${e.message}`); return false; }
  box.checked = enabled;
  if (state.overview) { state.overview.enabled = enabled; renderStatus(state.overview); }
  $("enabled-label").textContent = tr(enabled ? "Aktiv" : "Slået fra");
  const where = MODE === "live" ? "" : ` (kun ${MODE === "demo" ? "demo" : "test"})`;
  toast(tr(enabled ? "Lejebolig agent er slået til" : "Lejebolig agent er slået fra") + tr(where));
  return true;
}
$("enabled").addEventListener("change", (ev) => setEnabled(ev.target.checked));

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
// Copenhagen neighbourhoods as postcode ranges: tap instead of typing postcodes.
// [name, postcodes, approximate centre, radius in metres for the map]
const DK_AREAS = [["Indre By", "1000-1499", [55.6795, 12.5780], 1300], ["Vesterbro", "1500-1799", [55.6690, 12.5500], 1100],
  ["Frederiksberg", "1800-2000", [55.6790, 12.5300], 1500], ["Østerbro", "2100", [55.7060, 12.5800], 1400], ["Nørrebro", "2200", [55.6960, 12.5440], 1200],
  ["Amager", "2300", [55.6550, 12.6000], 2200], ["Nordvest", "2400", [55.7070, 12.5300], 1100], ["Sydhavn og Sydvest", "2450", [55.6500, 12.5350], 1300],
  ["Valby", "2500", [55.6630, 12.5050], 1400], ["Brønshøj og Vanløse", "2700-2720", [55.6950, 12.4900], 1800]];

/** Postcode chips that edit a comma-separated input. Only for Denmark. */
function areaChips(input, country, onchange) {
  if (country && country !== "dk") return null;
  const box = el("div", { class: "area-chips", role: "group", "aria-label": "Bydele" });
  const chip = (name, zip, on) => el("button", { type: "button", class: "chip", "aria-pressed": String(on), translate: "no", title: zip,
    onclick: () => {
      const now = list(input.value);
      input.value = (now.includes(zip) ? now.filter((z) => z !== zip) : [...now, zip]).join(", ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      onchange?.();
    } }, name);
  const draw = () => {
    const have = list(input.value);
    // Areas chosen on the map or typed in (e.g. Glostrup) get a chip too, named from the boundary file.
    const extra = have.filter((z) => !DK_AREAS.some((a) => a[1] === z));
    box.replaceChildren(...DK_AREAS.map(([name, zip]) => chip(name, zip, have.includes(zip))),
      ...extra.map((z) => chip(dkAreasData ? areaName(dkAreasData, z) : z, z, true)));
  };
  input.addEventListener("input", draw);
  draw();
  if (!dkAreasData) loadDkAreas().then(draw).catch(() => { /* chips keep the postcode as their name */ });
  return box;
}

// ---------------------------------------------------------------- map
// Leaflet and OpenStreetMap tiles, loaded only when a map is shown. Listing addresses are placed
// by the Worker (src/geo.ts, cached in D1); the browser only loads the map tiles.
const LEAFLET = {
  js: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH"],
  css: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H"],
};
let leafletLoading = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return (leafletLoading ??= new Promise((resolve, reject) => {
    const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: LEAFLET.css[0], integrity: LEAFLET.css[1], crossOrigin: "" });
    const js = Object.assign(document.createElement("script"), { src: LEAFLET.js[0], integrity: LEAFLET.js[1], crossOrigin: "" });
    js.onload = () => resolve(window.L);
    js.onerror = () => { leafletLoading = null; reject(new Error("kortet kunne ikke hentes")); };
    document.head.append(css, js);
  }));
}

let activeCache = { data: null, at: 0, loading: null };
function loadActive(force = false) {
  if (!force && activeCache.data && Date.now() - activeCache.at < 5 * 60_000) return Promise.resolve(activeCache.data);
  return (activeCache.loading ??= api("/active")
    .then((d) => { activeCache = { data: d, at: Date.now(), loading: null }; return d; })
    .catch((e) => { activeCache.loading = null; throw e; }));
}

// Danish postcode and municipality areas (public/geo/dk-areas.json, built by tools/build_dk_areas.py).
// Neighbouring areas share the exact same border points, so chosen areas can be merged.
let dkAreasLoading = null;
let dkAreasData = null;
function loadDkAreas() {
  return (dkAreasLoading ??= fetch("/geo/dk-areas.json").then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then((d) => {
    const ll = (polys) => polys.map((rings) => rings.map((ring) => ring.map(([x, y]) => [y, x])));
    const bbox = (polys) => polys.flat(2).reduce((b, [lat, lon]) => [Math.min(b[0], lat), Math.min(b[1], lon), Math.max(b[2], lat), Math.max(b[3], lon)], [90, 180, -90, -180]);
    const postcodes = d.postcodes.map(([code, name, polys]) => {
      const [lo, hi] = code.split("-").map(Number);
      const p = ll(polys);
      return { code, name, lo, hi: hi ?? lo, polys: p, box: bbox(p) };
    });
    return (dkAreasData = { postcodes, municipalities: d.municipalities.map(([name, polys]) => ({ name, polys: ll(polys) })), source: d.source });
  }).catch((e) => { dkAreasLoading = null; throw e; }));
}

const range = (pattern) => { const [a, b] = String(pattern).split("-").map(Number); return [a, b ?? a]; };
/** The postcode areas a pattern ("2100", "1800-2000") covers. */
function areasFor(dk, pattern) {
  const [a, b] = range(pattern);
  return Number.isFinite(a) ? dk.postcodes.filter((p) => p.lo <= b && p.hi >= a) : [];
}
function inRing([lat, lon], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function areaAt(dk, pt) {
  return dk.postcodes.find((p) => pt[0] >= p.box[0] && pt[0] <= p.box[2] && pt[1] >= p.box[1] && pt[1] <= p.box[3]
    && p.polys.some((rings) => inRing(pt, rings[0]) && !rings.slice(1).some((hole) => inRing(pt, hole))));
}
/** The outline of several areas as one: border pieces they share are left out. */
function areaOutline(areas) {
  const seen = new Map();
  for (const a of areas) for (const rings of a.polys) for (const ring of rings) {
    for (let i = 1; i < ring.length; i++) {
      const p = ring[i - 1], q = ring[i];
      const key = p[0] < q[0] || (p[0] === q[0] && p[1] <= q[1]) ? `${p}|${q}` : `${q}|${p}`;
      seen.set(key, seen.has(key) ? null : [p, q]);
    }
  }
  return [...seen.values()].filter(Boolean);
}
/** Rough size of a ring (degrees², enough to find an area's main shape). */
function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j][1] + ring[i][1]) * (ring[j][0] - ring[i][0]);
  return Math.abs(sum / 2);
}
/** The name for a chosen pattern: a Copenhagen neighbourhood, else the postcode's own name. */
function areaName(dk, pattern) {
  const known = DK_AREAS.find((a) => a[1] === pattern);
  if (known) return known[0];
  const hit = areasFor(dk, pattern);
  return hit.length === 1 ? hit[0].name : pattern;
}

const dark = () => themeIsDark();
const maps = {};
const zipCentres = {};
/** Shows a map in `id`: the open listings on the followed websites, and the chosen areas. With an input, a tap on the map chooses or removes an area. */
async function showMap(id, input = null) {
  const box = $(id);
  if (!box || box.offsetParent === null) return;
  let m = maps[id];
  if (!m) {
    try { await loadLeaflet(); } catch (e) { box.replaceChildren(el("div", { class: "chart-empty" }, "Kortet kunne ikke hentes. Tjek din forbindelse, og prøv igen.")); return; }
    const map = L.map(box, { scrollWheelZoom: false, tap: true, zoomControl: true, fadeAnimation: false }).setView([55.68, 12.565], 12);
    // OpenStreetMap tiles, toned down to grey in CSS (.leaflet-tile-pane), so the areas and listings stand out.
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Grænser: DAGI/SDFI',
    }).addTo(map);
    map.createPane("areas").style.zIndex = 380;
    map.createPane("borders").style.zIndex = 390;
    m = maps[id] = { map, context: L.layerGroup().addTo(map), areas: L.layerGroup().addTo(map), hover: L.layerGroup().addTo(map),
      dots: L.layerGroup().addTo(map), fitted: false, input: null, tries: 0 };
    map.on("click", (e) => { if (m.input && !READONLY) pickArea(m, e.latlng); });
    map.on("mousemove", (e) => hoverArea(m, e.latlng));
    map.on("mouseout", () => m.hover.clearLayers());
    loadDkAreas().then((dk) => {
      // Municipality borders as faint context lines.
      L.polyline(dk.municipalities.flatMap((x) => x.polys.flatMap((rings) => rings)), { pane: "borders", color: css("--muted"), weight: 1, opacity: 0.35, interactive: false }).addTo(m.context);
      drawAreas(m);
    }).catch(() => { /* no boundaries: circles are drawn instead */ });
  }
  if (input && m.input !== input) {
    m.input = input;
    input.addEventListener("input", () => { drawAreas(m); if (activeCache.data) drawActive(m, id); });
  }
  setTimeout(() => m.map.invalidateSize(), 60);
  m.areasReady = drawAreas(m);
  await m.areasReady;
  await drawActive(m, id);
}

/** The chosen areas: the profile's postcodes, or the form's while it is edited. */
const chosenZips = (m) => list(m.input ? m.input.value : (currentProfile().search?.zip_codes || []).join(","));

async function drawAreas(m) {
  const zips = chosenZips(m);
  const accent = css("--accent");
  let dk = null;
  try { dk = await loadDkAreas(); } catch { /* fall back to circles below */ }
  m.areas.clearLayers();
  let bounds = null;
  const country = currentProfile().country || "dk";
  for (const z of zips) {
    const areas = dk && country === "dk" ? areasFor(dk, z) : [];
    if (areas.length) {
      // One filled shape and one outline per chosen area: the postcodes inside it merge, and a
      // border shows where it meets another area.
      L.polygon(areas.flatMap((a) => a.polys), { pane: "areas", stroke: false, fillColor: accent, fillOpacity: 0.16, interactive: false }).addTo(m.areas);
      L.polyline(areaOutline(areas), { pane: "borders", color: accent, weight: 2.5, opacity: 0.9, lineCap: "round", interactive: false }).addTo(m.areas);
      const biggest = areas.flatMap((a) => a.polys).sort((p, q) => ringArea(q[0]) - ringArea(p[0]))[0];
      // The view fits each area's main shape, not its small islands far out (e.g. by Saltholm).
      const main = L.polygon(biggest).getBounds();
      bounds = bounds ? bounds.extend(main) : main;
      L.tooltip({ permanent: true, direction: "center", className: "area-label", interactive: false })
        .setLatLng(main.getCenter()).setContent(areaName(dk, z)).addTo(m.areas);
      continue;
    }
    // Outside Denmark (or without the boundary file): a circle at the postcode's centre.
    const known = DK_AREAS.find((a) => a[1] === z);
    if (!known && !(z.split("-")[0] in zipCentres)) {
      try { Object.assign(zipCentres, await api(`/geo/zip?codes=${encodeURIComponent(z.split("-")[0])}&country=${country}`)); } catch { continue; }
    }
    const c = known ? known[2] : zipCentres[z.split("-")[0]] && [zipCentres[z.split("-")[0]].lat, zipCentres[z.split("-")[0]].lon];
    if (c) L.circle(c, { radius: known ? known[3] : 900, color: accent, weight: 2, fillColor: accent, fillOpacity: 0.12 }).bindTooltip(known ? known[0] : z).addTo(m.areas);
  }
  m.areaBounds = bounds;
}

/** The area a tap or click hits: a Copenhagen neighbourhood as a whole, else the postcode area. */
function patternAt(dk, latlng) {
  const hit = areaAt(dk, [latlng.lat, latlng.lng]);
  if (!hit) return null;
  const nb = DK_AREAS.find(([, z]) => { const [a, b] = range(z); return hit.lo >= a && hit.hi <= b; });
  return nb ? { code: nb[1], name: nb[0] } : { code: hit.code, name: hit.name };
}

let hoverTimer = 0;
function hoverArea(m, latlng) {
  if (!m.input || READONLY || matchMedia("(pointer: coarse)").matches) return;
  if (Date.now() - hoverTimer < 60) return;
  hoverTimer = Date.now();
  loadDkAreas().then((dk) => {
    const p = patternAt(dk, latlng);
    if (m.hoverCode === p?.code) return;
    m.hoverCode = p?.code;
    m.hover.clearLayers();
    if (!p) return;
    const chosen = chosenZips(m).includes(p.code);
    L.polyline(areaOutline(areasFor(dk, p.code)), { pane: "borders", color: css("--text"), weight: 1.5, opacity: 0.6, dashArray: "4 4", interactive: false }).addTo(m.hover);
    L.tooltip({ direction: "top", offset: [0, -8], className: "area-hint" }).setLatLng(latlng)
      .setContent(`${p.name} · ${tr(chosen ? "klik for at fravælge" : "klik for at vælge")}`).addTo(m.hover);
  }).catch(() => {});
}

async function pickArea(m, latlng) {
  let code, name;
  try {
    const dk = await loadDkAreas();
    const p = (currentProfile().country || "dk") === "dk" ? patternAt(dk, latlng) : null;
    if (p) ({ code, name } = p);
  } catch { /* use the reverse look-up below */ }
  if (!code) {
    let r;
    try { r = await api(`/geo/reverse?lat=${latlng.lat.toFixed(5)}&lon=${latlng.lng.toFixed(5)}`); } catch (e) { toast(`Kunne ikke finde postnummeret: ${e.message}`); return; }
    if (!r.zip) { toast("Der er intet postnummer her"); return; }
    const area = DK_AREAS.find(([, z]) => zipMatches(r.zip, [z]));
    code = area ? area[1] : r.zip;
    name = area ? area[0] : r.area || r.zip;
  }
  const now = list(m.input.value);
  const on = !now.includes(code);
  m.input.value = (on ? [...now, code] : now.filter((z) => z !== code)).join(", ");
  m.input.dispatchEvent(new Event("input", { bubbles: true }));
  m.hoverCode = null;
  toast(`${name} (${code}) ${tr(on ? "er valgt" : "er fravalgt")}. ${tr("Husk at gemme.")}`);
}

/**
 * How a listing on the map compares with the hard criteria: "yes", "maybe" (a value the
 * criteria need is not known yet, typically the rent, which some list pages leave out) or "no".
 * Unlike hardMatch, an unknown value does not count as a match here, and what the agent
 * learned from the listing page (total rent, "filtered") is used when it has looked.
 */
// The agent's reason (agent/filters.py check_total) when heating and water are paid to the supplier.
const DIRECT_REASON = "varme og vand betales direkte til forsyningen";
function mapMatch(sx, l) {
  // No aconto, paid to the supplier: the total is unknown, so it might match (the agent does not apply by itself).
  const direct = l.utilities_direct || (l.outcome === "filtered" && (l.reason || "").startsWith(DIRECT_REASON));
  if (l.outcome === "filtered" && !direct) return { state: "no", why: [l.reason ? `${tr("Agenten sorterede den fra")}: ${l.reason}` : tr("Agenten sorterede den fra")] };
  const no = [], unknown = [];
  const zips = sx.zip_codes || [], areas = (sx.areas || []).filter(Boolean);
  if ((zips.length || areas.length) && !zipMatches(l.zip, zips) && !areaMatches(l, areas)) no.push(tr("uden for dine områder"));
  const check = (v, lo, hi, what, fmt) => {
    if (lo == null && hi == null) return;
    if (typeof v !== "number") { unknown.push(tr(what)); return; }
    if (lo != null && v < lo) no.push(`${tr(what)} ${fmt(v)} ${tr("under")} ${fmt(lo)}`);
    if (hi != null && v > hi) no.push(`${tr(what)} ${fmt(v)} ${tr("over")} ${fmt(hi)}`);
  };
  const m2 = (v) => `${v} m²`, n = (v) => String(v);
  check(l.m2, sx.min_m2, sx.max_m2, "størrelse", m2);
  check(l.rooms, sx.min_rooms, sx.max_rooms, "værelser", n);
  check(l.rent, sx.min_rent, sx.max_rent, "husleje", kr);
  if (sx.max_total_rent != null) {
    // The total incl. aconto when it is known. Else the rent alone can only rule a listing out:
    // under the limit it might still be over it once aconto is added, so it is "might match", not a match.
    if (typeof l.total_rent === "number") check(l.total_rent, null, sx.max_total_rent, "husleje i alt", kr);
    else if (typeof l.rent === "number") {
      if (l.rent > sx.max_total_rent) no.push(`${tr("husleje")} ${kr(l.rent)} ${tr("over")} ${kr(sx.max_total_rent)}`);
      else if (!direct) unknown.push(tr("aconto"));
    } else unknown.push(tr("husleje"));
  }
  if (no.length) return { state: "no", why: no };
  if (direct) return { state: "maybe", why: [], direct: true };
  if (unknown.length) return { state: "maybe", why: unknown };
  return { state: "yes", why: [] };
}

function popupFor(l, match) {
  const price = l.total_rent != null ? `${kr(l.total_rent)} ${tr("i alt pr. md.")}` : l.rent != null ? `${kr(l.rent)} ${tr(match.direct ? "pr. md. + varme og vand" : "+ aconto pr. md.")}` : tr("Husleje ukendt");
  const verdict = match.state === "yes" ? el("div", { class: "fit yes" }, "Passer til dine krav")
    : match.direct ? el("div", { class: "fit maybe" }, "Passer måske: varme og vand betales direkte til forsyningen, så den samlede husleje kendes ikke")
    : match.state === "maybe" ? el("div", { class: "fit maybe" }, `${tr("Passer måske")}: ${match.why.join(", ")} ${tr("kendes først på annoncesiden")}`)
    : el("div", { class: "fit no" }, `${tr("Passer ikke")}: ${match.why.join(", ")}`);
  return el("div", { class: "map-popup" },
    el("strong", { translate: "no" }, l.title || l.address || l.id),
    el("div", { translate: "no" }, [l.address, [l.zip, l.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")),
    el("div", {}, [price, l.m2 ? `${l.m2} m²` : null, l.rooms ? `${l.rooms} ${tr("vær.")}` : null].filter(Boolean).join(" · ")),
    el("div", { class: "muted", translate: "no" }, l.landlord || l.source),
    priceCheck(l) ? el("div", {}, el("span", { class: `price-check ${priceCheck(l).level}` }, priceLevel(priceCheck(l))), " ",
      el("span", { class: "muted" }, priceDetail(priceCheck(l)))) : null,
    verdict,
    l.approx ? el("div", { class: "muted" }, "Omtrentlig placering (postnummer)") : null,
    el("a", { href: l.url, target: "_blank", rel: "noopener" }, "Åbn annoncen"));
}

async function drawActive(m, id) {
  const legend = $(`${id}-legend`);
  if (legend) legend.textContent = tr("Henter boligerne på dine hjemmesider…");
  let d;
  try { d = await loadActive(m.tries > 0 && !activeCache.loading); } catch (e) { if (legend) legend.textContent = `${tr("Kunne ikke hente boligerne")}: ${e.message}`; return; }
  const sx = m.input ? { ...currentProfile().search, zip_codes: list(m.input.value) } : currentProfile().search || {};
  const colour = { yes: css("--ok"), maybe: css("--warn"), no: css("--muted") };
  m.dots.clearLayers();
  const placed = d.listings.filter((l) => typeof l.lat === "number");
  const count = { yes: 0, maybe: 0, no: 0 };
  // Only listings inside the chosen areas count; with no areas chosen, all of them do.
  const zipsSet = (sx.zip_codes || []).length || (sx.areas || []).filter(Boolean).length;
  const inArea = (l) => !zipsSet || zipMatches(l.zip, sx.zip_codes || []) || areaMatches(l, (sx.areas || []).filter(Boolean));
  // Draw the ones that do not match first, so a matching dot is never hidden under them.
  const order = (x) => (x.inside ? ["no", "maybe", "yes"].indexOf(x.match.state) + 1 : 0);
  const rated = placed.map((l) => ({ l, match: mapMatch(sx, l), inside: inArea(l) })).sort((a, b) => order(a) - order(b));
  for (const { l, match, inside } of rated) {
    if (inside) count[match.state]++;
    L.circleMarker([l.lat, l.lon], { radius: !inside ? 4 : match.state === "yes" ? 7 : match.state === "maybe" ? 6 : 5, color: dark() ? "#0f1218" : "#ffffff",
      weight: inside ? 1.5 : 1, fillColor: colour[match.state], fillOpacity: !inside ? 0.3 : match.state === "no" ? 0.7 : 0.95, opacity: inside ? 1 : 0.4 })
      .bindPopup(popupFor(l, match)).addTo(m.dots);
  }
  const insideTotal = rated.filter((x) => x.inside).length;
  if (!m.fitted && m.areasReady) await m.areasReady;
  if (!m.fitted) {
    // Criteria: the chosen areas. Listings: the listings that match. Else everything on the map.
    const matching = rated.filter((x) => x.inside && x.match.state === "yes").map((x) => x.l);
    const bounds = m.input && m.areaBounds ? m.areaBounds
      : matching.length ? L.latLngBounds(matching.map((l) => [l.lat, l.lon]))
      : placed.length ? L.latLngBounds(placed.map((l) => [l.lat, l.lon])) : m.areaBounds;
    if (bounds) { m.map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 }); m.fitted = true; }
  }
  if (legend) {
    legend.replaceChildren(...[
      el("span", {}, el("span", { class: "dot ok", "aria-hidden": "true" }), ` ${tr(`${count.yes} passer til dine krav`)}`),
      count.maybe ? el("span", { title: tr("Prisen eller størrelsen står ikke på hjemmesidens liste. Agenten tjekker den på annoncesiden, før den søger.") },
        el("span", { class: "dot warn", "aria-hidden": "true" }), ` ${tr(`${count.maybe} passer måske`)}`) : null,
      el("span", {}, el("span", { class: "dot", "aria-hidden": "true" }), ` ${tr(`${count.no} passer ikke`)}`),
      el("span", { class: "muted" }, zipsSet ? tr(`${insideTotal} ledige boliger i dine områder`) : tr(`${insideTotal} ledige boliger på dine hjemmesider`)),
      d.pending ? el("span", { class: "muted" }, tr(`${d.pending} placeringer findes i baggrunden`)) : null,
      d.price_pending ? el("span", { class: "muted", title: tr("Agenten læser én annonceside ad gangen i baggrunden, så udlejernes sider ikke belastes.") },
        tr(`${d.price_pending} priser hentes i baggrunden`)) : null,
      ...(d.errors || []).map((x) => el("span", { class: "errors", translate: "no" }, tr(x)))].filter(Boolean));
  }
  if ((d.pending || d.price_pending) && m.tries < 10) {
    m.tries++;
    setTimeout(() => { if ($(id).offsetParent !== null) drawActive(m, id); }, 60_000);
  } else m.tries = 0;
}

/** The hard criteria as a test, the same way agent/filters.py reads them; a missing value passes (as on the list page). */
function hardMatch(sx, l) {
  const zips = sx.zip_codes || [], areas = (sx.areas || []).filter(Boolean);
  if ((zips.length || areas.length) && !zipMatches(l.zip, zips) && !areaMatches(l, areas)) return false;
  const within = (v, lo, hi) => typeof v !== "number" || ((lo == null || v >= lo) && (hi == null || v <= hi));
  return within(l.m2, sx.min_m2, sx.max_m2) && within(l.rooms, sx.min_rooms, sx.max_rooms) && within(l.rent, sx.min_rent, sx.max_rent)
    && within(l.total_rent ?? l.rent, null, sx.max_total_rent);
}

let criteriaZip = null;
/** "Det gik du glip af": slightly looser criteria and how many more listings they would have matched in the last 4 weeks. */
function looserCriteria(sx, country) {
  const v = [];
  if (sx.max_total_rent) for (const add of [500, 1000]) v.push([`+${add} kr. i maks. husleje`, { max_total_rent: sx.max_total_rent + add }]);
  if (sx.max_rent) v.push(["+500 kr. i maks. husleje uden aconto", { max_rent: sx.max_rent + 500 }]);
  if (sx.min_m2) for (const less of [5, 10]) if (sx.min_m2 - less > 0) v.push([`${less} m² mindre`, { min_m2: sx.min_m2 - less }]);
  if (sx.min_rooms > 1) v.push(["Ét værelse mindre", { min_rooms: sx.min_rooms - 1 }]);
  if (sx.max_rooms) v.push(["Ét værelse mere", { max_rooms: sx.max_rooms + 1 }]);
  if ((!country || country === "dk") && sx.zip_codes?.length) {
    for (const [name, zip] of DK_AREAS) if (!sx.zip_codes.includes(zip)) v.push([`Tag ${name} med`, { zip_codes: [...sx.zip_codes, zip] }]);
  }
  const base = weekly((l) => hardMatch(sx, l)).hits;
  return v.map(([label, patch]) => ({ label, patch, extra: weekly((l) => hardMatch({ ...sx, ...patch }, l)).hits - base }))
    .filter((x) => x.extra > 0).sort((a, b) => b.extra - a.extra).slice(0, 3);
}
function drawMissed(box, sx, form, country) {
  const ideas = looserCriteria(sx, country);
  box.replaceChildren(...(ideas.length ? [el("p", { class: "small muted", style: "margin:0 0 6px" }, "Det gik du glip af de sidste 4 uger"),
    el("ul", { class: "missed-list" }, ...ideas.map((x) => el("li", {}, el("span", {}, x.label, ": ", el("strong", {}, plural(x.extra, "bolig mere", "boliger mere"))),
      READONLY ? null : el("button", { class: "btn small", type: "button", onclick: () => {
        for (const [k, val] of Object.entries(x.patch)) { const inp = form.elements[k]; if (inp) inp.value = Array.isArray(val) ? val.join(", ") : val; }
        form.elements.zip_codes.dispatchEvent(new Event("input", { bubbles: true }));
        toast("Prøvet i formularen. Husk at gemme.");
      } }, "Prøv"))))] : []));
}

function renderCriteria() {
  const p = currentProfile(), s = p.search || {}, lim = p.limits || {};
  const errBox = el("p", { class: "errors full" });
  const zipInput = el("input", { name: "zip_codes", value: (s.zip_codes || []).join(", ") });
  const estimate = el("p", { class: "estimate full notice", style: "border-left-color:var(--accent);margin:0" });
  const missed = el("div", { class: "full missed" });
  criteriaZip = zipInput;
  const f = el("form", { class: "settings" },
    el("div", { class: "full" }, el("p", { class: "small muted", style: "margin:0 0 6px" }, "Bydele (tryk for at vælge)"), areaChips(zipInput, p.country, () => updateEstimate())),
    field("Postnumre (komma, fx 1000-1499, 2100)", zipInput, "full"),
    field("Områdenavne (komma)", el("input", { name: "areas", value: (s.areas || []).join(", ") }), "full"),
    field("Min. m²", el("input", { name: "min_m2", type: "number", min: 0, value: s.min_m2 ?? "" })),
    field("Maks. m²", el("input", { name: "max_m2", type: "number", min: 0, value: s.max_m2 ?? "" })),
    field("Min. værelser", el("input", { name: "min_rooms", type: "number", min: 0, value: s.min_rooms ?? "" })),
    field("Maks. værelser", el("input", { name: "max_rooms", type: "number", min: 0, value: s.max_rooms ?? "" })),
    field("Maks. husleje i alt inkl. aconto (kr./md.)", el("input", { name: "max_total_rent", type: "number", min: 0, value: s.max_total_rent ?? "" })),
    field("Maks. husleje uden aconto (kr./md., valgfri)", el("input", { name: "max_rent", type: "number", min: 0, value: s.max_rent ?? "" })),
    field("Maks. ansøgninger pr. døgn", el("input", { name: "max_submissions_per_day", type: "number", min: 0, value: lim.max_submissions_per_day ?? 5 })),
    estimate,
    missed,
    errBox,
    el("div", { class: "actions full" }, el("button", { class: "btn primary", type: "submit" }, "Gem kriterier")),
  );
  function updateEstimate() {
    const d = Object.fromEntries(new FormData(f));
    const sx = { zip_codes: list(d.zip_codes), areas: list(d.areas) };
    for (const k of ["min_m2", "max_m2", "min_rooms", "max_rooms", "max_total_rent", "max_rent"]) sx[k] = num(d[k]) ?? null;
    estimate.textContent = tr(estimateText(weekly((l) => hardMatch(sx, l)), "boliger har passet"));
    drawMissed(missed, sx, f, p.country);
  }
  f.addEventListener("input", updateEstimate);
  updateEstimate();
  if (!$("tab-criteria").hidden) showMap("map-criteria", zipInput);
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

// Master data: asked by most landlords, filled in once. Everything else is asked by one kind of form
// and shown under that website's tab, generated from its adapter: the flow (agent/submit/*.py) and
// any {applicant.…} templates in submit.fields. A value asked by several websites is stored once.
const MASTER_FIELDS = [["name", "Navn", { autocomplete: "name" }], ["email", "E-mail", { type: "email", autocomplete: "email" }],
  ["phone", "Telefon", { autocomplete: "tel" }], ["birth_date", "Fødselsdato", { type: "date" }],
  ["adults", "Voksne i husstanden", { type: "number", min: 1 }], ["kids", "Børn i husstanden", { type: "number", min: 0 }]];
const MASTER_LABEL = { ...Object.fromEntries(MASTER_FIELDS.map(([k, l]) => [k, l])), move_in_from: "Overtagelsesdato" };
// What each built-in form asks for (must match agent/submit/boligio.py and jorato.py).
const FLOW_NEEDS = {
  boligio_contact: { uses: ["name", "email", "phone", "birth_date"], specific: ["household", "occupation", "details"] },
  jorato_booking: { uses: ["name", "email", "phone", "adults", "kids", "move_in_from"], specific: ["booking_time", "confirmations"] },
};
const HOUSEHOLDS = [["single", "Enkeltperson"], ["couple", "Par"], ["family", "Familie"], ["group", "Gruppe"]];
const OCCUPATIONS = [["employed", "I arbejde"], ["student", "Studerende"], ["unemployed", "Ledig"], ["retired", "Pensioneret"]];
const DETAILS = { children: "Hjemmeboende børn", pets: "Kæledyr", shareable: "Søger delebolig", parking: "Søger parkering" };
const humanKey = (k) => k.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

/** What a website's form asks for: master fields it uses, and its own fields. */
function siteNeeds(src) {
  const sub = src.submit || {};
  if (sub.mode !== "http") return { manual: true, reason: sub.mode === "llm" ? "LLM-forslag: agenten foreslår felterne, men sender ikke." : sub.reason || "Hjemmesiden har ingen formular, agenten kan udfylde." };
  const spec = FLOW_NEEDS[sub.flow] || { uses: [], specific: [] };
  const uses = new Set(spec.uses), custom = new Set();
  for (const v of Object.values(sub.fields || {})) {
    for (const m of String(v).matchAll(/\{([^{}]+)\}/g)) {
      if (m[1] === "takeover_date") uses.add("move_in_from");
      else if (m[1].startsWith("applicant.")) { const k = m[1].slice(10); if (k in MASTER_LABEL) uses.add(k); else custom.add(k); }
    }
  }
  return { manual: false, uses: [...uses], specific: [...spec.specific, ...[...custom].map((k) => `custom:${k}`)] };
}
/** The fields a website needs that are still empty (master or its own). Details and confirmations are optional. */
function missingFor(src, prof) {
  const need = siteNeeds(src), a = prof.applicant || {};
  if (need.manual) return [];
  const empty = (v) => v === undefined || v === null || String(v).trim() === "";
  return [...need.uses.filter((k) => k !== "move_in_from" && empty(a[k])).map((k) => MASTER_LABEL[k]),
    ...need.specific.filter((k) => (k === "household" || k === "occupation" || k.startsWith("custom:")) && empty(a[k.replace("custom:", "")]))
      .map((k) => (k === "household" ? "Husstand" : k === "occupation" ? "Beskæftigelse" : humanKey(k.slice(7))))];
}

let applicantTab = "master";
function renderApplicant() {
  const p = currentProfile(), a = p.applicant || {};
  const sources = currentSources().filter((s) => s.enabled !== false);
  const errBox = el("p", { class: "errors full" });
  // Stamdata is complete when name, email, phone and every basic detail a website's form uses are filled in.
  const empty = (v) => v === undefined || v === null || String(v).trim() === "";
  const masterUsed = new Set(["name", "email", "phone", ...sources.flatMap((s) => siteNeeds(s).uses || [])]);
  const masterMissing = [...masterUsed].filter((k) => k !== "move_in_from" && empty(a[k])).map((k) => MASTER_LABEL[k]);
  // [key, label, missing fields, or null for a website without a form (nothing to fill in, so no mark)]
  const tabs = [["master", "Stamdata", masterMissing], ...sources.map((s) => [s.name, s.landlord || s.name, siteNeeds(s).manual ? null : missingFor(s, p)])];
  if (!tabs.some(([k]) => k === applicantTab)) applicantTab = "master";
  const mark = (missing) => missing === null ? null : missing.length
    ? el("span", { class: "tab-mark bad", role: "img", "aria-label": `${missing.length} mangler`, title: `${tr("Mangler")}: ${missing.map(tr).join(", ")}` }, "✕")
    : el("span", { class: "tab-mark ok", role: "img", "aria-label": tr("Alt er udfyldt"), title: tr("Alt er udfyldt") }, "✓");
  // Two levels: Stamdata and Hjemmesider on top; under Hjemmesider, one smaller tab per website.
  const siteTabs = tabs.slice(1);
  const sitesMissing = siteTabs.some(([, , m]) => m && m.length);
  const sitesMark = siteTabs.some(([, , m]) => m !== null) ? mark(sitesMissing ? siteTabs.flatMap(([, l, m]) => (m || []).map((x) => `${x} (${l})`)) : []) : null;
  const onSites = applicantTab !== "master";
  const firstSite = () => (siteTabs.find(([, , m]) => m && m.length) || siteTabs.find(([, , m]) => m !== null) || siteTabs[0])?.[0];
  const strip = el("div", {},
    el("div", { class: "template-strip", role: "tablist", "aria-label": "Ansøger" },
      el("button", { type: "button", role: "tab", class: "tpl", "aria-selected": String(!onSites), "data-ro-ok": true,
        onclick: () => { applicantTab = "master"; renderApplicant(); } }, mark(masterMissing), el("span", {}, "Stamdata")),
      siteTabs.length ? el("button", { type: "button", role: "tab", class: "tpl", "aria-selected": String(onSites), "data-ro-ok": true,
        onclick: () => { if (!onSites) { applicantTab = firstSite(); renderApplicant(); } } }, sitesMark, el("span", {}, "Hjemmesider"),
        el("span", { class: "muted small" }, String(siteTabs.length))) : null),
    onSites ? el("div", { class: "site-tabs", role: "tablist", "aria-label": "Hjemmesider" }, ...siteTabs.map(([k, label, missing]) =>
      el("button", { type: "button", role: "tab", class: "site-tab", "aria-selected": String(k === applicantTab), "data-ro-ok": true,
        onclick: () => { applicantTab = k; renderApplicant(); } }, mark(missing), el("span", { translate: "no" }, label)))) : null);

  // Which websites use each value, so a shared one says so.
  const usedBy = {};
  for (const s of sources) {
    const n = siteNeeds(s);
    if (!n.manual) for (const k of [...n.uses, ...n.specific]) (usedBy[k] ??= []).push(s.landlord || s.name);
  }
  const shared = (k, here) => {
    const others = (usedBy[k] || []).filter((x) => x !== here);
    return others.length ? el("span", { class: "muted small", translate: "no" }, `${tr("Bruges også af")} ${others.join(", ")}`) : null;
  };
  const save = async (patch) => {
    const prof = currentProfile();
    patch(prof);
    if (await saveSetting("profile", prof, errBox)) renderApplicant();
  };

  let body;
  if (applicantTab === "master") {
    const useListing = a.move_in_from === "listing" || !a.move_in_from;
    const f = el("form", { class: "settings" },
      el("p", { class: "muted full", style: "margin:0" }, "Oplysninger, de fleste udlejere spørger om. Du skriver dem én gang; hver hjemmeside bruger dem, den har brug for."),
      ...MASTER_FIELDS.map(([k, label, attrs]) => field(label, el("input", { name: k, value: a[k] ?? (k === "adults" ? 1 : k === "kids" ? 0 : ""), ...attrs }))),
      el("label", { class: "check full" }, el("input", { type: "checkbox", name: "use_listing", checked: useListing }), "Overtagelsesdato: brug altid datoen i annoncen"),
      field("…ellers tidligst denne dato", el("input", { name: "move_in_from", type: "date", value: useListing ? "" : a.move_in_from })),
      errBox,
      el("div", { class: "actions full" }, el("button", { class: "btn primary", type: "submit" }, "Gem stamdata")));
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      save((prof) => {
        prof.applicant = { ...prof.applicant, name: d.name, email: d.email, phone: d.phone, birth_date: d.birth_date || undefined,
          adults: num(d.adults), kids: num(d.kids), move_in_from: f.elements.use_listing.checked ? "listing" : d.move_in_from || "listing" };
      });
    });
    body = [privacyPromise(), f];
  } else {
    const src = sources.find((s) => s.name === applicantTab), here = src.landlord || src.name, need = siteNeeds(src);
    if (need.manual) {
      body = [el("div", { class: "empty", style: "text-align:left" }, el("h3", { style: "margin-top:0" }, "Her søger du selv"),
        el("p", { style: "margin:0", translate: "no" }, need.reason), el("p", { class: "muted", style: "margin:8px 0 0" }, "Agenten sender en push med linket, når der er en ny bolig. Den udfylder intet her."))];
    } else {
      const missing = missingFor(src, p);
      const usesList = el("ul", { class: "uses" }, ...need.uses.map((k) => {
        const v = k === "move_in_from" ? (a.move_in_from === "listing" || !a.move_in_from ? tr("datoen i annoncen") : a.move_in_from) : a[k];
        const ok = v !== undefined && v !== null && String(v).trim() !== "";
        return el("li", {}, el("span", { class: `tick ${ok ? "yes" : "no"}`, "aria-hidden": "true" }, ok ? "✓" : "✗"), el("span", {}, MASTER_LABEL[k]),
          el("span", { class: "muted", translate: "no" }, !ok ? tr("mangler") : k === "birth_date" || (k === "move_in_from" && v !== tr("datoen i annoncen")) ? displayDate(v) : String(v)));
      }));
      const f = el("form", { class: "settings" });
      const b = p.booking || {}, conf = b.confirmations || {};
      for (const k of need.specific) {
        if (k === "household") f.append(el("div", {}, field("Husstand", el("select", { name: "household" }, el("option", { value: "" }, "Vælg…"),
          ...HOUSEHOLDS.map(([v, t]) => el("option", { value: v, selected: a.household === v ? "" : null }, t)))), shared(k, here)));
        else if (k === "occupation") f.append(el("div", {}, field("Beskæftigelse", el("select", { name: "occupation" }, el("option", { value: "" }, "Vælg…"),
          ...OCCUPATIONS.map(([v, t]) => el("option", { value: v, selected: a.occupation === v ? "" : null }, t)))), shared(k, here)));
        else if (k === "details") f.append(el("div", { class: "full" }, el("p", { class: "muted", style: "margin:0 0 4px" }, "Sæt kryds ved det, der passer på dig:"),
          ...Object.entries(DETAILS).map(([dk, t]) => el("label", { class: "check" }, el("input", { type: "checkbox", name: dk, checked: !!a[dk] }), t)), shared(k, here)));
        else if (k === "booking_time") f.append(el("div", {}, field("Tidspunkt for fremvisning", el("input", { name: "time", type: "time", step: 3600, value: b.time || "17:00" })),
          el("span", { class: "muted small" }, "Agenten booker den første ledige hverdag på dette tidspunkt."), shared(k, here)));
        else if (k === "confirmations") f.append(el("div", { class: "full" },
          el("p", { class: "muted", style: "margin:0 0 4px" }, "Spørgsmål, agenten må svare ja til på dine vegne. Et spørgsmål, der ikke er sat kryds ved, stopper agenten med en push."),
          ...Object.entries({ ...KNOWN_CONFIRMATIONS, ...Object.fromEntries(Object.keys(conf).map((c) => [c, KNOWN_CONFIRMATIONS[c] || c])) })
            .map(([id, text]) => el("label", { class: "check" }, el("input", { type: "checkbox", name: `conf_${id}`, checked: conf[id] !== undefined && conf[id] !== false }), text)),
          shared(k, here)));
        else if (k.startsWith("custom:")) {
          const key = k.slice(7);
          f.append(el("div", {}, field(humanKey(key), el("input", { name: `custom_${key}`, value: a[key] ?? "" })),
            el("span", { class: "muted small" }, `${tr("Bruges i formularen som")} {applicant.${key}}`), shared(k, here)));
        }
      }
      if (need.specific.length) {
        f.append(errBox, el("div", { class: "actions full" }, el("button", { class: "btn primary", type: "submit" }, `Gem oplysninger til ${here}`)));
        f.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const d = Object.fromEntries(new FormData(f));
          save((prof) => {
            const next = { ...prof.applicant };
            if (need.specific.includes("household")) next.household = d.household || undefined;
            if (need.specific.includes("occupation")) next.occupation = d.occupation || undefined;
            if (need.specific.includes("details")) for (const dk of Object.keys(DETAILS)) next[dk] = f.elements[dk].checked;
            for (const k of need.specific.filter((x) => x.startsWith("custom:"))) next[k.slice(7)] = d[`custom_${k.slice(7)}`] || undefined;
            prof.applicant = next;
            if (need.specific.includes("booking_time") || need.specific.includes("confirmations")) {
              const confirmations = {};
              for (const id of Object.keys({ ...KNOWN_CONFIRMATIONS, ...(prof.booking?.confirmations || {}) })) {
                if (f.elements[`conf_${id}`]?.checked) confirmations[id] = CONFIRMATION_VALUE[id] ?? true;
              }
              prof.booking = { ...prof.booking, day: "earliest",
                ...(need.specific.includes("booking_time") ? { time: d.time || "17:00" } : {}),
                ...(need.specific.includes("confirmations") ? { confirmations } : {}) };
            }
          });
        });
      }
      body = [
        missing.length ? el("p", { class: "notice", style: "margin:0" }, `${tr("Mangler, før agenten kan søge her")}: ${missing.map(tr).join(", ")}.`) : null,
        el("div", {}, el("h3", { class: "sheet-h" }, "Fra dine stamdata"),
          need.uses.length ? usesList : el("p", { class: "muted", style: "margin:0" }, "Formularen bruger ingen af dine stamdata."),
          el("button", { class: "btn small", type: "button", style: "margin-top:8px", onclick: () => { applicantTab = "master"; renderApplicant(); } }, "Ret stamdata")),
        el("div", {}, el("h3", { class: "sheet-h" }, `Kun til ${here}`),
          need.specific.length ? f : el("p", { class: "muted", style: "margin:0" }, "Formularen spørger ikke om mere end dine stamdata.")),
      ].filter(Boolean);
    }
  }
  $("applicant").replaceChildren(...[notSavedNotice("profile", "Profilen"), strip, el("div", { class: "stack" }, ...body)].filter(Boolean));
}

function privacyPromise() {
  return el("p", { class: "promise" }, icon("shield"), el("span", {}, el("strong", {}, "Dine oplysninger bliver hos dig. "),
    "De bruges kun i ansøgninger til de udlejere, du søger hos. De sendes aldrig til LLM'en og står aldrig i en push."));
}

// ---------------------------------------------------------------- message
function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${Number(m[3])}. ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso || "efter aftale";
}
/** A date in the dashboard's language (the application text keeps formatDate, in Danish). */
function displayDate(iso) {
  const d = /^\d{4}-\d{2}-\d{2}/.test(iso || "") ? new Date(`${iso.slice(0, 10)}T12:00:00`) : null;
  return d ? d.toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" }) : iso || "–";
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
  const fallback = { address: "Eksempelvej 1, 2. th", landlord: "Udlejer", source: "eksempel", city: "København Ø", rooms: 3, available_from: "2027-01-01" };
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
      isDefault ? null : el("div", { class: "actions section" }, el("button", { class: "btn danger", type: "button", onclick: async () => {
        if (!(await ask("Fjern skabelonen?", { ok: "Fjern", danger: true }))) return; delete rules[t.name]; templates.splice(current, 1); current = 0; draw(); } }, "Fjern skabelon")),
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
      el("p", { class: "estimate" }, estimateText(weekly((l) => rl.some((r) => notifyRuleMatches(r, l))), "push")),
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
          onclick: async () => { if (await ask("Fjern reglen?", { ok: "Fjern", danger: true })) { rules.splice(i, 1); drawRule.redraw(); } } }, "×")),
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
      ...[["Som mine kriterier", criteriaRule(prof)], ...NOTIFY_PRESETS].map(([label, preset]) => el("button", { class: "btn small", type: "button", onclick: () => {
        if (rules.length >= 20) return toast("Højst 20 regler");
        rules.push({ enabled: true, ...structuredClone(preset), name: preset.name ? tr(preset.name) : "" }); drawRule.redraw();
        box.querySelector(".nrule:last-child input:not([type])")?.focus();
      } }, `+ ${tr(label)}`))),
    usage,
    el("p", { class: "muted small" }, "Husleje er prisen på hjemmesidens liste uden aconto. Mangler en værdi (fx husleje), tæller den som opfyldt. Slår du Aktiv fra øverst, stopper disse push også. Dukker mange nye boliger op på én gang, sendes kun en advarsel."),
    errBox,
    el("div", { class: "actions sticky-bar" }, el("button", { class: "btn primary", onclick: saveRules }, "Gem regler")),
  ].filter(Boolean));

  // Pushes from the agent after it has looked at a listing (agent/run.py).
  const agentErr = el("p", { class: "errors" });
  const onFiltered = el("input", { type: "checkbox", checked: nt.on_filtered });
  const optional = [["on_submitted", "Push, når agenten har sendt en ansøgning (Sendt)"],
    ["on_skipped", "Push, når en ansøgning ikke blev sendt, fx fordi dagsgrænsen er nået (Ikke sendt)"],
    ["on_site_errors", "Push, når en hjemmeside fejler 5 gange i træk"]]
    .map(([k, label]) => [k, el("input", { type: "checkbox", checked: nt[k] !== false }), label]);
  const onLow = el("input", { type: "checkbox", checked: nt.on_low_score ?? true });
  const lowAt = el("input", { type: "number", min: 0, max: 100, value: s.notify_min_score ?? 0, "aria-label": "Push fra score" });
  const sendAt = s.min_score ?? 70;
  const syncLow = () => { lowAt.disabled = READONLY || !onLow.checked; };
  onLow.addEventListener("change", syncLow); syncLow();
  const saveAgent = async () => {
    const p = currentProfile();
    p.notify = { ...p.notify, on_filtered: onFiltered.checked, on_low_score: onLow.checked, ...Object.fromEntries(optional.map(([k, box]) => [k, box.checked])) };
    p.search = { ...p.search, notify_min_score: onLow.checked ? Math.min(num(lowAt.value) ?? 0, p.search?.min_score ?? 70) : 0 };
    await saveSetting("profile", p, agentErr);
  };
  $("notify-agent").replaceChildren(
    el("p", { class: "muted" }, "Når agenten har vurderet en bolig, kan den også sende en push."),
    ...optional.map(([, box, label]) => el("label", { class: "check" }, box, label)),
    el("label", { class: "check" }, onFiltered, "Push for boliger, der ikke opfylder de faste krav"),
    el("div", { class: "low-push section" },
      el("label", { class: "check" }, onLow, el("span", {}, "Push ved lav score, fra score")), lowAt),
    el("p", { class: "muted small" }, `Boliger med score fra ${sendAt} søges automatisk, så lav score betyder under ${sendAt}. Grænsen ændres under Kriterier → LLM-vurdering.`),
    el("div", { class: "section" }, el("h3", {}, "Sendes altid"),
      el("p", { class: "muted small" }, "En push, når du skal søge selv, når agenten ville have søgt (prøvekørsel), når den stoppede (fx ved en captcha), og når noget fejlede. De kan ikke slås fra, fordi du skal handle på dem.")),
    agentErr,
    el("div", { class: "actions" }, el("button", { class: "btn primary", onclick: saveAgent }, "Gem")));

  // Quiet hours: pushes still arrive, without sound or vibration (agent/notify.py, src/notifyRules.ts).
  const q = { enabled: false, start: "22:00", end: "07:00", ...(nt.quiet_hours || {}) };
  const quietErr = el("p", { class: "errors" });
  const qOn = el("input", { type: "checkbox", checked: q.enabled });
  const qStart = el("input", { type: "time", value: q.start, "aria-label": "Fra" });
  const qEnd = el("input", { type: "time", value: q.end, "aria-label": "Til" });
  const syncQ = () => { qStart.disabled = qEnd.disabled = READONLY || !qOn.checked; };
  qOn.addEventListener("change", syncQ); syncQ();
  $("notify-quiet").replaceChildren(
    el("p", { class: "muted" }, "I tidsrummet kommer push stadig, men uden lyd og vibration. Tiden følger landet i din profil."),
    el("label", { class: "check" }, qOn, "Rolige timer"),
    el("form", { class: "settings section", onsubmit: (e) => e.preventDefault() }, field("Fra", qStart), field("Til", qEnd)),
    quietErr,
    el("div", { class: "actions section" }, el("button", { class: "btn primary", onclick: async () => {
      const p = currentProfile();
      p.notify = { ...p.notify, quiet_hours: { enabled: qOn.checked, start: qStart.value || "22:00", end: qEnd.value || "07:00" } };
      await saveSetting("profile", p, quietErr);
    } }, "Gem")));
  if (!$("sub-notify").hidden) renderNotifyConnect();
}

/** A notification rule that mirrors the hard criteria (rent on the list page excludes utilities, so the total is the cap). */
function criteriaRule(prof) {
  const s = prof.search || {};
  return { name: "Som mine kriterier", zip_codes: s.zip_codes || [], areas: s.areas || [], min_m2: s.min_m2, max_m2: s.max_m2,
    min_rooms: s.min_rooms, max_rooms: s.max_rooms, max_rent: s.max_rent ?? s.max_total_rent };
}

/** How often something matched in the last four weeks, from the listings the dashboard already has. */
function weekly(test) {
  const since = Date.now() - 28 * 86_400_000;
  const recent = (state.overview?.listings || []).filter((l) => Date.parse(l.detected_at || l.updated_at) >= since);
  const hits = recent.filter(test).length;
  return { perWeek: hits / 4, hits, total: recent.length };
}
function estimateText(est, what) {
  if (est.total < 4) return "Der er ikke nok boliger fra de sidste 4 uger til et skøn endnu.";
  const n = est.perWeek < 1 && est.hits ? "under 1" : `ca. ${Math.round(est.perWeek)}`;
  return `${n} ${what} om ugen (${est.hits} af ${est.total} nye boliger de sidste 4 uger).`;
}

// ---------------------------------------------------------------- push in the installed app (web push)
/**
 * Push straight to this device, without ntfy (src/webpush.ts sends, public/sw.js shows them).
 * On an iPhone it works only in the app added to the home screen (iOS 16.4+), and iOS asks for
 * permission only when you tap the button, so the button calls requestPermission first.
 */
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const iosBrowserTab = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.standalone === false;
function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const os = /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Computer";
  return browser ? `${os} (${browser})` : os;
}
const keyBytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0));
let swReady = null;
function registerServiceWorker() {
  if (swReady || !pushSupported() || PUBLIC_DEMO) return swReady;
  swReady = navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => navigator.serviceWorker.ready).catch((e) => { console.warn("service worker", e); return null; });
  return swReady;
}

async function renderWebPush() {
  const box = $("notify-webpush");
  if (!box) return;
  const errBox = el("p", { class: "errors" });
  if (MODE !== "live" || READONLY) { box.replaceChildren(el("p", { class: "muted" }, "Push kan kun slås til i Live-tilstand.")); return; }
  if (iosBrowserTab()) {
    box.replaceChildren(el("p", { style: "margin-top:0" }, "På iPhone kommer push kun i appen på hjemmeskærmen."),
      el("ol", { class: "steps-num" }, el("li", {}, "Tryk på Del-knappen i Safari, og vælg “Føj til hjemmeskærm”."),
        el("li", {}, "Åbn Lejebolig fra hjemmeskærmen, og kom tilbage hertil (Indstillinger → Notifikationer).")));
    return;
  }
  if (!pushSupported()) { box.replaceChildren(el("p", { class: "muted" }, "Denne browser kan ikke modtage push. Brug ntfy nedenfor.")); return; }
  let info;
  try { info = await api("/notify/webpush"); } catch (e) { box.replaceChildren(el("p", { class: "errors" }, e.message)); return; }
  if (!info.public_key) {
    box.replaceChildren(el("p", { class: "notice", style: "margin:0" }, "Workeren mangler sine push-nøgler (VAPID). Kør ", el("code", {}, "node worker/scripts/vapid-keys.mjs --set"), " én gang (se README)."));
    return;
  }
  const reg = await registerServiceWorker();
  let mine = reg ? await reg.pushManager.getSubscription() : null;
  const here = mine && info.devices.find((d) => d.endpoint === mine.endpoint);
  const blocked = Notification.permission === "denied";

  const turnOn = async () => {
    // First, while the tap still counts as the user's: iOS only asks from a tap.
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { showErrors(errBox, [tr("Du har ikke givet lov til beskeder. Slå dem til i telefonens indstillinger under Notifikationer → Lejebolig.")]); return; }
    try {
      const r = reg || (await registerServiceWorker());
      if (!r) throw new Error(tr("Service workeren kunne ikke startes"));
      const key = keyBytes(info.public_key);
      let sub = await r.pushManager.getSubscription();
      if (sub && sub.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
      sub ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const res = await api("/notify/webpush/subscribe", { method: "POST", body: { subscription: sub.toJSON(), label: deviceLabel() } });
      if (!res.ok) { showErrors(errBox, res.errors); return; }
      toast("Push er slået til på denne enhed");
      renderWebPush();
    } catch (e) { showErrors(errBox, [e.message]); }
  };
  const turnOff = async (endpoint) => {
    const res = await api("/notify/webpush/remove", { method: "POST", body: { endpoint } });
    if (!res.ok) { showErrors(errBox, res.errors); return; }
    if (mine && mine.endpoint === endpoint) { try { await mine.unsubscribe(); } catch { /* already gone */ } mine = null; }
    toast("Enheden får ikke længere push");
    renderWebPush();
  };
  const testBtn = el("button", { class: "btn", type: "button", disabled: !info.devices.length, onclick: async () => {
    const res = await api("/notify/test", { method: "POST", body: {} });
    if (res.ok) { showErrors(errBox, []); toast("Testbesked sendt"); } else { showErrors(errBox, res.errors); toast("Testbeskeden blev ikke sendt"); }
  } }, icon("bell"), "Send testbesked");
  const when = (iso) => new Date(iso).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  box.replaceChildren(...[
    el("p", { class: "muted", style: "margin-top:0" }, "Beskederne kommer direkte på denne enhed, ligesom fra en almindelig app. Et tryk på en besked åbner boligen her i appen."),
    here ? el("p", { class: "push-state on" }, icon("check"), el("span", {}, "Push er slået til på denne enhed."))
      : el("div", { class: "actions" }, el("button", { class: "btn primary", type: "button", disabled: blocked, onclick: turnOn }, icon("bell"), "Slå push til på denne enhed"),
        blocked ? el("span", { class: "errors small" }, "Beskeder er blokeret for siden. Slå dem til i browserens eller telefonens indstillinger.") : null),
    info.devices.length ? el("div", { class: "section" }, el("h3", {}, "Enheder med push"),
      el("ul", { class: "plain-list devices" }, ...info.devices.map((d) => el("li", {},
        el("div", {}, el("strong", {}, d.label || tr("Enhed")), mine && d.endpoint === mine.endpoint ? el("span", { class: "badge ok", style: "margin-left:8px" }, "Denne enhed") : null,
          el("div", { class: "muted small" }, d.last_error ? `${tr("Seneste besked kom ikke frem")}: ${d.last_error}`
            : d.last_ok_at ? `${tr("Seneste besked kom frem")} ${when(d.last_ok_at)}` : `${tr("Tilføjet")} ${when(d.created_at)}`)),
        el("button", { class: "btn small", type: "button", onclick: () => turnOff(d.endpoint) }, "Fjern"))))) : null,
    errBox,
    el("div", { class: "actions section" }, testBtn)].filter(Boolean));
}

async function renderNotifyConnect() {
  renderWebPush();
  const box = $("notify-connect");
  const errBox = el("p", { class: "errors" });
  const topicBox = el("div");
  const showTopic = async () => {
    try {
      const r = await api("/notify/topic");
      if (!r.topic) { topicBox.replaceChildren(el("p", { class: "errors" }, "NTFY_TOPIC er ikke sat som secret på Workeren. Se README, trin 2.")); return; }
      const host = new URL(r.server).host;
      topicBox.replaceChildren(el("div", { class: "topic", translate: "no" }, r.topic),
        r.error ? el("p", { class: "errors small" }, `Seneste push kom ikke frem: ${r.error.text}`)
          : r.last_error ? el("p", { class: "muted small" },
            el("span", {}, `ntfy afviste sidst en push ${new Date(r.last_error.at).toLocaleString(LOCALE, { weekday: "short", hour: "2-digit", minute: "2-digit" })}:`), " ",
            el("span", {}, r.last_error.text)) : null,
        r.waiting ? el("p", { class: "errors small" }, `${r.waiting} push venter og sendes igen hvert minut`) : null,
        el("p", { class: "muted small" }, r.token ? "NTFY_TOKEN er sat: beskederne tælles på din ntfy-konto."
          : "Uden NTFY_TOKEN deler Workeren ntfy's daglige kvote med andre på samme IP-adresse. Se README for at tilføje et token."),
        el("div", { class: "actions", style: "margin-top:8px" },
          el("button", { class: "btn small", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(r.topic); toast("Kopieret"); } catch { toast("Kunne ikke kopiere"); } } }, "Kopiér"),
          el("a", { class: "btn small", href: `ntfy://${host}/${encodeURIComponent(r.topic)}` }, "Åbn i ntfy-appen")));
    } catch (e) { topicBox.replaceChildren(el("p", { class: "errors" }, e.message)); }
  };
  const live = MODE === "live" && !READONLY;
  topicBox.replaceChildren(live ? el("button", { class: "btn small", type: "button", onclick: showTopic }, "Vis mit emne")
    : el("p", { class: "muted small" }, "Dit emne vises kun i Live-tilstand."));
  const testBtn = el("button", { class: "btn", type: "button", disabled: !live, onclick: async () => {
    const res = await api("/notify/test", { method: "POST", body: {} });
    if (res.ok) { showErrors(errBox, []); toast("Testbesked sendt"); } else { showErrors(errBox, res.errors); toast("Testbeskeden blev ikke sendt"); }
  } }, icon("bell"), "Send testbesked");
  const nt = currentProfile().notify || {};
  const ntfyOn = el("input", { type: "checkbox", checked: nt.ntfy !== false, disabled: !live });
  const ntfyErr = el("p", { class: "errors" });
  ntfyOn.addEventListener("change", async () => {
    const p = currentProfile();
    p.notify = { ...p.notify, ntfy: ntfyOn.checked };
    if (!(await saveSetting("profile", p, ntfyErr))) ntfyOn.checked = !ntfyOn.checked;
  });
  box.replaceChildren(
    el("p", { class: "muted", style: "margin-top:0" }, "ntfy er en app, der også kan vise beskederne, fx som reserve mens du prøver push på denne enhed. Når push virker, kan du slå ntfy fra."),
    el("label", { class: "check" }, ntfyOn, "Send også beskeder via ntfy"), ntfyErr,
    el("ol", { class: "steps-num" },
      el("li", {}, "Hent ntfy-appen: ", el("a", { href: "https://apps.apple.com/app/ntfy/id1625396347", target: "_blank", rel: "noopener" }, "App Store"), " · ",
        el("a", { href: "https://play.google.com/store/apps/details?id=io.heckel.ntfy", target: "_blank", rel: "noopener" }, "Google Play")),
      el("li", {}, "Abonnér på dit emne i appen. Emnet virker som en adgangskode: alle, der kender det, kan læse dine push.", topicBox),
      el("li", {}, "Send en testbesked, og tjek, at den kommer frem.", el("div", { class: "actions", style: "margin-top:8px" }, testBtn,
        live ? null : el("span", { class: "muted small" }, "Testbeskeden kan kun sendes i Live-tilstand.")), errBox)));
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
const FLOWS = { form_post: "Almindelig HTML-formular", cf7_form: "Contact Form 7 (WordPress)", boligio_contact: "boligio-formular", jorato_booking: "Jorato-fremvisning" };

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
      el("td", {}, s.discover.via === "github"
        ? el("span", { title: tr("GitHub Actions henter listen og sender den til Workeren, fordi siden begrænser Cloudflares adresser.") },
          "hvert 10. min via GitHub", a.relayed_at ? el("div", { class: "muted small" }, `hentet ${ago(a.relayed_at)}`) : null)
        : s.discover.cron === "*/5 * * * *" ? "hvert 5. min" : "hvert minut"),
      el("td", {}, el("label", { class: "check" }, el("input", { type: "checkbox", checked: s.enabled, onchange: async (ev) => { sources[i].enabled = ev.target.checked; await saveSetting("sources", sources, errBox); } }), "Aktiv")),
      el("td", {}, auto ? el("label", { class: "check" }, el("input", { type: "checkbox", checked: live.has(s.name), onchange: async (ev) => {
        const on = ev.target.checked; ev.target.checked = !on; await setLiveSource(s, on);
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
        const on = ev.target.checked; ev.target.checked = !on; await setDryRun(on);
      } }), "Prøvekørsel for alle (intet sendes)"),
      el("button", { class: "btn", type: "button", "data-ro-ok": true, onclick: openSendingSheet }, "Klar til at søge?"),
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
    cron: sel({ "* * * * *": "hvert minut", "*/5 * * * *": "hvert 5. minut (tunge sider)",
      github: "hvert 10. minut via GitHub (sider, der begrænser Cloudflare)" }, d.via === "github" ? "github" : d.cron || "* * * * *"),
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
    return { name, kind, selector, attr, path, regex, row: el("tr", {}, el("td", { class: "cell-title" }, FIELD_LABELS[name]), el("td", { "data-label": tr("Læses fra") }, kind),
      el("td", { "data-label": tr("Selector") }, selector), el("td", { "data-label": tr("Attribut") }, attr), el("td", { "data-label": tr("JSON-sti") }, path),
      el("td", { "data-label": tr("Regex (1 gruppe)") }, regex)) };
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
    const tr = el("tr", {}, el("td", { "data-label": window.tr("Formularfelt"), class: "cell-wide" }, nameIn), el("td", { "data-label": window.tr("Udfyldes med") }, source),
      el("td", { "data-label": window.tr("Fast værdi") }, fixed), el("td", { class: "cell-end" }, el("button", { class: "btn", type: "button", onclick: () => tr.remove() }, "Fjern")));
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
    if (f.cron.value === "github") disc.via = "github";
    else { delete disc.via; if (f.cron.value === "* * * * *") delete disc.cron; else disc.cron = f.cron.value; }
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
    if (!(await ask(`Fjern ${src.landlord || src.name}?`, { ok: "Fjern", danger: true }))) return;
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
      el("div", { class: "table-wrap", style: "margin-top:8px" }, el("table", { class: "stack-table" }, el("tr", {}, ...["Felt", "Læses fra", "Selector", "Attribut", "JSON-sti", "Regex (1 gruppe)"].map((h) => el("th", {}, h))), ...fieldRows.map((r) => r.row)))),
    section("3. Annoncesiden", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Læses som", detType), field("Kun inden for (selector)", container), field("Fjern før læsning", remove)),
      el("div", { class: "table-wrap" }, el("table", {}, ...detRows.map((r) => r.row)))),
    section("4. Ansøgning", el("form", { class: "settings", onsubmit: (e) => e.preventDefault() },
      field("Når en bolig matcher", mode), field("Formulartype", flow), field("Formularen (CSS-selector)", formSel), field("Maks. tegn i teksten", maxLen), field("Begrundelse (kun push)", reason, "full")),
      el("div", { class: "table-wrap" }, el("table", { class: "stack-table" }, el("tr", {}, ...["Formularfelt", "Udfyldes med", "Fast værdi", ""].map((h) => el("th", {}, h))), mapBody)),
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
    let rows;
    try { rows = await api(`/settings/${key}/history`); } catch (e) {
      $("history").replaceChildren(el("div", { class: "error-banner" }, `Kunne ikke hente ændringsloggen: ${e.message}`,
        el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: renderHistory }, "Prøv igen")));
      return;
    }
    parts.push(el("h2", { style: "margin-top:12px" }, names[key]));
    if (!rows.length) { parts.push(el("p", { class: "muted" }, "Ingen ændringer endnu.")); continue; }
    const current = state.settings[key]?.version;
    parts.push(el("div", { class: "table-wrap" }, el("table", {}, ...rows.map((r) => el("tr", {},
      el("td", {}, `v${r.version}`), el("td", {}, when(r.updated_at)), el("td", { class: "muted" }, r.updated_by || ""),
      el("td", {}, r.version === current ? el("span", { class: "badge ok" }, "aktiv") : el("button", { class: "btn", onclick: async () => {
        if (!(await ask(`Gå tilbage til ${names[key].toLowerCase()} v${r.version}?`, { ok: "Gendan" }))) return;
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

// ---------------------------------------------------------------- general settings
// ---------------------------------------------------------------- light / dark (theme.js sets it before paint)
/** The header button: switches to the other look from the one showing now. */
function syncThemeButton() {
  const b = $("theme-btn");
  if (!b) return;
  const label = tr(themeIsDark() ? "Skift til lys tilstand" : "Skift til mørk tilstand");
  b.dataset.dark = String(themeIsDark());
  b.setAttribute("aria-label", label);
  b.title = label;
}
$("theme-btn")?.addEventListener("click", () => setTheme(themeIsDark() ? "light" : "dark"));
/** Charts and maps read their colours when drawn, so draw what is showing again. */
window.addEventListener("themechange", () => {
  syncThemeButton();
  if (document.getElementById("general")?.isConnected && state.settings) renderGeneral();
  if (!$("tab-applications").hidden && !$("apps-insights").hidden && state.overview && window.Chart) renderCharts(state.overview);
  if (!$("tab-feed").hidden && feedView === "map") showMap("map-feed");
  if (!$("tab-criteria").hidden) showMap("map-criteria");
});
syncThemeButton();
function themeSwitch() {
  const current = themeChoice() || "system";
  return el("div", { class: "modes small", role: "radiogroup", "aria-label": "Udseende" },
    ...[["system", "Følg systemet"], ["light", "Lys"], ["dark", "Mørk"]].map(([t, label]) =>
      el("button", { type: "button", role: "radio", "aria-checked": String(t === current), "data-ro-ok": true, onclick: () => setTheme(t === "system" ? null : t) }, label)));
}

function renderGeneral() {
  const modes = el("div", { class: "modes", role: "radiogroup", "aria-label": "Tilstand", id: "modes" },
    ...[["live", "Live", "Dine rigtige data"], ["demo", "Demo", "Eksempeldata, intet sendes"], ["test", "Test", "Sandkasse til systemtjek"]]
      .map(([m, label, title]) => el("button", { type: "button", role: "radio", "data-mode": m, "aria-checked": String(m === MODE), title, onclick: () => setMode(m) }, label)));
  const section = (title, ...body) => el("div", { class: "section first", style: "margin-bottom:24px" }, el("h3", {}, title), ...body);
  $("general").replaceChildren(...[
    section("Sprog", langSwitch()),
    section("Udseende", themeSwitch()),
    PUBLIC_DEMO ? null : section("Tilstand", modes, el("dl", { class: "kv small", style: "margin-top:8px" },
      el("dt", {}, "Live"), el("dd", {}, "Dine rigtige data."),
      el("dt", {}, "Demo"), el("dd", {}, "Eksempeldata. Intet sendes, og ændringer gemmes kun i demodatabasen."),
      el("dt", {}, "Test"), el("dd", {}, "Sandkasse til systemtjek med Workerens egen testformular."))),
    READONLY ? null : section("Opsætningsguide", el("p", { class: "muted", style: "margin-top:0" }, "Fem korte trin: område og budget, størrelse og ønsker, dig selv, din tekst og hjemmesider."),
      el("button", { class: "btn", type: "button", onclick: openWizard }, "Start opsætningsguiden")),
    section("Brug som app", el("p", { class: "muted", style: "margin:0" }, "Åbn dashboardet på telefonen, og vælg “Føj til hjemmeskærm” i browserens menu. Så åbner det som en app.")),
    PUBLIC_DEMO ? null : section("Log ud", el("form", { method: "post", action: "/logout", id: "logout" }, el("button", { class: "btn", type: "submit", "data-ro-ok": true }, "Log ud"))),
  ].filter(Boolean));
}

// ---------------------------------------------------------------- setup guide
const WIZ_TEMPLATE = {
  da: "Hej {udlejer}\n\nJeg er meget interesseret i boligen på {adresse} i {område} og vil gerne komme til fremvisning. Jeg kan flytte ind fra {indflytning}.\n\n[Skriv et par linjer om dig og din husstand: arbejde eller studie, og hvorfor du vil være en god lejer.]\n\nVenlig hilsen\n[Dit navn]",
  en: "Hello {udlejer}\n\nI am very interested in the home at {adresse} in {område} and would like to come to a viewing. I can move in from {indflytning}.\n\n[Write a few lines about you and your household: work or studies, and why you would be a good tenant.]\n\nKind regards\n[Your name]",
};
const wizardDone = () => { try { return localStorage.getItem("bolig-wizard") === "done"; } catch { return true; } };
const markWizardDone = () => { try { localStorage.setItem("bolig-wizard", "done"); } catch { /* ignore */ } };

function openWizard() {
  if (READONLY || !state.settings) return;
  let step = 0, current;
  const steps = [wizArea, wizSize, wizAbout, wizText, wizSites];
  const go = async (to, save) => {
    if (save && !(await current.save())) return;
    if (to >= steps.length) {
      markWizardDone();
      sheet.close();
      showTab("feed");
      toast("Agenten kører nu i prøvekørsel. Den sender intet, før du slår det til under Hjemmesider.");
      return;
    }
    step = Math.max(0, to);
    draw();
  };
  function draw() {
    current = steps[step]();
    openSheet(current.title, [
      el("div", { class: "wizard-steps", role: "img", "aria-label": `Trin ${step + 1} af ${steps.length}` }, ...steps.map((_, i) => el("span", { class: i === step ? "on" : "" }))),
      ...current.body, current.err,
    ], [
      step ? el("button", { class: "btn", type: "button", onclick: () => go(step - 1) }, "Tilbage") : null,
      el("button", { class: "btn", type: "button", onclick: () => go(step + 1) }, "Spring over"),
      el("button", { class: "btn primary", type: "button", onclick: () => go(step + 1, true) }, step === steps.length - 1 ? "Start i prøvekørsel" : "Næste"),
    ].filter(Boolean), { wide: true });
  }
  sheet.addEventListener("close", markWizardDone, { once: true });
  draw();
}

function wizArea() {
  const p = currentProfile(), s = p.search || {}, err = el("p", { class: "errors" });
  const zip = el("input", { value: (s.zip_codes || []).join(", "), placeholder: "fx 2100, 1800-2000" });
  const areas = el("input", { value: (s.areas || []).join(", "), placeholder: "fx Frederiksberg" });
  const max = el("input", { type: "number", min: 0, value: s.max_total_rent ?? "", placeholder: "fx 15000" });
  const est = el("p", { class: "estimate muted", style: "margin:0" });
  const upd = () => { est.textContent = tr(estimateText(weekly((l) => hardMatch({ ...s, zip_codes: list(zip.value), areas: list(areas.value), max_total_rent: num(max.value) ?? null }, l)), "boliger har passet")); };
  [zip, areas, max].forEach((x) => x.addEventListener("input", upd));
  upd();
  return { title: "Hvor vil du bo, og hvad må det koste?", err, body: [
    el("p", { class: "muted", style: "margin:0" }, "Vælg bydele eller postnumre, og hvad du højst vil betale om måneden inkl. aconto."),
    areaChips(zip, p.country, upd), field("Postnumre (komma, fx 1000-1499, 2100)", zip), field("Områdenavne (komma)", areas),
    field("Maks. husleje i alt inkl. aconto (kr./md.)", max), est],
  save: async () => {
    const prof = currentProfile();
    prof.search = { ...prof.search, zip_codes: list(zip.value), areas: list(areas.value) };
    const v = num(max.value);
    if (v === undefined) delete prof.search.max_total_rent; else prof.search.max_total_rent = v;
    return saveSetting("profile", prof, err);
  } };
}

function wizSize() {
  const p = currentProfile(), s = p.search || {}, err = el("p", { class: "errors" });
  const minM2 = el("input", { type: "number", min: 0, value: s.min_m2 ?? "" });
  const minRooms = el("input", { type: "number", min: 0, value: s.min_rooms ?? "" });
  const maxRooms = el("input", { type: "number", min: 0, value: s.max_rooms ?? "" });
  const wishes = Array.isArray(s.wish_list) ? structuredClone(s.wish_list) : wishesFromText(s.wishes);
  const has = (t) => wishes.some((w) => w.text.trim().toLowerCase() === tr(t).toLowerCase());
  const chips = el("div", { class: "area-chips" });
  const draw = () => chips.replaceChildren(...WISH_SUGGESTIONS.map(([t, weight]) => el("button", { type: "button", class: "chip", "aria-pressed": String(has(t)),
    title: `${tr(WEIGHTS[weight])}: ${tr(WEIGHT_HELP[weight])}`,
    onclick: () => { const i = wishes.findIndex((w) => w.text.trim().toLowerCase() === tr(t).toLowerCase()); if (i >= 0) wishes.splice(i, 1); else wishes.push({ text: tr(t), weight }); draw(); } },
    `${weight === "avoid" ? "✗ " : ""}${tr(t)}`)));
  draw();
  return { title: "Størrelse og ønsker", err, body: [
    el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Min. m²", minM2), field("Min. værelser", minRooms), field("Maks. værelser", maxRooms)),
    el("div", {}, el("p", { class: "muted", style: "margin:0 0 8px" }, "Hvad er vigtigt for dig? LLM'en giver hver bolig en score ud fra dine ønsker. ✗ betyder, at du helst vil undgå det."), chips)],
  save: async () => {
    const prof = currentProfile();
    const sx = { ...prof.search };
    for (const [k, inp] of [["min_m2", minM2], ["min_rooms", minRooms], ["max_rooms", maxRooms]]) { const v = num(inp.value); if (v === undefined) delete sx[k]; else sx[k] = v; }
    const clean = wishes.map((w) => ({ text: w.text.trim(), weight: w.weight || "important" })).filter((w) => w.text);
    prof.search = { ...sx, wish_list: clean, wishes: wishesText(clean) };
    return saveSetting("profile", prof, err);
  } };
}

function wizAbout() {
  const p = currentProfile(), a = p.applicant || {}, conf = p.booking?.confirmations || {}, err = el("p", { class: "errors" });
  const inp = (name, attrs) => el("input", { name, value: a[name] ?? "", ...attrs });
  const fields = { name: inp("name", { autocomplete: "name" }), email: inp("email", { type: "email", autocomplete: "email" }), phone: inp("phone", { autocomplete: "tel" }),
    birth_date: inp("birth_date", { type: "date" }), adults: inp("adults", { type: "number", min: 1, value: a.adults ?? 1 }), kids: inp("kids", { type: "number", min: 0, value: a.kids ?? 0 }) };
  const rki = el("input", { type: "checkbox", checked: conf.rki_not_present !== undefined && conf.rki_not_present !== false });
  const noPet = el("input", { type: "checkbox", checked: conf.no_pet !== undefined && conf.no_pet !== false });
  return { title: "Om dig", err, body: [
    privacyPromise(),
    el("form", { class: "settings", onsubmit: (e) => e.preventDefault() }, field("Navn", fields.name), field("E-mail", fields.email), field("Telefon", fields.phone),
      field("Fødselsdato", fields.birth_date), field("Voksne i husstanden", fields.adults), field("Børn i husstanden", fields.kids)),
    el("div", {}, el("p", { class: "muted", style: "margin:0 0 8px" }, "Nogle udlejere stiller spørgsmål i formularen. Agenten svarer kun på dem, du har sat hak ved. Andre spørgsmål stopper agenten, og du får en push."),
      el("label", { class: "check" }, rki, el("span", {}, "Jeg er ikke registreret i RKI", el("span", { class: "muted small" }, " · RKI er et register over ubetalt gæld. Sæt kun hak, hvis det passer."))),
      el("label", { class: "check", style: "margin-top:8px" }, noPet, el("span", {}, "Jeg har ingen kæledyr", el("span", { class: "muted small" }, " · Sæt kun hak, hvis det passer.")))),
  ],
  save: async () => {
    const prof = currentProfile();
    prof.applicant = { ...prof.applicant, name: fields.name.value, email: fields.email.value, phone: fields.phone.value, birth_date: fields.birth_date.value || undefined,
      adults: num(fields.adults.value), kids: num(fields.kids.value) };
    const c = { ...(prof.booking?.confirmations || {}) };
    if (rki.checked) c.rki_not_present = true; else delete c.rki_not_present;
    if (noPet.checked) c.no_pet = true; else delete c.no_pet;
    prof.booking = { time: "17:00", day: "earliest", ...prof.booking, confirmations: c };
    return saveSetting("profile", prof, err);
  } };
}

function wizText() {
  const templates = templatesFrom(state.settings.message?.value);
  const err = el("p", { class: "errors" });
  const ta = el("textarea", { rows: 12, "aria-label": "Ansøgningstekst" }, templates[0]?.text || WIZ_TEMPLATE[LANG] || WIZ_TEMPLATE.da);
  const preview = el("div", { class: "preview", translate: "no" });
  const sample = { ...(state.overview?.listings?.[0] || { address: "Eksempelvej 1, 2. th", city: "København Ø", available_from: "2027-01-01" }), landlord: tr("Udlejer") };
  const upd = () => { preview.textContent = renderPreview(ta.value, sample); };
  ta.addEventListener("input", upd);
  upd();
  return { title: "Din ansøgningstekst", err, body: [
    el("p", { class: "muted", style: "margin:0" }, "Agenten sender altid din egen tekst. LLM'en skriver eller ændrer den aldrig. Pladsholderne i { } udfyldes for hver bolig."),
    ta, el("div", {}, el("p", { class: "small muted", style: "margin:0 0 4px" }, "Forhåndsvisning"), preview)],
  save: async () => {
    if (/\[[^\]]*\]/.test(ta.value)) { showErrors(err, ["Skriv dine egne ord i stedet for teksten i [ ]."]); return false; }
    const cur = state.settings.message?.value;
    const value = cur && typeof cur === "object" && Array.isArray(cur.templates)
      ? { templates: cur.templates.map((t, i) => (i === 0 ? { ...t, text: ta.value } : t)) } : ta.value;
    return saveSetting("message", value, err);
  } };
}

function wizSites() {
  const err = el("p", { class: "errors" });
  const siteList = el("div");
  renderCatalog(siteList);
  const nt = currentProfile().notify || {};
  const hasRule = (nt.rules || []).length > 0;
  const allNew = el("input", { type: "checkbox", checked: !hasRule });
  return { title: "Hjemmesider og besked", err, body: [
    el("p", { class: "muted", style: "margin:0" }, "Vælg de udlejere, du vil følge. Agenten tjekker dem hvert minut."), siteList,
    el("div", {}, el("label", { class: "check" }, allNew, "Giv mig en push for alle nye boliger, der passer til mine kriterier"),
      el("p", { class: "muted small", style: "margin:6px 0 0" }, "Push kommer i ntfy-appen. Du forbinder telefonen under Indstillinger → Notifikationer.")),
  ],
  save: async () => {
    const prof = currentProfile();
    prof.limits = { dry_run: true, live_sources: [], max_submissions_per_day: 5, ...prof.limits };
    if (allNew.checked && !(prof.notify?.rules || []).length) prof.notify = { ...prof.notify, rules: [{ enabled: true, ...criteriaRule(prof), name: tr("Som mine kriterier") }] };
    return saveSetting("profile", prof, err);
  } };
}

// ---------------------------------------------------------------- load
async function loadSettings() {
  state.settings = await api("/settings");
  renderCriteria(); renderScoring(); renderNotify(); renderApplicant(); renderMessage(); renderSources();
  if (state.overview) {
    // The overview was loaded with the page: bring what comes from the profile up to date at once.
    const limits = state.settings.profile?.value?.limits;
    if (limits) {
      const live = new Set(limits.live_sources || []);
      state.overview.dry_run = limits.dry_run !== false;
      for (const a of state.overview.active || []) a.live = live.has(a.source);
    }
    renderStatus(state.overview); // the status line's readiness needs the settings
  }
}

async function load() {
  state.overview = await api("/overview");
  const o = state.overview;
  $("enabled").checked = o.enabled;
  $("enabled-label").textContent = tr(o.enabled ? "Aktiv" : "Slået fra");
  renderStatus(o); renderNeeds(o); renderFeed(); renderBoard(o);
  renderKpis(o); renderViewings(o); renderEvents(o); renderReplies(o); renderFunnel(o);
  if (!$("apps-insights").hidden && !$("tab-applications").hidden) {
    if (window.Chart) renderCharts(o); else window.addEventListener("load", () => renderCharts(o), { once: true });
  }
  $("load-error").hidden = true;
  state.loadedAt = Date.now();
}

function showLoadError(e) {
  const box = $("load-error");
  box.className = "error-banner";
  box.hidden = false;
  box.replaceChildren(icon("alert"), `${tr("Kunne ikke hente data")}: ${e.message}`, el("button", { class: "btn small", type: "button", "data-ro-ok": true, onclick: refresh }, "Prøv igen"));
  if (!state.overview) $("feed").replaceChildren();
}

async function refresh() {
  try {
    await load();
    await loadSettings();
  } catch (e) {
    showLoadError(e);
  }
}

// ---------------------------------------------------------------- pull to refresh
/**
 * Saved to the home screen, iOS gives the page no way to reload: no address bar, no pull-to-refresh.
 * So the page does it itself. At the top of the page, pull down: a bubble follows your finger, turns
 * when far enough ("Slip for at opdatere"), spins while the data is fetched again, and ends in a tick.
 * If a new version of the dashboard has been deployed meanwhile, the page reloads itself instead.
 * Coming back to the app after a while (it was in the background) refreshes the same way, unasked.
 * Only in the home-screen app: in Safari the browser's own pull-to-refresh already does this.
 */
const STANDALONE = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || /[?&]ptr=1\b/.test(location.search);
const PULL_READY = 64, PULL_MAX = 104;
const ptr = { box: null, label: null, x: 0, y: 0, tracking: false, active: false, ready: false, busy: false };
function ptrBox() {
  if (!ptr.box) {
    ptr.label = el("span", { class: "ptr-label" });
    ptr.box = el("div", { class: "ptr", role: "status", "aria-live": "polite" }, el("span", { class: "ptr-icon" }, icon("refresh"), icon("check")), ptr.label);
    document.body.append(ptr.box);
  }
  return ptr.box;
}
function ptrShow(dist, mode, text) {
  const box = ptrBox();
  box.className = `ptr ${mode}`;
  box.style.setProperty("--pull", `${dist}px`);
  box.style.setProperty("--turn", `${Math.min(1, dist / PULL_READY) * 270}deg`);
  if (text !== undefined) ptr.label.textContent = tr(text);
  const pulling = mode.startsWith("pulling");
  for (const n of [$("mode-banner"), $("main")]) { // the page follows the finger, and eases back when let go
    n.style.transition = pulling ? "none" : "";
    n.style.transform = pulling ? `translateY(${Math.round(dist * 0.35)}px)` : "";
  }
}
function ptrHide() {
  if (!ptr.box) return;
  ptr.box.className = "ptr leaving";
  for (const n of [$("mode-banner"), $("main")]) n.style.transform = "";
}
/** The dashboard's own files, to notice a deploy: their ETags now and when the page was opened. */
const assetTags = () => Promise.all(["/app.js", "/style.css"].map((u) => fetch(u, { method: "HEAD", cache: "no-store" }).then((r) => r.headers.get("etag")).catch(() => null)))
  .then((t) => t.join("|"));
const startTags = STANDALONE ? assetTags() : null;
async function pullRefresh(dist = PULL_READY) {
  if (ptr.busy) return;
  ptr.busy = true;
  ptrShow(dist, "busy", "Opdaterer…");
  const started = Date.now();
  try {
    const [before, now] = await Promise.all([startTags, assetTags()]);
    if (before && now && before !== now && !now.includes("null")) {
      ptrShow(dist, "busy", "Ny version. Genindlæser…");
      location.reload();
      return;
    }
    await load();
    if (state.settings && $("tab-settings").hidden) await loadSettings(); // never under a form you are editing
    await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - started)))); // long enough to see it spin
    ptrShow(dist, "done", "Opdateret");
  } catch (e) {
    ptrShow(dist, "failed", "Kunne ikke opdatere");
  }
  setTimeout(() => { ptrHide(); ptr.busy = false; }, 1000);
}
if (STANDALONE) {
  document.documentElement.classList.add("standalone");
  const atTop = () => (document.scrollingElement || document.documentElement).scrollTop <= 0;
  document.addEventListener("touchstart", (e) => {
    ptr.tracking = false;
    if (ptr.busy || sheet.open || e.touches.length !== 1 || !atTop() || e.target.closest(".map, dialog, input, textarea, select")) return;
    ptr.tracking = true; ptr.active = false; ptr.ready = false;
    ptr.x = e.touches[0].clientX; ptr.y = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!ptr.tracking) return;
    const dx = e.touches[0].clientX - ptr.x, dy = e.touches[0].clientY - ptr.y;
    if (!ptr.active) {
      if (dy > 8 && dy > Math.abs(dx) * 1.3 && atTop()) ptr.active = true;
      else if (Math.abs(dx) > 8 || dy < -4) { ptr.tracking = false; return; }
      else return;
    }
    e.preventDefault(); // no rubber band: the bubble moves instead
    const dist = Math.min(PULL_MAX, (dy - 8) * 0.55);
    const ready = dist >= PULL_READY;
    if (ready !== ptr.ready && navigator.vibrate) navigator.vibrate(8);
    ptr.ready = ready;
    ptrShow(dist, ready ? "pulling ready" : "pulling", ready ? "Slip for at opdatere" : "Træk for at opdatere");
  }, { passive: false });
  const end = () => {
    if (!ptr.tracking) return;
    ptr.tracking = false;
    if (!ptr.active) return;
    if (ptr.ready) pullRefresh(PULL_READY); else ptrHide();
  };
  document.addEventListener("touchend", end);
  document.addEventListener("touchcancel", () => { if (ptr.active && !ptr.busy) ptrHide(); ptr.tracking = false; });
  // Back from the background after a while: refresh, and show it.
  const resumed = () => { if (!document.hidden && state.loadedAt && Date.now() - state.loadedAt > 30_000 && !sheet.open) pullRefresh(PULL_READY); };
  document.addEventListener("visibilitychange", resumed);
  window.addEventListener("pageshow", (e) => { if (e.persisted) resumed(); });
}

translateDom(document.body);

(async () => {
  renderGeneral();
  renderMode();
  applyRoute();
  $("feed").replaceChildren(...Array.from({ length: 6 }, () => el("div", { class: "skeleton", "aria-hidden": "true" })));
  await refresh();
  if (!READONLY && MODE === "live" && state.settings && (!state.settings.profile || !state.settings.sources?.value?.length) && !wizardDone()) openWizard();
  setInterval(() => { if (!document.hidden && !sheet.open) load().catch(showLoadError); }, 60_000);
  if (MODE === "live") registerServiceWorker();
  openFromLink(location.search);
})();

/** "/?listing=cej:123" (from a push): show that listing, then tidy the address. */
function openFromLink(search) {
  const key = new URLSearchParams(search).get("listing");
  if (!key) return;
  history.replaceState(null, "", location.pathname + location.hash);
  const l = state.overview?.listings.find((x) => `${x.source}:${x.id}` === key);
  if (!l) { showTab("feed"); return; }
  if (!location.hash.startsWith("#feed")) showTab("feed");
  markSeen(l, true);
  openListing(l);
}
// A tapped push while the app is already open: the service worker asks the page to show it.
navigator.serviceWorker?.addEventListener("message", async (e) => {
  if (e.data?.type !== "open") return;
  const search = new URL(e.data.url, location.origin).search;
  if (!state.overview || Date.now() - (state.loadedAt || 0) > 10_000) await load().catch(() => {});
  if (sheet.open) sheet.close();
  openFromLink(search);
});
