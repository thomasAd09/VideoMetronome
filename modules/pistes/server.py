"""Module « Pistes séparées par IA » : partie serveur.

  GET    /api/separation               l'IA (Demucs) est-elle installée ?
  POST   /api/songs/<id>/separate      sépare les pistes (tâche suivie par /api/job/<id>)
  DELETE /api/songs/<id>/stems         efface les pistes séparées
  GET    /stems/<id>/<piste>.m4a       une piste
L'IA s'installe à part (installer-ia.sh, ~3 Go) ; separer.py tourne avec son Python.
"""
import glob, os, re, shutil, subprocess, threading

import ajouter, taches

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.abspath(ajouter.__file__))
STEMS_DIR = os.path.join(ROOT, "stems")
VENV = os.environ.get("VM_VENV", os.path.expanduser("~/.local/share/videometronome-ia/venv"))
VENV_PY = os.path.join(VENV, "bin", "python")
gpu_lock = threading.Lock()       # une séparation à la fois (mémoire de la carte graphique)
separating, sep_lock = {}, threading.Lock()   # id du morceau -> id de la tâche


def ia_available():
    return os.path.isfile(VENV_PY) and bool(glob.glob(os.path.join(VENV, "lib", "python3*", "site-packages", "demucs")))


def remove_stems(vid):
    shutil.rmtree(os.path.join(STEMS_DIR, vid), ignore_errors=True)


def on_song_removed(vid):
    remove_stems(vid)


def separate(jid, vid, src):
    out = os.path.join(STEMS_DIR, vid)
    try:
        if not gpu_lock.acquire(blocking=False):
            taches.update(jid, message="En attente : une autre séparation est en cours…")
            gpu_lock.acquire()
        try:
            p = subprocess.Popen([VENV_PY, os.path.join(HERE, "separer.py"), src, out],
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
            errs = []
            threading.Thread(target=lambda: errs.extend(p.stderr), daemon=True).start()
            step, stems = "Démarrage…", None
            for line in p.stdout:
                kind, _, text = line.strip().partition(" ")
                if kind == "MSG":
                    step = text
                    taches.update(jid, message=step)
                elif kind == "PROGRESS":
                    taches.update(jid, message=f"{step.rstrip('…')} {text} %", progress=int(text))
                elif kind == "DONE":
                    stems = text.split(",")
            if p.wait() or not stems:
                lines = [l.strip() for l in errs if l.strip() and not l.startswith(("Warning", "  warnings"))]
                msg = lines[-1] if lines else f"code {p.returncode}"
                if "out of memory" in msg.lower():
                    msg = "mémoire de la carte graphique insuffisante (ferme les jeux / autres logiciels et réessaie)"
                raise RuntimeError(f"La séparation a échoué : {msg}")
        finally:
            gpu_lock.release()
        return {"song": ajouter.set_song_field(vid, "stems", stems)}
    except Exception:
        remove_stems(vid)
        raise
    finally:
        with sep_lock:
            separating.pop(vid, None)


def handle(h, method, path):
    if method == "GET" and path == "/api/separation":
        h.send_json({"available": ia_available(), "installer": os.path.join(HERE, "installer-ia.sh")})
        return True
    if method == "GET":
        m = re.match(r"^/stems/([A-Za-z0-9_-]+)/([a-z]+)\.m4a$", path)
        if m:
            f = os.path.join(STEMS_DIR, m.group(1), m.group(2) + ".m4a")
            h.send_file(f) if os.path.isfile(f) else h.send_json({"error": "introuvable"}, 404)
            return True
    m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/separate$", path)
    if m and method == "POST":
        vid = m.group(1)
        if not ia_available():
            h.send_json({"error": "L'IA n'est pas installée (voir les instructions dans l'encart Pistes)."}, 503)
            return True
        song = next((s for s in ajouter.load_songs() if s["id"] == vid), None)
        src = song and os.path.join(ajouter.SONGS_DIR, vid + ".mp4")
        if not song or not os.path.isfile(src):
            h.send_json({"error": "Morceau ou vidéo introuvable"}, 404)
            return True
        with sep_lock:
            if vid not in separating:     # déjà en cours : on rejoint la même tâche
                separating[vid] = taches.run(separate, vid, src, done="Pistes séparées !", progress=0)
            jid = separating[vid]
        h.send_json({"job": jid})
        return True
    m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/stems$", path)
    if m and method == "DELETE":
        with sep_lock:
            busy = m.group(1) in separating
        if busy:
            h.send_json({"error": "Séparation en cours"}, 409)
            return True
        remove_stems(m.group(1))
        song = ajouter.set_song_field(m.group(1), "stems", None)
        h.send_json(song or {"error": "Morceau inconnu"}, 200 if song else 404)
        return True
    return False
