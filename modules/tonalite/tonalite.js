// Tonalité du morceau + gammes sur le manche de guitare.
// Utilise depuis index.html : la fonction $ et l'objet window.keyPanel.load(song).
(() => {
"use strict";

// ---------------------------------------------------------------- notes
const NAMES = {
  fr: { sharp: ["Do","Do♯","Ré","Ré♯","Mi","Fa","Fa♯","Sol","Sol♯","La","La♯","Si"],
        flat:  ["Do","Ré♭","Ré","Mi♭","Mi","Fa","Sol♭","Sol","La♭","La","Si♭","Si"] },
  en: { sharp: ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"],
        flat:  ["C","D♭","D","E♭","E","F","G♭","G","A♭","A","B♭","B"] },
};
const MODE = { major: "majeur", minor: "mineur" };
// tonalités qui s'écrivent avec des bémols (majeures / mineures)
const FLAT_KEYS = { major: [5, 10, 3, 8, 1], minor: [2, 7, 0, 5, 10, 3] };
const INTERVALS = ["1","♭2","2","♭3","3","4","♭5","5","♭6","6","♭7","7"];

const SCALES = [
  { id: "pentamin", name: "Pentatonique mineure", iv: [0,3,5,7,10], fam: "minor",
    tip: "La plus simple pour improviser : rock, blues, pop, rap. Presque impossible de sonner faux." },
  { id: "pentamaj", name: "Pentatonique majeure", iv: [0,2,4,7,9], fam: "major",
    tip: "Son joyeux, country / pop. Mêmes notes que la penta mineure de son relatif." },
  { id: "bluesmin", name: "Blues (mineure)", iv: [0,3,5,6,7,10], fam: "minor", parent: [0,3,5,7,10],
    tip: "Penta mineure + la « blue note » (♭5) : à jouer en passant, pas pour s'arrêter dessus." },
  { id: "bluesmaj", name: "Blues (majeure)", iv: [0,2,3,4,7,9], fam: "major", parent: [0,2,4,7,9],
    tip: "Penta majeure + ♭3 : glisser de la ♭3 vers la 3." },
  { id: "major", name: "Majeure (ionien)", iv: [0,2,4,5,7,9,11], fam: "major",
    tip: "La gamme complète des morceaux en majeur." },
  { id: "minor", name: "Mineure naturelle (éolien)", iv: [0,2,3,5,7,8,10], fam: "minor",
    tip: "La gamme complète des morceaux en mineur." },
  { id: "harmmin", name: "Mineure harmonique", iv: [0,2,3,5,7,8,11], fam: "minor",
    tip: "Couleur orientale / néo-classique, surtout sur l'accord V." },
  { id: "melmin", name: "Mineure mélodique", iv: [0,2,3,5,7,9,11], fam: "minor", tip: "Couleur jazz." },
  { id: "dorian", name: "Dorien", iv: [0,2,3,5,7,9,10], fam: "minor",
    tip: "Mineur avec une 6 majeure : funk, Santana, Daft Punk." },
  { id: "phrygian", name: "Phrygien", iv: [0,1,3,5,7,8,10], fam: "minor", tip: "Sombre, flamenco, metal." },
  { id: "lydian", name: "Lydien", iv: [0,2,4,6,7,9,11], fam: "major", tip: "Majeur rêveur (♯4), musiques de film." },
  { id: "mixo", name: "Mixolydien", iv: [0,2,4,5,7,9,10], fam: "major", tip: "Majeur avec ♭7 : rock, blues-rock." },
  { id: "locrian", name: "Locrien", iv: [0,1,3,5,6,8,10], fam: "minor", tip: "Très instable, rare." },
];

const CHORDS = {
  major: { iv: [0,2,4,5,7,9,11], q: ["","m","m","","","m","°"], rn: ["I","ii","iii","IV","V","vi","vii°"] },
  minor: { iv: [0,2,3,5,7,8,10], q: ["m","°","","m","m","",""], rn: ["i","ii°","III","iv","v","VI","VII"] },
};
const TRIAD = { "": [0,4,7], "m": [0,3,7], "°": [0,3,6] };

const TUNING = [40, 45, 50, 55, 59, 64]; // Mi grave → Mi aigu (MIDI)

// ------------------------------------------------------------ réglages
const GKEY = "metronome-video-keypanel";
const gset = { names: "fr", labels: "notes", ...JSON.parse(localStorage.getItem(GKEY) || "{}") };
const saveG = () => localStorage.setItem(GKEY, JSON.stringify(gset));
const SKEY = id => "metronome-video-keypanel-" + id;

let song = null, st = null;  // st : {root, scale, pos, chord}
let extChord = null;         // accord imposé de l'extérieur (backing track) : {pcs, name}
const el = id => document.getElementById(id);

function flats(root, mode) { return FLAT_KEYS[mode].includes(root); }
function noteName(pc, root = st?.root ?? 0, mode = scaleObj()?.fam ?? "major") {
  return NAMES[gset.names][flats(root, mode) ? "flat" : "sharp"][((pc % 12) + 12) % 12];
}
function keyName(k) { return `${noteName(k.root, k.root, k.mode)} ${MODE[k.mode]}`; }
function relative(k) {
  return k.mode === "minor" ? { root: (k.root + 3) % 12, mode: "major" }
                            : { root: (k.root + 9) % 12, mode: "minor" };
}
function scaleObj() { return SCALES.find(s => s.id === st?.scale) || SCALES[0]; }

// -------------------------------------------------- détection de tonalité
// Profils de Albrecht & Shanahan (2013), un peu meilleurs que Krumhansl sur la pop.
const PROFILE = {
  major: [0.238,0.006,0.111,0.006,0.137,0.094,0.016,0.214,0.009,0.080,0.008,0.081],
  minor: [0.220,0.006,0.104,0.123,0.019,0.103,0.012,0.214,0.062,0.022,0.061,0.052],
};

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

function pearson(a, b) {
  const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

async function detectKey(file, progress) {
  const SR = 11025, N = 8192, H = 4096;
  progress("Lecture de l'audio…");
  const data = await (await fetch(file)).arrayBuffer();
  const audio = await new OfflineAudioContext(1, 1, SR).decodeAudioData(data);
  const len = audio.length, x = new Float32Array(len);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < len; i++) x[i] += ch[i] / audio.numberOfChannels;
  }
  const kMin = Math.ceil(60 * N / SR), kMax = Math.floor(2100 * N / SR), nb = kMax - kMin;
  const pitch = new Float64Array(nb);
  for (let k = 0; k < nb; k++) pitch[k] = 12 * Math.log2((k + kMin) * SR / N / 440) + 69;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);

  // 1) spectres + pics de chaque trame
  const frames = [];
  const re = new Float64Array(N), im = new Float64Array(N);
  let tc = 0, ts = 0, count = 0;
  const total = Math.max(1, Math.floor((len - N) / H));
  for (let f = 0, start = 0; start + N <= len; f++, start += H) {
    for (let i = 0; i < N; i++) { re[i] = x[start + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const mag = new Float32Array(nb);
    let energy = 0;
    for (let k = 0; k < nb; k++) {
      const b = k + kMin; mag[k] = Math.hypot(re[b], im[b]); energy += mag[k];
    }
    const peaks = [];
    for (let k = 1; k < nb - 1; k++) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
        peaks.push(k);
        const frac = pitch[k] - Math.round(pitch[k]);   // écart à la note juste (accordage)
        tc += mag[k] * Math.cos(2 * Math.PI * frac); ts += mag[k] * Math.sin(2 * Math.PI * frac);
      }
    }
    frames.push({ mag, peaks, energy });
    if (++count % 40 === 0) {
      progress(`Analyse de la tonalité… ${Math.round(100 * count / total)} %`);
      await new Promise(r => setTimeout(r));
    }
  }
  if (!frames.length) throw new Error("Audio trop court");
  const tuning = Math.atan2(ts, tc) / (2 * Math.PI);  // en demi-tons, -0,5..0,5

  // 2) chromagramme (trames silencieuses ignorées, chaque trame pèse pareil)
  const meanE = frames.reduce((s, f) => s + f.energy, 0) / frames.length;
  const chroma = new Float64Array(12);
  for (const fr of frames) {
    if (fr.energy < 0.1 * meanE) continue;
    const c = new Float64Array(12);
    let sum = 0;
    for (const k of fr.peaks) {
      const pc = ((Math.round(pitch[k] - tuning) % 12) + 12) % 12;
      c[pc] += fr.mag[k]; sum += fr.mag[k];
    }
    if (sum) for (let i = 0; i < 12; i++) chroma[i] += c[i] / sum;
  }

  // 3) comparaison aux 24 tonalités
  const res = [];
  for (const mode of ["major", "minor"])
    for (let root = 0; root < 12; root++) {
      const prof = PROFILE[mode].map((_, i) => PROFILE[mode][((i - root) % 12 + 12) % 12]);
      res.push({ root, mode, score: pearson(Array.from(chroma), prof) });
    }
  res.sort((a, b) => b.score - a.score);
  return { root: res[0].root, mode: res[0].mode, candidates: res.slice(0, 4),
           tuning_cents: Math.round(tuning * 100), chroma: Array.from(chroma) };
}

