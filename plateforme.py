"""Tout ce qui dépend du système : dossiers, outils externes, navigateur, explorateur de fichiers.

L'application tourne de trois façons :
  - depuis le dépôt ou le zip de base (python3 serveur.py) : les données restent à côté du code ;
  - en application autonome (PyInstaller, .exe Windows ou .app Mac) : les données vont dans le dossier
    de l'utilisateur (%LOCALAPPDATA%\\VideoMetronome, ~/Library/Application Support/VideoMetronome) ;
  - VM_DATA=<dossier> force l'emplacement des données.

Outils : ffmpeg, yt-dlp et deno (moteur JavaScript dont yt-dlp a besoin pour YouTube). On prend ceux
téléchargés par l'application (dossier outils/ des données), sinon ceux du système. S'il en manque,
install_tools() les télécharge (Windows, Mac, Linux).
"""
import gzip, io, json, os, platform, shutil, stat, subprocess, sys, tarfile, threading, time, urllib.request, zipfile

FROZEN = getattr(sys, "frozen", False)
APP_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))   # code et page web
WIN = os.name == "nt"
MAC = sys.platform == "darwin"
WSL = sys.platform.startswith("linux") and "microsoft" in platform.release().lower()
EXE = ".exe" if WIN else ""
UA = {"User-Agent": "VideoMetronome"}


def _data_dir():
    if os.environ.get("VM_DATA"):
        return os.path.abspath(os.environ["VM_DATA"])
    if not FROZEN:
        return APP_DIR
    if WIN:
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "VideoMetronome")
    if MAC:
        return os.path.expanduser("~/Library/Application Support/VideoMetronome")
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "VideoMetronome")


DATA = _data_dir()
TOOLS = os.path.join(DATA, "outils")
os.makedirs(DATA, exist_ok=True)

# Application Windows sans console : aucune fenêtre noire ne doit s'ouvrir à chaque appel de ffmpeg.
if WIN and FROZEN:
    _popen_init = subprocess.Popen.__init__

    def _no_window(self, *a, **k):
        k.setdefault("creationflags", 0x08000000)  # CREATE_NO_WINDOW
        _popen_init(self, *a, **k)
    subprocess.Popen.__init__ = _no_window


# --- dossiers de l'utilisateur ----------------------------------------------------------
def _wsl_windows_home():
    """Sous WSL, le dossier Windows de l'utilisateur (/mnt/c/Users/<nom>), si on le trouve."""
    for p in (DATA, os.getcwd()):
        parts = os.path.abspath(p).split("/")
        if len(parts) > 4 and parts[1] == "mnt" and len(parts[2]) == 1 and parts[3] == "Users":
            return "/".join(parts[:5])
    try:
        out = subprocess.run(["cmd.exe", "/c", "echo %USERPROFILE%"], capture_output=True, text=True,
                             cwd="/mnt/c", timeout=5).stdout.strip()
        if len(out) > 2 and out[1] == ":":
            return "/mnt/" + out[0].lower() + out[2:].replace("\\", "/")
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def videos_dir():
    """Le dossier Vidéos de l'utilisateur (Films sur Mac)."""
    if WSL:
        home = _wsl_windows_home()
        if home and os.path.isdir(os.path.join(home, "Videos")):
            return os.path.join(home, "Videos")
    if WIN:
        try:  # le vrai dossier Vidéos, même déplacé par l'utilisateur
            import ctypes
            from ctypes import wintypes
            # FOLDERID_Videos = {18989B1D-99B5-455B-841C-AB7C74E4DDFC}
            class GUID(ctypes.Structure):
                _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]
            g = GUID(0x18989B1D, 0x99B5, 0x455B, (ctypes.c_ubyte * 8)(0x84, 0x1C, 0xAB, 0x7C, 0x74, 0xE4, 0xDD, 0xFC))
            p = ctypes.c_wchar_p()
            if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(p)) == 0:
                path = p.value
                ctypes.windll.ole32.CoTaskMemFree(p)
                if path and os.path.isdir(path):
                    return path
        except Exception:
            pass
    home = os.path.expanduser("~")
    for name in (("Movies", "Videos") if MAC else ("Videos", "Vidéos")):
        if os.path.isdir(os.path.join(home, name)):
            return os.path.join(home, name)
    return os.path.join(home, "Movies" if MAC else "Videos")


