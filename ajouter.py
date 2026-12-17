#!/usr/bin/env python3
"""Ajoute un morceau YouTube au lecteur vidéo + métronome.

Usage : python3 ajouter.py <lien YouTube> [--bpm 120]
Télécharge la vidéo dans songs/, repère chaque temps (rythme.py),
puis met à jour songs/songs.json (lu par la page via serveur.py).
Sans dépendance : il faut seulement yt-dlp et ffmpeg.
"""
import argparse, json, os, re, subprocess, sys, threading

import plateforme
import rythme

SONGS_DIR = os.path.join(plateforme.DATA, "songs")
SONGS_JSON = os.path.join(SONGS_DIR, "songs.json")
_lock = threading.Lock()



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


def drums_path(vid):
    """Batterie séparée par l'IA (module Pistes), si elle existe : le suivi des temps y est bien plus sûr."""
    p = os.path.join(plateforme.DATA, "stems", vid, "drums.m4a")
    return p if os.path.isfile(p) else None


def analyse(path, forced_bpm=None, log=print, drums=None):
    """Suit chaque temps du morceau (voir rythme.py). Renvoie les champs à ranger dans songs.json."""
    log("Analyse du rythme" + (" (sur la batterie séparée)…" if drums else "…"))
    try:
        r = rythme.analyse(drums or path, plateforme.cmd("ffmpeg"), forced_bpm)
    except OSError:
        raise _missing([plateforme.cmd("ffmpeg")])
    except ValueError:
        raise AddError("Morceau trop court pour trouver un tempo.")
    except RuntimeError as e:
        raise AddError(str(e))
    beats = r["beats"]
    return {"bpm": r["bpm"], "offset": beats[0] if beats else 0, "duration": r["duration"],
            "beats": beats, "downbeat": r["downbeat"], "rythme": "batterie" if drums else "mix",
            "tempos": tempo_sections(beats), "notes": []}


def tempo_sections(beats, step=20000):
    """Tempo médian par tranche de 20 s (pour montrer à l'utilisateur si le morceau accélère)."""
    out = []
    if len(beats) < 4:
        return out
    t = beats[0]
    while t < beats[-1]:
        g = sorted(b - a for a, b in zip(beats, beats[1:]) if t <= a < t + step)
        if len(g) >= 12:          # tranche trop courte (fin du morceau) : pas fiable
            out.append([round(t / 1000), round(60000 / g[len(g) // 2], 1)])
        t += step
    return out


def reanalyse(vid, log=print):
    """Refait le suivi des temps d'un morceau déjà ajouté (sur la batterie séparée si elle existe)."""
    path = os.path.join(SONGS_DIR, vid + ".mp4")
    if not os.path.isfile(path):
        raise AddError("Vidéo introuvable.")
    fields = analyse(path, log=log, drums=drums_path(vid))
    with _lock:
        songs = load_songs()
        for s in songs:
            if s["id"] == vid:
                s.update(fields)
                save_songs(songs)
                return s
    raise AddError("Morceau inconnu.")


def upgrade_all(log=lambda m: None):
    """Morceaux ajoutés avant le suivi des temps : on les analyse une fois, en arrière-plan."""
    for s in load_songs():
        if "beats" not in s:
            try:
                reanalyse(s["id"], log)
            except Exception as e:          # un morceau illisible ne doit pas bloquer les autres
                log(f"{s['id']} : {e}")


def add_song(url, forced_bpm=None, log=print):
    """Télécharge, analyse et enregistre un morceau. Renvoie son entrée."""
    vid, title, path = download(url, log)
    song = {"id": vid, "title": title, "file": f"songs/{vid}.mp4", **analyse(path, forced_bpm, log)}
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
    print(f"\n{s['title']}\n  BPM : {s['bpm']}   premier temps : {s['offset']} ms   {len(s['beats'])} temps")
    print("  tempo : " + "  ".join(f"{t // 60}:{t % 60:02d} {b}" for t, b in s["tempos"]))
    print("\nAjouté. Recharge la page pour le voir.")


if __name__ == "__main__":
    main()
