"""Suivi des temps d'un morceau (Python standard seulement).

Un vrai groupe ne joue pas à tempo fixe : il accélère, ralentit, change de tempo d'une partie à l'autre.
Plutôt qu'une grille fixe (un BPM + un décalage), on cherche donc l'instant de CHAQUE temps :

1. enveloppe d'attaques : ffmpeg découpe le son en 3 bandes (grave = grosse caisse, médium = caisse claire
   et accords, aigu = charley / cymbales) ; on garde, pour chaque bande, les hausses brusques d'énergie ;
2. tempo local : autocorrélation de l'enveloppe sur des fenêtres de 8 s, puis chemin le plus probable
   d'une fenêtre à l'autre (Viterbi) : le tempo peut varier, mais pas sauter au hasard ;
3. temps : programmation dynamique (méthode d'Ellis, 2007) : chaque temps tombe sur une attaque,
   et l'écart entre deux temps reste proche de la période locale ;
4. premier temps de la mesure : la position (sur 4) où la grosse caisse frappe le plus fort.

Résultat : liste des temps en millisecondes, tempo médian, tempo par passage.
"""
import array, math, subprocess
from operator import mul

SR, HOP = 11025, 110
FPS = SR / HOP                 # ~100 trames par seconde
LAG_MIN, LAG_MAX = 25, 130     # période d'un temps, en trames : ~240 à ~46 BPM
WIN, STEP = 800, 100           # fenêtres de tempo : 8 s, toutes les 1 s


