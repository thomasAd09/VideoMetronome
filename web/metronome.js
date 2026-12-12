// Métronome seul : subdivisions, accents par temps, mesures muettes, accélération, décompte.
(() => {
"use strict";
const el = id => document.getElementById(id);

const KEY = "metronome-standalone";
const DEF = { bpm: 90, beats: 4, sub: 1, sound: "bip", vol: 0.8, countIn: false,
              accents: null,                         // par temps : 2 accent, 1 normal, 0 muet
              gap: { on: false, play: 2, mute: 2 },
              trainer: { on: false, step: 5, every: 4, target: 140 } };
let S = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
S.gap = { ...DEF.gap, ...S.gap }; S.trainer = { ...DEF.trainer, ...S.trainer };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
function fixAccents() {
  const a = Array.isArray(S.accents) ? S.accents.slice(0, S.beats) : [];
  while (a.length < S.beats) a.push(a.length ? 1 : 2);
  S.accents = a;
}
fixAccents();

const SUBS = { 1: "Noires", 2: "Croches", 3: "Triolets", 4: "Doubles croches" };
const TEMPO_NAMES = [[40, "Grave"], [60, "Largo"], [66, "Larghetto"], [76, "Adagio"], [108, "Andante"],
                     [120, "Moderato"], [156, "Allegro"], [176, "Vivace"], [200, "Presto"], [999, "Prestissimo"]];
const tempoName = b => TEMPO_NAMES.find(([m]) => b < m)[1];

// ------------------------------------------------------------------ son
let ctx = null, out = null;
function ensureAudio() {
  if (!ctx) { ctx = new AudioContext(); out = ctx.createGain(); out.connect(ctx.destination); }
  out.gain.value = S.vol;
  if (ctx.state === "suspended") ctx.resume();
}
// level : 3 décompte, 2 accent, 1 temps, 0.5 subdivision
function click(t, level) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  const wood = S.sound === "bois";
  const f = level === 3 ? 2000 : level === 2 ? (wood ? 1250 : 1760) : level === 1 ? (wood ? 900 : 1100) : (wood ? 700 : 800);
  o.type = wood ? "triangle" : "sine";
  o.frequency.setValueAtTime(f, t);
  if (wood) o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.03);
  const peak = level >= 2 ? 1 : level === 1 ? 0.7 : 0.35;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (wood ? 0.04 : 0.06));
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.08);
}

// ------------------------------------------------------------ séquenceur
let playing = false, timer = null, nextT = 0, tickN = 0, bar = 0, counting = false, startedAt = 0;
const ticksPerBar = () => S.beats * S.sub;
const tickDur = () => 60 / S.bpm / S.sub;
function barMuted(b) {
  if (!S.gap.on) return false;
  const cycle = S.gap.play + S.gap.mute;
  return b % cycle >= S.gap.play;
}

function scheduleTick(t) {
  const beat = Math.floor(tickN / S.sub), sub = tickN % S.sub;
  if (counting) {
    if (sub === 0) { click(t, 3); ui(t, { count: beat + 1, beat }); }
    return;
  }
  const muted = barMuted(bar);
  if (sub === 0) {
    const a = S.accents[beat] ?? 1;
    if (!muted && a > 0) click(t, a);
    ui(t, { beat, bar, muted });
  } else if (!muted && (S.accents[beat] ?? 1) > 0) click(t, 0.5);
}

function advanceBar() {
  bar++;
  const tr = S.trainer;
  if (tr.on && bar % Math.max(1, tr.every) === 0 && S.bpm < tr.target) {
    S.bpm = Math.min(tr.target, S.bpm + tr.step); save();
    queueRender();
  }
}

function tick() {
  while (nextT < ctx.currentTime + 0.12) {
    scheduleTick(nextT);
    nextT += tickDur();
    if (++tickN >= ticksPerBar()) {
      tickN = 0;
      if (counting) counting = false; else advanceBar();
    }
  }
}

function play() {
  ensureAudio();
  playing = true; tickN = 0; bar = 0; counting = S.countIn;
  nextT = ctx.currentTime + 0.06; startedAt = performance.now();
  timer = setInterval(tick, 20); tick();
  render();
}
function stop() {
  playing = false; clearInterval(timer);
  uiTimers.forEach(clearTimeout); uiTimers = [];
  document.querySelectorAll(".mt-beat").forEach(d => d.classList.remove("on"));
  render();
}

