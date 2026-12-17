// Me filmer : webcam + micro (+ morceau en fond), puis montage de la prise et export sur le PC.
(() => {
"use strict";
const $ = id => document.getElementById(id);
const fmt = (t, dec = false) => {
  if (!isFinite(t)) t = 0;
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${(dec ? s.toFixed(1) : Math.floor(s).toString()).padStart(dec ? 4 : 2, "0")}`;
};
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KEY = "rec-settings";
const cfg = { cam: "", mic: "", quality: "720", mirror: true, gain: 1, song: "", songStart: 0,
              songVol: 0.8, songInRec: true, songShow: true, songMode: "noguitar",
              metro: false, metroVol: 0.6, metroInRec: false, metroBpm: 100, metroMeter: 4, countIn: 1, latency: null, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
const saveCfg = () => localStorage.setItem(KEY, JSON.stringify(cfg));

// =========================================================== caméra & micro
const cam = $("cam");
let stream = null, ctx = null, micSrc = null, micGain = null, analyser = null, dest = null;
let songNodes = null, SONGS = [];
const songV = $("songV");

function ensureCtx() {
  if (!ctx) {
    ctx = new AudioContext();
    dest = ctx.createMediaStreamDestination();
    micGain = ctx.createGain(); micGain.gain.value = cfg.gain;
    analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
    micGain.connect(dest); micGain.connect(analyser);
  }
  if (ctx.state === "suspended") ctx.resume();
}
// Son du morceau : celui de la vidéo, ou les pistes séparées par l'IA sans la guitare.
// Les deux passent par « mix », puis vers le casque (hear) et vers la vidéo enregistrée (rec).
// Le volume est celui des éléments (le navigateur l'applique avant Web Audio) : le curseur « Volume »
// et la commande de volume du clip règlent donc la même chose, pistes sans guitare comprises.
function ensureSongNodes() {
  if (songNodes || !ctx) return;
  const src = ctx.createMediaElementSource(songV);       // une seule fois par élément
  const vid = ctx.createGain(), mix = ctx.createGain(), hear = ctx.createGain(), rec = ctx.createGain();
  src.connect(vid).connect(mix);
  mix.connect(hear).connect(ctx.destination);
  mix.connect(rec).connect(ensureRecDelay());           // retardé comme ta guitare (voir « décalage »)
  songNodes = { vid, mix, hear, rec };
  for (const a of Object.values(stemAud)) connectStem(a);
  applySongVol();
}
function applySongVol() {
  const st = stemsOn();
  songV.volume = cfg.songVol;
  for (const a of Object.values(stemAud)) { a.volume = cfg.songVol; a.muted = songV.muted; }
  if (songNodes) {
    songNodes.vid.gain.value = st ? 0 : 1;
    songNodes.hear.gain.value = 1;
    songNodes.rec.gain.value = cfg.songInRec ? 1 : 0;
  } else if (st) songV.volume = 0;                      // secours : pas de Web Audio
  if (!st) pauseStems();
}
// la commande de volume du clip (incrustation) agit comme le curseur « Volume »
songV.addEventListener("volumechange", () => {
  if (!songNodes) return;
  cfg.songVol = songV.volume; $("songVol").value = cfg.songVol;
  for (const a of Object.values(stemAud)) { a.volume = songV.volume; a.muted = songV.muted; }
  saveCfg();
});

// ---------------------------------------------- pistes sans guitare (module Pistes)
let stemAud = {};                                       // piste -> <audio>
const hasNoGuitar = s => !!s?.stems?.includes("guitar") && s.stems.length > 1;
function stemsOn() { return cfg.songMode === "noguitar" && Object.keys(stemAud).length > 0; }
function connectStem(a) {
  if (!songNodes || a._src) return;
  a._src = ctx.createMediaElementSource(a); a._src.connect(songNodes.mix);
}
function buildStems(s) {
  for (const a of Object.values(stemAud)) { a.pause(); a._src?.disconnect(); a.removeAttribute("src"); a.load(); }
  stemAud = {};
  if (!hasNoGuitar(s)) return;
  for (const p of s.stems.filter(p => p !== "guitar")) {
    const a = new Audio();
    a.preload = "auto";
    a.src = `/stems/${encodeURIComponent(s.id)}/${p}.m4a`;
    a.onerror = () => recStatus("Impossible de lire les pistes séparées : le module « Pistes séparées par IA » est-il activé ?", "err");
    a.volume = cfg.songVol; a.muted = songV.muted;
    stemAud[p] = a; connectStem(a);
  }
}
function pauseStems() { for (const a of Object.values(stemAud)) a.pause(); }
function syncStems(play) {
  if (!stemsOn()) return;
  for (const a of Object.values(stemAud)) {
    a.currentTime = songV.currentTime;
    if (play) a.play().catch(() => {});
  }
}
songV.addEventListener("playing", () => syncStems(true));
songV.addEventListener("seeking", () => syncStems(false));
for (const ev of ["pause", "waiting", "ended"]) songV.addEventListener(ev, pauseStems);
setInterval(() => {                                     // rattrape une éventuelle dérive
  if (!stemsOn() || songV.paused) return;
  for (const a of Object.values(stemAud))
    if (!a.paused && Math.abs(a.currentTime - songV.currentTime) > 0.06) a.currentTime = songV.currentTime;
}, 1000);

// ---------------------------------------------- décalage guitare / son ajouté
// Tu joues sur ce que tu entends, qui sort du PC avec du retard, et le micro ajoute le sien : ta guitare
// arrive donc en retard dans l'enregistrement par rapport au morceau (et aux clics) ajoutés au propre.
// On retarde d'autant ce son ajouté. Le retard se mesure en faisant écouter des clics au micro.
let recDelay = null;
function ensureRecDelay() {
  if (!recDelay) { recDelay = ctx.createDelay(2); recDelay.connect(dest); applyLatency(); }
  return recDelay;
}
function estLatency() {
  return Math.round(((ctx?.outputLatency || 0) + (ctx?.baseLatency || 0)
    + (stream?.getAudioTracks()[0]?.getSettings().latency || 0)) * 1000);
}
const latencyMs = () => cfg.latency ?? estLatency();
function applyLatency() {
  if (recDelay) recDelay.delayTime.value = Math.min(1500, Math.max(0, latencyMs())) / 1000;
  $("latency").value = latencyMs();
  $("latAuto").textContent = cfg.latency == null ? "(estimé)" : "";
}
$("latency").onchange = e => {
  const v = e.target.value.trim();
  cfg.latency = v === "" ? null : Math.min(1500, Math.max(0, Math.round(+v) || 0));
  applyLatency(); saveCfg();
};
// Où est le 1er clic dans le micro par rapport à la référence ? (tableaux d'échantillons alignés)
function findLatency(ref, mic, sr) {
  const peak = a => { let m = 0; for (const x of a) m = Math.max(m, Math.abs(x)); return m; };
  const out = [], gap = Math.floor(sr * 0.8);
  for (let i = 0; i < ref.length; i++) {
    if (Math.abs(ref[i]) < 0.1) continue;
    const noise = peak(mic.subarray(Math.max(0, i - Math.floor(sr * 0.05)), i));
    const win = mic.subarray(i, Math.min(mic.length, i + gap)), pk = peak(win);
    if (pk > 0.01 && pk > noise * 4) {
      const thr = Math.max(noise * 2, pk * 0.3);
      let k = 0; while (k < win.length && Math.abs(win[k]) < thr) k++;
      out.push(k / sr * 1000);
    }
    i += gap;
  }
  if (out.length < 3) return null;
  out.sort((a, b) => a - b);
  const med = out[out.length >> 1];
  const good = out.filter(x => Math.abs(x - med) < 15);
  return good.length >= 3 ? { ms: Math.round(good.reduce((a, b) => a + b) / good.length), n: good.length, of: out.length } : null;
}
let measuring = false;
async function measureLatency() {
  if (measuring || rec) return;
  if (!stream || !micSrc) return recStatus("Allume d'abord la caméra et le micro.", "err");
  measuring = true; $("latMeasure").disabled = true;
  recStatus("🎯 Mesure : 6 clics vont sortir des enceintes, ne joue pas pendant 6 secondes…");
  try {
    ensureCtx(); await ctx.resume();
    const N = 6, step = 0.9, mg = ctx.createChannelMerger(2), ref = ctx.createGain(), sink = ctx.createGain();
    const sp = ctx.createScriptProcessor(4096, 2, 2); sink.gain.value = 0;
    micGain.connect(mg, 0, 0); ref.connect(mg, 0, 1);  // micro et clics, sur la même horloge que l'enregistrement
    mg.connect(sp).connect(sink).connect(ctx.destination);
    const A = [], B = [];
    sp.onaudioprocess = e => { A.push(new Float32Array(e.inputBuffer.getChannelData(0))); B.push(new Float32Array(e.inputBuffer.getChannelData(1))); };
    const t0 = ctx.currentTime + 0.6;
    for (let k = 0; k < N; k++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), w = t0 + k * step;
      o.type = "square"; o.frequency.value = 1500;
      g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(0.9, w + 0.001); g.gain.exponentialRampToValueAtTime(0.001, w + 0.05);
      o.connect(g); g.connect(ctx.destination); g.connect(ref);
      o.start(w); o.stop(w + 0.06);
    }
    await new Promise(r => setTimeout(r, (0.6 + N * step + 0.6) * 1000));
    sp.onaudioprocess = null; micGain.disconnect(mg); mg.disconnect(); sp.disconnect(); sink.disconnect(); ref.disconnect();
    const cat = L => { const n = L.reduce((a, b) => a + b.length, 0), r = new Float32Array(n); let o = 0; for (const b of L) { r.set(b, o); o += b.length; } return r; };
    const res = findLatency(cat(B), cat(A), ctx.sampleRate);
    if (!res) return recStatus("Je n'ai pas bien entendu les clics dans le micro. Monte le son des enceintes (ou approche le casque du micro), sans jouer, et recommence — ou règle le décalage à la main.", "err");
    cfg.latency = res.ms; applyLatency(); saveCfg();
    recStatus(`✅ Décalage mesuré : <b>${res.ms} ms</b> (${res.n} clics sur ${res.of}). Le morceau et les clics ajoutés à la vidéo seront retardés d'autant.`, "ok");
  } finally { measuring = false; $("latMeasure").disabled = false; }
}
$("latMeasure").onclick = e => { e.currentTarget.blur(); measureLatency(); };

function stopCam() {
  stream?.getTracks().forEach(t => t.stop());
  stream = null; cam.srcObject = null;
  micSrc?.disconnect(); micSrc = null;
  $("camOff").hidden = false; $("recBtn").disabled = true;
}
async function startCam() {
  ensureCtx(); ensureSongNodes();
  stream?.getTracks().forEach(t => t.stop());
  const h = +cfg.quality;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: cfg.cam ? { ideal: cfg.cam } : undefined, width: { ideal: h * 16 / 9 }, height: { ideal: h }, frameRate: { ideal: 30 } },
      audio: { deviceId: cfg.mic ? { ideal: cfg.mic } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    stopCam();
    recStatus(e.name === "NotAllowedError"
      ? "Accès refusé. Clique sur l'icône 🔒 / caméra à gauche de l'adresse, autorise la caméra et le micro, puis recharge la page."
      : e.name === "NotReadableError"
      ? "La caméra ou le micro est déjà utilisé par un autre logiciel (Teams, Zoom, Discord, OBS…). Ferme-le et réessaie."
      : e.name === "NotFoundError" ? "Aucune caméra ou aucun micro trouvé." : "Caméra indisponible : " + e.message, "err");
    return false;
  }
  cam.srcObject = new MediaStream(stream.getVideoTracks());
  micSrc?.disconnect();
  if (stream.getAudioTracks().length) { micSrc = ctx.createMediaStreamSource(stream); micSrc.connect(micGain); }
  $("camOff").hidden = true; $("recBtn").disabled = false;
  recStatus(""); applyLatency();
  await fillDevices();
  return true;
}
async function fillDevices() {
  const list = await navigator.mediaDevices.enumerateDevices();
  const cur = { videoinput: stream?.getVideoTracks()[0]?.getSettings().deviceId,
                audioinput: stream?.getAudioTracks()[0]?.getSettings().deviceId };
  for (const [sel, kind] of [[$("camSel"), "videoinput"], [$("micSel"), "audioinput"]]) {
    sel.innerHTML = "";
    list.filter(d => d.kind === kind).forEach((d, k) =>
      sel.add(new Option(d.label || `${kind === "videoinput" ? "Caméra" : "Micro"} ${k + 1}`, d.deviceId)));
    if (cur[kind]) sel.value = cur[kind];
  }
}
$("camStart").onclick = startCam;
$("camSel").onchange = e => { cfg.cam = e.target.value; saveCfg(); startCam(); };
$("micSel").onchange = e => { cfg.mic = e.target.value; saveCfg(); startCam(); };
$("quality").onchange = e => { cfg.quality = e.target.value; saveCfg(); if (stream) startCam(); };
$("mirror").onchange = e => { cfg.mirror = e.target.checked; saveCfg(); cam.classList.toggle("mirror", cfg.mirror); };
$("micGain").oninput = e => { cfg.gain = +e.target.value; saveCfg(); if (micGain) micGain.gain.value = cfg.gain; };

