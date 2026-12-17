// Boucle A–B, vitesse de lecture et accélération progressive.
// Utilise depuis index.html : v (la vidéo), cfg (réglages du métronome), $.
(() => {
"use strict";

const el = id => document.getElementById(id);
const GKEY = "metronome-video-loop-global";
const SKEY = id => "metronome-video-loop-" + id;
const g = { rate: 100, snap: true, trainer: { on: false, start: 70, step: 5, every: 2, target: 100 },
            ...JSON.parse(localStorage.getItem(GKEY) || "{}") };
const saveG = () => localStorage.setItem(GKEY, JSON.stringify(g));

let song = null, st = null;           // st : {a, b, on, saved: [{name, a, b}]}
let laps = 0, prevT = 0;
const saveS = () => song && localStorage.setItem(SKEY(song.id), JSON.stringify(st));

const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = t => {
  if (t == null || !isFinite(t)) return "—";
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};
const duration = () => (isFinite(v.duration) && v.duration) || song?.duration || 0;
const valid = () => st && st.a != null && st.b != null && st.b - st.a >= 0.2;

// ------------------------------------------------------------ mesures
// grille des temps de la page (base 2.2+ : elle suit chaque temps du morceau) ; sinon tempo fixe
const grid = () => window.vmGrid?.() || null;
function measureLen(t = v.currentTime) {
  const G = grid();
  if (G) { const k = G.measureAt(t); return G.measureStart(k + 1) - G.measureStart(k); }
  return cfg ? cfg.meter * 60 / cfg.bpm : null;
}
function measureStart(k) {            // début de la mesure n° k (accent compris)
  const G = grid();
  if (G) return G.measureStart(k);
  return cfg.offset / 1000 + (cfg.accent + k * cfg.meter) * 60 / cfg.bpm;
}
function snapNear(t) {              // barre de mesure la plus proche
  const G = grid();
  if (G) {
    const x = (G.beatIndexAt(t) - G.accent) / G.meter;
    return Math.max(0, Math.min(duration() || Infinity, G.measureStart(Math.round(x))));
  }
  const L = measureLen(); if (!L) return t;
  const k = Math.round((t - measureStart(0)) / L);
  return Math.max(0, Math.min(duration() || Infinity, measureStart(k)));
}
// pose A ou B ; avec « caler sur les mesures », chaque point va sur la barre de mesure
// la plus proche (on appuie toujours un peu en avance ou en retard)
function setPoint(which, t) {
  t = Math.max(0, Math.min(t, duration() || t));
  if (g.snap && cfg) t = snapNear(t);
  st[which] = Math.round(t * 1000) / 1000;
  if (st.a != null && st.b != null && st.b < st.a) [st.a, st.b] = [st.b, st.a];
  if (g.snap && cfg && st.a != null && st.b != null && st.b - st.a < 0.2)   // même barre : 1 mesure
    st.b = Math.round((st.a + measureLen(st.a + 0.05)) * 1000) / 1000;
  if (which === "b" && st.a != null) st.on = true;
  laps = 0; saveS(); render();
}
function measuresIn() {
  const G = grid();
  if (G && valid()) return (G.beatIndexAt(st.b) - G.beatIndexAt(st.a)) / G.meter;
  const L = measureLen();
  return valid() && L ? (st.b - st.a) / L : null;
}

// ------------------------------------------------------------ vitesse
function applyRate() {
  v.preservesPitch = true;                 // ralentir sans changer la hauteur
  v.playbackRate = g.rate / 100;
}
function setRate(r) {
  g.rate = Math.max(25, Math.min(150, Math.round(r)));
  saveG(); applyRate(); render();
}
function startTrainer() {
  laps = 0;
  setRate(g.trainer.start);
}

// ------------------------------------------------------------ boucle
function jumpToA() {
  v.currentTime = st.a;
  laps++;
  const tr = g.trainer;
  if (tr.on && laps % Math.max(1, tr.every) === 0 && g.rate < tr.target) {
    setRate(Math.min(tr.target, g.rate + tr.step));
  } else render();
}
setInterval(() => {
  if (!song) return;
  const t = v.currentTime;
  if (st.on && valid() && !v.paused && !v.seeking) {
    // on ne ramène à A que si la lecture franchit B (pas si on a sauté plus loin exprès)
    if (prevT < st.b && t >= st.b - 0.015 && t < st.b + 0.6) jumpToA();
  }
  prevT = v.currentTime;
  drawHead();
}, 15);

// ------------------------------------------------------------ rendu
function drawHead() {
  const d = duration(), head = el("lpHead");
  if (head && d) head.style.left = `${(100 * v.currentTime / d).toFixed(3)}%`;
}

function render() {
  const box = el("loopPanel");
  if (!song) { box.hidden = true; return; }
  box.hidden = false;
  const d = duration();
  el("lpA").textContent = fmt(st.a);
  el("lpB").textContent = fmt(st.b);
  el("lpOn").textContent = "Boucle : " + (st.on ? "ON" : "OFF");
  el("lpOn").classList.toggle("off", !st.on);
  el("lpOn").disabled = !valid();
  el("lpSnap").checked = g.snap;
  const m = measuresIn();
  el("lpInfo").textContent = valid()
    ? `${(st.b - st.a).toFixed(1)} s` + (m ? ` · ${Math.abs(m - Math.round(m)) < 0.05 ? Math.round(m) : m.toFixed(1)} mesure${m >= 1.95 ? "s" : ""}` : "") +
      (laps ? ` · tour ${laps + 1}` : "")
    : "Pose A puis B pendant la lecture (touches A et B).";
  const reg = el("lpRegion");
  if (valid() && d) {
    reg.hidden = false;
    reg.style.left = `${100 * st.a / d}%`; reg.style.width = `${100 * (st.b - st.a) / d}%`;
    reg.classList.toggle("off", !st.on);
  } else reg.hidden = true;
  el("lpMarks").innerHTML = (song.notes || []).map(n =>
    `<div class="lp-warn" style="left:${100 * n.from / (d || 1)}%;width:${100 * (n.to - n.from) / (d || 1)}%" title="Passage hors grille du métronome"></div>`).join("");
  el("lpSaved").innerHTML = st.saved.map((s, i) =>
    `<span class="lp-chip"><button class="small" data-load="${i}" title="${fmt(s.a)} → ${fmt(s.b)}">${esc(s.name)}</button>` +
    `<button class="small lp-x" data-del="${i}" title="Supprimer">×</button></span>`).join("") +
    `<button class="small" id="lpSave" ${valid() ? "" : "disabled"}>+ Enregistrer cette boucle</button>`;

  el("lpRate").value = g.rate;
  el("lpRateVal").textContent = `${g.rate} %`;
  const bpmHere = grid() ? grid().bpmAt(valid() ? (st.a + st.b) / 2 : v.currentTime) : cfg?.bpm;
  el("lpBpm").textContent = bpmHere ? `≈ ${(bpmHere * g.rate / 100).toFixed(0)} BPM` : "";
  const tr = g.trainer;
  el("lpTr").checked = tr.on;
  el("lpTrStart").value = tr.start; el("lpTrStep").value = tr.step;
  el("lpTrEvery").value = tr.every; el("lpTrTarget").value = tr.target;
  el("lpTrState").textContent = !tr.on ? "" : !st.on || !valid()
    ? "Active une boucle pour démarrer."
    : g.rate >= tr.target ? `Objectif atteint : ${tr.target} % 🎉`
    : `+${tr.step} % dans ${tr.every - (laps % tr.every)} tour(s)`;
  drawHead();
}

function build() {
  el("loopPanel").innerHTML = `
    <div class="lp-row">
      <h2>Boucle A–B</h2>
      <span class="lp-point"><button class="small" id="lpSetA" title="Poser le début ici (touche A)">A ⟵ ici</button>
        <button class="small lp-n" data-nudge="a:-0.1">−</button><b id="lpA"></b><button class="small lp-n" data-nudge="a:0.1">+</button></span>
      <span class="lp-point"><button class="small" id="lpSetB" title="Poser la fin ici (touche B)">B ⟵ ici</button>
        <button class="small lp-n" data-nudge="b:-0.1">−</button><b id="lpB"></b><button class="small lp-n" data-nudge="b:0.1">+</button></span>
      <button id="lpOn">Boucle : OFF</button>
      <button class="small" id="lpGoA" title="Revenir au début de la boucle">⏮ A</button>
      <button class="small" id="lpClear">Effacer</button>
      <label title="A et B se placent sur la barre de mesure la plus proche (selon le métronome)">
        <input type="checkbox" id="lpSnap"> Caler sur les mesures</label>
      <span class="kp-muted" id="lpInfo"></span>
    </div>
    <div class="lp-track" id="lpTrack" title="Clique pour aller à cet endroit">
      <div id="lpMarks"></div>
      <div class="lp-region" id="lpRegion" hidden></div>
      <div class="lp-head" id="lpHead"></div>
    </div>
    <div class="lp-row lp-saved" id="lpSaved"></div>
    <div class="lp-row">
      <h3>Vitesse</h3>
      <input type="range" id="lpRate" min="25" max="150" step="1">
      <b id="lpRateVal"></b> <span class="kp-muted" id="lpBpm"></span>
      <span>${[50, 60, 70, 80, 90, 100].map(r => `<button class="small" data-rate="${r}">${r} %</button>`).join(" ")}</span>
    </div>
    <div class="lp-row">
      <label><input type="checkbox" id="lpTr"> <b>Accélération progressive</b></label>
      <label>de <input type="number" id="lpTrStart" min="25" max="150" step="5"> %</label>
      <label>à <input type="number" id="lpTrTarget" min="25" max="150" step="5"> %</label>
      <label>+<input type="number" id="lpTrStep" min="1" max="25" step="1"> %</label>
      <label>tous les <input type="number" id="lpTrEvery" min="1" max="20" step="1"> tour(s)</label>
      <span class="kp-muted" id="lpTrState"></span>
    </div>
    <p class="hint"><kbd>A</kbd>/<kbd>B</kbd> début/fin de boucle · <kbd>L</kbd> boucle on/off · <kbd>-</kbd>/<kbd>+</kbd> vitesse ±5 %</p>`;

  el("lpSetA").onclick = () => setPoint("a", v.currentTime);
  el("lpSetB").onclick = () => setPoint("b", v.currentTime);
  el("lpOn").onclick = () => { st.on = !st.on; laps = 0; saveS(); if (st.on && g.trainer.on) startTrainer(); render(); };
  el("lpGoA").onclick = () => { if (st.a != null) v.currentTime = st.a; };
  el("lpClear").onclick = () => { st.a = st.b = null; st.on = false; laps = 0; saveS(); render(); };
  el("lpSnap").onchange = e => { g.snap = e.target.checked; saveG(); };
  el("lpRate").oninput = e => setRate(+e.target.value);
  el("lpTr").onchange = e => { g.trainer.on = e.target.checked; saveG(); if (g.trainer.on) startTrainer(); else render(); };
  for (const [id, k, lo, hi] of [["lpTrStart", "start", 25, 150], ["lpTrTarget", "target", 25, 150],
                                 ["lpTrStep", "step", 1, 25], ["lpTrEvery", "every", 1, 20]])
    el(id).onchange = e => {
      g.trainer[k] = Math.max(lo, Math.min(hi, Math.round(+e.target.value || lo))); saveG();
      if (k === "start" && g.trainer.on) startTrainer(); else render();
    };
  el("lpTrack").onclick = e => {
    const r = e.currentTarget.getBoundingClientRect(), d = duration();
    if (d) v.currentTime = d * (e.clientX - r.left) / r.width;
  };
  el("loopPanel").addEventListener("click", e => {
    const t = e.target;
    if (t.dataset.nudge) {
      const [w, dt] = t.dataset.nudge.split(":");
      if (st[w] == null) return;
      st[w] = Math.max(0, Math.round((st[w] + +dt) * 10) / 10);   // réglage fin : pas de calage
      if (st.a != null && st.b != null && st.b < st.a) [st.a, st.b] = [st.b, st.a];
      saveS(); render();
    } else if (t.dataset.rate) setRate(+t.dataset.rate);
    else if (t.dataset.load) {
      const s = st.saved[+t.dataset.load];
      Object.assign(st, { a: s.a, b: s.b, on: true }); laps = 0; saveS();
      v.currentTime = s.a; if (g.trainer.on) startTrainer(); render();
    } else if (t.dataset.del) { st.saved.splice(+t.dataset.del, 1); saveS(); render(); }
    else if (t.id === "lpSave" && valid()) {
      const name = prompt("Nom de la boucle (ex. Refrain, Solo…)", `Boucle ${st.saved.length + 1}`);
      if (name && name.trim()) { st.saved.push({ name: name.trim().slice(0, 40), a: st.a, b: st.b }); saveS(); render(); }
    }
    if (t.tagName === "BUTTON") t.blur();
  });
  el("loopPanel").addEventListener("change", e => e.target.blur?.());

  document.addEventListener("keydown", e => {
    if (!song || e.ctrlKey || e.metaKey || e.altKey) return;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "a") setPoint("a", v.currentTime);
    else if (k === "b") setPoint("b", v.currentTime);
    else if (k === "l" && valid()) el("lpOn").click();
    else if (k === "-" ) setRate(g.rate - 5);
    else if (k === "+" || k === "=") setRate(g.rate + 5);
  });
  v.addEventListener("loadedmetadata", () => { applyRate(); render(); });
}

window.loopPanel = {
  load(s) {
    song = s; laps = 0;
    st = s ? { a: null, b: null, on: false, saved: [], ...JSON.parse(localStorage.getItem(SKEY(s.id)) || "{}") } : null;
    if (s) applyRate();
    render();
  },
  end: () => (song && st.on && valid() ? st.b : null),
  // point de départ du décompte : A si la boucle est active et qu'on est hors de la boucle
  startPoint: () => (song && st.on && valid() && (v.currentTime < st.a || v.currentTime >= st.b - 0.05) ? st.a : null),
};

build();
})();