def display_path(p):
    """Chemin tel que l'utilisateur le voit (sous WSL : C:\\Users\\…)."""
    if WSL and p.startswith("/mnt/") and len(p) > 6 and p[6] in "/":
        return p[5].upper() + ":" + p[6:].replace("/", "\\")
    return p


def open_url(url):
    if WSL:
        for cmd in (["cmd.exe", "/c", "start", "", url], ["wslview", url]):
            try:
                subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd="/mnt/c")
                return
            except OSError:
                continue
    import webbrowser
    webbrowser.open(url)


def open_folder(path):
    os.makedirs(path, exist_ok=True)
    if WIN:
        os.startfile(path)
        return
    cmds = [["explorer.exe", display_path(path)]] if WSL else []
    cmds += [["open", path]] if MAC else [["xdg-open", path]]
    for cmd in cmds:
        try:
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             cwd="/mnt/c" if WSL else None)
            return
        except OSError:
            continue


# --- outils externes --------------------------------------------------------------------
def _arch():
    return "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "x64"


def _os():
    return "win" if WIN else "mac" if MAC else "linux"


FFS = "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/"
YTD = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/"
DENO = "https://github.com/denoland/deno/releases/latest/download/"
UV = "https://github.com/astral-sh/uv/releases/latest/download/"
# (système, processeur) -> (forme de l'archive, adresse)
SOURCES = {
    "ffmpeg": {("win", "x64"): ("gz", FFS + "ffmpeg-win32-x64.gz"),
               ("mac", "arm64"): ("gz", FFS + "ffmpeg-darwin-arm64.gz"),
               ("mac", "x64"): ("gz", FFS + "ffmpeg-darwin-x64.gz"),
               ("linux", "x64"): ("gz", FFS + "ffmpeg-linux-x64.gz"),
               ("linux", "arm64"): ("gz", FFS + "ffmpeg-linux-arm64.gz")},
    "yt-dlp": {("win", "x64"): ("raw", YTD + "yt-dlp.exe"),
               ("win", "arm64"): ("raw", YTD + "yt-dlp.exe"),
               ("mac", "arm64"): ("raw", YTD + "yt-dlp_macos"),
               ("mac", "x64"): ("raw", YTD + "yt-dlp_macos"),
               ("linux", "x64"): ("raw", YTD + "yt-dlp_linux"),
               ("linux", "arm64"): ("raw", YTD + "yt-dlp_linux_aarch64")},
    "deno": {("win", "x64"): ("zip", DENO + "deno-x86_64-pc-windows-msvc.zip"),
             ("mac", "arm64"): ("zip", DENO + "deno-aarch64-apple-darwin.zip"),
             ("mac", "x64"): ("zip", DENO + "deno-x86_64-apple-darwin.zip"),
             ("linux", "x64"): ("zip", DENO + "deno-x86_64-unknown-linux-gnu.zip"),
             ("linux", "arm64"): ("zip", DENO + "deno-aarch64-unknown-linux-gnu.zip")},
    "uv": {("win", "x64"): ("zip", UV + "uv-x86_64-pc-windows-msvc.zip"),
           ("win", "arm64"): ("zip", UV + "uv-aarch64-pc-windows-msvc.zip"),
           ("mac", "arm64"): ("tgz", UV + "uv-aarch64-apple-darwin.tar.gz"),
           ("mac", "x64"): ("tgz", UV + "uv-x86_64-apple-darwin.tar.gz"),
           ("linux", "x64"): ("tgz", UV + "uv-x86_64-unknown-linux-gnu.tar.gz"),
           ("linux", "arm64"): ("tgz", UV + "uv-aarch64-unknown-linux-gnu.tar.gz")},
}
NEEDED = ("ffmpeg", "yt-dlp", "deno")   # pour l'application de base (uv : seulement pour l'IA)
_lock = threading.Lock()