// vumètre : la barre grise recule quand le son monte ; trait blanc = crête récente
let peakHold = -100, peakAt = 0, loudAt = 0, clipAt = 0;
const buf = new Float32Array(2048);
(function meter() {
  requestAnimationFrame(meter);
  if (!analyser || !micSrc) return;
  analyser.getFloatTimeDomainData(buf);
  let pk = 0; for (const x of buf) pk = Math.max(pk, Math.abs(x));
  const db = 20 * Math.log10(pk + 1e-9), now = performance.now();
  const pct = v => Math.max(0, Math.min(100, (v + 60) / 60 * 100));
  $("meterFill").style.left = pct(db) + "%";
  if (db > peakHold || now - peakAt > 1500) { peakHold = db; peakAt = now; }
  $("meterPeak").style.left = `calc(${pct(peakHold)}% - 2px)`;
  if (db > -1) clipAt = now;
  if (db > -40) loudAt = now;
  $("meterHint").textContent = now - clipAt < 2000 ? "⚠ Trop fort : baisse le gain (⚙)"
    : now - loudAt > 4000 ? "Micro très faible ou coupé ?" : "";
})();

// =========================================================== morceau en fond
async function loadSongs() {
  try { SONGS = await (await fetch("/api/songs")).json(); } catch { SONGS = []; }
  for (const s of SONGS) $("songSel").add(new Option(`${s.title} — ${s.bpm} BPM`, s.id));
  if (cfg.song && SONGS.some(s => s.id === cfg.song)) $("songSel").value = cfg.song; else cfg.song = "";
  selectSong(false);
}
function curSong() { return SONGS.find(s => s.id === cfg.song) || null; }
function selectSong(resetStart = true) {
  const s = curSong();
  $("songOpts").hidden = $("songHint").hidden = !s;
  $("songModeBox").hidden = !hasNoGuitar(s);
  $("songNoStems").hidden = !s || hasNoGuitar(s);
  buildStems(s);
  mReset(); if (typeof metroUI === "function") metroUI();
  if (resetStart) cfg.songStart = 0;
  $("songStart").value = cfg.songStart;
  if (s) {
    ensureCtx(); ensureSongNodes();                     // tout le son du morceau passe par Web Audio
    if (!songV.src.endsWith(s.file)) songV.src = "/" + s.file;
    songV.addEventListener("loadedmetadata", () => { songV.currentTime = cfg.songStart; }, { once: true });
  } else { songV.pause(); songV.removeAttribute("src"); songV.load(); }
  songV.controls = true;
  $("songPip").hidden = !s || !cfg.songShow;
  applySongVol(); saveCfg();
}
$("songSel").onchange = e => { cfg.song = e.target.value; selectSong(); e.target.blur(); };
$("songStart").onchange = e => { cfg.songStart = Math.max(0, +e.target.value || 0); songV.currentTime = cfg.songStart; saveCfg(); };
$("songHere").onclick = () => { cfg.songStart = Math.round(songV.currentTime * 10) / 10; $("songStart").value = cfg.songStart; songV.pause(); saveCfg(); };
$("songVol").oninput = e => { cfg.songVol = +e.target.value; songV.muted = false; applySongVol(); saveCfg(); };
$("songMode").onchange = e => { cfg.songMode = e.target.value; applySongVol(); syncStems(!songV.paused); saveCfg(); e.target.blur(); };
$("songInRec").onchange = e => { cfg.songInRec = e.target.checked; applySongVol(); saveCfg(); };
$("songShow").onchange = e => { cfg.songShow = e.target.checked; $("songPip").hidden = !curSong() || !cfg.songShow; saveCfg(); };

