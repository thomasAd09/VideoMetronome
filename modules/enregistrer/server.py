"""Module « Me filmer » : partie serveur. Prises filmées à la webcam : réception, aperçu,
montage (coupes) et export en MP4.

  GET    /api/takes           prises en attente de montage
  POST   /api/takes           envoi d'une prise (corps = la vidéo, en-tête X-Take-Meta)
  GET    /api/takes/<id>      une prise (durée, niveau sonore)
  POST   /api/takes/<id>/export   {segments: [[a, b]…], mode: "separate"|"joined", name, delete} -> tâche
  DELETE /api/takes/<id>      efface une prise brute
  GET    /api/recordings      dossier des vidéos ; POST /api/recordings/open l'ouvre
  GET    /prises/<id>.webm    une prise brute

Les prises brutes arrivent de la page enregistrer.html et attendent dans prises/
(<id>.webm + <id>.json) jusqu'à ce qu'on les monte et les enregistre ; les vidéos finales
vont dans le dossier Vidéos de l'utilisateur (Vidéos\\Guitare ; Films/Guitare sur Mac).
"""
import array, datetime, glob, json, math, os, re, subprocess, threading, time, uuid
from urllib.parse import unquote

import ajouter, taches
try:
    import plateforme           # application de base 2.1 et plus (Windows, Mac, Linux)
except ImportError:
    plateforme = None

# les données restent hors du module : le mettre à jour ou le retirer ne les efface pas
ROOT = plateforme.DATA if plateforme else os.path.dirname(os.path.abspath(ajouter.__file__))
TAKES_DIR = os.path.join(ROOT, "prises")
def ffmpeg_bin():          # cherché à chaque fois : au 1er lancement, il est téléchargé après le démarrage
    return plateforme.cmd("ffmpeg") if plateforme else "ffmpeg"
PEAKS_PER_S = 20
_lock = threading.Lock()


class TakeError(Exception):
    pass


# --- dossier de sortie ----------------------------------------------------------
def out_dir():
    env = os.environ.get("VM_RECORDINGS")
    if env:
        return env
    if plateforme:
        return os.path.join(plateforme.videos_dir(), "Guitare")
    m = re.match(r"^(/mnt/[a-z]/Users/[^/]+)/", ROOT + "/")
    if m and os.path.isdir(os.path.join(m.group(1), "Videos")):
        return os.path.join(m.group(1), "Videos", "Guitare")
    return os.path.join(ROOT, "enregistrements")


def windows_path(p):
    if plateforme:
        return plateforme.display_path(p)
    m = re.match(r"^/mnt/([a-z])(/.*)?$", p)
    return (m.group(1).upper() + ":" + (m.group(2) or "\\").replace("/", "\\")) if m else p


def open_folder():
    d = out_dir()
    os.makedirs(d, exist_ok=True)
    if plateforme:
        plateforme.open_folder(d)
        return True
    for cmd in (["explorer.exe", windows_path(d)], ["xdg-open", d]):
        try:
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             cwd="/mnt/c" if os.path.isdir("/mnt/c") else None)
            return True
        except FileNotFoundError:
            continue
    return False


# --- prises brutes --------------------------------------------------------------
def _meta_path(tid):
    return os.path.join(TAKES_DIR, tid + ".json")


