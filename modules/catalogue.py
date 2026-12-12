#!/usr/bin/env python3
"""Fabrique modules/catalog.json à partir des module.json (à lancer après avoir modifié un module).

Vérifie au passage que chaque fichier cité existe. Pense à monter le numéro de version
d'un module modifié : c'est ce qui fait apparaître « Mettre à jour » chez les autres.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import modules  # noqa: E402  (contrôle des descriptions)

cat = []
for mid in sorted(os.listdir(HERE)):
    path = os.path.join(HERE, mid, "module.json")
    if not os.path.isfile(path):
        continue
    with open(path, encoding="utf-8") as f:
        m = modules.check_manifest(json.load(f), mid)
    size = 0
    for name in m["files"]:
        p = os.path.join(HERE, mid, name)
        if not os.path.isfile(p):
            sys.exit(f"{mid} : fichier manquant {name}")
        size += os.path.getsize(p)
    cat.append({k: m[k] for k in ("id", "name", "icon", "version", "order", "description", "requires") if k in m}
               | ({"note": m["note"]} if m.get("note") else {})
               | {"page": bool(m.get("page")), "panel": bool(m.get("panel")), "size": size})
cat.sort(key=lambda m: (m["order"], m["id"]))
with open(os.path.join(HERE, "catalog.json"), "w", encoding="utf-8") as f:
    json.dump(cat, f, ensure_ascii=False, indent=1)
print(f"{len(cat)} modules : " + ", ".join(f"{m['id']} {m['version']}" for m in cat))