// =========================================================== métronome (au choix)
// Avec un morceau : calé sur sa grille, avec le calage fait dans la page Morceaux (même navigateur).
// Sans morceau : tempo libre, le 1er temps tombe au début de l'enregistrement.
let grid = null;          // grille du morceau choisi (refaite quand on change de morceau ou de réglages)
window.addEventListener("storage", () => { grid = null; });   // calage changé dans la page Morceaux
let songTimer = null, metroNodes = null, mSched = new Set(), mLast = 0, freeT0 = null, freeCount = 0;
const mPending = new Set();
// grille des temps du morceau : celle de la page Morceaux (base 2.2+ : suit chaque temps), sinon tempo fixe
function songGrid(s) {
  if (window.VMGrille) return VMGrille.make(s);
  const c = { bpm: s.bpm, offset: s.offset || 0, meter: 4, accent: 0,
              ...JSON.parse(localStorage.getItem("metronome-video-song-" + s.id) || "{}") };
  const per = 60 / c.bpm, off = c.offset / 1000;
  return { meter: c.meter, accent: c.accent, beatTime: i => off + i * per, beatIndexAt: t => (t - off) / per,
           bpmAt: () => c.bpm, rank: i => ((i - c.accent) % c.meter + c.meter) % c.meter,
           isAccent: i => ((i - c.accent) % c.meter + c.meter) % c.meter === 0 };
}
function ensureMetroNodes() {
  if (metroNodes || !ctx) return;
  const bus = ctx.createGain(), rec = ctx.createGain();
  bus.connect(ctx.destination);                         // dans le casque
  bus.connect(rec).connect(ensureRecDelay());           // et, au choix, dans la vidéo (retardé comme le morceau)
  metroNodes = { bus, rec };
  applyMetroVol();
}
function applyMetroVol() {
  if (!metroNodes) return;
  metroNodes.bus.gain.value = cfg.metroVol;
  metroNodes.rec.gain.value = cfg.metroInRec ? 1 : 0;
}
function mReset() {
  grid = null;                                          // relue au prochain clic (réglages ou morceau changés)
  mSched.clear();
  for (const o of mPending) { try { o.stop(); } catch {} }
  mPending.clear();
}
function mClick(when, accent) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = accent ? 1760 : 1100;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(accent ? 1 : 0.7, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  o.connect(g).connect(metroNodes.bus);
  o.start(when); o.stop(when + 0.06);
  mPending.add(o); o.onended = () => mPending.delete(o);
}
const M_AHEAD = 0.12;
function metroTick() {
  if (!ctx) return;
  const s = curSong();
  if (s) {
    if (!cfg.metro || songTimer) return;                 // décompte en cours : ses clics sont déjà prévus
    ensureMetroNodes();
    const t = songV.currentTime;
    if (t < mLast - 0.05 || t > mLast + 1) mReset();     // saut dans le morceau
    mLast = t;
    if (songV.paused || songV.seeking) return;
    const g = grid || (grid = songGrid(s)), rate = songV.playbackRate || 1;
    const last = Math.floor(g.beatIndexAt(t + M_AHEAD * rate));
    for (let i = Math.ceil(g.beatIndexAt(t)); i <= last; i++) {
      const bt = g.beatTime(i);
      if (bt < 0 || mSched.has(i)) continue;
      mSched.add(i);
      mClick(ctx.currentTime + (bt - t) / rate, g.isAccent(i));
    }
  } else if (rec && !paused && freeT0 != null) {         // tempo libre : décompte (freeCount temps) puis métronome
    ensureMetroNodes();
    const per = 60 / cfg.metroBpm, now = ctx.currentTime, last = Math.floor((now + M_AHEAD - freeT0) / per);
    for (let i = Math.max(0, Math.ceil((now - freeT0) / per)); i <= last; i++) {
      if (mSched.has(i) || (i >= freeCount && !cfg.metro)) continue;
      mSched.add(i);
      mClick(freeT0 + i * per, i % cfg.metroMeter === 0);
    }
  }
  if (mSched.size > 64) { const m = Math.max(...mSched); mSched = new Set([...mSched].filter(i => i > m - 8)); }
}
setInterval(metroTick, 25);
songV.addEventListener("pause", () => { if (!songTimer) mReset(); });   // pas pendant le décompte
// Décompte : le morceau démarre après N mesures de clics, qui prolongent sa grille vers l'arrière
// (le morceau repart donc pile sur un temps, avec l'accent au bon endroit).
// Décompte en mesures (comme dans la page Morceaux) avant que ça joue : au départ d'une prise, à la
// reprise après une pause, et quand on recommence (Espace Espace). Les clics prolongent la grille du
// morceau (ou le tempo libre sans morceau), et les temps s'affichent en gros sur l'image.
const countTimers = [];
let playPos = 0;                                         // d'où le morceau repart à la fin du décompte
function showBeat(k, when) {
  countTimers.push(setTimeout(() => { const b = $("recCount"); b.hidden = false; b.textContent = k; },
                              Math.max(0, (when - ctx.currentTime) * 1000)));
}
function clearCount() { countTimers.splice(0).forEach(clearTimeout); $("recCount").hidden = true; }
function cancelSongStart() { clearTimeout(songTimer); songTimer = null; clearCount(); }
function countMsg() { recStatus(`Décompte : ${cfg.countIn} mesure${cfg.countIn > 1 ? "s" : ""}…`); }
function startPlaying(pos) {
  cancelSongStart(); mReset(); ensureMetroNodes();
  const s = curSong(), T0 = ctx.currentTime + 0.1;
  if (s) {
    playPos = pos; songV.pause(); songV.currentTime = pos;
    const g = grid = songGrid(s), n = cfg.countIn * g.meter;
    if (!n) { songV.play().catch(() => {}); return; }
    const i0 = Math.ceil(g.beatIndexAt(pos) - 1e-6);             // 1er temps du morceau joué
    const firstBt = g.beatTime(i0 - n);                           // 1er clic du décompte (temps du morceau)
    for (let i = i0 - n; i < i0; i++) {
      const at = T0 + (g.beatTime(i) - firstBt), k = g.rank ? g.rank(i) : ((i - g.accent) % g.meter + g.meter) % g.meter;
      mClick(at, k === 0); showBeat(k + 1, at);
    }
    countMsg();
    songTimer = setTimeout(() => { songTimer = null; clearCount(); recStatus(""); songV.play().catch(() => {}); },
                           (T0 + pos - firstBt - ctx.currentTime) * 1000);
  } else {
    const per = 60 / cfg.metroBpm, n = cfg.countIn * cfg.metroMeter;
    freeT0 = T0; freeCount = n;                                   // les clics viennent de metroTick
    for (let k = 0; k < n; k++) showBeat(k % cfg.metroMeter + 1, T0 + k * per);
    if (n) { countMsg(); songTimer = setTimeout(() => { songTimer = null; clearCount(); recStatus(""); }, (T0 + n * per - ctx.currentTime) * 1000); }
  }
}

