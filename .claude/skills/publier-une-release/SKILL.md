---
name: publier-une-release
description: Publier une Release GitHub de Vidéo + métronome (exe, apps Mac, zip de base), seulement après accord de l'utilisateur.
---

# publier-une-release

Règles générales : AGENTS.md à la racine du dépôt.

Seulement après l'accord explicite de l'utilisateur (c'est public).
1. `main` à jour et poussé ; prendre les fichiers fabriqués par le workflow sur le dernier commit de `main`.
2. `bash faire-base.sh` et copier `dist/VideoMetronome-base.zip` à côté.
3. Vérifier l'absence de données personnelles dans le zip de base (adresse e-mail, chemins personnels).
4. Monter `VERSION` dans `serveur.py` si besoin, puis :
   `gh release create vX.Y.Z --target main --title "…" --notes-file notes.md <les 4 fichiers>`.
   Les notes (en français) disent quel fichier prendre selon le système et comment ouvrir une app
   non signée (Windows : *Informations complémentaires → Exécuter quand même* ; Mac : clic droit → Ouvrir).
5. Vérifier le lien `releases/latest/download/VideoMetronome.exe` (code 200).
