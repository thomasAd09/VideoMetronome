#!/usr/bin/env python3
"""Serveur local du lecteur vidéo + métronome.

python3 serveur.py [--port 8765] [--no-browser]
Sert la page (web/), les vidéos (songs/) et une petite API :
  GET    /api/songs           liste des morceaux
  POST   /api/add             {"url": "...", "bpm": 120?} -> {"job": id}
  GET    /api/job/<id>        état d'un ajout en cours
  PATCH  /api/songs/<id>/key  enregistre la tonalité {"root": 0-11, "mode": "major"|"minor", ...}
  DELETE /api/songs/<id>      retire un morceau
  GET    /api/separation      l'IA de séparation des pistes est-elle installée ?
  POST   /api/songs/<id>/separate  sépare les pistes (job, comme /api/add)
  DELETE /api/songs/<id>/stems     efface les pistes séparées
  GET    /api/takes           prises filmées en attente de montage
  POST   /api/takes           envoi d'une prise (corps = la vidéo, en-tête X-Take-Meta)
  GET    /api/takes/<id>      une prise (durée, niveau sonore)
  POST   /api/takes/<id>/export   {segments: [[a, b]…], mode: "separate"|"joined", name, delete} -> job
  DELETE /api/takes/<id>      efface une prise brute
  GET    /api/recordings      dossier où vont les vidéos ; POST /api/recordings/open l'ouvre
"""
import argparse, glob, json, os, re, subprocess, threading, uuid
from urllib.parse import unquote
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import ajouter
import prises

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".mp4": "video/mp4", ".m4a": "audio/mp4", ".webm": "video/webm", ".json": "application/json",
         ".ico": "image/x-icon", ".svg": "image/svg+xml"}
YT = re.compile(r"^https?://([a-z0-9-]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/", re.I)

jobs, jobs_lock = {}, threading.Lock()

# --- IA de séparation des pistes (Demucs, installée par installer-ia.sh) ------------
VENV = os.environ.get("VM_VENV", os.path.expanduser("~/.local/share/videometronome-ia/venv"))
VENV_PY = os.path.join(VENV, "bin", "python")
gpu_lock = threading.Lock()       # une séparation à la fois : la carte graphique n'a que 8 Go
separating = {}                   # id du morceau -> id du job en cours


def ia_available():
    return os.path.isfile(VENV_PY) and bool(glob.glob(os.path.join(VENV, "lib", "python3*", "site-packages", "demucs")))


def run_separation(jid, vid, src):
    def set_(**kw):
        with jobs_lock:
            jobs[jid].update(**kw)
    out = os.path.join(ajouter.STEMS_DIR, vid)
    try:
        if not gpu_lock.acquire(blocking=False):
            set_(message="En attente : une autre séparation est en cours…")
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
                    set_(message=step)
                elif kind == "PROGRESS":
                    set_(message=f"{step.rstrip('…')} {text} %", progress=int(text))
                elif kind == "DONE":
                    stems = text.split(",")
            if p.wait() or not stems:
                lines = [l.strip() for l in errs if l.strip() and not l.startswith(("Warning", "  warnings"))]
                msg = lines[-1] if lines else f"code {p.returncode}"
                if "out of memory" in msg.lower():
                    msg = "mémoire de la carte graphique insuffisante (ferme les jeux / autres logiciels et réessaie)"
                raise RuntimeError(msg)
        finally:
            gpu_lock.release()
        song = ajouter.set_song_field(vid, "stems", stems)
        set_(state="done", message="Pistes séparées !", song=song)
    except Exception as e:
        ajouter.remove_stems(vid)
        set_(state="error", message=f"La séparation a échoué : {e}")
    finally:
        with jobs_lock:
            separating.pop(vid, None)


def run_job(jid, url, bpm):
    def log(msg):
        with jobs_lock:
            jobs[jid]["message"] = msg
    try:
        song = ajouter.add_song(url, bpm, log)
        with jobs_lock:
            jobs[jid].update(state="done", message="Ajouté !", song=song)
    except ajouter.AddError as e:
        with jobs_lock:
            jobs[jid].update(state="error", message=str(e))
    except Exception as e:  # erreur inattendue : on la montre plutôt que de bloquer la page
        with jobs_lock:
            jobs[jid].update(state="error", message=f"Erreur inattendue : {e}")