function metroUI() {
  const s = curSong();
  $("metroOpts").hidden = !(cfg.metro || cfg.countIn > 0);
  $("metroFree").hidden = !!s || !(cfg.metro || cfg.countIn > 0);
  if (s) {
    const g = grid = songGrid(s), follow = g.mode === "suivi";
    $("metroSong").textContent = `calé sur le morceau : ${follow ? "suit chaque temps, ~" : ""}${Math.round(g.bpmAt(cfg.songStart || 0))} BPM, ${g.meter} temps (réglages de la page Morceaux)`;
  }
  else $("metroSong").textContent = "";
}
$("metroOn").onchange = e => { cfg.metro = e.target.checked; mReset(); metroUI(); saveCfg(); };
$("countIn").onchange = e => { cfg.countIn = +e.target.value; metroUI(); saveCfg(); e.target.blur(); };
$("metroVol").oninput = e => { cfg.metroVol = +e.target.value; applyMetroVol(); saveCfg(); };
$("metroInRec").onchange = e => { cfg.metroInRec = e.target.checked; applyMetroVol(); saveCfg(); };
$("metroBpm").onchange = e => { cfg.metroBpm = Math.min(300, Math.max(30, +e.target.value || 100)); e.target.value = cfg.metroBpm; mReset(); saveCfg(); };
// Tap tempo : au moins 3 appuis réguliers (les appuis de plus de 2,5 s sont oubliés)
let taps = [];
function tapTempo() {
  const now = performance.now();
  taps = taps.filter(t => now - t < 2500); taps.push(now);
  if (taps.length < 3) return recStatus(`👆 Tap : continue à taper en rythme (${taps.length}/3)…`);
  cfg.metroBpm = Math.min(300, Math.max(30, Math.round(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1)))));
  $("metroBpm").value = cfg.metroBpm; mReset(); saveCfg();
  recStatus(`👆 Tempo : <b>${cfg.metroBpm} BPM</b> (${taps.length} appuis)`);
}
$("metroTap").onclick = e => { e.currentTarget.blur(); tapTempo(); };
$("metroMeter").onchange = e => { cfg.metroMeter = Math.min(12, Math.max(1, Math.round(+e.target.value) || 4)); e.target.value = cfg.metroMeter; saveCfg(); };