def get_take(tid):
    if not re.fullmatch(r"[a-f0-9]{12}", tid or ""):
        return None
    try:
        with open(_meta_path(tid), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return None


def _save_meta(t):
    tmp = _meta_path(t["id"]) + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(t, f, ensure_ascii=False)
    os.replace(tmp, _meta_path(t["id"]))


def list_takes():
    out = []
    for p in glob.glob(os.path.join(TAKES_DIR, "*.json")):
        t = get_take(os.path.basename(p)[:-5])
        if t:
            out.append({k: v for k, v in t.items() if k != "peaks"})
    return sorted(out, key=lambda t: t["created"], reverse=True)


def delete_take(tid):
    t = get_take(tid)
    if not t:
        return False
    for p in glob.glob(os.path.join(TAKES_DIR, tid + ".*")):
        os.remove(p)
    return True


def probe_duration(path):
    """Durée de la vidéo, lue par ffmpeg (pas besoin de ffprobe)."""
    r = _ffmpeg(["-v", "info", "-i", path, "-map", "0", "-c", "copy", "-f", "null", "-"], text=True, errors="replace")
    t = re.findall(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)           # durée réellement lue
    if not t:
        t = re.findall(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    if not t:
        raise TakeError("Vidéo illisible (enregistrement vide ou interrompu ?)")
    h, m, sec = t[-1]
    return int(h) * 3600 + int(m) * 60 + float(sec)


def _ffmpeg(args, **kw):
    try:
        return subprocess.run([ffmpeg_bin(), *args], capture_output=True, **kw)
    except OSError:
        raise TakeError("ffmpeg est introuvable : relance l'application pour qu'elle le télécharge.")


def peaks(path):
    """Niveau sonore, 20 valeurs par seconde, de 0 (silence, ≤ -60 dB) à 100 (0 dB)."""
    sr = 4000
    raw = _ffmpeg(["-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"]).stdout
    s = array.array("h"); s.frombytes(raw[: len(raw) // 2 * 2])
    hop, out = sr // PEAKS_PER_S, []
    for i in range(0, len(s), hop):
        blk = s[i:i + hop]
        rms = math.sqrt(sum(x * x for x in blk) / max(1, len(blk))) / 32768
        db = 20 * math.log10(rms + 1e-9)
        out.append(max(0, min(100, round((db + 60) * 100 / 60))))
    return out


def save_upload(rfile, length, ctype, meta):
    """Écrit la vidéo envoyée par la page, la remet en forme (durée, index pour pouvoir
    se déplacer dedans) et calcule son niveau sonore."""
    ext = "mp4" if "mp4" in (ctype or "") else "webm"
    os.makedirs(TAKES_DIR, exist_ok=True)
    tid = uuid.uuid4().hex[:12]
    raw = os.path.join(TAKES_DIR, f"{tid}.upload.{ext}")
    left = length
    with open(raw, "wb") as f:
        while left > 0:
            chunk = rfile.read(min(1 << 20, left))
            if not chunk:
                break
            f.write(chunk)
            left -= len(chunk)
    if left:
        os.remove(raw)
        raise TakeError("Envoi interrompu")
    final = os.path.join(TAKES_DIR, f"{tid}.{ext}")
    r = _ffmpeg(["-v", "error", "-y", "-fflags", "+genpts", "-i", raw, "-c", "copy"]
                + (["-movflags", "+faststart"] if ext == "mp4" else []) + [final])
    if r.returncode:            # on garde l'original tel quel plutôt que de perdre la prise
        os.replace(raw, final)
    else:
        os.remove(raw)
    try:
        dur = probe_duration(final)
    except TakeError:
        os.remove(final)
        raise
    song = meta.get("song") if isinstance(meta.get("song"), dict) else None
    t = {"id": tid, "ext": ext, "file": f"prises/{tid}.{ext}", "created": time.time(),
         "duration": round(dur, 3), "peaks": peaks(final),
         "song": {"id": str(song.get("id", ""))[:40], "title": str(song.get("title", ""))[:200],
                  "start": float(song.get("start") or 0)} if song else None,
         "exported": []}
    _save_meta(t)
    return t


# --- export ---------------------------------------------------------------------
def _clean_name(name):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(name)).strip(" .")
    return name[:120] or "Prise"


def default_name(t):
    d = datetime.datetime.fromtimestamp(t["created"]).strftime("%Y-%m-%d %Hh%M")
    return d + (" - " + t["song"]["title"] if t.get("song") and t["song"].get("title") else "")


def _unique(path):
    base, ext = os.path.splitext(path)
    k = 2
    while os.path.exists(path):
        path = f"{base} ({k}){ext}"; k += 1
    return path


def _clean_segments(segs, dur):
    out = []
    for s in segs:
        a, b = max(0.0, float(s[0])), min(dur, float(s[1]))
        if b - a >= 0.2:
            out.append((round(a, 3), round(b, 3)))
    out.sort()
    if not out:
        raise TakeError("Aucune partie à garder (chaque partie doit durer au moins 0,2 s).")
    return out


def _filter(segs):
    """Découpe précise + petits fondus de son (évite les « clics ») + mise bout à bout."""
    parts, labels = [], []
    for i, (a, b) in enumerate(segs):
        d = b - a
        fade = min(0.02, d / 4)
        parts.append(f"[0:v]trim=start={a}:end={b},setpts=PTS-STARTPTS[v{i}]")
        parts.append(f"[0:a]atrim=start={a}:end={b},asetpts=PTS-STARTPTS,"
                     f"afade=t=in:d={fade},afade=t=out:st={d - fade:.3f}:d={fade}[a{i}]")
        labels.append(f"[v{i}][a{i}]")
    parts.append("".join(labels) + f"concat=n={len(segs)}:v=1:a=1[v][a]")
    return ";".join(parts)


def _encode(src, segs, dst, on_time):
    cmd = [ffmpeg_bin(), "-v", "error", "-y", "-i", src, "-filter_complex", _filter(segs),
           "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
           "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "192k",
           "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", dst + ".part.mp4"]
    try:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    except OSError:
        raise TakeError("ffmpeg est introuvable : relance l'application pour qu'elle le télécharge.")
    for line in p.stdout:
        m = re.match(r"out_time_us=(\d+)", line)
        if m:
            on_time(int(m.group(1)) / 1e6)
    err = p.stderr.read()
    if p.wait():
        try:
            os.remove(dst + ".part.mp4")
        except FileNotFoundError:
            pass
        raise TakeError("L'encodage a échoué : " + (err.strip().splitlines() or ["?"])[-1])
    os.replace(dst + ".part.mp4", dst)


def export(tid, segments, mode, name, delete_after, log):
    t = get_take(tid)
    if not t:
        raise TakeError("Prise introuvable")
    src = os.path.join(TAKES_DIR, f"{tid}.{t['ext']}")
    segs = _clean_segments(segments, t["duration"])
    name = _clean_name(name or default_name(t))
    d = out_dir()
    os.makedirs(d, exist_ok=True)
    groups = [segs] if mode == "joined" or len(segs) == 1 else [[s] for s in segs]
    total = sum(b - a for a, b in segs)
    done, files = 0.0, []
    for k, g in enumerate(groups):
        suffix = f" - partie {k + 1}" if len(groups) > 1 else ""
        dst = _unique(os.path.join(d, name + suffix + ".mp4"))
        label = f"Enregistrement {k + 1}/{len(groups)}" if len(groups) > 1 else "Enregistrement"
        _encode(src, g, dst, lambda s: log(f"{label}…", min(99, round(100 * (done + s) / total))))
        done += sum(b - a for a, b in g)
        files.append(windows_path(dst))
    with _lock:
        if delete_after:
            delete_take(tid)
        else:
            t = get_take(tid) or t
            t["exported"] = t.get("exported", []) + files
            _save_meta(t)
    return {"files": files, "folder": windows_path(d)}


def on_start():
    try:
        cleanup()
    except OSError:
        pass


def cleanup(max_age_days=14):
    """Au démarrage : efface les prises déjà enregistrées depuis plus de 14 jours
    et les envois interrompus."""
    for p in glob.glob(os.path.join(TAKES_DIR, "*.upload.*")):
        os.remove(p)
    for t in list_takes():
        if t.get("exported") and time.time() - t["created"] > max_age_days * 86400:
            delete_take(t["id"])


# --- routes -------------------------------------------------------------------------
def _export(jid, tid, data):
    def log(msg, pct):
        taches.update(jid, message=f"{msg} {pct} %", progress=pct)
    try:
        return dict(export(tid, data.get("segments") or [], data.get("mode"), data.get("name"),
                           bool(data.get("delete")), log), progress=100)
    except (ValueError, TypeError, IndexError):
        raise TakeError("Montage invalide")


def handle(h, method, path):
    if method == "GET":
        if path == "/api/takes":
            h.send_json(list_takes()); return True
        if path == "/api/recordings":
            h.send_json({"folder": windows_path(out_dir())}); return True
        m = re.match(r"^/api/takes/([a-f0-9]{12})$", path)
        if m:
            t = get_take(m.group(1))
            if t:
                t["default_name"] = default_name(t)
            h.send_json(t or {"error": "Prise introuvable"}, 200 if t else 404); return True
        m = re.match(r"^/prises/([a-f0-9]{12})\.(webm|mp4)$", path)
        if m:
            f = os.path.join(TAKES_DIR, f"{m.group(1)}.{m.group(2)}")
            h.send_file(f) if os.path.isfile(f) else h.send_json({"error": "introuvable"}, 404)
            return True
    elif method == "POST":
        if path == "/api/takes":
            try:
                meta = json.loads(unquote(h.headers.get("X-Take-Meta") or "{}"))
                n = int(h.headers.get("Content-Length") or 0)
                if not 0 < n <= 8 << 30:
                    raise TakeError("Vidéo vide ou trop grosse")
                t = save_upload(h.rfile, n, h.headers.get("Content-Type"), meta if isinstance(meta, dict) else {})
            except TakeError as e:
                h.send_json({"error": str(e)}, 400); return True
            except ValueError:
                h.send_json({"error": "Informations de la prise invalides"}, 400); return True
            t["default_name"] = default_name(t)
            h.send_json(t); return True
        m = re.match(r"^/api/takes/([a-f0-9]{12})/export$", path)
        if m:
            if not get_take(m.group(1)):
                h.send_json({"error": "Prise introuvable"}, 404); return True
            jid = taches.run(_export, m.group(1), h.read_json(), done="Vidéo enregistrée !",
                             errors=(TakeError,), message="Préparation…", progress=0)
            h.send_json({"job": jid}); return True
        if path == "/api/recordings/open":
            h.send_json({"ok": open_folder()}); return True
    elif method == "DELETE":
        m = re.match(r"^/api/takes/([a-f0-9]{12})$", path)
        if m:
            ok = delete_take(m.group(1))
            h.send_json({"ok": ok}, 200 if ok else 404); return True
    return False
