// Grille des temps d'un morceau, commune à toutes les pages (Morceaux, Boucle, Me filmer…).
//
// Deux façons de caler le métronome :
//  - « suivi » (par défaut quand l'analyse a trouvé les temps) : un clic sur CHAQUE temps repéré
//    dans le morceau (song.beats, en ms), donc il suit le groupe quand il accélère ou ralentit ;
//  - « fixe » : l'ancienne grille, un BPM + un décalage (pour les morceaux joués au clic).
//
// Réglages par morceau (localStorage « metronome-video-song-<id> ») :
//   fixe  : bpm, offset (ms), accent (rang du « 1 »)
//   suivi : shift (ms, tout décaler), mult (1, 2 = deux fois plus de clics, 0.5 = moitié moins),
//           par (avec 0.5 : garder les temps pairs ou impairs), accentS (rang du « 1 »),
//           fixes : [{at: secondes, d: fraction de temps}] corrections « à partir d'ici »
//           marks : [secondes] temps marqués comme « 1 » (bouton « Marquer le 1 ») : le premier vaut
//                   pour tout le morceau, les suivants à partir d'eux (mesure en plus ou en moins)
//   meter : temps par mesure (les deux)
window.VMGrille = (() => {
"use strict";
const KEY = id => "metronome-video-song-" + id;

function defaults(song) {
  return { mode: song?.beats?.length > 8 ? "suivi" : "fixe", bpm: song?.bpm || 120, offset: song?.offset || 0,
           accent: 0, meter: 4, shift: 0, mult: 1, par: 0, fixes: [], accentS: null, marks: [] };
}
function settings(song) {
  if (!song) return defaults(null);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY(song.id)) || "{}"); } catch {}
  const s = { ...defaults(song), ...saved };
  if (!(song.beats?.length > 8)) s.mode = "fixe";
  return s;
}

function median(a) { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; }

function fixed(s) {
  const per = 60 / s.bpm, off = s.offset / 1000;
  return {
    mode: "fixe", meter: s.meter, accent: s.accent,
    rank: i => ((i - s.accent) % s.meter + s.meter) % s.meter,
    beatTime: i => off + i * per,
    beatIndexAt: t => (t - off) / per,
    period: () => per,
  };
}

function tracked(song, s) {
  let B = song.beats.map(ms => ms / 1000 + (s.shift || 0) / 1000);
  let acc = s.accentS ?? (song.downbeat || 0);
  if (s.mult === 2) {
    const out = [];
    B.forEach((b, i) => { out.push(b); if (i + 1 < B.length) out.push((b + B[i + 1]) / 2); });
    B = out;
    if (s.accentS == null) acc *= 2;
  } else if (s.mult === 0.5) {
    B = B.filter((_, i) => i % 2 === (s.par || 0));
    if (s.accentS == null) acc = Math.floor(acc / 2);
  }
  const n = B.length;
  const gaps = B.slice(1).map((b, i) => b - B[i]);
  const p0 = median(gaps.slice(0, 8)), pN = median(gaps.slice(-8));
  const base = x => {                       // indice (fractionnaire) -> secondes
    if (x <= 0) return B[0] + x * p0;
    if (x >= n - 1) return B[n - 1] + (x - n + 1) * pN;
    const i = Math.floor(x);
    return B[i] + (x - i) * (B[i + 1] - B[i]);
  };
  const baseIdx = t => {                    // secondes -> indice (fractionnaire)
    if (t <= B[0]) return (t - B[0]) / p0;
    if (t >= B[n - 1]) return n - 1 + (t - B[n - 1]) / pN;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B[m] <= t) lo = m; else hi = m; }
    return lo + (t - B[lo]) / (B[lo + 1] - B[lo]);
  };
  const fixes = [...(s.fixes || [])].sort((a, b) => a.at - b.at);
  const D = t => { let d = 0; for (const f of fixes) { if (f.at <= t) d += f.d; else break; } return d; };
  const beatTime = i => { const t0 = base(i); return base(i + D(t0)); };
  const beatIndexAt = t => baseIdx(t) - D(t);
  const m = s.meter;
  const marks = [...(s.marks || [])].map(t => Math.round(beatIndexAt(t))).sort((a, b) => a - b);
  const rank = i => {                       // place du temps i dans sa mesure (0 = « 1 »)
    let k = acc;
    if (marks.length) { k = marks[0]; for (const mk of marks) { if (mk <= i) k = mk; else break; } }
    return ((i - k) % m + m) % m;
  };
  return {
    mode: "suivi", meter: m, accent: marks.length ? ((marks[0] % m) + m) % m : ((acc % m) + m) % m,
    beatTime, beatIndexAt, rank, fixes: fixes.length + marks.length,
    period: t => { const i = Math.floor(beatIndexAt(t)); return beatTime(i + 1) - beatTime(i); },
  };
}

// grille d'un morceau : beatTime(i), beatIndexAt(t), period(t), isAccent(i), bpmAt(t)
function make(song, s = settings(song)) {
  const g = s.mode === "suivi" && song?.beats?.length > 8 ? tracked(song, s) : fixed(s);
  g.isAccent = i => g.rank(i) === 0;
  g.bpmAt = t => 60 / g.period(t);
  g.measureStart = k => g.beatTime(g.accent + k * g.meter);           // début de la mesure k (sans marques)
  g.measureAt = t => Math.floor((g.beatIndexAt(t) - g.accent) / g.meter);
  // début de la mesure qui contient t (décalé de k mesures), en tenant compte des « 1 » marqués
  g.barStart = (t, k = 0) => {
    const i = Math.floor(g.beatIndexAt(t) + 1e-6), first = i - g.rank(i);
    return g.beatTime(first + k * g.meter);
  };
  g.barNear = t => {                        // barre de mesure la plus proche
    const a = g.barStart(t), b = g.barStart(t, 1);
    return t - a <= b - t ? a : b;
  };
  return g;
}

return { make, settings, defaults, KEY };
})();