def tool(name):
    """Chemin d'un outil : celui téléchargé par l'application, sinon celui du système, sinon None."""
    p = os.path.join(TOOLS, name + EXE)
    return p if os.path.isfile(p) else shutil.which(name)


def cmd(name):
    """Pour subprocess : le chemin de l'outil s'il est connu, sinon son nom (message d'erreur clair)."""
    return tool(name) or name


def ytdlp_args():
    """Options à donner à yt-dlp pour qu'il trouve ffmpeg et deno."""
    args = ["--encoding", "utf-8"]
    if tool("ffmpeg"):
        args += ["--ffmpeg-location", tool("ffmpeg")]
    if tool("deno"):
        args += ["--js-runtimes", "deno:" + tool("deno")]
    return args


def missing(names=NEEDED):
    return [n for n in names if not tool(n)]


def downloadable(name):
    return (_os(), _arch()) in SOURCES.get(name, {})


def status():
    miss = missing()
    return {"ready": not [n for n in miss if n != "deno"],     # sans deno, yt-dlp marche encore (moins bien)
            "missing": miss, "can_install": all(downloadable(n) for n in miss),
            "tools": {n: tool(n) for n in NEEDED}, "dir": TOOLS}


def _fetch(url, log, label):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        total = int(r.headers.get("Content-Length") or 0)
        buf, done, last = io.BytesIO(), 0, 0
        while True:
            chunk = r.read(1 << 16)
            if not chunk:
                break
            buf.write(chunk)
            done += len(chunk)
            if time.time() - last > 0.3:
                last = time.time()
                log(f"Téléchargement de {label}… " + (f"{done * 100 // total} %" if total else f"{done >> 20} Mo"),
                    done / total if total else None)
    return buf.getvalue()


def install_tool(name, log=lambda msg, frac=None: None):
    kind, url = SOURCES[name][(_os(), _arch())]
    data = _fetch(url, log, name)
    log(f"Installation de {name}…", 1)
    os.makedirs(TOOLS, exist_ok=True)
    target = os.path.join(TOOLS, name + EXE)
    if kind == "gz":
        data = gzip.decompress(data)
    elif kind == "zip":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            member = next(m for m in z.namelist() if os.path.basename(m) == name + EXE)
            data = z.read(member)
    elif kind == "tgz":
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as t:
            member = next(m for m in t.getmembers() if os.path.basename(m.name) == name + EXE)
            data = t.extractfile(member).read()
    tmp = target + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.chmod(tmp, os.stat(tmp).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    os.replace(tmp, target)
    return target


def install_tools(names=None, log=lambda msg, frac=None: None):
    """Télécharge les outils qui manquent. log(message, fraction 0..1 ou None)."""
    with _lock:
        todo = [n for n in (names or NEEDED) if not tool(n)]
        for i, n in enumerate(todo):
            if not downloadable(n):
                raise RuntimeError(f"Je ne sais pas télécharger {n} pour ce système : installe-le toi-même.")
            install_tool(n, lambda m, f=None, i=i: log(m, None if f is None else (i + f) / len(todo)))
        return todo


def update_ytdlp():
    """yt-dlp doit rester à jour (YouTube change souvent) : au plus une fois par jour, en arrière-plan."""
    p = os.path.join(TOOLS, "yt-dlp" + EXE)
    if not os.path.isfile(p):
        return
    stamp = os.path.join(TOOLS, "yt-dlp.maj")
    try:
        if time.time() - os.path.getmtime(stamp) < 86400:
            return
    except OSError:
        pass
    def run():
        try:
            subprocess.run([p, "-U"], capture_output=True, timeout=300)
            with open(stamp, "w") as f:
                f.write(time.strftime("%Y-%m-%d %H:%M"))
        except (OSError, subprocess.SubprocessError):
            pass
    threading.Thread(target=run, daemon=True).start()