// =========================================================== enregistrement
let rec = null, chunks = [], recT0 = 0, recAcc = 0, paused = false, uploads = 0, lastSpace = 0;
let TAKES = [];                                         // prises sur le serveur (plus récente d'abord)
const sessionTakes = new Set(), kept = new Set();       // prises de cette séance / cochées « Garder » (rien de coché au départ)
const dropped = () => TAKES.filter(t => !kept.has(t.id)).map(t => t.id);
function pickMime() {
  return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    .find(t => window.MediaRecorder?.isTypeSupported(t)) || "";
}
function recStatus(html, kind = "") { const el = $("recStatus"); el.innerHTML = html; el.className = "hint " + kind; }

function onRecButton() {
  if (rec) return stopRec();
  if (!stream || $("recView").hidden) return;
  ensureCtx(); beginRec();
}
function beginRec() {
  const mime = pickMime();
  if (!window.MediaRecorder) return recStatus("Ce navigateur ne sait pas enregistrer la vidéo. Utilise Chrome, Edge ou Firefox.", "err");
  const tracks = [...stream.getVideoTracks(), ...dest.stream.getAudioTracks()];
  chunks = [];
  let r;
  try {
    r = new MediaRecorder(new MediaStream(tracks), {
      mimeType: mime || undefined, audioBitsPerSecond: 192000,
      videoBitsPerSecond: cfg.quality === "1080" ? 10e6 : 6e6 });
  } catch (e) {
    return recStatus("Impossible de démarrer l'enregistrement : " + esc(e.message), "err");
  }
  // « r » et non « rec » : rec est remis à null dès l'arrêt, avant que onstop arrive
  const mine = chunks;
  r.ondataavailable = e => { if (e.data.size) mine.push(e.data); };
  const s = curSong();
  const meta = { song: s ? { id: s.id, title: s.title + (stemsOn() ? " (sans guitare)" : ""), start: cfg.songStart } : null };
  r.onstop = () => {
    if (r.discard) return;                               // prise de moins d'une seconde, recommencée aussitôt
    if (!mine.length) return recStatus("L'enregistrement est vide (aucune image reçue de la caméra).", "err");
    upload(new Blob(mine, { type: r.mimeType || mime || "video/webm" }), meta);
  };
  r.onerror = e => recStatus("Erreur pendant l'enregistrement : " + esc(e.error?.message || "inconnue"), "err");
  rec = r;
  rec.start(1000);
  recT0 = performance.now(); recAcc = 0; paused = false;
  $("recBadge").hidden = false; $("recBadge").classList.remove("paused"); $("toSort").disabled = true;
  $("recBtn").textContent = "⏹ Arrêter"; $("recBtn").classList.add("on");
  for (const id of ["camSel", "micSel", "quality", "songSel"]) $(id).disabled = true;
  recStatus("");
  if (s) songV.controls = false;
  startPlaying(cfg.songStart);
}
const recElapsed = () => (recAcc + (paused ? 0 : performance.now() - recT0)) / 1000;
setInterval(() => { if (rec) $("recTime").textContent = fmt(recElapsed()); }, 250);

// Espace : pause / reprise de la prise (la reprise refait le décompte, depuis là où le morceau s'était arrêté)
function pauseRec() {
  if (!rec || paused) return;
  rec.pause(); paused = true;
  recAcc += performance.now() - recT0;
  const s = curSong();
  if (s) playPos = songTimer ? playPos : songV.currentTime;     // en plein décompte : on repartira du même endroit
  cancelSongStart(); mReset(); songV.pause();
  $("recBadge").classList.add("paused");
  recStatus("⏸ En pause. <kbd>Espace</kbd> pour reprendre (avec le décompte), <kbd>Espace</kbd> <kbd>Espace</kbd> pour recommencer la prise, <kbd>R</kbd> pour la finir.");
}
function resumeRec() {
  if (!rec || !paused) return;
  rec.resume(); paused = false; recT0 = performance.now();
  $("recBadge").classList.remove("paused");
  recStatus("");
  startPlaying(curSong() ? playPos : 0);
}
function stopRec(again = false) {
  const r = rec; rec = null;
  recStatus("Finalisation de la prise…");
  if (again && recElapsed() < 1) r.discard = true;      // Espace Espace juste après le départ : rien à garder
  r.stop(); paused = false;
  mReset(); freeT0 = null; cancelSongStart();
  songV.pause();
  if (again) return;
  songV.controls = true; $("toSort").disabled = false;
  $("recBadge").hidden = true; $("recBadge").classList.remove("paused"); $("recTime").textContent = "0:00";
  $("recBtn").textContent = "⏺ Enregistrer"; $("recBtn").classList.remove("on");
  for (const id of ["camSel", "micSel", "quality", "songSel"]) $(id).disabled = false;
}

// Espace deux fois pendant une prise : on la range et on en recommence une tout de suite
// (sans le délai de départ ; le morceau repart, avec son décompte).
function restartRec() {
  if (!rec) return;
  stopRec(true);
  beginRec();
  if (!songTimer) recStatus("🔁 Prise recommencée : la précédente est rangée dans les prises.");
  else recStatus(`🔁 Prise recommencée · décompte : ${cfg.countIn} mesure${cfg.countIn > 1 ? "s" : ""}…`);
}

