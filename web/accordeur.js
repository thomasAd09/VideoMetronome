// Accordeur de guitare au micro (algorithme YIN) + note de référence.
(() => {
"use strict";
const el = id => document.getElementById(id);

const NAMES = {
  fr: ["Do","Do♯","Ré","Ré♯","Mi","Fa","Fa♯","Sol","Sol♯","La","La♯","Si"],
  en: ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"],
};
const names = () => NAMES[(JSON.parse(localStorage.getItem("metronome-video-keypanel") || "{}").names) || "fr"];
// accordages : MIDI de la 6e corde (grave) à la 1re (aiguë)
const TUNINGS = [
  ["Standard (Mi La Ré Sol Si Mi)", [40,45,50,55,59,64]],
  ["Drop D (Ré La Ré Sol Si Mi)", [38,45,50,55,59,64]],
  ["Un demi-ton plus bas (Mi♭)", [39,44,49,54,58,63]],
  ["Un ton plus bas (Ré)", [38,43,48,53,57,62]],
  ["Drop C", [36,43,48,53,57,62]],
  ["Open G (Ré Sol Ré Sol Si Ré)", [38,43,50,55,59,62]],
  ["Open D (Ré La Ré Fa♯ La Ré)", [38,45,50,54,57,62]],
  ["DADGAD", [38,45,50,55,57,62]],
];
const KEY = "tuner-settings";
const S = { tuning: 0, a4: 440, string: null, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

const hzOf = midi => S.a4 * 2 ** ((midi - 69) / 12);
const midiOf = hz => 69 + 12 * Math.log2(hz / S.a4);
const nameOf = midi => { const m = Math.round(midi); return names()[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };

// ------------------------------------------------------------ détection
// YIN (de Cheveigné & Kawahara, 2002) : robuste aux harmoniques fortes de la guitare.
function yin(buf, sr, fmin = 60, fmax = 1100, threshold = 0.12) {
  const W = Math.floor(buf.length / 2);
  const tMin = Math.max(2, Math.floor(sr / fmax)), tMax = Math.min(W - 1, Math.ceil(sr / fmin));
  const d = new Float32Array(tMax + 2);
  for (let tau = 1; tau <= tMax + 1; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // différence normalisée cumulée
  let run = 0;
  const c = new Float32Array(tMax + 2); c[0] = 1;
  for (let tau = 1; tau <= tMax + 1; tau++) { run += d[tau]; c[tau] = run ? d[tau] * tau / run : 1; }
  let tau = -1;
  for (let t = tMin; t <= tMax; t++) {
    if (c[t] < threshold) { while (t + 1 <= tMax && c[t + 1] < c[t]) t++; tau = t; break; }
  }
  if (tau < 0) {                // pas de creux net : on prend le minimum global s'il est assez bas
    let best = tMin;
    for (let t = tMin; t <= tMax; t++) if (c[t] < c[best]) best = t;
    if (c[best] > 0.3) return null;
    tau = best;
  }
  const a = c[tau - 1], b = c[tau], g = c[tau + 1];       // interpolation parabolique
  const den = a - 2 * b + g;
  const shift = den ? 0.5 * (a - g) / den : 0;
  return { hz: sr / (tau + shift), clarity: 1 - b };
}

// ------------------------------------------------------------ micro
let ctx = null, analyser = null, stream = null, buf = null, loop = null;
const recent = [];
let lastGood = 0;

async function start() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    el("tnMsg").textContent = e.name === "NotAllowedError"
      ? "Micro refusé. Autorise le micro pour localhost (icône à gauche de l'adresse), puis réessaie."
      : "Impossible d'ouvrir le micro : " + e.message;
    return;
  }
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const src = ctx.createMediaStreamSource(stream);
  analyser = ctx.createAnalyser(); analyser.fftSize = 4096;
  src.connect(analyser);
  buf = new Float32Array(analyser.fftSize);
  loop = setInterval(measure, 45);
  el("tnMsg").textContent = "Joue une corde à vide, laisse-la sonner.";
  render();
}
function stopMic() {
  clearInterval(loop); loop = null;
  stream?.getTracks().forEach(t => t.stop()); stream = null;
  recent.length = 0; showReading(null);
  el("tnMsg").textContent = "";
  render();
}

function measure() {
  analyser.getFloatTimeDomainData(buf);
  let rms = 0;
  for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / buf.length);
  el("tnLevel").style.width = `${Math.min(100, rms * 400)}%`;
  const r = rms > 0.006 ? yin(buf, ctx.sampleRate) : null;
  if (r && r.clarity > 0.8) {
    recent.push(r.hz); if (recent.length > 5) recent.shift();
    lastGood = performance.now();
    const sorted = [...recent].sort((a, b) => a - b);
    showReading(sorted[sorted.length >> 1]);           // médiane : ignore les sauts d'octave isolés
  } else if (performance.now() - lastGood > 1200) { recent.length = 0; showReading(null); }
}

// ------------------------------------------------------------ affichage
function targetFor(hz) {
  const strings = TUNINGS[S.tuning][1];
  if (S.string != null) return strings[S.string];
  // mode auto : la corde la plus proche (en demi-tons)
  const m = midiOf(hz);
  return strings.reduce((best, s) => Math.abs(s - m) < Math.abs(best - m) ? s : best, strings[0]);
}

function showReading(hz) {
  const needle = el("tnNeedle");
  if (!hz) {
    el("tnNote").textContent = "–"; el("tnHz").textContent = ""; el("tnCents").textContent = "";
    el("tnHint").textContent = ""; needle.style.transform = "rotate(0deg)"; needle.className = "tn-needle idle";
    document.querySelectorAll(".tn-str").forEach(b => b.classList.remove("near"));
    return;
  }
  const m = midiOf(hz);
  const target = targetFor(hz);
  const strings = TUNINGS[S.tuning][1];
  // loin de toute corde (> 3 demi-tons) : on se comporte en accordeur chromatique
  const chromatic = S.string == null && Math.abs(m - target) > 3;
  const ref = chromatic ? Math.round(m) : target;
  const cents = Math.round((m - ref) * 100);
  const shown = Math.max(-50, Math.min(50, cents));
  el("tnNote").textContent = nameOf(ref);
  el("tnHz").textContent = `${hz.toFixed(1)} Hz` + (chromatic ? "" : ` · cible ${hzOf(ref).toFixed(1)} Hz`);
  el("tnCents").textContent = `${cents > 0 ? "+" : ""}${cents} cents`;
  const ok = Math.abs(cents) <= 4;
  el("tnHint").textContent = ok ? "✓ Juste"
    : Math.abs(cents) > 100 ? (cents < 0 ? `Très en dessous : c'est un ${nameOf(m)} — resserre` : `Très au-dessus : c'est un ${nameOf(m)} — desserre`)
    : cents < 0 ? "Trop bas : resserre ↑" : "Trop haut : desserre ↓";
  needle.style.transform = `rotate(${shown * 1.8}deg)`;
  needle.className = "tn-needle " + (ok ? "ok" : Math.abs(cents) <= 15 ? "close" : "far");
  document.querySelectorAll(".tn-str").forEach((b, i) => b.classList.toggle("near", !chromatic && strings[i] === ref));
}

function render() {
  el("tnMic").textContent = loop ? "■ Couper le micro" : "🎤 Activer le micro";
  el("tnMic").classList.toggle("off", !!loop);
  el("tnTuning").value = S.tuning;
  el("tnA4").value = S.a4;
  const strings = TUNINGS[S.tuning][1];
  el("tnStrings").innerHTML =
    `<button class="small tn-auto ${S.string == null ? "sel" : ""}" data-str="auto" title="Reconnaît la corde jouée">Auto</button>` +
    strings.map((m, i) => `<button class="small tn-str ${S.string === i ? "sel" : ""}" data-str="${i}" title="Corde ${6 - i} · clic : la choisir · double-clic : l'entendre">` +
      `<small>${6 - i}</small>${nameOf(m)}</button>`).join("");
}

// note de référence : une corde pincée simple
function playRef(midi) {
  ctx = ctx || new AudioContext();
  if (ctx.state === "suspended") ctx.resume();
  const t = ctx.currentTime, out = ctx.createGain();
  out.gain.value = 0.25; out.connect(ctx.destination);
  [[1, 1], [2, 0.5], [3, 0.25], [4, 0.12]].forEach(([h, a]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = hzOf(midi) * h;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(a, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5 / h);
    o.connect(g).connect(out); o.start(t); o.stop(t + 2.6);
  });
}

function build() {
  el("tnTuning").innerHTML = TUNINGS.map(([n], i) => `<option value="${i}">${n}</option>`).join("");
  el("tnMic").onclick = () => (loop ? stopMic() : start());
  el("tnTuning").onchange = e => { S.tuning = +e.target.value; save(); render(); };
  el("tnA4").onchange = e => { S.a4 = Math.max(415, Math.min(466, +e.target.value || 440)); save(); render(); };
  el("tnStrings").onclick = e => {
    const b = e.target.closest("[data-str]"); if (!b) return;
    S.string = b.dataset.str === "auto" ? null : +b.dataset.str; save(); render();
  };
  el("tnStrings").ondblclick = e => {
    const b = e.target.closest(".tn-str"); if (b) playRef(TUNINGS[S.tuning][1][+b.dataset.str]);
  };
  el("tnRef").onclick = () => {
    const strings = TUNINGS[S.tuning][1];
    playRef(strings[S.string ?? 0]);
  };
  el("tunerCard").addEventListener("change", e => e.target.blur?.());
  if (!window.isSecureContext || !navigator.mediaDevices)
    el("tnMsg").textContent = "Le micro n'est disponible qu'en ouvrant la page via http://localhost:8765.";
}

build();
render();
window.__tuner = { yin, showReading, S };
})();