async function saveKey(s, key) {
  s.key = key;
  try {
    await fetch(`/api/songs/${encodeURIComponent(s.id)}/key`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(key) });
  } catch { /* hors ligne : gardé pour cette session */ }
}

let analysing = null;
async function analyse(force = false) {
  if (!song || analysing === song.id) return;
  if (song.key && !force) return;
  const s = song;
  analysing = s.id;
  el("kpKey").textContent = "Analyse de la tonalité…";
  try {
    const det = await detectKey("/" + s.file, msg => { if (song === s) el("kpKey").textContent = msg; });
    const { chroma, ...detected } = det;
    const key = { root: det.root, mode: det.mode, manual: false, detected };
    await saveKey(s, key);
    localStorage.removeItem(SKEY(s.id));   // la gamme repartira de la tonalité trouvée
    if (analysing === s.id) analysing = null;
    if (song === s) { resetScaleToKey(); render(); }
  } catch (e) {
    if (analysing === s.id) analysing = null;
    if (song === s) el("kpKey").textContent = "Tonalité : analyse impossible (" + e.message + ")";
  }
}

// ------------------------------------------------------------ positions
// Une position = 2 notes par corde (penta) ou 3 (gammes à 7 notes), en montant
// toujours dans l'aigu : ça redonne les « boxes » classiques, décalage de la corde de Si compris.
function boxFrets(root, iv, perString, startDegree) {
  const pcs = new Set(iv.map(i => (root + i) % 12));
  const startPc = (root + iv[startDegree]) % 12;
  let startFret = ((startPc - TUNING[0]) % 12 + 12) % 12;
  for (let attempt = 0; attempt < 2; attempt++, startFret += 12) {
    let p = TUNING[0] + startFret;
    const box = [];
    let ok = true;
    for (let s = 0; s < 6; s++) {
      const notes = [];
      if (s > 0) { p++; while (!pcs.has(p % 12)) p++; }
      for (let n = 0; n < perString; n++) {
        if (n > 0) { p++; while (!pcs.has(p % 12)) p++; }
        const fret = p - TUNING[s];
        if (fret < 0) ok = false;
        notes.push(fret);
      }
      box.push(notes);
    }
    if (ok) return box;
  }
  return null;
}

