// Modèle du montage d'une prise : des coupes (instants) découpent la prise en parties,
// chaque partie est gardée ou supprimée. Fonctions pures, sans DOM (testables à part).
// État : { cuts: [t1 < t2 < …], del: [bool par partie] }  (del.length = cuts.length + 1)
const Montage = (() => {
"use strict";
const MIN = 0.15;           // écart minimal entre deux coupes (s)

const fresh = () => ({ cuts: [], del: [false] });
const copy = st => ({ cuts: [...st.cuts], del: [...st.del] });

function segments(st, dur) {
  const b = [0, ...st.cuts, dur];
  return st.del.map((d, i) => ({ i, a: b[i], b: b[i + 1], keep: !d }));
}
function indexAt(st, t) {
  let i = 0;
  while (i < st.cuts.length && t >= st.cuts[i]) i++;
  return i;
}
function cut(st, t, dur) {
  if (t < MIN || t > dur - MIN || st.cuts.some(c => Math.abs(c - t) < MIN)) return st;
  const s = copy(st), i = indexAt(st, t);
  s.cuts.splice(i, 0, t);
  s.del.splice(i, 0, st.del[i]);         // les deux moitiés gardent l'état de la partie coupée
  return s;
}
function toggle(st, i) {
  const s = copy(st); s.del[i] = !s.del[i]; return s;
}
function removeCut(st, k) {
  const s = copy(st);
  s.cuts.splice(k, 1);
  s.del.splice(k, 2, st.del[k] && st.del[k + 1]);   // supprimée seulement si les deux l'étaient
  return s;
}
function moveCut(st, k, t, dur) {
  const lo = (k > 0 ? st.cuts[k - 1] : 0) + MIN;
  const hi = (k < st.cuts.length - 1 ? st.cuts[k + 1] : dur) - MIN;
  const s = copy(st); s.cuts[k] = Math.max(lo, Math.min(hi, t)); return s;
}
function nearestCut(st, t, tol) {
  let best = -1, bd = tol;
  st.cuts.forEach((c, k) => { const d = Math.abs(c - t); if (d <= bd) { bd = d; best = k; } });
  return best;
}
// parties gardées, les parties gardées qui se touchent étant réunies
function kept(st, dur) {
  const out = [];
  for (const s of segments(st, dur)) {
    if (!s.keep) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - s.a) < 1e-6) last[1] = s.b; else out.push([s.a, s.b]);
  }
  return out;
}
// où reprendre la lecture si on est dans une partie supprimée (null : plus rien après)
function nextKept(st, dur, t) {
  for (const s of segments(st, dur)) if (s.keep && s.b > t + 0.01) return Math.max(s.a, t);
  return null;
}
// repère le moment où l'on commence vraiment à jouer et celui où l'on s'arrête
function activeRange(peaks, pps, dur) {
  if (!peaks || peaks.length < pps * 2) return null;
  const sorted = [...peaks].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const top = sorted[Math.floor(sorted.length * 0.95)];
  if (top - floor < 12) return null;                    // pas de différence nette son / silence
  const thr = floor + 0.35 * (top - floor);
  const first = peaks.findIndex(p => p > thr);
  let last = peaks.length - 1;
  while (last > 0 && peaks[last] <= thr) last--;
  const a = Math.max(0, first / pps - 0.4);
  const b = Math.min(dur, (last + 1) / pps + 0.8);
  return b - a > 1 ? [a, b] : null;
}
function autoTrim(st, peaks, pps, dur) {
  const r = activeRange(peaks, pps, dur);
  if (!r) return null;
  let s = st;
  const [a, b] = r;
  const trimA = a > 0.5, trimB = b < dur - 0.5;
  if (!trimA && !trimB) return null;
  if (trimA) s = cut(s, a, dur);
  if (trimB) s = cut(s, b, dur);
  s = copy(s);
  for (const g of segments(s, dur)) {
    if ((trimA && g.b <= a + 1e-6) || (trimB && g.a >= b - 1e-6)) s.del[g.i] = true;
  }
  return { st: s, start: trimA ? a : 0, end: trimB ? b : dur };
}

return { fresh, copy, segments, indexAt, cut, toggle, removeCut, moveCut, nearestCut, kept, nextKept, activeRange, autoTrim };
})();
if (typeof module !== "undefined") module.exports = Montage;
