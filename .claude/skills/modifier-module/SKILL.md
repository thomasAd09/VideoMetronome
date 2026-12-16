---
name: modifier-module
description: Créer ou modifier un module de Vidéo + métronome (modules/<id>/) : branche, contrat du module, version, catalogue, essai.
---

# modifier-module

Règles générales : AGENTS.md à la racine du dépôt.

1. Travailler sur une branche (`git switch -c <nom>`).
2. Modifier `modules/<id>/`. Tout nouveau fichier doit être listé dans `files` du `module.json`.
3. Partie serveur : `handle(h, method, path)` renvoie `True` si elle a répondu ; `import plateforme`
   dans un `try` (repli pour l'ancienne base) ; outils via `plateforme.cmd(...)`, données sous `plateforme.DATA`.
4. Monter la `version` du `module.json` (1.2.0 → 1.3.0 pour une nouveauté, → 1.2.1 pour une correction).
5. `python3 modules/catalogue.py`, puis vérifier la syntaxe (`py_compile`, `bun build` pour le JS).
6. Essayer (skill `essayer-l-app`), committer, pousser la branche, laisser l'utilisateur essayer.