function positionNotes(sc, root, pos) {
  // renvoie un Set "corde:case" des notes de la position, ou null (tout le manche)
  if (pos == null) return null;
  const base = sc.parent || sc.iv;
  const per = base.length === 5 ? 2 : 3;
  const box = boxFrets(root, base, per, pos);
  if (!box) return null;
  const set = new Set();
  box.forEach((frets, s) => frets.forEach(f => set.add(`${s}:${f}`)));
  if (sc.parent) {  // blues : on ajoute les notes en plus qui tombent dans la position
    const extra = sc.iv.filter(i => !sc.parent.includes(i)).map(i => (root + i) % 12);
    box.forEach((frets, s) => {
      for (let f = Math.min(...frets); f <= Math.max(...frets); f++)
        if (extra.includes((TUNING[s] + f) % 12)) set.add(`${s}:${f}`);
    });
  }
  return set;
}

// ---------------------------------------------------------------- rendu
function fretboardSVG() {
  const sc = scaleObj(), root = st.root;
  const pcs = new Map(sc.iv.map(i => [(root + i) % 12, i]));
  const inPos = positionNotes(sc, root, st.pos);
  let maxFret = 15;
  if (inPos) for (const k of inPos) maxFret = Math.max(maxFret, +k.split(":")[1]);
  const chordPcs = extChord ? extChord.pcs : st.chord != null ? chordTones(st.chord) : null;

  const W = 940, left = 40, top = 22, sg = 30, H = top * 2 + sg * 5 + 16;
  const fw = (W - left - 10) / maxFret;
  const xFret = f => left + f * fw;                         // barrette n° f
  const xNote = f => f === 0 ? left - 20 : xFret(f) - fw / 2;
  const yStr = s => top + (5 - s) * sg;                     // Mi aigu en haut (comme une tab)
  const out = [`<svg viewBox="0 0 ${W} ${H}" class="kp-neck" role="img" aria-label="Manche de guitare">`];
  out.push(`<rect x="${left}" y="${top - 8}" width="${W - left - 10}" height="${sg * 5 + 16}" rx="4" class="kp-wood"/>`);
  for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) if (f <= maxFret)
    out.push(`<circle cx="${xNote(f)}" cy="${top + sg * 2.5}" r="5" class="kp-inlay"/>`);
  if (maxFret >= 12) for (const dy of [1.5, 3.5])
    out.push(`<circle cx="${xNote(12)}" cy="${top + sg * dy}" r="5" class="kp-inlay"/>`);
  for (let f = 0; f <= maxFret; f++)
    out.push(`<line x1="${xFret(f)}" y1="${top - 8}" x2="${xFret(f)}" y2="${top + sg * 5 + 8}" class="${f ? "kp-fret" : "kp-nut"}"/>`);
  for (let s = 0; s < 6; s++)
    out.push(`<line x1="${left - 30}" y1="${yStr(s)}" x2="${W - 10}" y2="${yStr(s)}" class="kp-string" stroke-width="${2.2 - s * 0.3}"/>`);
  for (let f = 1; f <= maxFret; f++)
    out.push(`<text x="${xNote(f)}" y="${H - 2}" class="kp-fretnum">${f}</text>`);
  for (let s = 0; s < 6; s++) {
    for (let f = 0; f <= maxFret; f++) {
      const pc = (TUNING[s] + f) % 12;
      const outside = !pcs.has(pc);           // note de l'accord hors de la gamme (ex. 7e d'un accord de blues)
      if (outside && !(chordPcs && chordPcs.includes(pc))) continue;
      const iv = outside ? ((pc - root) % 12 + 12) % 12 : pcs.get(pc);
      const dim = inPos && !inPos.has(`${s}:${f}`);
      const cls = ["kp-dot", iv === 0 ? "root" : "", dim ? "dim" : "",
                   sc.parent && !sc.parent.includes(iv) && !outside ? "blue" : "", outside ? "out" : "",
                   chordPcs && chordPcs.includes(pc) ? "chord" : ""].join(" ");
      const label = gset.labels === "intervals"
        ? (sc.id === "lydian" && iv === 6 ? "♯4" : INTERVALS[iv]) : noteName(pc);
      out.push(`<g class="${cls}"><circle cx="${xNote(f)}" cy="${yStr(s)}" r="12"/>` +
               `<text x="${xNote(f)}" y="${yStr(s) + 4}">${label}</text></g>`);
    }
  }
  out.push("</svg>");
  return out.join("");
}