// Les prises partent au serveur en arrière-plan : on peut enchaîner sans attendre.
function upload(blob, meta) {
  uploads++; sortUI();
  const quiet = () => rec;                 // pas de message pendant une prise
  if (!quiet()) recStatus("Envoi de la prise…");
  const xhr = new XMLHttpRequest();
  xhr.open("POST", "/api/takes");
  xhr.setRequestHeader("Content-Type", blob.type);
  xhr.setRequestHeader("X-Take-Meta", encodeURIComponent(JSON.stringify(meta)));
  xhr.upload.onprogress = e => { if (e.lengthComputable && !quiet()) recStatus(`Envoi de la prise… ${Math.round(100 * e.loaded / e.total)} %`); };
  xhr.upload.onload = () => { if (!quiet()) recStatus("Préparation de la prise…"); };
  const fail = msg => {
    uploads--; sortUI();
    recStatus(`Une prise n'a pas pu être rangée : ${esc(msg)} <button class="small" id="retryUp">Réessayer</button>
      <a class="small" id="dlUp" download="prise.${blob.type.includes("mp4") ? "mp4" : "webm"}">Télécharger la prise brute</a>`, "err");
    $("retryUp").onclick = () => upload(blob, meta);
    $("dlUp").href = URL.createObjectURL(blob);
  };
  xhr.onload = () => {
    let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status !== 200) return fail(data.error || "L'envoi a échoué.");
    uploads--; sessionTakes.add(data.id);
    if (!quiet()) recStatus("✅ Prise rangée. <kbd>R</kbd> pour en faire une autre, ou <b>✂ Passer au montage</b> pour trier et monter tes prises.", "ok");
    loadTakes();
  };
  xhr.onerror = () => fail("le serveur ne répond pas.");
  xhr.send(blob);
}
$("recBtn").onclick = e => { onRecButton(); e.currentTarget.blur(); };
addEventListener("beforeunload", e => { if (rec || uploads) { e.preventDefault(); e.returnValue = ""; } });

