#!/usr/bin/env python3
"""Ajoute un morceau YouTube au lecteur vidéo + métronome.

Usage : python3 ajouter.py <lien YouTube> [--bpm 120]
Télécharge la vidéo dans songs/, détecte le tempo et le premier temps,
puis met à jour songs/songs.json (lu par la page via serveur.py).
Sans dépendance : il faut seulement yt-dlp et ffmpeg.
"""
import argparse, array, json, math, os, re, subprocess, sys, threading

import plateforme

SONGS_DIR = os.path.join(plateforme.DATA, "songs")
SONGS_JSON = os.path.join(SONGS_DIR, "songs.json")
_lock = threading.Lock()

SR, HOP = 11025, 110
FPS = SR / HOP  # ~100 trames/s


class AddError(Exception):
    pass


def load_songs():
    if not os.path.exists(SONGS_JSON):
        return []
    with open(SONGS_JSON, encoding="utf-8") as f:
        return json.load(f)


def save_songs(songs):
    tmp = SONGS_JSON + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(songs, f, ensure_ascii=False, indent=1)
    os.replace(tmp, SONGS_JSON)


def _missing(cmd):
    name = os.path.splitext(os.path.basename(cmd[0]))[0]
    return AddError(f"{name} est introuvable : relance l'application pour qu'elle le télécharge"
                    f" (ou installe-le toi-même).")


def _run(cmd, what):
    try:
        r = subprocess.run(cmd, capture_output=True)
    except OSError:
        raise _missing(cmd)
    if r.returncode:
        err = r.stderr.decode(errors="replace").strip().splitlines()
        err = [l for l in err if not l.startswith("WARNING")]
        raise AddError(f"{what} a échoué : " + (err[-1] if err else f"code {r.returncode}"))
    return r.stdout


def download(url, log=print):
    log("Lecture des infos de la vidéo…")
    ytdlp = [plateforme.cmd("yt-dlp"), *plateforme.ytdlp_args()]
    info = json.loads(_run([*ytdlp, "--no-playlist", "-J", "--no-warnings", url],
                           "La lecture du lien"))
    vid, title = info["id"], info["title"]
    os.makedirs(SONGS_DIR, exist_ok=True)
    out = os.path.join(SONGS_DIR, vid + ".mp4")
    if os.path.exists(out):
        return vid, title, out
    log(f"Téléchargement : {title}")
    cmd = [*ytdlp, "--no-playlist", "--no-warnings", "--newline",
         "-f", "bv*[ext=mp4][vcodec^=avc1][height<=720]+ba[ext=m4a]/b[ext=mp4]",
         "--merge-output-format", "mp4", "-o", out, url]
    try:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True, encoding="utf-8", errors="replace")
    except OSError:
        raise _missing(cmd)
    last, part = "", -1
    for line in p.stdout:
        m = re.search(r"\[download\]\s+(\d+(?:\.\d+)?)%", line)
        if "Destination:" in line:   # nouvelle partie : vidéo puis audio
            part += 1
        elif m:
            pct = float(m.group(1))
            log(f"Téléchargement : {title} — {'vidéo' if part <= 0 else 'audio'} {pct:.0f} %")
        elif "[Merger]" in line:
            log("Assemblage de la vidéo…")
        elif "ERROR" in line:
            last = line.strip()
    if p.wait() or not os.path.exists(out):
        raise AddError("Le téléchargement a échoué : " + last.strip())
    return vid, title, out