// ------------------------------------------------------------- affichage
let uiTimers = [];
function ui(t, w) {
  uiTimers.push(setTimeout(() => {
    if (!playing) return;
    document.querySelectorAll(".mt-beat").forEach((d, i) => {
      d.classList.toggle("on", i === w.beat);
      d.classList.toggle("ghost", !!w.muted || !!w.count);
    });
    el("mtState").textContent = w.count ? `Décompte : ${w.count}`
      : `Mesure ${w.bar + 1}` + (w.muted ? " · silence : garde le tempo !" : "");
    setTimeout(() => document.querySelectorAll(".mt-beat")[w.beat]?.classList.remove("on"), 90);
  }, Math.max(0, (t - ctx.currentTime) * 1000)));
  if (uiTimers.length > 64) uiTimers = uiTimers.slice(-32);
}
let renderQueued = false;
function queueRender() { if (!renderQueued) { renderQueued = true; setTimeout(() => { renderQueued = false; render(); }); } }

function render() {
  el("mtBpm").textContent = S.bpm;
  el("mtName").textContent = tempoName(S.bpm);
  el("mtSlider").value = S.bpm;
  el("mtPlay").textContent = playing ? "■ Stop" : "▶ Démarrer";
  el("mtPlay").classList.toggle("off", playing);
  el("mtBeats").value = S.beats;
  el("mtSub").value = S.sub;
  el("mtSound").value = S.sound;
  el("mtVol").value = S.vol;
  el("mtCount").checked = S.countIn;
  el("mtGap").checked = S.gap.on; el("mtGapPlay").value = S.gap.play; el("mtGapMute").value = S.gap.mute;
  const tr = S.trainer;
  el("mtTr").checked = tr.on; el("mtTrStep").value = tr.step; el("mtTrEvery").value = tr.every; el("mtTrTarget").value = tr.target;
  el("mtDots").innerHTML = S.accents.map((a, i) =>
    `<button class="mt-beat lvl${a}" data-beat="${i}" title="Clique : accent → normal → muet">${i + 1}</button>`).join("");
  if (!playing) el("mtState").textContent = "Espace : démarrer / arrêter · ↑ ↓ : ±1 BPM (Maj : ±5)";
}
setInterval(() => {
  if (!playing) return;
  const s = Math.floor((performance.now() - startedAt) / 1000);
  el("mtTime").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}, 250);

function setBpm(b) { S.bpm = Math.max(30, Math.min(300, Math.round(b))); save(); render(); }

let taps = [];
function tap() {
  const now = performance.now();
  taps = taps.filter(t => now - t < 2500); taps.push(now);
  if (taps.length >= 3) setBpm(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1)));
}

function build() {
  el("mtSub").innerHTML = Object.entries(SUBS).map(([k, n]) => `<option value="${k}">${n}</option>`).join("");
  el("mtPlay").onclick = () => (playing ? stop() : play());
  el("mtSlider").oninput = e => setBpm(+e.target.value);
  document.querySelectorAll("[data-bpm]").forEach(b => b.onclick = () => setBpm(S.bpm + +b.dataset.bpm));
  el("mtTap").onclick = tap;
  el("mtBeats").onchange = e => { S.beats = Math.max(1, Math.min(12, +e.target.value || 4)); fixAccents(); tickN = 0; save(); render(); };
  el("mtSub").onchange = e => { S.sub = +e.target.value; tickN = 0; save(); render(); };
  el("mtSound").onchange = e => { S.sound = e.target.value; save(); };
  el("mtVol").oninput = e => { S.vol = +e.target.value; if (out) out.gain.value = S.vol; save(); };
  el("mtCount").onchange = e => { S.countIn = e.target.checked; save(); };
  el("mtGap").onchange = e => { S.gap.on = e.target.checked; save(); };
  el("mtGapPlay").onchange = e => { S.gap.play = Math.max(1, +e.target.value || 1); save(); };
  el("mtGapMute").onchange = e => { S.gap.mute = Math.max(1, +e.target.value || 1); save(); };
  el("mtTr").onchange = e => { S.trainer.on = e.target.checked; save(); };
  el("mtTrStep").onchange = e => { S.trainer.step = Math.max(1, +e.target.value || 1); save(); };
  el("mtTrEvery").onchange = e => { S.trainer.every = Math.max(1, +e.target.value || 1); save(); };
  el("mtTrTarget").onchange = e => { S.trainer.target = Math.max(30, Math.min(300, +e.target.value || 120)); save(); };
  el("mtDots").onclick = e => {
    const b = e.target.closest("[data-beat]"); if (!b) return;
    const i = +b.dataset.beat; S.accents[i] = (S.accents[i] + 2) % 3;   // 2 → 1 → 0 → 2
    save(); render();
  };
  el("metroCard").addEventListener("change", e => e.target.blur?.());
  document.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); e.target.blur?.(); playing ? stop() : play(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setBpm(S.bpm + (e.shiftKey ? 5 : 1)); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setBpm(S.bpm - (e.shiftKey ? 5 : 1)); }
  });
}

build();
render();
window.__metronome = { play, stop, tick: () => tick(), S: () => S, state: () => ({ bar, tickN, counting }) };
})();
