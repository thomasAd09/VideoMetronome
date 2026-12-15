// Pistes séparées par l'IA (Demucs) : batterie, basse, chant, guitare, piano, reste.
// Chaque piste est un <audio> caché, calé en permanence sur la vidéo (lecture, pause, saut,
// boucle A–B, ralenti) ; en mode « pistes », la vidéo est coupée et on entend le mixage.
// Utilise depuis index.html : v (la vidéo).
(() => {
"use strict";

const el = id => document.getElementById(id);
const panel = el("stemsPanel");
const NAMES = {
  guitar: ["🎸", "Guitare"], vocals: ["🎤", "Chant"], bass: ["🎵", "Basse"],
  drums: ["🥁", "Batterie"], piano: ["🎹", "Piano"], other: ["🎶", "Reste"],
};
const ORDER = ["guitar", "vocals", "bass", "drums", "piano", "other"];
const SKEY = id => "metronome-video-stems-" + id;
const PRESETS = {
  "Sans guitare": { mute: ["guitar"] },
  "Guitare seule": { solo: "guitar" },
  "Sans chant": { mute: ["vocals"] },
  "Tout": { mute: [] },
};

let song = null, st = null, iaReady = null, ia = {};   // ia : réponse de /api/separation
let audios = {};                       // piste -> <audio>
let active = false, muting = false;
let job = null;                        // {vid, id, message, progress, error}

const stems = () => ORDER.filter(s => song?.stems?.includes(s));
const saveS = () => song && localStorage.setItem(SKEY(song.id), JSON.stringify(st));
const fresh = () => ({ mode: "stems", vol: {}, mute: ["guitar"], solo: null });

// ------------------------------------------------------------ lecteurs audio
function destroy() {
  for (const a of Object.values(audios)) { a.pause(); a.removeAttribute("src"); a.load(); }
  audios = {};
}
function build() {
  destroy();
  for (const s of stems()) {
    const a = new Audio();
    a.preload = "auto";
    a.preservesPitch = true;
    a.src = `/stems/${encodeURIComponent(song.id)}/${s}.m4a`;
    a.onerror = () => { if (song) setStatus(`Impossible de lire la piste ${NAMES[s][1]}.`, "err"); };
    audios[s] = a;
  }
}
function gainOf(s) {
  const on = st.solo ? st.solo === s : !st.mute.includes(s);
  return on ? (st.vol[s] ?? 1) : 0;
}
function applyVolumes() {
  for (const [s, a] of Object.entries(audios)) a.volume = Math.max(0, Math.min(1, gainOf(s) * v.volume));
}
function setVideoMuted(m) { muting = true; v.muted = m; setTimeout(() => { muting = false; }, 0); }

function setActive(on) {
  const was = active;
  active = on && Object.keys(audios).length > 0;
  if (active !== was) setVideoMuted(active);     // on ne touche au son de la vidéo que si c'est nous qui l'avions coupé
  if (active) { applyVolumes(); seekAll(); if (!v.paused) playAll(); }
  else pauseAll();
}
function seekAll() { for (const a of Object.values(audios)) a.currentTime = v.currentTime; }
function pauseAll() { for (const a of Object.values(audios)) a.pause(); }
function playAll() {
  for (const a of Object.values(audios)) {
    a.playbackRate = v.playbackRate;
    a.currentTime = v.currentTime;
    a.play().catch(() => {});
  }
}

v.addEventListener("playing", () => { if (active) playAll(); });
v.addEventListener("pause", pauseAll);
v.addEventListener("waiting", pauseAll);
v.addEventListener("ended", pauseAll);
v.addEventListener("seeking", () => { if (active) seekAll(); });
v.addEventListener("volumechange", () => {
  if (muting || !active) return applyVolumes();
  if (!v.muted) { st.mode = "original"; saveS(); setActive(false); render(); }  // son de la vidéo remis par l'utilisateur
  else applyVolumes();
});

// Rattrapage : léger changement de vitesse pour les petits écarts, saut pour les grands.
setInterval(() => {
  if (!active || v.paused || v.seeking) return;
  const r = v.playbackRate;
  for (const a of Object.values(audios)) {
    if (a.seeking || a.readyState < 2) continue;
    if (a.paused) { a.currentTime = v.currentTime; a.playbackRate = r; a.play().catch(() => {}); continue; }
    const d = a.currentTime - v.currentTime;            // > 0 : la piste est en avance
    if (Math.abs(d) > 0.25) { a.currentTime = v.currentTime; a.playbackRate = r; }
    else if (Math.abs(d) > 0.02) a.playbackRate = r * (1 - Math.max(-0.08, Math.min(0.08, d * 1.5)));
    else a.playbackRate = r;
  }
}, 200);

// ------------------------------------------------------------ séparation
async function separate() {
  const vid = song.id;
  job = { vid, message: "Envoi…", progress: 0 };
  render();
  try {
    const r = await fetch(`/api/songs/${encodeURIComponent(vid)}/separate`, { method: "POST" });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Erreur");
    while (true) {
      await new Promise(res => setTimeout(res, 800));
      const j = await (await fetch("/api/job/" + data.job)).json();
      if (j.state === "error") throw new Error(j.message);
      if (j.state === "done") {
        job = null;
        if (song?.id === vid) { Object.assign(song, j.song); load(song); }
        else render();
        return;
      }
      job.message = j.message; job.progress = j.progress || 0;
      if (song?.id === vid) render();
    }
  } catch (err) {
    job = { vid, error: err.message === "Failed to fetch" ? "Le serveur ne répond pas." : err.message };
    if (song?.id === vid) render();
  }
}
async function erase() {
  if (!confirm(`Effacer les pistes séparées de « ${song.title} » ? (tu pourras les recalculer)`)) return;
  setActive(false); destroy();
  const r = await fetch(`/api/songs/${encodeURIComponent(song.id)}/stems`, { method: "DELETE" });
  if (r.ok) { delete song.stems; localStorage.removeItem(SKEY(song.id)); }
  render();
}

// ------------------------------------------------------------ affichage
function setStatus(msg, kind = "") {
  const s = el("spStatus"); if (s) { s.textContent = msg; s.className = "hint " + kind; }
}
function render() {
  if (!song) { panel.hidden = true; return; }
  panel.hidden = false;
  const has = stems().length > 0;
  const mine = job && job.vid === song.id ? job : null;
  let h = `<div class="sp-row"><h2>🎛 Pistes séparées (IA)</h2>`;
  if (!has) {
    if (mine && !mine.error) {
      h += `<span class="sp-prog"><span style="width:${mine.progress}%"></span></span>
            <span class="hint sp-inline">${mine.message}</span></div>`;
    } else if (iaReady === false && ia.install) {
      h += `<span class="sp-prog"><span style="width:${ia.install.progress || 0}%"></span></span>
            <span class="hint sp-inline">Installation de l'IA : ${ia.install.message || "…"}</span></div>
            <p class="hint">Tu peux continuer à jouer pendant ce temps (ça peut prendre 10 à 30 minutes).</p>`;
    } else if (iaReady === false && ia.can_install) {
      h += `<button id="spInstall">Installer l'IA</button>
            <span class="hint sp-inline">Une seule fois, ~3 Go à télécharger, ~4 Go sur le disque${ia.gpu ? ` (utilisera ta ${ia.gpu})` :
            " (sans carte graphique compatible, chaque séparation prendra quelques minutes)"}.</span></div>
            <p class="hint">Pour retirer la guitare (ou le chant…) du vrai son du morceau.</p>`;
      if (ia.error) h += `<p class="hint err">${ia.error}</p>`;
    } else if (iaReady === false) {
      h += `</div><p class="hint">Pour retirer la guitare (ou le chant…) du vrai son du morceau, installe l'IA une fois :
            dans un terminal Ubuntu : <kbd>sudo apt install python3-venv</kbd> puis
            <kbd>bash "installed/pistes/installer-ia.sh"</kbd> (~3 Go). Relance ensuite l'application.</p>`;
    } else {
      h += `<button id="spGo"${iaReady ? "" : " disabled"}>Séparer les pistes</button>
            <span class="hint sp-inline">Retire la guitare (ou le chant…) du vrai son du morceau.
            Une seule fois par morceau, ~30 s avec la carte graphique.</span></div>`;
      if (mine?.error) h += `<p class="hint err">${mine.error}</p>`;
    }
    panel.innerHTML = h;
    el("spGo")?.addEventListener("click", separate);
    el("spInstall")?.addEventListener("click", installIA);
    return;
  }
  const solo = st.solo;
  h += `<span class="sp-mode">
          <button id="spOrig" class="${st.mode === "original" ? "" : "off"}">Son original</button><button
           id="spStems" class="${st.mode === "stems" ? "" : "off"}">Pistes séparées</button></span>
        <span class="sp-presets">${Object.keys(PRESETS).map(p => `<button class="small" data-preset="${p}">${p}</button>`).join("")}</span>
        <button class="small danger" id="spErase" title="Effacer les pistes de ce morceau">Effacer</button></div>
      <div class="sp-strips${st.mode === "original" ? " dim" : ""}">`;
  for (const s of stems()) {
    const [ico, name] = NAMES[s], vol = Math.round((st.vol[s] ?? 1) * 100);
    const muted = st.mute.includes(s), soloed = solo === s, silent = gainOf(s) === 0;
    h += `<div class="sp-strip${silent ? " silent" : ""}">
            <span class="sp-name">${ico} ${name}</span>
            <button class="small sp-m${muted ? " on" : ""}" data-mute="${s}" title="Couper (G pour la guitare)">M</button>
            <button class="small sp-s${soloed ? " on" : ""}" data-solo="${s}" title="Écouter seule">S</button>
            <input type="range" min="0" max="100" value="${vol}" data-vol="${s}">
            <span class="sp-val">${vol} %</span>
          </div>`;
  }
  h += `</div><p id="spStatus" class="hint">${st.mode === "stems"
    ? "La vidéo est coupée : tu entends le mixage ci-dessus. Le volume de la vidéo reste le volume général. <kbd>G</kbd> guitare on/off."
    : "Tu entends le son original de la vidéo."}</p>`;
  panel.innerHTML = h;

  el("spOrig").onclick = () => { st.mode = "original"; saveS(); setActive(false); render(); };
  el("spStems").onclick = () => { st.mode = "stems"; saveS(); setActive(true); render(); };
  el("spErase").onclick = erase;
  panel.querySelectorAll("[data-preset]").forEach(b => b.onclick = () => {
    const p = PRESETS[b.dataset.preset];
    st.mute = [...(p.mute || [])]; st.solo = p.solo || null; st.mode = "stems";
    saveS(); setActive(true); render();
  });
  panel.querySelectorAll("[data-mute]").forEach(b => b.onclick = () => toggleMute(b.dataset.mute));
  panel.querySelectorAll("[data-solo]").forEach(b => b.onclick = () => {
    st.solo = st.solo === b.dataset.solo ? null : b.dataset.solo; saveS(); applyVolumes(); render();
  });
  panel.querySelectorAll("[data-vol]").forEach(r => r.oninput = () => {
    st.vol[r.dataset.vol] = r.value / 100; saveS(); applyVolumes();
    r.nextElementSibling.textContent = r.value + " %";
  });
  panel.querySelectorAll("button, input").forEach(x => x.addEventListener("change", () => x.blur()));
  panel.querySelectorAll("button").forEach(x => x.addEventListener("click", () => x.blur()));
}
function toggleMute(s) {
  st.mute = st.mute.includes(s) ? st.mute.filter(x => x !== s) : [...st.mute, s];
  st.solo = null; saveS(); applyVolumes(); render();
}

document.addEventListener("keydown", e => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.key === "g" || e.key === "G") && song?.stems?.includes("guitar")) {
    if (st.mode !== "stems") { st.mode = "stems"; setActive(true); }
    toggleMute("guitar");
  }
});