def run_export(jid, tid, data):
    def log(msg, pct):
        with jobs_lock:
            jobs[jid].update(message=f"{msg} {pct} %", progress=pct)
    try:
        res = prises.export(tid, data.get("segments") or [], data.get("mode"), data.get("name"),
                            bool(data.get("delete")), log)
        with jobs_lock:
            jobs[jid].update(state="done", message="Vidéo enregistrée !", progress=100, **res)
    except (prises.TakeError, ValueError, TypeError, IndexError) as e:
        with jobs_lock:
            jobs[jid].update(state="error", message=str(e) or "Montage invalide")
    except Exception as e:
        with jobs_lock:
            jobs[jid].update(state="error", message=f"Erreur inattendue : {e}")


class Handler(BaseHTTPRequestHandler):
    server_version = "VideoMetronome/1.0"

    def log_message(self, fmt, *args):
        pass  # silencieux

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(min(n, 10000)) or b"{}")
        except ValueError:
            return {}

    # --- fichiers -------------------------------------------------------
    def send_file(self, path):
        size = os.path.getsize(path)
        ctype = TYPES.get(os.path.splitext(path)[1].lower(), "application/octet-stream")
        start, end = 0, size - 1
        rng = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        if rng and (rng.group(1) or rng.group(2)):
            if rng.group(1):
                start = int(rng.group(1))
                end = min(int(rng.group(2)), size - 1) if rng.group(2) else size - 1
            else:  # derniers N octets
                start = max(0, size - int(rng.group(2)))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if ctype.startswith("text/"):
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if self.command == "HEAD":
            return
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = f.read(min(256 * 1024, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass  # le navigateur a annulé (saut dans la vidéo)

    def static_path(self, urlpath):
        urlpath = urlpath.split("?", 1)[0]
        if urlpath == "/":
            urlpath = "/index.html"
        if urlpath.startswith("/songs/") and urlpath.endswith(".mp4"):
            base, rel = ajouter.SONGS_DIR, urlpath[len("/songs/"):]
        elif re.match(r"^/prises/[a-f0-9]{12}\.(webm|mp4)$", urlpath):
            base, rel = prises.TAKES_DIR, urlpath[len("/prises/"):]
        elif re.match(r"^/stems/[A-Za-z0-9_-]+/[a-z]+\.m4a$", urlpath):
            base, rel = ajouter.STEMS_DIR, urlpath[len("/stems/"):]
        else:
            base, rel = WEB, urlpath.lstrip("/")
        full = os.path.realpath(os.path.join(base, rel))
        if not full.startswith(os.path.realpath(base) + os.sep) or not os.path.isfile(full):
            return None
        return full

    # --- routes ---------------------------------------------------------
    def do_GET(self):
        p = self.path.split("?", 1)[0]
        if p == "/api/songs":
            return self.send_json(ajouter.load_songs())
        m = re.match(r"^/api/job/([a-f0-9]+)$", p)
        if m:
            with jobs_lock:
                job = jobs.get(m.group(1))
                job = dict(job) if job else None
            return self.send_json(job or {"state": "error", "message": "Tâche inconnue"},
                                  200 if job else 404)
        if p == "/api/ping":
            return self.send_json({"ok": True})
        if p == "/api/takes":
            return self.send_json(prises.list_takes())
        m = re.match(r"^/api/takes/([a-f0-9]{12})$", p)
        if m:
            t = prises.get_take(m.group(1))
            if t:
                t["default_name"] = prises.default_name(t)
            return self.send_json(t or {"error": "Prise introuvable"}, 200 if t else 404)
        if p == "/api/recordings":
            return self.send_json({"folder": prises.windows_path(prises.out_dir())})
        if p == "/api/separation":
            return self.send_json({"available": ia_available()})
        full = self.static_path(p)
        if not full:
            return self.send_json({"error": "introuvable"}, 404)
        self.send_file(full)

    do_HEAD = do_GET

    def do_POST(self):
        if self.path == "/api/takes":
            try:
                meta = json.loads(unquote(self.headers.get("X-Take-Meta") or "{}"))
                n = int(self.headers.get("Content-Length") or 0)
                if not 0 < n <= 8 << 30:
                    raise prises.TakeError("Vidéo vide ou trop grosse")
                t = prises.save_upload(self.rfile, n, self.headers.get("Content-Type"),
                                       meta if isinstance(meta, dict) else {})
            except prises.TakeError as e:
                return self.send_json({"error": str(e)}, 400)
            except ValueError:
                return self.send_json({"error": "Informations de la prise invalides"}, 400)
            t["default_name"] = prises.default_name(t)
            return self.send_json(t)
        m = re.match(r"^/api/takes/([a-f0-9]{12})/export$", self.path)
        if m:
            if not prises.get_take(m.group(1)):
                return self.send_json({"error": "Prise introuvable"}, 404)
            data = self.read_json()
            jid = uuid.uuid4().hex[:12]
            with jobs_lock:
                jobs[jid] = {"state": "running", "message": "Préparation…", "progress": 0}
            threading.Thread(target=run_export, args=(jid, m.group(1), data), daemon=True).start()
            return self.send_json({"job": jid})
        if self.path == "/api/recordings/open":
            return self.send_json({"ok": prises.open_folder()})
        m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/separate$", self.path)
        if m:
            return self.start_separation(m.group(1))
        if self.path != "/api/add":
            return self.send_json({"error": "introuvable"}, 404)
        data = self.read_json()
        url = str(data.get("url", "")).strip()
        if not YT.match(url):
            return self.send_json({"error": "Colle un lien YouTube (youtube.com ou youtu.be)."}, 400)
        bpm = data.get("bpm")
        try:
            bpm = float(bpm) if bpm not in (None, "") else None
            if bpm is not None and not 30 <= bpm <= 300:
                raise ValueError
        except (TypeError, ValueError):
            return self.send_json({"error": "Le BPM doit être un nombre entre 30 et 300."}, 400)
        jid = uuid.uuid4().hex[:12]
        with jobs_lock:
            jobs[jid] = {"state": "running", "message": "Démarrage…"}
        threading.Thread(target=run_job, args=(jid, url, bpm), daemon=True).start()
        self.send_json({"job": jid})

    def start_separation(self, vid):
        if not ia_available():
            return self.send_json({"error": "L'IA n'est pas installée : lance « bash installer-ia.sh » dans le dossier du projet."}, 503)
        song = next((s for s in ajouter.load_songs() if s["id"] == vid), None)
        src = song and os.path.join(ajouter.SONGS_DIR, vid + ".mp4")
        if not song or not os.path.isfile(src):
            return self.send_json({"error": "Morceau ou vidéo introuvable"}, 404)
        with jobs_lock:
            if vid in separating:                       # déjà en cours : on rejoint le même job
                return self.send_json({"job": separating[vid]})
            jid = separating[vid] = uuid.uuid4().hex[:12]
            jobs[jid] = {"state": "running", "message": "Démarrage…", "progress": 0}
        threading.Thread(target=run_separation, args=(jid, vid, src), daemon=True).start()
        self.send_json({"job": jid})

    def do_PATCH(self):
        m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/key$", self.path)
        if not m:
            return self.send_json({"error": "introuvable"}, 404)
        try:
            song = ajouter.set_song_key(m.group(1), self.read_json())
        except (KeyError, TypeError, ValueError):
            return self.send_json({"error": "Tonalité invalide"}, 400)
        self.send_json(song or {"error": "Morceau inconnu"}, 200 if song else 404)

    def do_DELETE(self):
        m = re.match(r"^/api/takes/([a-f0-9]{12})$", self.path)
        if m:
            ok = prises.delete_take(m.group(1))
            return self.send_json({"ok": ok}, 200 if ok else 404)
        m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/stems$", self.path)
        if m:
            with jobs_lock:
                if m.group(1) in separating:
                    return self.send_json({"error": "Séparation en cours"}, 409)
            ajouter.remove_stems(m.group(1))
            song = ajouter.set_song_field(m.group(1), "stems", None)
            return self.send_json(song or {"error": "Morceau inconnu"}, 200 if song else 404)
        m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)$", self.path)
        if not m:
            return self.send_json({"error": "introuvable"}, 404)
        ok = ajouter.remove_song(m.group(1))
        self.send_json({"ok": ok}, 200 if ok else 404)


def open_browser(url):
    # depuis WSL : on demande à Windows d'ouvrir le navigateur par défaut
    for cmd in (["cmd.exe", "/c", "start", "", url], ["wslview", url], ["xdg-open", url]):
        try:
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             cwd="/mnt/c" if os.path.isdir("/mnt/c") else None)
            return
        except FileNotFoundError:
            continue


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    try:
        prises.cleanup()
    except OSError:
        pass
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    url = f"http://localhost:{a.port}/"
    print(f"Vidéo + métronome : {url}")
    print("Laisse cette fenêtre ouverte (réduite). Ferme-la pour arrêter l'application.")
    if not a.no_browser:
        open_browser(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
