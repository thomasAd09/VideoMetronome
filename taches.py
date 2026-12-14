"""Tâches longues (téléchargement, séparation, export…) suivies par la page via GET /api/job/<id>.

Partagé par le serveur et les modules : new() crée une tâche, update() la fait avancer,
run() lance une fonction en arrière-plan et range son résultat ou son erreur.
"""
import threading, uuid

_jobs, _lock = {}, threading.Lock()


def new(message="Démarrage…", **extra):
    jid = uuid.uuid4().hex[:12]
    with _lock:
        _jobs[jid] = {"state": "running", "message": message, **extra}
    return jid


def update(jid, **kw):
    with _lock:
        if jid in _jobs:
            _jobs[jid].update(**kw)


def get(jid):
    with _lock:
        j = _jobs.get(jid)
        return dict(j) if j else None


def run(fn, *args, done="Terminé !", errors=(), **extra):
    """Lance fn(jid, *args) dans un fil à part. Son résultat (dict) est ajouté à la tâche ;
    une exception de `errors` devient un message d'erreur simple, les autres « Erreur inattendue »."""
    jid = new(**extra)

    def go():
        try:
            res = fn(jid, *args) or {}
            update(jid, state="done", message=done, **res)
        except errors as e:
            update(jid, state="error", message=str(e) or "Erreur")
        except Exception as e:  # erreur imprévue : on la montre plutôt que de bloquer la page
            update(jid, state="error", message=f"Erreur inattendue : {e}")
    threading.Thread(target=go, daemon=True).start()
    return jid
