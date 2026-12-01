"use strict";
// Light or dark: "light", "dark", or nothing to follow the system. Loaded in <head> without defer, so the
// chosen look is set before the first paint (no flash of the other theme). Per device, in localStorage.
(() => {
  const KEY = "bolig-theme";
  const saved = () => { try { const t = localStorage.getItem(KEY); return t === "light" || t === "dark" ? t : null; } catch { return null; } };
  const systemDark = () => matchMedia("(prefers-color-scheme: dark)").matches;
  function apply(theme) {
    const root = document.documentElement;
    if (theme) root.dataset.theme = theme; else delete root.dataset.theme;
    const dark = theme ? theme === "dark" : systemDark();
    // The browser bar on a phone follows the page, not only the system.
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) m.content = dark ? "#171b1e" : "#ffffff";
  }
  window.themeChoice = saved;
  window.themeIsDark = () => (saved() ? saved() === "dark" : systemDark());
  window.setTheme = (theme) => {
    try { if (theme) localStorage.setItem(KEY, theme); else localStorage.removeItem(KEY); } catch { /* per-device convenience only */ }
    apply(theme);
    window.dispatchEvent(new Event("themechange"));
  };
  apply(saved());
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!saved()) { apply(null); window.dispatchEvent(new Event("themechange")); } });
  document.addEventListener("DOMContentLoaded", () => apply(saved()));
})();
