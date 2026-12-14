// Page 🧩 Modules : catalogue, installation (téléchargement), activation, mise à jour, désinstallation.
(() => {
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ko = n => n < 1024 ? n + " o" : Math.round(n / 1024) + " Ko";
let busy = false;

function msg(text, kind = "") { $("msg").textContent = text; $("msg").className = "hint " + kind; }

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" },
                               body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Erreur");
  return d;
}

async function load() {
  let cat = null, mods;
  try {
    cat = await api("GET", "/api/modules/catalog");
    mods = cat.modules;
    $("src").textContent = `Modules disponibles (source : ${cat.source}).`;
  } catch (e) {
    // hors ligne : on montre au moins les modules déjà installés
    const inst = await api("GET", "/api/modules").catch(() => []);
    mods = inst.map(m => ({ ...m, installed: m.version, update: false }));
    $("src").textContent = "";
    msg("Catalogue indisponible : " + e.message + " Les modules déjà installés restent utilisables.", "err");
  }
  const names = Object.fromEntries(mods.map(m => [m.id, m.name]));
  $("mods").innerHTML = mods.map(m => {
    const inst = !!m.installed, on = inst && m.enabled;
    const badge = !inst ? "" : m.update ? `<span class="badge up">Mise à jour : ${esc(m.installed)} → ${esc(m.version)}</span>`
      : `<span class="badge">${on ? "✓ Installé" : "Désactivé"}</span>`;
    const req = (m.requires || []).length
      ? `<span class="req">Installe aussi : ${m.requires.map(r => esc(names[r] || r)).join(", ")}</span>` : "";
    const where = m.page ? "Ajoute une page au menu." : m.panel ? "S'affiche sous la vidéo, page Morceaux." : "";
    const acts = !inst
      ? `<button class="go" data-act="install" data-id="${m.id}">Installer</button>`
      : (m.update ? `<button class="go" data-act="install" data-id="${m.id}">Mettre à jour</button>` : "") +
        `<button class="small" data-act="${on ? "disable" : "enable"}" data-id="${m.id}">${on ? "Désactiver" : "Activer"}</button>` +
        `<button class="small danger" data-act="remove" data-id="${m.id}">Désinstaller</button>`;
    return `<div class="mod ${on ? "on" : inst ? "off" : ""}">
      <h2><span class="ico">${esc(m.icon)}</span>${esc(m.name)}<small>v${esc(m.version)}${m.size ? " · " + ko(m.size) : ""}</small></h2>
      ${badge}<p>${esc(m.description)}</p>
      ${m.note ? `<span class="note">ℹ ${esc(m.note)}</span>` : ""}${req}
      <span class="note">${where}</span>
      <div class="acts">${acts}</div></div>`;
  }).join("");
  $("mods").querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, b.dataset.id, names));
}

async function act(what, id, names) {
  if (busy) return;
  if (what === "remove" && !confirm(`Désinstaller « ${names[id]} » ? Tes réglages et données (morceaux, pistes, prises) sont conservés.`)) return;
  busy = true;
  document.querySelectorAll("[data-act]").forEach(b => b.disabled = true);
  msg(what === "install" ? "Téléchargement et installation…" : "Un instant…");
  try {
    if (what === "install") {
      const r = await api("POST", `/api/modules/${id}/install`);
      msg("Installé : " + r.installed.map(x => names[x] || x).join(", ") + ". Rechargement…", "ok");
    } else if (what === "remove") {
      await api("DELETE", `/api/modules/${id}`);
      msg("Désinstallé. Rechargement…", "ok");
    } else {
      await api("POST", `/api/modules/${id}/enable`, { on: what === "enable" });
      msg((what === "enable" ? "Activé" : "Désactivé") + ". Rechargement…", "ok");
    }
    setTimeout(() => location.reload(), 600);      // le menu et les encarts suivent
  } catch (e) {
    msg(e.message === "Failed to fetch" ? "Le serveur ne répond pas." : e.message, "err");
    busy = false;
    load();
  }
}

load();
})();
