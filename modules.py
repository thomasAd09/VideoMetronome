"""Gestionnaire de modules : catalogue, installation (téléchargement), activation, partie serveur.

Un module = un dossier avec un module.json et ses fichiers (tous au même niveau) :
  {"id", "name", "icon", "version", "description", "files": [...], "requires": [...],
   "panel": {"id", "order", "css": [...], "js": [...]},   # encart sous la vidéo (page Morceaux)
   "page": {"file", "label"},                            # page à part, ajoutée au menu
   "server": "server.py"}                                # routes et données côté serveur
Le catalogue des modules disponibles est modules/catalog.json (fabriqué par modules/catalogue.py).

Source des modules : le dossier modules/ s'il est là (copie complète du dépôt), sinon GitHub.
VM_MODULES_SOURCE=github force GitHub ; VM_MODULES_SOURCE=<dossier ou URL> en choisit une autre.
Les modules installés vont dans installed/<id>/ ; installed/state.json retient ceux qui sont actifs.
"""
import importlib.util, json, os, re, shutil, sys, threading, urllib.error, urllib.request

import plateforme

INSTALLED = os.path.join(plateforme.DATA, "installed")
STATE = os.path.join(INSTALLED, "state.json")
LOCAL = os.path.join(plateforme.APP_DIR, "modules")
GITHUB = "https://raw.githubusercontent.com/thomasAd09/VideoMetronome/main/modules"
ID_RE = re.compile(r"^[a-z0-9-]{1,30}$")
FILE_RE = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,80}$")
MAX_FILE = 20 << 20
_lock = threading.RLock()
_loaded = {}          # id -> module Python chargé (partie serveur)


class ModuleError(Exception):
    pass


# --- source (dossier local ou GitHub) ----------------------------------------------
def source():
    s = os.environ.get("VM_MODULES_SOURCE", "")
    if s == "github":
        return GITHUB
    if s:
        return s.rstrip("/")
    return LOCAL if os.path.isfile(os.path.join(LOCAL, "catalog.json")) else GITHUB


def source_label():
    s = source()
    return "GitHub" if s.startswith("http") else "dossier local"


def fetch(rel):
    s = source()
    if not s.startswith("http"):
        path = os.path.join(s, rel)
        if not os.path.isfile(path):
            raise ModuleError(f"Fichier introuvable dans la source locale : {rel}")
        with open(path, "rb") as f:
            return f.read(MAX_FILE + 1)
    req = urllib.request.Request(f"{s}/{rel}", headers={"User-Agent": "VideoMetronome"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = r.read(MAX_FILE + 1)
    except urllib.error.HTTPError as e:
        raise ModuleError(f"Introuvable sur GitHub : {rel}" if e.code == 404 else f"GitHub a répondu {e.code} pour {rel}")
    except OSError as e:
        raise ModuleError(f"Téléchargement impossible ({rel}) : vérifie la connexion Internet. ({e})")
    if len(data) > MAX_FILE:
        raise ModuleError(f"Fichier trop gros : {rel}")
    return data


def _json(data, what):
    try:
        return json.loads(data)
    except ValueError:
        raise ModuleError(f"{what} illisible")


def check_manifest(m, mid=None):
    if not isinstance(m, dict) or not ID_RE.match(str(m.get("id", ""))) or (mid and m["id"] != mid):
        raise ModuleError("Description du module invalide")
    files = m.get("files") or []
    if not files or not all(isinstance(f, str) and FILE_RE.match(f) for f in files) or "module.json" in files:
        raise ModuleError(f"Liste de fichiers invalide pour {m['id']}")
    refs = list((m.get("panel") or {}).get("css", [])) + list((m.get("panel") or {}).get("js", []))
    refs += [p["file"] for p in [m.get("page")] if p] + ([m["server"]] if m.get("server") else [])
    if any(r not in files for r in refs):
        raise ModuleError(f"Le module {m['id']} cite un fichier absent de sa liste")
    if not all(ID_RE.match(r) for r in m.get("requires", [])):
        raise ModuleError("Dépendances invalides")
    return m


# --- état local ----------------------------------------------------------------------
def _state():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return {"enabled": {}}


def _save_state(st):
    os.makedirs(INSTALLED, exist_ok=True)
    tmp = STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, indent=1)
    os.replace(tmp, STATE)


def manifest(mid):
    if not ID_RE.match(mid or ""):
        return None
    try:
        with open(os.path.join(INSTALLED, mid, "module.json"), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return None


def installed():
    """Modules installés, dans l'ordre du catalogue d'origine (champ order), avec enabled."""
    en = _state()["enabled"]
    out = []
    if os.path.isdir(INSTALLED):
        for mid in sorted(os.listdir(INSTALLED)):
            m = manifest(mid)
            if m:
                out.append(dict(m, enabled=en.get(mid, True)))
    return sorted(out, key=lambda m: (m.get("order", 50), m["id"]))


def enabled():
    return [m for m in installed() if m["enabled"]]


def catalog():
    cat = _json(fetch("catalog.json"), "Catalogue des modules")
    have = {m["id"]: m for m in installed()}
    for m in cat:
        mine = have.get(m["id"])
        m["installed"] = mine["version"] if mine else None
        m["enabled"] = bool(mine and mine["enabled"])
        m["update"] = bool(mine and _ver(m["version"]) > _ver(mine["version"]))
    return {"source": source_label(), "modules": cat}


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))[:3])