function keyForChords() {
  const fam = scaleObj().fam;
  return { root: st.root, mode: fam };
}
function chordTones(i) {
  const k = keyForChords(), c = CHORDS[k.mode];
  const r = (k.root + c.iv[i]) % 12;
  return TRIAD[c.q[i]].map(x => (r + x) % 12);
}
function chordsHTML() {
  const k = keyForChords(), c = CHORDS[k.mode];
  const chips = c.iv.map((iv, i) => {
    const r = (k.root + iv) % 12;
    const name = noteName(r, k.root, k.mode) + (c.q[i] === "m" ? "m" : c.q[i]);
    return `<button class="kp-chord ${st.chord === i ? "sel" : ""}" data-chord="${i}" title="Montrer les notes de l'accord sur le manche">
      <small>${c.rn[i]}</small>${name}</button>`;
  }).join("");
  const extra = k.mode === "minor"
    ? `<span class="kp-note">En mineur, le V est souvent joué majeur : ${noteName(k.root + 7, k.root, "minor")} ou ${noteName(k.root + 7, k.root, "minor")}7.</span>` : "";
  return chips + extra;
}

function keyLine() {
  const k = song.key;
  if (!k) return analysing ? el("kpKey").textContent : "Tonalité : pas encore analysée";
  const rel = relative(k);
  let txt = `<b>${keyName(k)}</b> <span class="kp-muted">(relatif : ${keyName(rel)})</span>`;
  if (extChord) txt += ` <span class="kp-now">Accord en cours : <b>${extChord.name}</b></span>`;
  if (k.manual) txt += ` <span class="kp-muted">· choisie à la main</span>`;
  const d = k.detected;
  if (d) {
    const others = d.candidates.filter(c => !(c.root === k.root && c.mode === k.mode)).slice(0, 3);
    txt += ` <span class="kp-muted">· ${k.manual ? `détectée : ${keyName(d)} ·` : ""} autres possibilités :</span> ` +
      others.map(c => `<button class="small kp-alt" data-root="${c.root}" data-mode="${c.mode}">${keyName(c)}</button>`).join(" ");
    if (Math.abs(d.tuning_cents) >= 20)
      txt += ` <span class="kp-muted">· morceau accordé ${d.tuning_cents > 0 ? "+" : ""}${d.tuning_cents} cents par rapport au La 440</span>`;
  }
  return txt;
}

