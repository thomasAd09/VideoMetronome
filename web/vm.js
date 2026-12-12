// Commun à toutes les pages : menu construit d'après les modules installés,
// chargement des fichiers d'un module (encarts de la page Morceaux, dépendances).
window.VM = (() => {
"use strict";
const list = fetch("/api/modules").then(r => r.json()).catch(() => []);
const enabled = () => list.then(ms => ms.filter(m => m.enabled));
const loaded = new Set();

function loadCss(href) {
  if (loaded.has(href)) return;
  loaded.add(href);
  const l = document.createElement("link");
  l.rel = "stylesheet"; l.href = href;
  document.head.appendChild(l);
}
function loadJs(src) {
  if (loaded.has(src)) return Promise.resolve();
  loaded.add(src);
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = src; s.async = false;
    s.onload = ok; s.onerror = () => ko(new Error("Chargement impossible : " + src));
    document.body.appendChild(s);
  });
}
// fichiers d'encart d'un module (ex. le manche du module Tonalité dans le Backing track)
async function assets(id) {
  const m = (await enabled()).find(x => x.id === id);
  if (!m?.panel) return false;
  (m.panel.css || []).forEach(f => loadCss(`/m/${id}/${f}`));
  for (const f of m.panel.js || []) await loadJs(`/m/${id}/${f}`);
  return true;
}
// encarts des modules actifs, dans l'ordre, dans le conteneur donné (page Morceaux)
async function panels(box) {
  for (const m of await enabled()) {
    if (!m.panel) continue;
    if (!document.getElementById(m.panel.id)) {
      const s = document.createElement("section");
      s.id = m.panel.id; s.hidden = true;
      box.appendChild(s);
    }
    try { await assets(m.id); } catch (e) { console.error(e); }
  }
}
async function nav() {
  const el = document.getElementById("nav");
  if (!el) return;
  const here = location.pathname;
  const links = [["/", "🎬 Morceaux"]];
  for (const m of await enabled()) if (m.page) links.push([`/m/${m.id}/${m.page.file}`, `${m.icon} ${m.page.label}`]);
  links.push(["/modules.html", "🧩 Modules"]);
  el.innerHTML = "";
  for (const [href, text] of links) {
    const a = document.createElement("a");
    a.href = href; a.textContent = text;
    if (href === here || (href === "/" && here === "/index.html")) a.className = "cur";
    el.appendChild(a);
  }
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", nav); else nav();

return { modules: list, enabled, has: async id => (await enabled()).some(m => m.id === id), assets, panels, loadJs, loadCss, nav };
})();
