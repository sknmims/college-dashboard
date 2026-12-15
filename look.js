// How the app looks and feels on this device. Loaded before the page draws, so a chosen theme never flashes.
(() => {
  const OPT = {
    theme: ["system", "light", "dark"], font: ["manrope", "system", "serif", "wide"], text: ["0.9", "1", "1.15", "1.3"], zoom: ["0.9", "1", "1.1", "1.25"],
    clock: ["12", "24"], motion: ["system", "less"], buzz: ["on", "off"], open: ["today", "week", "people", "files", "attendance"]
  };
  const DEF = { theme: "system", font: "manrope", text: "1", zoom: "1", clock: "12", motion: "system", buzz: "on", open: "today" };
  const FONT = { manrope: "Manrope,system-ui,sans-serif", system: "system-ui,sans-serif", serif: "ui-serif,Georgia,'Noto Serif',serif", wide: "Verdana,'DejaVu Sans',sans-serif" };
  const GROUND = { light: "#eceef1", dark: "#000000" }, root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
  const look = window.look = {
    v: { ...DEF }, FONT,
    calm: () => look.v.motion === "less" || still.matches,
    buzz: p => look.v.buzz === "on" && navigator.userActivation?.hasBeenActive && navigator.vibrate?.(p),
    set(o) { use(o); try { localStorage.look = JSON.stringify(look.v); } catch { /* private window */ } },
    apply() {
      const v = look.v; root.style.colorScheme = v.theme === "system" ? "" : v.theme; root.classList.toggle("calm", v.motion === "less");
      root.style.setProperty("--text", v.text); root.style.setProperty("--zoom", v.zoom); root.style.setProperty("--body", FONT[v.font]);
      for (const m of document.querySelectorAll("meta[name=theme-color]")) m.content = GROUND[v.theme === "system" ? m.dataset.t : v.theme];
    }
  };
  const use = o => { for (const k in OPT) if (OPT[k].includes(String(o?.[k]))) look.v[k] = String(o[k]); look.apply(); };
  let saved; try { saved = JSON.parse(localStorage.look || "{}"); } catch { /* damaged or blocked */ }
  use(saved);
})();