function render() {
  const box = el("keyPanel");
  if (!song) { box.hidden = true; return; }
  box.hidden = false;
  if (!st) return;
  const sc = scaleObj();
  el("kpKey").innerHTML = keyLine();
  el("kpRoot").innerHTML = Array.from({ length: 12 }, (_, pc) => {
    const n = NAMES[gset.names];
    const label = n.sharp[pc] === n.flat[pc] ? n.sharp[pc] : `${n.sharp[pc]} / ${n.flat[pc]}`;
    return `<option value="${pc}" ${pc === st.root ? "selected" : ""}>${label}</option>`;
  }).join("");
  el("kpScale").value = sc.id;
  const nPos = (sc.parent || sc.iv).length;
  el("kpPos").innerHTML = `<option value="">Tout le manche</option>` +
    Array.from({ length: nPos }, (_, i) => `<option value="${i}" ${st.pos === i ? "selected" : ""}>Position ${i + 1}</option>`).join("");
  el("kpNames").value = gset.names;
  el("kpLabels").value = gset.labels;
  el("kpTip").textContent = `${noteName(st.root)} ${sc.name.toLowerCase()} : ` +
    sc.iv.map(i => noteName(st.root + i)).join(" – ") + ". " + sc.tip;
  el("kpChords").innerHTML = chordsHTML();
  el("kpRedo").hidden = !song.file;
  el("kpBack").textContent = song.file ? "↺ Tonalité du morceau" : "↺ Gamme conseillée";
  el("kpNeck").innerHTML = fretboardSVG();
}