# --- installation ----------------------------------------------------------------------
def install(mid, _chain=()):
    """Télécharge (ou met à jour) un module et ses dépendances. Renvoie les ids installés."""
    if not ID_RE.match(mid or ""):
        raise ModuleError("Module inconnu")
    if mid in _chain:
        return []
    with _lock:
        try:
            raw = fetch(f"{mid}/module.json")
        except ModuleError as e:
            if "introuvable" in str(e).lower():
                raise ModuleError(f"Module inconnu : {mid}")
            raise
        m = check_manifest(_json(raw, f"Description du module {mid}"), mid)
        done = []
        for req in m.get("requires", []):
            if not manifest(req):
                done += install(req, _chain + (mid,))
            else:
                set_enabled(req, True)
        tmp = os.path.join(INSTALLED, f".{mid}.tmp")
        shutil.rmtree(tmp, ignore_errors=True)
        os.makedirs(tmp)
        try:
            for f in m["files"]:
                data = fetch(f"{mid}/{f}")
                with open(os.path.join(tmp, f), "wb") as out:
                    out.write(data)
                if f.endswith(".sh"):
                    os.chmod(os.path.join(tmp, f), 0o755)
            with open(os.path.join(tmp, "module.json"), "w", encoding="utf-8") as out:
                json.dump(m, out, ensure_ascii=False, indent=1)
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)
            raise
        dest = os.path.join(INSTALLED, mid)
        _unload(mid)
        shutil.rmtree(dest, ignore_errors=True)
        os.replace(tmp, dest)
        st = _state(); st["enabled"][mid] = True; _save_state(st)
        _load(mid)
        return done + [mid]


def dependents(mid):
    return [m for m in installed() if mid in m.get("requires", [])]


def uninstall(mid):
    with _lock:
        if not manifest(mid):
            raise ModuleError("Module non installé")
        users = dependents(mid)
        if users:
            raise ModuleError(f"Impossible : {', '.join(u['name'] for u in users)} en a besoin. Désinstalle-le d'abord.")
        _unload(mid)
        shutil.rmtree(os.path.join(INSTALLED, mid), ignore_errors=True)
        st = _state(); st["enabled"].pop(mid, None); _save_state(st)


def set_enabled(mid, on):
    with _lock:
        m = manifest(mid)
        if not m:
            raise ModuleError("Module non installé")
        if not on:
            users = [u for u in dependents(mid) if u["enabled"]]
            if users:
                raise ModuleError(f"Impossible : {', '.join(u['name'] for u in users)} en a besoin. Désactive-le d'abord.")
        else:
            for req in m.get("requires", []):
                if manifest(req):
                    set_enabled(req, True)
        st = _state(); st["enabled"][mid] = bool(on); _save_state(st)
        (_load if on else _unload)(mid)


# --- partie serveur des modules ----------------------------------------------------------
def _load(mid):
    m = manifest(mid)
    if not m or not m.get("server") or not _state()["enabled"].get(mid, True):
        return
    path = os.path.join(INSTALLED, mid, m["server"])
    spec = importlib.util.spec_from_file_location(f"vm_module_{mid.replace('-', '_')}", path)
    mod = importlib.util.module_from_spec(spec)
    if plateforme.APP_DIR not in sys.path:
        sys.path.insert(0, plateforme.APP_DIR)        # les modules importent ajouter, taches…
    try:
        spec.loader.exec_module(mod)
        if hasattr(mod, "on_start"):
            mod.on_start()
    except Exception as e:
        print(f"Module {mid} : partie serveur en erreur ({e})", file=sys.stderr)
        return
    _loaded[mid] = mod


def _unload(mid):
    _loaded.pop(mid, None)


def load_all():
    for m in enabled():
        _load(m["id"])


def handle(h, method, path):
    """Donne la requête aux modules actifs ; True si l'un d'eux y a répondu."""
    for mod in list(_loaded.values()):
        fn = getattr(mod, "handle", None)
        if fn and fn(h, method, path):
            return True
    return False


def hook(name, *args):
    for mid, mod in list(_loaded.items()):
        fn = getattr(mod, name, None)
        if fn:
            try:
                fn(*args)
            except Exception as e:
                print(f"Module {mid} : {name} en erreur ({e})", file=sys.stderr)


def static_path(mid, rel):
    """Fichier d'un module installé et actif, servi sous /m/<id>/<fichier>."""
    m = manifest(mid)
    if not m or not _state()["enabled"].get(mid, True) or rel not in m["files"] or rel == m.get("server"):
        return None
    if rel.endswith(".py") or rel.endswith(".sh"):
        return None
    p = os.path.join(INSTALLED, mid, rel)
    return p if os.path.isfile(p) else None
