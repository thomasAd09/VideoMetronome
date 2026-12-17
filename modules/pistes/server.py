"""Module « Pistes séparées par IA » : partie serveur.

  GET    /api/separation               l'IA (Demucs) est-elle installée ? (et son installation en cours)
  POST   /api/separation/install       installe l'IA (~3 Go, une seule fois) : tâche suivie par /api/job/<id>
  POST   /api/songs/<id>/separate      sépare les pistes (tâche suivie par /api/job/<id>)
  DELETE /api/songs/<id>/stems         efface les pistes séparées
  GET    /stems/<id>/<piste>.m4a       une piste
L'IA tourne dans son propre Python (créé par uv, téléchargé au besoin) ; separer.py y est exécuté.
"""
import glob, os, re, shutil, subprocess, sys, threading

import ajouter, taches
try:
    import plateforme           # application de base 2.1 et plus (Windows, Mac, Linux)
except ImportError:
    plateforme = None

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = plateforme.DATA if plateforme else os.path.dirname(os.path.abspath(ajouter.__file__))
STEMS_DIR = os.path.join(ROOT, "stems")
WIN, MAC = os.name == "nt", sys.platform == "darwin"
LEGACY = os.path.expanduser("~/.local/share/videometronome-ia/venv")   # Linux / WSL : disque rapide
IA_DIR = os.path.join(ROOT, "ia")
if os.environ.get("VM_VENV"):
    VENV = os.environ["VM_VENV"]
elif not WIN and not MAC:
    VENV = LEGACY
else:
    VENV = os.path.join(IA_DIR, "venv")
VENV_PY = os.path.join(VENV, "Scripts", "python.exe") if WIN else os.path.join(VENV, "bin", "python")
gpu_lock = threading.Lock()       # une séparation à la fois (mémoire de la carte graphique)
separating, sep_lock = {}, threading.Lock()   # id du morceau -> id de la tâche
install_job = None


def ia_env():
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTORCH_ENABLE_MPS_FALLBACK="1")
    if VENV != LEGACY:                       # le modèle (~80 Mo) reste avec l'IA
        env["TORCH_HOME"] = os.path.join(IA_DIR, "torch")
    if plateforme and plateforme.tool("ffmpeg"):
        env["VM_FFMPEG"] = plateforme.tool("ffmpeg")
    return env


def ia_available():
    return os.path.isfile(VENV_PY) and bool(
        glob.glob(os.path.join(VENV, "lib", "python3*", "site-packages", "demucs"))
        or glob.glob(os.path.join(VENV, "Lib", "site-packages", "demucs")))


def _gpu():
    if MAC:
        return "puce Apple" if os.uname().machine == "arm64" else None
    nv = shutil.which("nvidia-smi") or (WIN and os.path.isfile(r"C:\Windows\System32\nvidia-smi.exe") and "nvidia-smi")
    return "carte NVIDIA" if nv else None


def install_ia(jid):
    """Python + PyTorch + Demucs + modèle, avec uv (téléchargé s'il manque)."""
    def log(msg, pct=None):
        taches.update(jid, message=msg, **({} if pct is None else {"progress": pct}))
    if not plateforme:
        raise RuntimeError("Mets d'abord à jour l'application (version 2.1 ou plus).")
    uv = plateforme.tool("uv")
    if not uv:
        if not plateforme.downloadable("uv"):
            raise RuntimeError("Je ne sais pas installer l'IA sur ce système.")
        try:
            uv = plateforme.install_tool("uv", lambda m, f=None: log(m, 2))
        except OSError as e:
            raise RuntimeError(f"Téléchargement impossible : vérifie la connexion Internet. ({e})")
    env = dict(ia_env(), UV_CACHE_DIR=os.path.join(IA_DIR, "cache"), UV_LINK_MODE="copy",
               UV_PYTHON_INSTALL_DIR=os.path.join(IA_DIR, "python"), UV_PYTHON_PREFERENCE="only-managed")

    def run(args, msg, pct):
        log(msg, pct)
        p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env,
                             text=True, encoding="utf-8", errors="replace")
        last = []
        for line in p.stdout:
            line = line.strip()
            if line:
                last = (last + [line])[-8:]
                if line.startswith(("Downloading", "Downloaded", "Installed", "Prepared", "Resolved")):
                    log(f"{msg} — {line}", pct)
        if p.wait():
            raise RuntimeError(f"{msg.rstrip('…')} : échec ({last[-1] if last else p.returncode})")

    gpu = _gpu()
    if not os.path.isfile(VENV_PY):
        run([uv, "venv", "--python", "3.12", VENV], "Préparation de Python…", 5)
    if MAC:
        torch_idx = []
    elif gpu:
        torch_idx = ["--index-url", "https://download.pytorch.org/whl/cu128"]
    else:
        torch_idx = ["--index-url", "https://download.pytorch.org/whl/cpu"]
    extra = ["numpy<2"] if MAC and not gpu else []           # Mac Intel : dernier PyTorch = 2.2 (numpy 1)
    run([uv, "pip", "install", "--python", VENV_PY, "torch", "torchaudio", *extra, *torch_idx],
        "Téléchargement de PyTorch (" + (f"pour la {gpu}" if gpu else "pour le processeur") + ", jusqu'à 3 Go)…", 15)
    run([uv, "pip", "install", "--python", VENV_PY, "demucs", "numpy" + ("<2" if extra else "")],
        "Installation de Demucs…", 80)
    run([VENV_PY, "-c", "from demucs.pretrained import get_model; get_model('htdemucs_6s'); print('ok')"],
        "Téléchargement du modèle (~80 Mo)…", 90)
    shutil.rmtree(os.path.join(IA_DIR, "cache"), ignore_errors=True)   # ~3 Go de fichiers devenus inutiles
    if not ia_available():
        raise RuntimeError("L'installation semble incomplète : réessaie.")
    return {"progress": 100, "gpu": gpu}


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
            p = subprocess.Popen([VENV_PY, os.path.join(HERE, "separer.py"), src, out], env=ia_env(),
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 text=True, encoding="utf-8", errors="replace")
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
        song = ajouter.set_song_field(vid, "stems", stems)
        if hasattr(ajouter, "reanalyse"):    # base 2.2+ : les temps sont recalés sur la batterie séparée
            taches.update(jid, message="Recalage des temps sur la batterie…")
            try:
                song = ajouter.reanalyse(vid, lambda m: None)
            except Exception:
                pass
        return {"song": song}
    except Exception:
        remove_stems(vid)
        raise
    finally:
        with sep_lock:
            separating.pop(vid, None)


def handle(h, method, path):
    global install_job
    if method == "GET" and path == "/api/separation":
        job = taches.get(install_job) if install_job else None
        h.send_json({"available": ia_available(), "gpu": _gpu(),
                     "can_install": bool(plateforme) and (bool(plateforme.tool("uv")) or plateforme.downloadable("uv")),
                     "job": install_job if job and job["state"] == "running" else None})
        return True
    if method == "POST" and path == "/api/separation/install":
        job = taches.get(install_job) if install_job else None
        if not job or job["state"] != "running":
            install_job = taches.run(install_ia, done="IA installée !", errors=(RuntimeError,), progress=0,
                                     message="Préparation…")
        h.send_json({"job": install_job})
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
            h.send_json({"error": "L'IA n'est pas installée : installe-la depuis l'encart Pistes."}, 503)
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
