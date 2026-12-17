#!/usr/bin/env bash
# Fabrique dist/VideoMetronome-base.zip : l'application de base, sans les modules
# (elle les télécharge ensuite depuis GitHub, page 🧩 Modules). À joindre à une « Release » GitHub.
# Prend le contenu du dernier commit (pas les fichiers modifiés non commités).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
OUT=dist/VideoMetronome-base.zip
rm -f "$OUT"
git archive --format=zip --prefix=VideoMetronome/ -o "$OUT" HEAD \
  serveur.py ajouter.py rythme.py modules.py taches.py plateforme.py lancer.sh creer-raccourci.sh LICENSE README.md .gitignore web
echo "$OUT : $(du -h "$OUT" | cut -f1)"
unzip -l "$OUT" | tail -n +4 | head -n -2 | awk '{print "  " $4}'
