// Générateur de backing track : batterie, basse et accords synthétisés en Web Audio.
(() => {
"use strict";
const el = id => document.getElementById(id);

// =============================================================== accords
const QUAL = {
  "": [0,4,7], "m": [0,3,7], "7": [0,4,7,10], "maj7": [0,4,7,11], "m7": [0,3,7,10],
  "dim": [0,3,6], "m7b5": [0,3,6,10], "sus4": [0,5,7], "sus2": [0,2,7], "5": [0,7],
  "6": [0,4,7,9], "m6": [0,3,7,9], "9": [0,4,7,10,14],
};
const QUAL_ALIAS = {
  "": "", "M": "", "maj": "", "m": "m", "min": "m", "-": "m", "7": "7",
  "maj7": "maj7", "M7": "maj7", "Δ": "maj7", "Δ7": "maj7", "7M": "maj7",
  "m7": "m7", "min7": "m7", "-7": "m7", "dim": "dim", "°": "dim", "o": "dim",
  "m7b5": "m7b5", "m7♭5": "m7b5", "ø": "m7b5", "sus4": "sus4", "sus": "sus4", "sus2": "sus2",
  "5": "5", "6": "6", "m6": "m6", "9": "9",
};
const QUAL_SHOW = { "dim": "°", "m7b5": "m7♭5" };
const LETTERS = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11,
                  do: 0, "ré": 2, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

function parseChord(tok) {
  const m = tok.match(/^(do|ré|re|mi|fa|sol|la|si|[a-g])([#♯b♭]?)(.*)$/i);
  if (!m) return null;
  let root = LETTERS[m[1].toLowerCase()];
  if (m[2] === "#" || m[2] === "♯") root++;
  if (m[2] === "b" || m[2] === "♭") root--;
  const q = QUAL_ALIAS[m[3]];
  if (q === undefined) return null;
  return { root: (root + 12) % 12, q };
}
// "Am F C G" ou "Am | F | % | G" : un accord par mesure, % répète le précédent
function parseProgression(text) {
  const bars = [], bad = [];
  for (const tok of text.split(/[\s|]+/).filter(Boolean)) {
    if (tok === "%" && bars.length) { bars.push(bars.at(-1)); continue; }
    const c = parseChord(tok);
    if (c) bars.push(c); else bad.push(tok);
  }
  return { bars, bad };
}

// =============================================================== grilles
const PRESETS = {
  major: [
    ["Pop : I – V – vi – IV", [[0,""],[7,""],[9,"m"],[5,""]]],
    ["Rock : I – IV – V – IV", [[0,""],[5,""],[7,""],[5,""]]],
    ["Années 50 : I – vi – IV – V", [[0,""],[9,"m"],[5,""],[7,""]]],
    ["Blues 12 mesures", [[0,"7"],[0,"7"],[0,"7"],[0,"7"],[5,"7"],[5,"7"],[0,"7"],[0,"7"],[7,"7"],[5,"7"],[0,"7"],[7,"7"]]],
    ["Jazz : ii – V – I", [[2,"m7"],[7,"7"],[0,"maj7"],[0,"maj7"]]],
    ["Mixolydien : I – ♭VII – IV – I", [[0,""],[10,""],[5,""],[0,""]]],
    ["Un seul accord (pour travailler une gamme)", [[0,""]]],
  ],
  minor: [
    ["i – VI – III – VII", [[0,"m"],[8,""],[3,""],[10,""]]],
    ["i – VII – VI – VII", [[0,"m"],[10,""],[8,""],[10,""]]],
    ["Andalouse : i – VII – VI – V", [[0,"m"],[10,""],[8,""],[7,""]]],
    ["i – iv – v – i", [[0,"m"],[5,"m"],[7,"m"],[0,"m"]]],
    ["Dorien : i – IV", [[0,"m7"],[5,""]]],
    ["Blues mineur 12 mesures", [[0,"m7"],[0,"m7"],[0,"m7"],[0,"m7"],[5,"m7"],[5,"m7"],[0,"m7"],[0,"m7"],[8,"7"],[7,"7"],[0,"m7"],[7,"7"]]],
    ["Un seul accord (pour travailler une gamme)", [[0,"m"]]],
  ],
};

// =============================================================== styles
// pas = double-croches (16 par mesure) ou croches de triolet (12, shuffle)
// basse : [pas, durée en pas, degré] ; accords : [pas, durée] ou "arp"
const EIGHTHS = [0,2,4,6,8,10,12,14];
const STYLES = {
  rock: { name: "Rock", grid: 16, bpm: 120, sound: "drive",
    kick: [0,8,10], snare: [4,12], hat: EIGHTHS, ohat: [],
    bass: EIGHTHS.map(s => [s, 1.8, "R"]), chords: EIGHTHS.map(s => [s, 1.6]) },
  pop: { name: "Pop", grid: 16, bpm: 100, sound: "pad",
    kick: [0,7,8], snare: [4,12], hat: EIGHTHS.filter(s => s !== 14), ohat: [14],
    bass: [[0,3,"R"],[6,2,"R"],[8,4,"R"],[12,2,"5"],[14,2,"R"]], chords: [[0,16]] },
  funk: { name: "Funk", grid: 16, bpm: 100, sound: "stab",
    kick: [0,3,10], snare: [4,12], ghost: [7,9,15], hat: [...Array(16).keys()], ohat: [],
    bass: [[0,1,"R"],[3,1,"8"],[6,1,"R"],[8,1,"R"],[10,1,"5"],[11,1,"8"],[14,1,"b7"]],
    chords: [[2,0.8],[6,0.8],[10,0.8],[13,0.8]] },
  blues: { name: "Blues shuffle", grid: 12, bpm: 90, sound: "stab",
    kick: [0,6], snare: [3,9], hat: [0,2,3,5,6,8,9,11], ohat: [],
    bass: [[0,2,"R"],[2,1,"3"],[3,2,"5"],[5,1,"6"],[6,2,"b7"],[8,1,"6"],[9,2,"5"],[11,1,"3"]],
    chords: [[3,1.6],[9,1.6]] },
  ballad: { name: "Ballade (arpèges)", grid: 16, bpm: 70, sound: "arp",
    kick: [0,10], snare: [4,12], hat: [0,4,8,12], ohat: [], soft: true,
    bass: [[0,8,"R"],[8,8,"5"]], chords: "arp" },
};

// =============================================================== réglages
const KEY = "jam-settings";
const DEF = { root: 9, mode: "minor", preset: 0, text: "", custom: false, style: "rock", bpm: 120,
              perChord: 1, vol: { drums: 0.8, bass: 0.8, chords: 0.6, master: 0.8 }, countIn: true };
let S = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
S.vol = { ...DEF.vol, ...S.vol };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

const nn = (pc, root = S.root, mode = S.mode) => window.keyPanel.noteName(pc, root, mode);
const chordName = c => nn(c.root) + (QUAL_SHOW[c.q] ?? c.q);
function presetText() {
  const p = PRESETS[S.mode][S.preset] || PRESETS[S.mode][0];
  return p[1].map(([iv, q]) => chordName({ root: (S.root + iv) % 12, q })).join(" ");
}
let bars = [];
function rebuildBars() {
  if (!S.custom) S.text = presetText();
  const { bars: b, bad } = parseProgression(S.text);
  bars = b.length ? b : parseProgression(presetText()).bars;
  el("jmErr").textContent = bad.length ? `Accord(s) non reconnu(s) ignoré(s) : ${bad.join(", ")}` : "";
}

// =============================================================== audio
let ctx = null, bus = null, noise = null;
function ensureAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    makeBus();
  }
  if (ctx.state === "suspended") ctx.resume();
}
// une chaîne de mixage neuve ; à l'arrêt on éteint l'ancienne, ce qui coupe les notes déjà programmées
function makeBus() {
  const master = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  bus = { master, comp };
  for (const k of ["drums", "bass", "chords"]) { bus[k] = ctx.createGain(); bus[k].connect(master); }
  applyVolumes();
}
function applyVolumes() {
  if (!bus) return;
  bus.master.gain.value = S.vol.master;
  bus.drums.gain.value = S.vol.drums;
  bus.bass.gain.value = S.vol.bass * 0.55;
  bus.chords.gain.value = S.vol.chords * 0.35;
}
const midiHz = m => 440 * 2 ** ((m - 69) / 12);
function env(g, t, peak, a, d) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function kick(t, v = 1) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  env(g, t, v, 0.003, 0.35);
  o.connect(g).connect(bus.drums); o.start(t); o.stop(t + 0.4);
}
function noiseHit(t, freq, type, peak, dur, q = 0.8) {
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
  env(g, t, peak, 0.002, dur);
  n.connect(f).connect(g).connect(bus.drums); n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.05);
}
function snare(t, v = 1) {
  noiseHit(t, 1800, "bandpass", 0.7 * v, 0.18);
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "triangle"; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  env(g, t, 0.45 * v, 0.002, 0.1);
  o.connect(g).connect(bus.drums); o.start(t); o.stop(t + 0.15);
}
const hat = (t, v = 1) => noiseHit(t, 7500, "highpass", 0.22 * v, 0.045);
const ohat = (t, v = 1) => noiseHit(t, 7000, "highpass", 0.18 * v, 0.28);
function stick(t, accent) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = accent ? 1500 : 1100;
  env(g, t, 0.5, 0.001, 0.05);
  o.connect(g).connect(bus.drums); o.start(t); o.stop(t + 0.08);
}

