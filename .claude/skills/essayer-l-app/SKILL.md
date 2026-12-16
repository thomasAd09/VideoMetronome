---
name: essayer-l-app
description: Vérifier une modification de Vidéo + métronome pour de vrai (API, page, Firefox sans fenêtre, Windows natif) avec des données jetables.
---

# essayer-l-app

Règles générales : AGENTS.md à la racine du dépôt.

1. Copier l'application dans un dossier jetable, ou lancer avec un dossier de données jetable :
   `VM_DATA=/tmp/vm-essai VM_RECORDINGS=/tmp/vm-essai/videos python3 serveur.py --port 8769 --no-browser`.
   Ne jamais écrire dans les `songs/`, `prises/` ou le dossier Vidéos de l'utilisateur.
2. API : `curl localhost:8769/api/ping`, `/api/tools`, `POST /api/modules/<id>/install`,
   `POST /api/add` (lien YouTube) puis `GET /api/job/<id>` jusqu'à `done`.
3. Page : Firefox sans fenêtre donne une capture —
   `firefox --headless --no-remote --profile <profil neuf> --window-size 1200,860 --screenshot s.png <url>`.
   Nouveau profil à chaque fois ; pour la webcam et le micro, un `user.js` avec
   `media.navigator.streams.fake = true`, `media.navigator.permission.disabled = true`,
   `media.autoplay.default = 0`. La capture est prise au chargement : pour voir un état plus tardif,
   mettre la page dans une iframe d'une page d'essai qui charge aussi une image lente.
4. Sous Windows natif : lancer avec le Python de Windows pour tester les chemins Windows
   (depuis WSL, joindre son serveur avec `curl.exe`, pas le `curl` de Linux).
5. Arrêter uniquement les programmes lancés pour l'essai, puis supprimer le dossier jetable.