def bands(path, ffmpeg="ffmpeg"):
    """Énergie par trame dans 3 bandes (grave, médium, aigu)."""
    graph = ("[0:a]aformat=channel_layouts=mono,asplit=3[a][b][c];"
             "[a]lowpass=f=150[l];[b]bandpass=f=1200:width_type=h:w=1600[m];[c]highpass=f=5000[h];"
             "[l][m][h]amerge=inputs=3[o]")
    r = subprocess.run([ffmpeg, "-v", "error", "-i", path, "-filter_complex", graph, "-map", "[o]",
                        "-ar", str(SR), "-f", "s16le", "-"], capture_output=True)
    if r.returncode:
        raise RuntimeError("Lecture de l'audio impossible : " + r.stderr.decode(errors="replace").strip()[-200:])
    s = array.array("h")
    s.frombytes(r.stdout[: len(r.stdout) // 6 * 6])
    out = []
    for b in range(3):
        x = s[b::3]
        out.append([sum(map(mul, x[i:i + HOP], x[i:i + HOP])) / HOP for i in range(0, len(x) - HOP, HOP)])
    return out


def _flux(e):
    """Hausses d'énergie (en échelle log), sans la tendance lente."""
    c = [math.log1p(v / 1e4) for v in e]
    d = [0.0] + [max(0.0, c[i] - c[i - 1]) for i in range(1, len(c))]
    # on retire la moyenne locale (~0,5 s) : seules les attaques nettes restent
    k, acc, out = 25, 0.0, []
    pre = [0.0]
    for v in d:
        acc += v
        pre.append(acc)
    n = len(d)
    for i in range(n):
        a, b = max(0, i - k), min(n, i + k + 1)
        out.append(max(0.0, d[i] - (pre[b] - pre[a]) / (b - a)))
    m = math.sqrt(sum(v * v for v in out) / max(1, n)) or 1.0
    return [v / m for v in out]


def onsets(path, ffmpeg="ffmpeg"):
    """Enveloppe d'attaques (somme des 3 bandes) et celle du grave seul."""
    low, mid, high = (_flux(b) for b in bands(path, ffmpeg))
    env = [a + 2 * b + c for a, b, c in zip(low, mid, high)]   # médium x2 : le plus fiable (essais)
    return env, low


def _acf(seg):
    m = sum(seg) / len(seg)
    x = [v - m for v in seg]
    e = sum(map(mul, x, x)) or 1.0
    return [sum(map(mul, x[:-L], x[L:])) / e for L in range(LAG_MIN, LAG_MAX + 1)]


def local_periods(env):
    """Période d'un temps (en trames) pour chaque fenêtre, puis pour chaque trame."""
    n = len(env)
    starts = list(range(0, max(1, n - WIN + 1), STEP)) or [0]
    lags = list(range(LAG_MIN, LAG_MAX + 1))
    obs = []
    for s0 in starts:
        a = _acf(env[s0:s0 + WIN])
        # un vrai tempo se retrouve aussi au double de la période (2 temps) : on renforce
        sc = []
        for i, L in enumerate(lags):
            j = 2 * L - LAG_MIN
            sc.append(a[i] + (0.5 * a[j] if j < len(a) else 0.0))
        obs.append(sc)
    # Viterbi : préférence douce pour 70-160 BPM, changements de tempo possibles mais coûteux
    def prior(L):
        bpm = 60 * FPS / L
        return -0.5 * (math.log2(bpm / 115) / 0.9) ** 2
    lam = 40.0
    trans = [[-lam * math.log(Lj / Li) ** 2 for Lj in lags] for Li in lags]
    score = [o * 3 + prior(L) for o, L in zip(obs[0], lags)]
    back = []
    for o in obs[1:]:
        new, bk = [], []
        for j, L in enumerate(lags):
            best, arg = -1e18, 0
            for i in range(len(lags)):
                v = score[i] + trans[i][j]
                if v > best:
                    best, arg = v, i
            new.append(best + o[j] * 3 + prior(L))
            bk.append(arg)
        score = new
        back.append(bk)
    j = max(range(len(lags)), key=lambda k: score[k])
    path = [j]
    for bk in reversed(back):
        j = bk[j]
        path.append(j)
    path.reverse()
    per_win = [lags[j] for j in path]
    # interpolation : période à chaque trame (fenêtre centrée)
    per = []
    for t in range(n):
        x = (t - WIN / 2) / STEP
        i = max(0, min(len(per_win) - 1, int(math.floor(x))))
        k = min(len(per_win) - 1, i + 1)
        f = max(0.0, min(1.0, x - i))
        per.append(per_win[i] * (1 - f) + per_win[k] * f)
    return per


def track(env, per, tight=400.0):
    """Instants des temps (en trames, avec précision sous la trame)."""
    n = len(env)
    C = [0.0] * n
    P = [-1] * n
    for t in range(n):
        p = per[t]
        lo, hi = max(0, int(t - 2 * p)), int(t - p / 2)
        best, arg = 0.0, -1
        for tau in range(lo, hi + 1):
            r = math.log((t - tau) / p)
            v = C[tau] - tight * r * r
            if v > best:
                best, arg = v, tau
        C[t] = env[t] + best
        P[t] = arg
    # fin : le meilleur score dans la dernière période
    tail = range(max(0, n - int(per[-1])), n)
    t = max(tail, key=lambda k: C[k])
    beats = []
    while t >= 0:
        beats.append(t)
        t = P[t]
    beats.reverse()

    def peak(t):  # sommet de l'attaque, entre deux trames
        if 0 < t < n - 1:
            a, b, c = env[t - 1], env[t], env[t + 1]
            d = a - 2 * b + c
            if d < 0:
                return t + max(-0.5, min(0.5, 0.5 * (a - c) / d))
        return float(t)
    return [peak(t) for t in beats]


def trim(beats_f, env):
    """Retire les temps inventés dans le silence ou le bruit, avant le début et après la fin."""
    def strength(b):
        t = int(round(b))
        return max(env[max(0, t - 3):t + 4] or [0])
    st = [strength(b) for b in beats_f]
    if len(st) < 8:
        return beats_f
    ref = sorted(st)[len(st) // 2]
    i, j = 0, len(st)
    # au moins 2 temps nets d'affilée pour dire que la musique a commencé
    while i < j - 2 and not (st[i] > 0.3 * ref and st[i + 1] > 0.3 * ref):
        i += 1
    while j > i + 2 and not (st[j - 1] > 0.3 * ref and st[j - 2] > 0.3 * ref):
        j -= 1
    return beats_f[i:j]


def downbeat(beats_f, low, meter=4):
    """Rang (0..meter-1) du premier « 1 » : là où la grosse caisse est la plus forte."""
    sc = [0.0] * meter
    for i, b in enumerate(beats_f):
        t = int(round(b))
        sc[i % meter] += max(low[max(0, t - 2):t + 3] or [0])
    return max(range(meter), key=lambda k: sc[k])


def analyse(path, ffmpeg="ffmpeg", forced_bpm=None):
    env, low = onsets(path, ffmpeg)
    if len(env) < FPS * 5:
        raise ValueError("trop court")
    per = local_periods(env)
    if forced_bpm:   # l'utilisateur connaît le tempo : on garde l'octave qu'il indique
        target = 60 * FPS / forced_bpm
        per = [p * 2 ** round(math.log2(target / p)) for p in per]
    bf = trim(track(env, per), env)
    beats = [round(b / FPS * 1000) for b in bf]
    gaps = sorted(b - a for a, b in zip(beats, beats[1:]))
    bpm = 60000 / gaps[len(gaps) // 2] if gaps else 120.0
    return {"beats": beats, "bpm": round(bpm, 2), "downbeat": downbeat(bf, low),
            "duration": round(len(env) / FPS)}
