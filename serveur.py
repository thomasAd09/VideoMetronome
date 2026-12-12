#!/usr/bin/env python3
"""Serveur local du lecteur vidéo + métronome (application de base + modules).

python3 serveur.py [--port 8765] [--no-browser]
Sert la page (web/), les vidéos (songs/), les modules installés (/m/<id>/…) et une API :
  GET    /api/songs           liste des morceaux
  POST   /api/add             {"url": "...", "bpm": 120?} -> {"job": id}
  GET    /api/job/<id>        état d'une tâche (ajout, séparation, export…)
  PATCH  /api/songs/<id>/key  enregistre la tonalité {"root": 0-11, "mode": "major"|"minor", ...}
  DELETE /api/songs/<id>      retire un morceau
  GET    /api/modules         modules installés (pour construire le menu et les encarts)
  GET    /api/modules/catalog modules disponibles (GitHub ou dossier modules/)
  POST   /api/modules/<id>/install   installe ou met à jour (avec ses dépendances)
  POST   /api/modules/<id>/enable    {"on": true|false}
  DELETE /api/modules/<id>    désinstalle
Les modules actifs ajoutent leurs propres routes (voir modules/<id>/server.py).
"""
import argparse, json, os, re, subprocess
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

import ajouter
import modules
import taches

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HERE, "web")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".mp4": "video/mp4", ".m4a": "audio/mp4", ".webm": "video/webm",
         ".json": "application/json", ".ico": "image/x-icon", ".svg": "image/svg+xml"}
YT = re.compile(r"^https?://([a-z0-9-]+\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/", re.I)


def add_job(jid, url, bpm):
    return {"song": ajouter.add_song(url, bpm, lambda msg: taches.update(jid, message=msg))}


class Handler(BaseHTTPRequestHandler):
    server_version = "VideoMetronome/2.0"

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
            return json.loads(self.rfile.read(min(n, 100000)) or b"{}")
        except ValueError:
            return {}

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

    def static_path(self, urlpath):
        if urlpath == "/":
            urlpath = "/index.html"
        m = re.match(r"^/m/([a-z0-9-]+)/([A-Za-z0-9_.-]+)$", urlpath)
        if m:
            return modules.static_path(m.group(1), m.group(2))
        if urlpath.startswith("/songs/") and urlpath.endswith(".mp4"):
            base, rel = ajouter.SONGS_DIR, urlpath[len("/songs/"):]
        else:
            base, rel = WEB, urlpath.lstrip("/")
        full = os.path.realpath(os.path.join(base, rel))
        if not full.startswith(os.path.realpath(base) + os.sep) or not os.path.isfile(full):
            return None
        return full

    # --- routes ---------------------------------------------------------
    def route(self, method):
        p = self.path.split("?", 1)[0]
        try:
            if self.core(method, p) or modules.handle(self, method, p):
                return
        except modules.ModuleError as e:
            return self.send_json({"error": str(e)}, 400)
        if method in ("GET", "HEAD"):
            full = self.static_path(p)
            if full:
                return self.send_file(full)
        self.send_json({"error": "introuvable"}, 404)

    def do_GET(self):
        self.route("GET")

    def do_HEAD(self):
        self.route("HEAD")

    def do_POST(self):
        self.route("POST")

    def do_PATCH(self):
        self.route("PATCH")

    def do_DELETE(self):
        self.route("DELETE")

    def core(self, method, p):
        """Routes de l'application de base ; renvoie True si la requête est traitée."""
        if method == "GET":
            if p == "/api/songs":
                self.send_json(ajouter.load_songs()); return True
            if p == "/api/ping":
                self.send_json({"ok": True}); return True
            m = re.match(r"^/api/job/([a-f0-9]+)$", p)
            if m:
                job = taches.get(m.group(1))
                self.send_json(job or {"state": "error", "message": "Tâche inconnue"}, 200 if job else 404)
                return True
            if p == "/api/modules":
                self.send_json([{k: v for k, v in m.items() if k != "files"} for m in modules.installed()])
                return True
            if p == "/api/modules/catalog":
                self.send_json(modules.catalog()); return True
        elif method == "POST":
            if p == "/api/add":
                self.add_song(); return True
            m = re.match(r"^/api/modules/([a-z0-9-]+)/install$", p)
            if m:
                self.send_json({"installed": modules.install(m.group(1))}); return True
            m = re.match(r"^/api/modules/([a-z0-9-]+)/enable$", p)
            if m:
                modules.set_enabled(m.group(1), bool(self.read_json().get("on")))
                self.send_json({"ok": True}); return True
        elif method == "PATCH":
            m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)/key$", p)
            if m:
                try:
                    song = ajouter.set_song_key(m.group(1), self.read_json())
                except (KeyError, TypeError, ValueError):
                    self.send_json({"error": "Tonalité invalide"}, 400); return True
                self.send_json(song or {"error": "Morceau inconnu"}, 200 if song else 404); return True
        elif method == "DELETE":
            m = re.match(r"^/api/modules/([a-z0-9-]+)$", p)
            if m:
                modules.uninstall(m.group(1))
                self.send_json({"ok": True}); return True
            m = re.match(r"^/api/songs/([A-Za-z0-9_-]+)$", p)
            if m:
                ok = ajouter.remove_song(m.group(1))
                if ok:
                    modules.hook("on_song_removed", m.group(1))
                self.send_json({"ok": ok}, 200 if ok else 404); return True
        return False

    def add_song(self):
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
        jid = taches.run(add_job, url, bpm, done="Ajouté !", errors=(ajouter.AddError,))
        self.send_json({"job": jid})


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
    modules.load_all()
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
