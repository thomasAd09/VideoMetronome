# Vidéo + métronome

Lecteur local de vidéos YouTube avec un métronome calé sur les temps du morceau.

- **Lancer** : raccourci « Vidéo + métronome » sur le bureau (démarre `serveur.py` dans WSL, réduit, et ouvre http://localhost:8765). Fermer la fenêtre réduite arrête l'application.
- **Ajouter un morceau** : coller un lien YouTube dans la page, ou `python3 ajouter.py "<lien>" [--bpm 120]`.
- **Tonalité & gammes** : la tonalité est détectée dans la page (chromagramme + profils Albrecht-Shanahan) et enregistrée dans `songs.json` ; manche avec gammes, positions (2 ou 3 notes par corde) et accords de la tonalité.
- **Boucle A–B & vitesse** : boucle calée sur les mesures du métronome, boucles enregistrées par morceau, vitesse 25–150 % sans changer la hauteur, accélération progressive.
- **Backing track** (`jam.html`) : batterie, basse et accords synthétisés (5 styles), grilles prêtes ou écrites à la main (`Am F C G`, `Lam Fa Do Sol`), accord en cours entouré sur le manche.
- **Métronome & accordeur** (`outils.html`) : métronome seul (subdivisions, accents par temps, mesures muettes, accélération, décompte) et accordeur au micro (YIN, 8 accordages, La réglable, note de référence).
- Dépendances : `python3`, `yt-dlp`, `ffmpeg` (dans WSL). Aucune bibliothèque Python.

| Fichier | Rôle |
|---|---|
| `serveur.py` | serveur HTTP local + API (`/api/songs`, `/api/add`, `/api/job/<id>`) |
| `ajouter.py` | téléchargement (yt-dlp) et détection BPM / premier temps (Python pur) |
| `web/index.html` | lecteur + métronome (Web Audio, synchronisé sur `video.currentTime`) |
| `web/jam.html`, `web/jam.js` | générateur de backing track (Web Audio) |
| `web/outils.html`, `web/metronome.js`, `web/accordeur.js` | métronome seul et accordeur |
| `web/base.css` | style commun aux deux pages |
| `web/boucle.js` | boucle A–B, vitesse, accélération progressive |
| `web/tonalite.js` | détection de tonalité, manche, gammes, positions |
| `songs/` | vidéos `<id>.mp4` et `songs.json` |
| `lancer.sh` | appelé par le raccourci |