// =========================================================== tri des prises
async function loadTakes() {
  try { TAKES = await (await fetch("/api/takes")).json(); } catch { TAKES = []; }
  for (const id of [...kept]) if (!TAKES.some(t => t.id === id)) kept.delete(id);
  sortUI();
  if (!$("sortView").hidden) renderSort();
}
function sortUI() {
  const n = TAKES.length;
  $("toSort").hidden = !n && !uploads;
  $("takeCount").textContent = n ? `(${n})` : "";
  $("sortPending").hidden = !uploads;
  $("sortPending").textContent = uploads > 1 ? `${uploads} prises en cours de rangement…` : "Une prise en cours de rangement…";
  const nd = dropped().length;
  $("sortDrop").hidden = $("sortDrop").parentElement.hidden = !nd;
  $("sortDrop").textContent = `🗑 Supprimer ${nd === TAKES.length ? (nd > 1 ? `les ${nd} prises` : "la prise") + " (aucune cochée)"
    : nd > 1 ? `les ${nd} prises non cochées` : "la prise non cochée"}`;
  $("sortEmpty").hidden = n > 0 || uploads > 0;
}
const takeDate = t => new Date(t.created * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
let shownIds = "";
function renderSort() {
  const ids = TAKES.map(t => t.id).join();
  if (ids !== shownIds) {                               // on ne recrée pas les vidéos sans raison
    shownIds = ids;
    const n = TAKES.length;
    $("sortList").innerHTML = TAKES.map((t, i) => `<div class="scard" data-id="${t.id}">
        <video preload="metadata" controls playsinline src="/${t.file}#t=0.5"></video>
        <div class="s-info"><b>Prise ${n - i}</b>${sessionTakes.has(t.id) ? ' <span class="s-new">nouvelle</span>' : ""}
          <br><small>${takeDate(t)} · ${fmt(t.duration)}${t.song ? " · 🎵 " + esc(t.song.title) : ""}
          ${t.exported?.length ? " · déjà enregistrée sur le PC" : ""}</small></div>
        <div class="s-act">
          <label class="s-keep"><input type="checkbox" data-keep="${t.id}"> Garder</label>
          <button class="small" data-open="${t.id}">✂ Monter</button>
        </div></div>`).join("");
    $("sortList").querySelectorAll("[data-open]").forEach(b => b.onclick = async () =>
      openEditor(await (await fetch("/api/takes/" + b.dataset.open)).json()));
    $("sortList").querySelectorAll("[data-keep]").forEach(c => c.onchange = () => {
      c.checked ? kept.add(c.dataset.keep) : kept.delete(c.dataset.keep);
      c.closest(".scard").classList.toggle("keep", c.checked); sortUI();
    });
    // une seule vidéo joue à la fois
    $("sortList").querySelectorAll("video").forEach(v => v.addEventListener("play", () =>
      $("sortList").querySelectorAll("video").forEach(o => { if (o !== v) o.pause(); })));
  }
  $("sortList").querySelectorAll("[data-keep]").forEach(c => {
    c.checked = kept.has(c.dataset.keep); c.closest(".scard").classList.toggle("keep", c.checked);
  });
  sortUI();
}
function stopSortVideos() {
  $("sortList").querySelectorAll("video").forEach(v => { v.pause(); v.removeAttribute("src"); v.load(); });
  shownIds = "";
}
function openSort() {
  if (rec) return;
  stopCam(); songV.pause();
  take.pause(); take.removeAttribute("src"); take.load(); T = null;
  $("recView").hidden = $("editView").hidden = true; $("sortView").hidden = false;
  scrollTo({ top: 0 });
  loadTakes().then(renderSort);
}
$("toSort").onclick = e => { e.currentTarget.blur(); openSort(); };
$("sortBack").onclick = () => backToCam();
$("sortDrop").onclick = async () => {
  const ids = dropped();
  if (!ids.length || !confirm(`Supprimer ${ids.length > 1 ? `ces ${ids.length} prises` : "cette prise"} ? ${ids.length > 1 ? "Elles seront effacées" : "Elle sera effacée"}.`)) return;
  for (const id of ids) {
    await fetch("/api/takes/" + id, { method: "DELETE" });
    localStorage.removeItem("prise-" + id);
  }
  loadTakes();
};

// =========================================================== montage
const take = $("take"), canvas = $("tlCanvas");
let T = null, st = null, hist = [];
const dur = () => T?.duration || 0;
const saveSt = () => T && localStorage.setItem("prise-" + T.id, JSON.stringify(st));

function openEditor(t) {
  if (!t || t.error) return recStatus(t?.error || "Prise introuvable", "err");
  stopCam(); stopSortVideos();
  T = t; hist = [];
  $("recView").hidden = $("sortView").hidden = true; $("editView").hidden = false;
  $("edTitle").textContent = "Montage — " + new Date(t.created * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
    + (t.song ? " · " + t.song.title : "");
  $("edName").value = t.default_name || "Prise";
  $("edProg").hidden = true; edStatus("");
  $("edSave").disabled = false;
  take.src = "/" + t.file;
  const saved = localStorage.getItem("prise-" + t.id);
  st = saved ? JSON.parse(saved) : Montage.fresh();
  if (!saved) {
    const r = Montage.autoTrim(st, t.peaks, 20, dur());
    if (r) {
      hist.push(st); st = r.st;
      edStatus(`✨ J'ai enlevé les blancs : le début (avant ${fmt(r.start, true)}) et la fin (après ${fmt(r.end, true)}). ` +
        "↶ Annuler pour tout garder.");
      take.addEventListener("loadedmetadata", () => { take.currentTime = r.start; }, { once: true });
    }
  }
  saveSt(); draw(); scrollTo({ top: 0 });
}
function backToCam() {
  take.pause(); take.removeAttribute("src"); take.load();
  T = null; stopSortVideos();
  $("editView").hidden = $("sortView").hidden = true; $("recView").hidden = false;
  recStatus(""); loadTakes(); startCam();
}
$("edBack").onclick = openSort;

function change(next) {
  if (next === st) return;
  hist.push(st); if (hist.length > 100) hist.shift();
  st = next; saveSt(); draw();
}
function undo() { if (hist.length) { st = hist.pop(); saveSt(); draw(); } }
function edStatus(html, kind = "") { const el = $("edStatus"); el.innerHTML = html; el.className = "hint " + kind; }

$("edCut").onclick = () => change(Montage.cut(st, take.currentTime, dur()));
$("edToggle").onclick = () => change(Montage.toggle(st, Montage.indexAt(st, take.currentTime)));
$("edUndo").onclick = undo;
$("edReset").onclick = () => change(Montage.fresh());
$("edAuto").onclick = () => {
  const r = Montage.autoTrim(Montage.fresh(), T.peaks, 20, dur());
  if (!r) return edStatus("Je ne trouve pas de blanc net au début ou à la fin.");
  change(r.st); take.currentTime = r.start;
  edStatus(`✨ Gardé de ${fmt(r.start, true)} à ${fmt(r.end, true)}.`);
};
$("edPlay").onclick = () => take.paused ? take.play() : take.pause();
take.addEventListener("play", () => { $("edPlay").textContent = "⏸ Pause"; });
take.addEventListener("pause", () => { $("edPlay").textContent = "▶ Lire"; });
take.addEventListener("click", () => take.paused ? take.play() : take.pause());

// frise : volume du son, parties gardées (vert) / supprimées (rouge), coupes, tête de lecture
function draw() {
  if (!T) return;
  const dpr = devicePixelRatio || 1, W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const g = canvas.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const D = dur() || 1, x = t => t / D * W;
  const segs = Montage.segments(st, D);
  for (const s of segs) {
    g.fillStyle = s.keep ? "#1d3528" : "#3a1d22";
    g.fillRect(x(s.a), 0, x(s.b) - x(s.a), H);
    if (!s.keep) {                                    // hachures
      g.save(); g.beginPath(); g.rect(x(s.a), 0, x(s.b) - x(s.a), H); g.clip();
      g.strokeStyle = "rgba(255,120,120,.18)"; g.lineWidth = 6;
      for (let k = x(s.a) - H; k < x(s.b); k += 16) { g.beginPath(); g.moveTo(k, H); g.lineTo(k + H, 0); g.stroke(); }
      g.restore();
    }
  }
  const P = T.peaks || [], pps = 20;
  for (let px = 0; px < W; px++) {
    const i0 = Math.floor(px / W * D * pps), i1 = Math.max(i0 + 1, Math.floor((px + 1) / W * D * pps));
    let m = 0; for (let i = i0; i < i1 && i < P.length; i++) m = Math.max(m, P[i]);
    const h = Math.max(1, m / 100 * (H - 10));
    const keep = segs[Montage.indexAt(st, (px + 0.5) / W * D)]?.keep;
    g.fillStyle = keep ? "#6fbf8e" : "#7a4a4e";
    g.fillRect(px, (H - h) / 2, 1, h);
  }
  const cur = Montage.indexAt(st, take.currentTime), cs = segs[cur];
  if (cs) { g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 2; g.strokeRect(x(cs.a) + 1, 1, x(cs.b) - x(cs.a) - 2, H - 2); }
  g.fillStyle = "#fff";
  for (const c of st.cuts) {
    g.fillRect(x(c) - 1, 0, 2, H);
    g.beginPath(); g.moveTo(x(c) - 6, 0); g.lineTo(x(c) + 6, 0); g.lineTo(x(c), 8); g.fill();
  }
  g.fillStyle = "#ff8a5c"; g.fillRect(x(take.currentTime) - 1, 0, 2, H);

  const k = Montage.kept(st, D), tot = k.reduce((a, [p, q]) => a + q - p, 0);
  $("edSummary").textContent = k.length
    ? `Gardé : ${k.length} partie${k.length > 1 ? "s" : ""}, ${fmt(tot, true)} sur ${fmt(D, true)}` : "Tout est supprimé";
  $("edModeBox").hidden = k.length < 2;
  $("edSave").disabled = !k.length;
  $("edToggle").textContent = cs && !cs.keep ? "↩ Garder cette partie" : "🗑 Supprimer cette partie";
  $("edPos").textContent = fmt(take.currentTime, true);
  $("edDur").textContent = fmt(D, true);
}
addEventListener("resize", draw);

// lecture : met à jour la frise et saute les parties supprimées (aperçu du résultat)
(function loop() {
  requestAnimationFrame(loop);
  if (!T || $("editView").hidden) return;
  if (!take.paused && $("edSkip").checked && !dragging) {
    const s = Montage.segments(st, dur())[Montage.indexAt(st, take.currentTime)];
    if (s && !s.keep) {
      const n = Montage.nextKept(st, dur(), take.currentTime);
      if (n == null) take.pause(); else take.currentTime = n;
    }
  }
  draw();
})();

// souris : clic = se placer, glisser une coupe = la déplacer, double-clic = enlever la coupe / garder-supprimer la partie
let dragging = null;
const tAt = e => { const r = canvas.getBoundingClientRect(); return Math.max(0, Math.min(dur(), (e.clientX - r.left) / r.width * dur())); };
const tol = () => 7 / canvas.clientWidth * dur();
canvas.addEventListener("pointerdown", e => {
  if (!T) return;
  canvas.setPointerCapture(e.pointerId);
  const t = tAt(e), k = Montage.nearestCut(st, t, tol());
  if (k >= 0) { dragging = { k, before: st }; take.pause(); }
  else { dragging = { seek: true }; take.currentTime = t; }
});
canvas.addEventListener("pointermove", e => {
  if (!dragging) {
    canvas.style.cursor = T && Montage.nearestCut(st, tAt(e), tol()) >= 0 ? "ew-resize" : "pointer";
    return;
  }
  const t = tAt(e);
  if (dragging.seek) take.currentTime = t;
  else { st = Montage.moveCut(st, dragging.k, t, dur()); take.currentTime = st.cuts[dragging.k]; }
});
canvas.addEventListener("pointerup", () => {
  if (dragging && !dragging.seek && dragging.before !== st) { hist.push(dragging.before); saveSt(); }
  dragging = null;
});
canvas.addEventListener("dblclick", e => {
  const t = tAt(e), k = Montage.nearestCut(st, t, tol());
  change(k >= 0 ? Montage.removeCut(st, k) : Montage.toggle(st, Montage.indexAt(st, t)));
});

// export
$("edSave").onclick = async () => {
  const segments = Montage.kept(st, dur());
  if (!segments.length) return;
  const mode = document.querySelector("input[name=edMode]:checked").value;
  $("edSave").disabled = true; $("edProg").hidden = false; $("edProg").firstElementChild.style.width = "0";
  edStatus("Préparation…");
  take.pause();
  const id = T.id, del = $("edDelete").checked;
  try {
    const r = await fetch(`/api/takes/${id}/export`, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ segments, mode, name: $("edName").value, delete: del }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Erreur");
    while (true) {
      await new Promise(res => setTimeout(res, 600));
      const j = await (await fetch("/api/job/" + data.job)).json();
      if (j.state === "error") throw new Error(j.message);
      $("edProg").firstElementChild.style.width = (j.progress || 0) + "%";
      if (j.state !== "done") { edStatus(j.message); continue; }
      if (del) localStorage.removeItem("prise-" + id);
      edStatus(`✅ Enregistré dans <b>${esc(j.folder)}</b> :<ul class="ed-files">${j.files.map(f => `<li>${esc(f.split(/[\\/]/).pop())}</li>`).join("")}</ul>
        <button class="small" id="edOpen">📂 Ouvrir le dossier</button> <button id="edList">✂ Autres prises</button>
        <button class="small" id="edNew">🎥 Nouvelle prise</button>`, "ok");
      $("edOpen").onclick = () => fetch("/api/recordings/open", { method: "POST" });
      $("edList").onclick = openSort;
      $("edNew").onclick = backToCam;
      if (!del) $("edSave").disabled = false;
      break;
    }
  } catch (err) {
    edStatus(err.message === "Failed to fetch" ? "Le serveur ne répond pas." : err.message, "err");
    $("edSave").disabled = false;
  } finally { $("edProg").hidden = true; }
};
$("edDiscard").onclick = async () => {
  if (!confirm("Jeter cette prise ? Elle sera effacée.")) return;
  await fetch("/api/takes/" + T.id, { method: "DELETE" });
  localStorage.removeItem("prise-" + T.id);
  openSort();
};

// =========================================================== clavier
document.addEventListener("keydown", e => {
  const tag = e.target.tagName;
  if (tag === "SELECT" || tag === "TEXTAREA" || (tag === "INPUT" && !["checkbox", "radio", "range"].includes(e.target.type))) return;
  if (!$("editView").hidden) {
    if (e.ctrlKey && (e.key === "z" || e.key === "Z")) { e.preventDefault(); return undo(); }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === " ") { e.preventDefault(); e.target.blur?.(); take.paused ? take.play() : take.pause(); }
    else if (k === "c" || k === "C") $("edCut").click();
    else if (k === "x" || k === "X" || k === "Delete") $("edToggle").click();
    else if (k === "ArrowLeft") take.currentTime = Math.max(0, take.currentTime - 1);
    else if (k === "ArrowRight") take.currentTime = Math.min(dur(), take.currentTime + 1);
    else if (k === ",") take.currentTime = Math.max(0, take.currentTime - 0.1);
    else if (k === ".") take.currentTime = Math.min(dur(), take.currentTime + 0.1);
    else return;
    e.preventDefault();
  } else if (!$("recView").hidden) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "r" || e.key === "R") { e.preventDefault(); onRecButton(); }
    else if ((e.key === "t" || e.key === "T") && !$("metroFree").hidden && !$("metroOpts").hidden) { e.preventDefault(); tapTempo(); }
    else if (e.key === " ") {                          // Espace : départ / pause / reprise ; deux fois : recommencer
      e.preventDefault(); e.target.blur?.();
      if (e.repeat) return;
      const now = performance.now();
      if (rec && now - lastSpace < 600) { lastSpace = 0; return restartRec(); }
      lastSpace = now;
      if (!rec) onRecButton(); else if (paused) resumeRec(); else pauseRec();
    }
  }
});