function saveState() { localStorage.setItem(SKEY(song.id), JSON.stringify(st)); }
function resetScaleToKey() {
  const k = song.key || { root: 9, mode: "minor" };
  st = { root: k.root, scale: k.mode === "minor" ? "pentamin" : "pentamaj", pos: null, chord: null };
  saveState();
}

// ------------------------------------------------------------- branchements
function build() {
  const box = el("keyPanel");
  box.innerHTML = `
    <div class="kp-head">
      <h2>Tonalité & gammes</h2>
      <div id="kpKey" class="kp-key"></div>
    </div>
    <div class="kp-controls">
      <label>Note <select id="kpRoot"></select></label>
      <label>Gamme <select id="kpScale">${SCALES.map(s => `<option value="${s.id}">${s.name}</option>`).join("")}</select></label>
      <label>Position <select id="kpPos"></select></label>
      <label>Afficher <select id="kpLabels"><option value="notes">les notes</option><option value="intervals">les degrés (1, ♭3, 5…)</option></select></label>
      <label>Noms <select id="kpNames"><option value="fr">Do Ré Mi</option><option value="en">C D E</option></select></label>
      <button class="small" id="kpBack" title="Revenir à la gamme conseillée pour la tonalité du morceau">↺ Tonalité du morceau</button>
      <button class="small" id="kpRedo" title="Relancer la détection de tonalité">Réanalyser</button>
    </div>
    <p class="hint" id="kpTip"></p>
    <div class="kp-chords" id="kpChords"></div>
    <div id="kpNeck"></div>
    <div class="kp-legend">
      <span><i style="background:#ff8a5c"></i>tonique</span>
      <span><i style="background:#9ab8ff"></i>notes de la gamme</span>
      <span><i style="background:#c49bff"></i>blue note</span>
      <span><i style="background:transparent;border:2.5px solid #fff"></i>notes de l'accord choisi</span>
      <span><i style="background:#5a5d66;border:2.5px solid #fff"></i>note de l'accord hors gamme</span>
      <span>Mi aigu en haut, comme sur une tablature.</span>
    </div>`;

  el("kpRoot").onchange = e => { st.root = +e.target.value; st.chord = null; saveState(); render(); };
  el("kpScale").onchange = e => { st.scale = e.target.value; st.pos = null; st.chord = null; saveState(); render(); };
  el("kpPos").onchange = e => { st.pos = e.target.value === "" ? null : +e.target.value; saveState(); render(); };
  el("kpLabels").onchange = e => { gset.labels = e.target.value; saveG(); render(); };
  el("kpNames").onchange = e => { gset.names = e.target.value; saveG(); render(); };
  el("kpBack").onclick = () => { resetScaleToKey(); render(); };
  el("kpRedo").onclick = () => analyse(true);
  box.addEventListener("click", async e => {
    const alt = e.target.closest(".kp-alt");
    if (alt) {
      const key = { ...song.key, root: +alt.dataset.root, mode: alt.dataset.mode, manual: true };
      await saveKey(song, key); resetScaleToKey(); render(); return;
    }
    const ch = e.target.closest(".kp-chord");
    if (ch) { const i = +ch.dataset.chord; st.chord = st.chord === i ? null : i; saveState(); render(); }
  });
  // les sélecteurs du panneau ne doivent pas déclencher les raccourcis clavier de la page
  box.addEventListener("change", e => e.target.blur?.());
}

window.keyPanel = {
  load(s) {
    song = s;
    if (!s) { st = null; render(); return; }
    const saved = JSON.parse(localStorage.getItem(SKEY(s.id)) || "null");
    if (saved) st = saved; else resetScaleToKey();
    render();
    if (!s.key && s.file) analyse();
  },
  // backing track : entoure les notes de l'accord joué (null pour effacer)
  showChord(chord) {
    extChord = chord;
    if (song && st) { el("kpNeck").innerHTML = fretboardSVG(); el("kpKey").innerHTML = keyLine(); }
  },
  noteName: (pc, root, mode) => noteName(pc, root, mode),
  names: () => gset.names,
};

build();
})();