function load(s) {
  setActive(false); destroy();
  song = s || null;
  if (!song) return render();
  st = { ...fresh(), ...JSON.parse(localStorage.getItem(SKEY(song.id)) || "{}") };
  if (stems().length) { build(); setActive(st.mode === "stems"); }
  render();
}

// L'IA s'installe depuis l'application (Windows, Mac, Linux) : on suit la tâche jusqu'au bout.
async function checkIA() {
  try {
    const d = await (await fetch("/api/separation")).json();
    ia = { ...d, error: ia.error }; iaReady = !!d.available;
    if (d.job) return followInstall(d.job);
  } catch { iaReady = false; }
  render();
}
async function followInstall(jid) {
  while (true) {
    const j = await (await fetch("/api/job/" + jid)).json().catch(() => ({ state: "error", message: "Le serveur ne répond plus." }));
    if (j.state !== "running") {
      ia.install = null; ia.error = j.state === "error" ? j.message : null;
      return checkIA();
    }
    ia.install = j; iaReady = false; render();
    await new Promise(r => setTimeout(r, 1000));
  }
}
async function installIA() {
  ia.error = null;
  const r = await fetch("/api/separation/install", { method: "POST" }).then(r => r.json()).catch(() => ({}));
  if (r.job) followInstall(r.job); else { ia.error = "Impossible de lancer l'installation."; render(); }
}
checkIA();

window.stemsPanel = { load };
})();