def onset_envelope(path):
    raw = _run([plateforme.cmd("ffmpeg"), "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR),
                "-f", "s16le", "-"], "La lecture de l'audio")
    s = array.array("h"); s.frombytes(raw[: len(raw) // 2 * 2])
    e = [math.log1p(sum(x * x for x in s[i:i + HOP]) / HOP) for i in range(0, len(s) - HOP, HOP)]
    return [0.0] + [max(0.0, e[i] - e[i - 1]) for i in range(1, len(e))]


def coarse_bpm(env, lo=50, hi=220, center=110.0):
    m = sum(env) / len(env)
    c = [x - m for x in env]
    n = len(c)
    best = None
    for lag in range(int(FPS * 60 / hi), int(FPS * 60 / lo) + 1):
        ac = sum(c[i] * c[i + lag] for i in range(n - lag)) / (n - lag)
        bpm = 60 * FPS / lag
        # préférence douce pour les tempos courants (évite le double / la moitié)
        w = math.exp(-0.5 * (math.log2(bpm / center)) ** 2)
        if best is None or ac * w > best[0]:
            best = (ac * w, bpm)
    return best[1]


def make_scorer(env):
    n = len(env)

    def at(t):
        i = t * FPS - 0.5; j = int(i)  # trame centrée
        return env[j] + (i - j) * (env[j + 1] - env[j]) if 0 <= j < n - 1 else 0.0

    def score(bpm, phase, t0=0.0, t1=None):
        per = 60 / bpm; t1 = n / FPS if t1 is None else t1
        t = phase + math.ceil((t0 - phase) / per) * per
        tot = cnt = 0
        while t < t1:
            tot += at(t); cnt += 1; t += per
        return tot / max(cnt, 1)

    def best_phase(bpm, t0=0.0, t1=None, steps=100):
        per = 60 / bpm
        return max((score(bpm, k * per / steps, t0, t1), k * per / steps) for k in range(steps))

    return best_phase


def analyse(path, forced_bpm=None, log=print):
    log("Analyse du rythme…")
    env = onset_envelope(path)
    if len(env) < FPS * 5:
        raise AddError("Morceau trop court pour trouver un tempo.")
    dur = len(env) / FPS
    best_phase = make_scorer(env)
    approx = forced_bpm or coarse_bpm(env)
    # affinage du tempo autour de l'estimation (±1,5 BPM, pas de 0,02)
    cands = []
    for k in range(-75, 76):
        bpm = approx + k * 0.02
        sc, ph = best_phase(bpm)
        cands.append((sc, bpm, ph))
    _, bpm, phase = max(cands)
    _, phase = best_phase(bpm, steps=400)
    per = 60 / bpm
    # passages où les temps ne tombent plus sur la grille
    notes = []
    nsec = max(3, min(10, int(dur // 25)))
    for k in range(nsec):
        t0, t1 = dur * k / nsec, dur * (k + 1) / nsec
        _, p = best_phase(bpm, t0, t1)
        d = ((p - phase + per / 2) % per) - per / 2
        if abs(d) > 0.06:
            notes.append({"from": round(t0), "to": round(t1), "shift_ms": round(d * 1000)})
    return round(bpm, 2), round(phase * 1000), round(dur), notes


def add_song(url, forced_bpm=None, log=print):
    """Télécharge, analyse et enregistre un morceau. Renvoie son entrée."""
    vid, title, path = download(url, log)
    bpm, offset, dur, notes = analyse(path, forced_bpm, log)
    song = {"id": vid, "title": title, "file": f"songs/{vid}.mp4",
            "bpm": bpm, "offset": offset, "duration": dur, "notes": notes}
    with _lock:
        songs = [s for s in load_songs() if s["id"] != vid]
        songs.append(song)
        save_songs(songs)
    return song


def _clean_key(key):
    """Valide la tonalité envoyée par la page : {root 0-11, mode, manual, detected}."""
    def one(k):
        root, mode = int(k["root"]), k["mode"]
        if not 0 <= root <= 11 or mode not in ("major", "minor"):
            raise ValueError
        return {"root": root, "mode": mode}
    out = one(key)
    out["manual"] = bool(key.get("manual"))
    det = key.get("detected")
    if det:
        d = one(det)
        d["candidates"] = [dict(one(c), score=round(float(c["score"]), 3))
                           for c in det.get("candidates", [])[:4]]
        d["tuning_cents"] = round(float(det.get("tuning_cents", 0)))
        out["detected"] = d
    return out


def set_song_key(vid, key):
    key = _clean_key(key)
    with _lock:
        songs = load_songs()
        for s in songs:
            if s["id"] == vid:
                s["key"] = key
                save_songs(songs)
                return s
    return None


def set_song_field(vid, field, value):
    with _lock:
        songs = load_songs()
        for s in songs:
            if s["id"] == vid:
                if value is None:
                    s.pop(field, None)
                else:
                    s[field] = value
                save_songs(songs)
                return s
    return None


def remove_song(vid):
    with _lock:
        songs = load_songs()
        keep = [s for s in songs if s["id"] != vid]
        if len(keep) == len(songs):
            return False
        save_songs(keep)
    try:
        os.remove(os.path.join(SONGS_DIR, vid + ".mp4"))
    except FileNotFoundError:
        pass
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url")
    ap.add_argument("--bpm", type=float, help="tempo approximatif si la détection se trompe (ex. double)")
    a = ap.parse_args()
    try:
        s = add_song(a.url, a.bpm)
    except AddError as e:
        sys.exit(str(e))
    print(f"\n{s['title']}\n  BPM : {s['bpm']}   premier temps : {s['offset']} ms")
    for n in s["notes"]:
        print(f"  ⚠ {n['from']}-{n['to']} s : temps décalés de {n['shift_ms']:+d} ms par rapport à la grille")
    print("\nAjouté. Recharge la page pour le voir.")


if __name__ == "__main__":
    main()