function bassNote(t, midi, dur) {
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = "sawtooth"; o.frequency.value = midiHz(midi);
  f.type = "lowpass"; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(300, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(1, t + 0.006);
  g.gain.setValueAtTime(0.8, t + Math.max(0.01, dur - 0.04));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03);
  o.connect(f).connect(g).connect(bus.bass); o.start(t); o.stop(t + dur + 0.05);
}

function voice(t, midi, dur, sound, delay = 0) {
  t += delay;
  const f = ctx.createBiquadFilter(), g = ctx.createGain();
  f.type = "lowpass";
  const oscs = [];
  const types = sound === "pad" ? ["sawtooth", "triangle"] : sound === "arp" ? ["triangle", "sine"] : ["sawtooth", "square"];
  for (const [i, type] of types.entries()) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = midiHz(midi); o.detune.value = i ? 7 : -7;
    o.connect(f); oscs.push(o);
  }
  if (sound === "pad") {
    f.frequency.value = 1400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.08);
    g.gain.setValueAtTime(0.45, t + Math.max(0.1, dur - 0.1));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
  } else if (sound === "arp") {
    f.frequency.value = 2500;
    env(g, t, 0.9, 0.004, Math.max(0.4, dur * 2.5));
  } else {
    f.frequency.setValueAtTime(sound === "drive" ? 2200 : 3000, t);
    f.frequency.exponentialRampToValueAtTime(700, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  f.connect(g).connect(bus.chords);
  for (const o of oscs) { o.start(t); o.stop(t + dur + 1.2); }
}

// notes de l'accord entre Mi3 et Sol4, comme une guitare rythmique
function voicing(c) {
  return QUAL[c.q].map(iv => { let m = 52 + (((c.root + iv) % 12) - 52 % 12 + 12) % 12; return m; })
    .sort((a, b) => a - b);
}
function bassMidi(c, deg) {
  const iv = QUAL[c.q];
  let base = 36 + c.root; if (base > 43) base -= 12;
  const off = { R: 0, "8": 12, "3": iv[1] <= 4 ? iv[1] : 4, "5": iv.includes(7) ? 7 : iv[2] ?? 7,
                "6": 9, "b7": iv.includes(11) ? 11 : 10 }[deg] ?? 0;
  return base + off;
}

// =============================================================== séquenceur
let playing = false, timer = null, nextT = 0, step = 0, bar = 0, counting = false;
const style = () => STYLES[S.style] || STYLES.rock;
const stepDur = () => 60 / S.bpm / (style().grid / 4);
const totalBars = () => bars.length * S.perChord;
const chordAt = b => bars[Math.floor(b / S.perChord) % bars.length];

function scheduleStep(t) {
  const st = style(), sd = stepDur();
  if (counting) {
    const beat = st.grid / 4;
    if (step % beat === 0) { stick(t, step === 0); ui(t, { count: step / beat + 1 }); }
    return;
  }
  const c = chordAt(bar);
  const soft = st.soft ? 0.7 : 1;
  if (step === 0) ui(t, { bar });
  if (st.kick.includes(step)) kick(t, soft);
  if (st.snare.includes(step)) snare(t, soft * (st.soft ? 0.6 : 1));
  if (st.ghost?.includes(step)) snare(t, 0.22);
  if (st.hat.includes(step)) hat(t, (st.grid === 16 && step % 4 === 0 ? 1 : 0.7) * soft);
  if (st.ohat.includes(step)) ohat(t, soft);
  for (const [s, len, deg] of st.bass) if (s === step) bassNote(t, bassMidi(c, deg), len * sd);
  const notes = voicing(c);
  if (st.chords === "arp") {
    if (step % 2 === 0) {
      const order = [0, 1, 2, 3, 2, 1, 0, 2];
      const pat = [...notes, notes[0] + 12];
      voice(t, pat[order[(step / 2) % 8] % pat.length], sd * 2, "arp");
    }
  } else {
    for (const [s, len] of st.chords) if (s === step)
      notes.forEach((m, i) => voice(t, m, len * sd, st.sound, st.sound === "pad" ? 0 : i * 0.008));
  }
}

function tick() {
  while (nextT < ctx.currentTime + 0.15) {
    scheduleStep(nextT);
    nextT += stepDur();
    if (++step >= style().grid) {
      step = 0;
      if (counting) { counting = false; bar = 0; }
      else bar = (bar + 1) % totalBars();
    }
  }
}

function play() {
  ensureAudio();
  rebuildBars();
  if (!bars.length) return;
  playing = true; step = 0; bar = 0; counting = S.countIn;
  nextT = ctx.currentTime + 0.08;
  timer = setInterval(tick, 25); tick();
  render();
}
function stop() {
  playing = false; clearInterval(timer); timer = null;
  uiTimers.forEach(clearTimeout); uiTimers = [];
  if (bus) {
    const old = bus;
    old.master.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    setTimeout(() => old.comp.disconnect(), 1500);
    makeBus();
  }
  window.keyPanel.showChord(null);
  render();
}

// =============================================================== affichage
let uiTimers = [];
function ui(t, what) {
  const delay = Math.max(0, (t - ctx.currentTime) * 1000);
  uiTimers.push(setTimeout(() => {
    if (!playing) return;
    if (what.count) { el("jmNow").textContent = `Décompte : ${what.count}`; return; }
    const idx = Math.floor(what.bar / S.perChord) % bars.length;
    const c = bars[idx], next = bars[(idx + 1) % bars.length];
    document.querySelectorAll(".jm-cell").forEach((d, i) => d.classList.toggle("cur", i === idx));
    el("jmNow").innerHTML = `Mesure ${what.bar + 1}/${totalBars()} · <b>${chordName(c)}</b> · ensuite : ${chordName(next)}`;
    window.keyPanel.showChord({ pcs: QUAL[c.q].map(iv => (c.root + iv) % 12), name: chordName(c) });
  }, delay));
  if (uiTimers.length > 64) uiTimers = uiTimers.slice(-32);
}

function render() {
  el("jmPlay").textContent = playing ? "■ Stop" : "▶ Jouer";
  el("jmPlay").classList.toggle("off", playing);
  el("jmRoot").value = S.root; el("jmMode").value = S.mode;
  el("jmPreset").innerHTML = PRESETS[S.mode].map(([n], i) =>
    `<option value="${i}" ${!S.custom && i === S.preset ? "selected" : ""}>${n}</option>`).join("") +
    `<option value="custom" ${S.custom ? "selected" : ""}>Personnalisée (texte ci-dessous)</option>`;
  el("jmText").value = S.text;
  el("jmStyle").value = S.style;
  el("jmBpm").value = S.bpm;
  el("jmPer").value = S.perChord;
  el("jmCount").checked = S.countIn;
  for (const k of ["drums", "bass", "chords", "master"]) el("jmV_" + k).value = S.vol[k];
  el("jmGrid").innerHTML = bars.map((c, i) =>
    `<div class="jm-cell"><small>${S.perChord > 1 ? `${S.perChord} mes.` : `${i + 1}`}</small>${chordName(c)}</div>`).join("");
  if (!playing) el("jmNow").textContent = "Prêt. Espace pour jouer / arrêter.";
}

function loadKeyPanel() {
  localStorage.removeItem("metronome-video-keypanel-jam");   // gamme conseillée pour la nouvelle tonalité
  window.keyPanel.load({ id: "jam", title: "Backing track", key: { root: S.root, mode: S.mode, manual: false } });
}

function build() {
  const n = window.keyPanel.names() === "en" ? ["C","C♯/D♭","D","D♯/E♭","E","F","F♯/G♭","G","G♯/A♭","A","A♯/B♭","B"]
    : ["Do","Do♯/Ré♭","Ré","Ré♯/Mi♭","Mi","Fa","Fa♯/Sol♭","Sol","Sol♯/La♭","La","La♯/Si♭","Si"];
  el("jmRoot").innerHTML = n.map((x, i) => `<option value="${i}">${x}</option>`).join("");
  el("jmStyle").innerHTML = Object.entries(STYLES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join("");

  const changeKey = () => {
    S.root = +el("jmRoot").value; S.mode = el("jmMode").value;
    if (S.preset >= PRESETS[S.mode].length) S.preset = 0;
    rebuildBars(); save(); loadKeyPanel(); render();
  };
  el("jmRoot").onchange = changeKey;
  el("jmMode").onchange = () => { S.custom = false; S.preset = 0; changeKey(); };
  el("jmPreset").onchange = e => {
    if (e.target.value === "custom") { S.custom = true; }
    else { S.custom = false; S.preset = +e.target.value; }
    rebuildBars(); save(); render();
  };
  el("jmText").onchange = e => { S.text = e.target.value; S.custom = true; rebuildBars(); save(); render(); };
  el("jmStyle").onchange = e => { S.style = e.target.value; S.bpm = STYLES[S.style].bpm; save(); render(); };
  el("jmBpm").onchange = e => { S.bpm = Math.max(40, Math.min(240, +e.target.value || 100)); save(); render(); };
  el("jmPer").onchange = e => { S.perChord = +e.target.value; bar = 0; save(); render(); };
  el("jmCount").onchange = e => { S.countIn = e.target.checked; save(); };
  for (const k of ["drums", "bass", "chords", "master"])
    el("jmV_" + k).oninput = e => { S.vol[k] = +e.target.value; applyVolumes(); save(); };
  el("jmPlay").onclick = () => (playing ? stop() : play());
  el("jmTap").onclick = tapTempo;
  document.addEventListener("change", e => { if (e.target.tagName !== "INPUT" || e.target.type !== "text") e.target.blur?.(); });
  document.addEventListener("keydown", e => {
    if (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.code === "Space") { e.preventDefault(); e.target.blur?.(); playing ? stop() : play(); }
  });
}

let taps = [];
function tapTempo() {
  const now = performance.now();
  taps = taps.filter(t => now - t < 2500); taps.push(now);
  if (taps.length >= 3) {
    const d = (taps.at(-1) - taps[0]) / (taps.length - 1);
    S.bpm = Math.round(60000 / d); save(); render();
  }
}

build();
rebuildBars();
loadKeyPanel();
render();
window.jam = { parseChord, parseProgression, voicing, bassMidi, STYLES, PRESETS, get bars() { return bars; } };
})();
