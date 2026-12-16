---
name: fabriquer-l-app
description: Fabriquer et essayer l'application Windows / Mac de Vidéo + métronome avec GitHub Actions (PyInstaller) et récupérer les fichiers.
---

# fabriquer-l-app

Règles générales : AGENTS.md à la racine du dépôt.

1. Le workflow `Application` se lance tout seul quand `app.py`, `plateforme.py`, `serveur.py`, le workflow
   ou `outils-build/` changent (sur toute branche), sur une étiquette `v*`, ou à la main
   (`gh workflow run application.yml --ref <branche>`).
2. Il fabrique `VideoMetronome.exe` (Windows), `VideoMetronome-Mac-puce-Apple.zip` et
   `VideoMetronome-Mac-Intel.zip`, puis lance `outils-build/essai.py` sur chacun : outils téléchargés,
   6 modules installés, prise filmée exportée en MP4, ajout d'un morceau YouTube.
3. Suivre : `gh run watch <id> --exit-status` ; résultats : `gh run view --job <id> --log | grep -E "prise :|export :|ESSAI"`.
4. Normal : YouTube refuse souvent les serveurs de GitHub (« confirm you're not a bot ») ; l'essai le
   signale sans échouer. Les Mac à puce Apple de GitHub sont parfois indisponibles (tâche annulée) : relancer.
5. Récupérer : `gh run download <id> -D dist/release`.