// =========================================================== démarrage
// une erreur imprévue s'affiche sur la page au lieu de passer inaperçue
const showError = msg => (!$("editView").hidden ? edStatus : recStatus)("Erreur inattendue : " + esc(msg), "err");
addEventListener("error", e => showError(e.message));
addEventListener("unhandledrejection", e => showError(e.reason?.message || String(e.reason)));
// le son ne peut démarrer qu'après un premier clic sur la page (règle des navigateurs)
document.addEventListener("pointerdown", () => { if (ctx?.state === "suspended") ctx.resume(); });
$("mirror").checked = cfg.mirror; cam.classList.toggle("mirror", cfg.mirror);
$("quality").value = cfg.quality; $("micGain").value = cfg.gain;
$("metroOn").checked = cfg.metro; $("metroVol").value = cfg.metroVol; $("metroInRec").checked = cfg.metroInRec;
$("countIn").value = cfg.countIn; $("metroBpm").value = cfg.metroBpm; $("metroMeter").value = cfg.metroMeter; metroUI();
$("songMode").value = cfg.songMode; $("songVol").value = cfg.songVol; $("songInRec").checked = cfg.songInRec; $("songShow").checked = cfg.songShow;
fetch("/api/recordings").then(r => r.json()).then(d => { $("folderName").textContent = d.folder; }).catch(() => {});
loadSongs(); loadTakes();
// si l'autorisation a déjà été donnée, on allume la caméra tout de suite
navigator.permissions?.query({ name: "camera" }).then(p => { if (p.state === "granted") startCam(); }).catch(() => {});
})();
