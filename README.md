# 🎸 Vidéo + métronome

**Une application locale pour travailler la guitare sur ses morceaux préférés :** on colle un lien YouTube,
la vidéo est téléchargée, son tempo et sa tonalité sont détectés, et on joue dessus avec un métronome
calé sur la musique, une boucle A–B qui ralentit sans changer la hauteur, les gammes sur le manche,
un générateur de backing tracks, un accordeur, la guitare retirée du vrai son par IA,
et de quoi se filmer en jouant…

> ### 🤖 Entièrement fait avec Claude
> **Tout le code de ce projet a été écrit par [Claude](https://claude.com/claude-code)** (Claude Code, modèle Claude Opus d'Anthropic),
> au fil d'une conversation en français : détection du tempo et de la tonalité, interface, synthèse audio,
> serveur, scripts, tests et ce README.
> Mon rôle ([@thomasAd09](https://github.com/thomasAd09)) : les idées, les choix et les essais à la guitare.
> Les commits portent la mention `Co-Authored-By: Claude`.

L'application est **modulaire** : la base (lecteur, téléchargement, métronome) est légère,
et chaque fonction en plus s'installe en un clic depuis la page **🧩 Modules**.

Tout tourne sur ton PC : pas de compte, pas de serveur distant, les vidéos restent chez toi.

Sous **licence [MIT](LICENSE)** : libre à chacun de l'utiliser, le modifier et le partager, en gardant la mention de la licence.

---

## Sommaire
- [Application de base](#application-de-base)
- [Modules](#modules)
  - [🎛 Pistes séparées par IA](#-pistes-séparées-par-ia--retirer-la-guitare)
  - [🔁 Boucle A–B, ralenti et accélération progressive](#-boucle-ab-ralenti-et-accélération-progressive)
  - [🎼 Tonalité, gammes et manche](#-tonalité-gammes-et-manche)
  - [🎸 Backing track](#-backing-track)
  - [⏱ Métronome et accordeur](#-métronome-et-accordeur)
  - [🎥 Me filmer](#-me-filmer)
- [Installation](#installation)
- [Raccourcis clavier](#raccourcis-clavier)
- [Comment ça marche](#comment-ça-marche)
- [Créer ou modifier un module](#créer-ou-modifier-un-module)
- [Fichiers](#fichiers)

---

## Application de base

### 🎬 Morceaux : lecteur vidéo + métronome
- **Ajouter un morceau depuis la page** : colle un lien YouTube, la vidéo (720p max) est téléchargée avec
  `yt-dlp`, progression affichée. Ou en ligne de commande : `python3 ajouter.py "<lien>" [--bpm 120]`.
- **Le métronome suit chaque temps du morceau** : un vrai groupe accélère, ralentit, change de tempo ;
  l'analyse repère l'instant de chaque temps (sans aucune bibliothèque, en 2 à 4 s), et le clic tombe dessus
  au lieu de suivre une grille fixe. La page montre le tempo à l'endroit joué et ses grands changements.
  Avec le module Pistes, l'analyse se refait toute seule **sur la batterie séparée par l'IA** : presque parfait.
  Un mode **tempo fixe** reste disponible (morceaux joués au clic). Si la détection se trompe d'octave,
  on peut donner un BPM approximatif à l'ajout, ou utiliser ÷2 / ×2.
- **Métronome synchronisé sur la vidéo** : les clics sont programmés depuis la position de la vidéo,
  donc pause, retour en arrière, saut et changement de vitesse restent calés.
- Réglages retenus pour chaque morceau : mode (suivi / tempo fixe), ÷2 / ×2, temps par mesure, place de l'accent,
  décalage en ms, corrections faites en tapant.
  Volume du clic et retour aux valeurs d'origine.
- **Décompte avant lecture** (2, 3, 4, 6 ou 8 temps) : le métronome compte au tempo du morceau, avec un gros
  chiffre sur la vidéo, puis la vidéo démarre pile pour que son prochain temps tombe sur le clic suivant.
- **Caler le métronome en tapant les temps** (touche <kbd>T</kbd>) : 4 appuis en commençant sur un « 1 »
  suffisent. Le décalage et la place de l'accent sont calculés (moyenne circulaire), avec la précision
  obtenue et un conseil si tu tapes deux fois trop vite ou trop lentement.
  En mode suivi, la correction ne vaut **qu'à partir de l'endroit où tu as tapé** : un passage décalé se répare
  sans abîmer le reste (bouton *Annuler les corrections* pour revenir en arrière).
- **Marquer le « 1 »** (bouton ou touche <kbd>1</kbd>) : appuie pile sur un début de mesure, en écoutant
  ou vidéo en pause dessus ; le temps le plus proche devient le « 1 » (clic aigu). La première marque vaut pour
  tout le morceau, les suivantes à partir d'elles (pour une mesure plus courte ou plus longue en cours de route).
- Corrections fines : **½ temps** (clics sur les « et »), **±10 ms**, **accent → temps suivant**,
  **Refaire l'analyse**, et une aide intégrée qui explique quoi faire dans chaque cas.
- Liste des morceaux, suppression d'un morceau et de sa vidéo.

---

## Modules

À installer depuis la page **🧩 Modules** de l'application (un clic : téléchargement depuis GitHub,
puis activation). Chaque module peut être désactivé, mis à jour ou désinstallé ; tes réglages et
données (morceaux, pistes, prises) sont conservés.

### 🎛 Pistes séparées par IA : retirer la guitare
*Module `pistes`*.
- Le vrai son du morceau est découpé par **[Demucs](https://github.com/facebookresearch/demucs)** (`htdemucs_6s`)
  en 6 pistes : batterie, basse, chant, **guitare**, piano et reste. Le calcul se fait une seule fois par morceau,
  en ~30 s avec une carte graphique NVIDIA (avec une puce Apple, c'est un peu plus long ; au processeur, quelques minutes).
- **Mixeur** sous la vidéo : volume, muet et solo pour chaque piste ; bascule **son original / pistes séparées**.
- Préréglages **Sans guitare** (pour jouer à la place du guitariste, sur le vrai son), **Guitare seule**
  (pour relever une partie), **Sans chant**, **Tout**, et touche <kbd>G</kbd> pour couper / remettre la guitare.
- Les pistes restent **calées sur la vidéo** : pause, saut, boucle A–B, ralenti sans changer la hauteur, décompte.
- L'IA s'installe une fois, **depuis l'encart du module** (bouton *Installer l'IA*, ~3 Go à télécharger).

### 🔁 Boucle A–B, ralenti et accélération progressive
*Module `boucle`*.
- Poser **A** et **B** au clavier ou à la souris, **calés sur la barre de mesure** la plus proche (option),
  ajustables à ±0,1 s. Frise avec la boucle, la tête de lecture et les passages hors grille.
- Le métronome ne clique pas au-delà de B : la reprise de la boucle reste propre.
- **Boucles enregistrées par morceau**, avec un nom (« solo », « pont »…).
- **Vitesse de 25 à 150 % sans changer la hauteur**.
- **Accélération progressive** : par exemple partir de 70 %, gagner 5 % toutes les 2 boucles, jusqu'à 100 % (tout est réglable).

### 🎼 Tonalité, gammes et manche
*Module `tonalite`*.
- **Détection de la tonalité** dans le navigateur : chromagramme (FFT), avec estimation de l'accordage
  pour les morceaux accordés un peu haut ou bas, et corrélation avec les profils Albrecht–Shanahan sur les 24 tonalités.
  Les candidates proches sont proposées. Le choix est enregistré et modifiable à la main.
- **Manche interactif** avec 13 gammes : majeure, mineure naturelle, harmonique et mélodique, pentatoniques
  majeure et mineure, blues majeur et mineur, dorien, phrygien, lydien, mixolydien, locrien.
  Affichage en **notes ou en degrés**, en **Do Ré Mi ou C D E**, avec un conseil d'usage pour chaque gamme.
- **Positions** : boîtes à 2 notes par corde (pentatoniques) ou à 3 notes par corde (gammes à 7 notes).
- **Accords de la tonalité** : un clic sur un accord montre ses notes sur le manche (notes hors gamme signalées).

### 🎸 Backing track
*Module `jam`* — installe aussi `tonalite`.
Page `jam.html` : un groupe synthétisé (batterie, basse, accords) pour improviser.
- Tonalité au choix et **grilles toutes prêtes** :
  - en majeur : I–V–vi–IV, I–IV–V–IV, années 50, blues 12 mesures, ii–V–I, mixolydien ;
  - en mineur : i–VI–III–VII, andalouse, i–iv–v, dorien, blues mineur ;
  - un accord unique pour travailler une gamme.
- **Grille écrite à la main**, en notation anglaise ou française (`Am F C G`, `Lam Fa Do Sol`), avec `%` pour répéter.
- **5 styles** : rock, pop, funk, blues shuffle, ballade en arpèges.
- Mesures par accord, décompte, tap tempo, **table de mixage** (batterie, basse, accords).
- L'**accord en cours** est affiché sur le manche, avec la gamme de la tonalité.

### ⏱ Métronome et accordeur
*Module `outils`*.
Page `outils.html`.
- **Métronome** :
  - subdivisions (croches, triolets, doubles) ;
  - **accent réglable sur chaque temps** (fort, normal ou muet) ;
  - **mesures muettes**, pour travailler son tempo intérieur ;
  - accélération progressive et décompte ;
  - son bip ou bois, et minuteur de séance.
- **Accordeur au micro** : détection de hauteur YIN et aiguille ±50 cents.
  - **8 accordages** : standard, drop D, demi-ton plus bas, ton plus bas, drop C, open G, open D, DADGAD.
  - **La réglable** de 415 à 466 Hz.
  - Corde reconnue automatiquement ou choisie, et **note de référence** jouée au double-clic.

### 🎥 Me filmer
*Module `enregistrer`*.
Page `enregistrer.html` : se filmer en jouant, puis garder seulement les bons passages.
- **Webcam + micro**, avec le traitement « visio » désactivé (anti-écho, réduction de bruit, volume auto)
  pour garder le vrai son de la guitare. Choix de la caméra, du micro et de la qualité (720p / 1080p),
  aperçu en miroir.
- **Vumètre** du micro, avec alerte si le son sature ou s'il est trop faible, et gain réglable.
- **Décompte en mesures** (aucun, 1 ou 2) avant que ça joue, calé sur le morceau ou sur le tempo du métronome, avec les temps affichés en grand.
- **Jouer sur un morceau** : il démarre en même temps que l'enregistrement, depuis le moment choisi,
  avec son clip en incrustation. Son du morceau mis directement dans la vidéo (idéal au casque) ou non.
  Avec le module Pistes, le fond peut être la **version sans guitare** (pistes séparées par l'IA) :
  tu joues à la place du guitariste, et la vidéo contient le morceau sans sa guitare + la tienne.
- **Métronome au choix** pendant la prise : calé sur le morceau (avec le calage fait dans la page Morceaux),
  ou à tempo libre sans morceau (réglable au clavier ou en tapant le tempo : 👆 Tap ou touche <kbd>T</kbd>).
  Clics au casque seulement, ou aussi dans la vidéo.
- Le volume du morceau se règle avec le curseur ou avec la commande du clip, en son original comme sans guitare.
- **Décalage guitare / morceau** compensé : le son met du temps à sortir des enceintes (ou du casque) et à entrer
  dans le micro, donc ta guitare arrive en retard sur le morceau ajouté au propre. Le bouton **🎯 Mesurer** fait
  écouter 6 clics au micro et retarde d'autant le morceau et les clics mis dans la vidéo (réglable à la main).
- **Au clavier** : <kbd>Espace</kbd> lance, met en pause et reprend la prise (la reprise refait le décompte,
  là où le morceau s'était arrêté) ; <kbd>Espace</kbd> <kbd>Espace</kbd> recommence une prise depuis le début avec
  le décompte (la précédente est gardée de côté) ; <kbd>R</kbd> lance / finit la prise.
- **✂ Passer au montage** : toutes les prises en vignettes, à revoir ; on coche celles à garder (rien n'est coché au départ), on supprime les autres d'un coup, puis on monte les bonnes.
- **Montage** de chaque prise :
  - forme d'onde du son, pour repérer où l'on joue ;
  - **blancs du début et de la fin enlevés automatiquement** ;
  - coupes (<kbd>C</kbd>) déplaçables à la souris, parties gardées ou supprimées (<kbd>X</kbd>), annuler (<kbd>Ctrl</kbd>+<kbd>Z</kbd>) ;
  - aperçu du résultat, qui saute les parties supprimées.
- **Export MP4** (H.264 / AAC, lisible partout) dans `Vidéos\Guitare` (`Films/Guitare` sur Mac), en un seul fichier ou un fichier par partie,
  avec un mini fondu sonore à chaque coupe. Les prises pas encore montées sont gardées et peuvent être reprises plus tard.

---

## Installation

### Windows et Mac : l'application (le plus simple)

Rien à installer à côté : télécharge le fichier de ton système dans les
[Releases](https://github.com/thomasAd09/VideoMetronome/releases) :

| Système | Fichier |
|---|---|
| Windows 10 / 11 | `VideoMetronome.exe` |
| Mac avec puce Apple (M1, M2…) | `VideoMetronome-Mac-puce-Apple.zip` |
| Mac Intel | `VideoMetronome-Mac-Intel.zip` |

- **Windows** : double-clic sur `VideoMetronome.exe`. Windows peut afficher « Windows a protégé votre ordinateur »
  (l'application n'est pas signée) : *Informations complémentaires* → *Exécuter quand même*.
- **Mac** : dézippe, range `VideoMetronome.app` dans *Applications*. La première fois, **clic droit → Ouvrir**
  (puis *Ouvrir*), car l'application n'est pas signée par Apple. Ensuite, un double-clic suffit.

Au premier lancement, l'application télécharge ses outils (ffmpeg, yt-dlp, deno : ~200 Mo, une seule fois),
puis ouvre la page dans ton navigateur. Une petite fenêtre « Vidéo + métronome » reste ouverte :
la fermer arrête l'application. Les modules s'installent ensuite depuis la page **🧩 Modules**,
et l'IA du module Pistes depuis son encart (NVIDIA sous Windows, puce Apple sur Mac, sinon le processeur).

Tes données (morceaux, pistes, prises, outils, IA) sont rangées dans
`%LOCALAPPDATA%\VideoMetronome` (Windows) ou `~/Library/Application Support/VideoMetronome` (Mac) ;
les vidéos que tu exportes vont dans `Vidéos\Guitare` (Windows) ou `Films/Guitare` (Mac).

### Linux ou WSL (Ubuntu sous Windows) : depuis le code

1. Installer Python et ffmpeg :
   ```bash
   sudo apt install python3 ffmpeg
   ```
   Aucune bibliothèque Python n'est nécessaire. S'il manque [`yt-dlp`](https://github.com/yt-dlp/yt-dlp)
   ou deno, l'application les télécharge elle-même dans son dossier `outils/`.
2. Récupérer l'application :
   - **version de base** (recommandé) : télécharge `VideoMetronome-base.zip` dans les
     [Releases](https://github.com/thomasAd09/VideoMetronome/releases), puis dézippe-le dans Ubuntu
     (par exemple dans ton dossier personnel) et entre dans le dossier `VideoMetronome` ;
   - **ou le dépôt complet** (pour modifier le code) :
     ```bash
     git clone https://github.com/thomasAd09/VideoMetronome.git && cd VideoMetronome
     ```
3. Lancer :
   ```bash
   python3 serveur.py
   ```
   La page s'ouvre sur http://localhost:8765 (options : `--port 8765`, `--no-browser`).
4. Facultatif, sous WSL : créer un **raccourci sur le bureau Windows** qui lance tout en un double-clic :
   ```bash
   bash creer-raccourci.sh
   ```
   Le serveur tourne dans une fenêtre réduite ; la fermer arrête l'application.
5. **Ajouter des modules** : page **🧩 Modules** dans l'application, bouton *Installer*.
   L'IA du module Pistes s'installe depuis son encart (dans `~/.local/share/videometronome-ia/venv`).

Navigateur conseillé : Chrome ou Edge (Firefox fonctionne aussi).

> Les vidéos téléchargées restent sur ton ordinateur et ne sont jamais envoyées nulle part.
> Ne télécharge que des vidéos que tu as le droit de télécharger.

---

## Raccourcis clavier

| Page | Touche | Action |
|---|---|---|
| Morceaux | <kbd>Espace</kbd> | lecture / pause (annule le décompte) |
| | <kbd>M</kbd> | métronome on / off |
| | <kbd>T</kbd> | taper les temps pour caler le métronome |
| | <kbd>1</kbd> | marquer le « 1 » (début de mesure) là où tu en es |
| | <kbd>←</kbd> <kbd>→</kbd> | ±5 s |
| | <kbd>A</kbd> <kbd>B</kbd> <kbd>L</kbd> | début de boucle, fin de boucle, boucle on / off (module Boucle) |
| | <kbd>-</kbd> <kbd>+</kbd> | vitesse ±5 % (module Boucle) |
| | <kbd>G</kbd> | guitare on / off (module Pistes) |
| Me filmer | <kbd>R</kbd> | lancer / arrêter l'enregistrement (<kbd>Échap</kbd> annule le départ) |
| Montage | <kbd>Espace</kbd> | lecture / pause |
| | <kbd>C</kbd> | couper ici |
| | <kbd>X</kbd> / <kbd>Suppr</kbd> | supprimer / garder la partie |
| | <kbd>←</kbd> <kbd>→</kbd>, <kbd>,</kbd> <kbd>.</kbd> | ±1 s, ±0,1 s |
| | <kbd>Ctrl</kbd>+<kbd>Z</kbd> | annuler |
| Métronome | <kbd>Espace</kbd> | marche / arrêt |
| | <kbd>↑</kbd> <kbd>↓</kbd> | tempo ±1 (±5 avec <kbd>Maj</kbd>) |

---

## Comment ça marche

- **Serveur** (`serveur.py`) : petit serveur HTTP Python, avec la bibliothèque standard uniquement.
  - Il sert la page et les vidéos, avec les requêtes *Range* pour pouvoir se déplacer dedans.
  - Il expose une API JSON : `/api/songs`, `/api/add`, `/api/job/<id>`, `/api/songs/<id>/key`,
    `/api/songs/<id>/rythme` (refaire l'analyse des temps).
  - Il n'écoute que sur `127.0.0.1`.
- **Modules** (`modules.py`) : la page 🧩 Modules lit `modules/catalog.json`, puis télécharge les fichiers
  d'un module (depuis le dossier `modules/` s'il est là, sinon depuis GitHub) dans `installed/<id>/`.
  - Un module peut ajouter un **encart** sous la vidéo (chargé à la volée par `web/vm.js`),
    une **page** dans le menu, et des **routes serveur** (`server.py`, branchées sans redémarrage).
  - Les dépendances sont installées automatiquement (le Backing track utilise le manche du module Tonalité).
- **Temps** (`rythme.py`, appelé par `ajouter.py`) :
  - `ffmpeg` découpe le son en 3 bandes (grave, médium, aigu), mesurées toutes les 10 ms ; on garde les
    hausses brusques d'énergie (attaques) ;
  - tempo local : autocorrélation sur des fenêtres de 8 s, puis chemin le plus probable d'une fenêtre à l'autre
    (Viterbi) : le tempo peut évoluer, mais pas sauter au hasard ;
  - chaque temps : programmation dynamique (méthode d'Ellis) qui pose les temps sur les attaques en gardant
    un écart proche de la période locale ; le « 1 » est placé là où la grosse caisse frappe le plus ;
  - mesuré sur de vrais morceaux contre les coups de la batterie séparée : écart médian ≈ 0 ms ;
  - `web/grille.js` transforme cette liste de temps en grille pour toutes les pages (Morceaux, Boucle, Me filmer).
- **Métronome** : Web Audio. Les clics sont programmés ~120 ms à l'avance à partir de `video.currentTime`,
  et annulés à chaque saut ou changement de vitesse.
- **Tonalité** : décodage dans le navigateur (`OfflineAudioContext`), FFT, chromagramme corrigé de l'accordage,
  profils de tonalité.
- **Backing track** : synthèse Web Audio (oscillateurs, bruit filtré, enveloppes) et séquenceur à 16 pas
  (12 pour le shuffle).
- **Accordeur** : algorithme YIN sur le micro, avec lissage médian.

## Créer ou modifier un module

Un module est un dossier `modules/<id>/` avec un `module.json` et ses fichiers :

```json
{
 "id": "boucle", "name": "Boucle A–B & ralenti", "icon": "🔁", "version": "1.0.0", "order": 20,
 "description": "…",
 "files": ["boucle.js", "boucle.css"],
 "panel": {"id": "loopPanel", "css": ["boucle.css"], "js": ["boucle.js"]},
 "requires": []
}
```

- `panel` : encart sous la vidéo. Son script définit `window.<id>.load(song)`, appelé à chaque morceau.
- `page` : `{"file": "page.html", "label": "Nom dans le menu"}`. La page inclut `/base.css` et `/vm.js`
  et contient `<nav class="nav" id="nav"></nav>`.
- `server` : `server.py` avec `handle(h, method, path)` (renvoie `True` s'il a répondu),
  et au besoin `on_start()` et `on_song_removed(id)`. Les tâches longues passent par `taches.run()`.
- Après une modification : monter la `version`, lancer `python3 modules/catalogue.py`, committer.
  Les autres verront « Mettre à jour » dans la page Modules.
- `bash faire-base.sh` fabrique `dist/VideoMetronome-base.zip` (l'application sans les modules),
  à joindre à une Release GitHub.

## Fichiers

| Fichier | Rôle |
|---|---|
| `serveur.py` | serveur HTTP local + API de base |
| `plateforme.py` | ce qui dépend du système : dossiers, outils (ffmpeg, yt-dlp, deno) téléchargés au besoin, navigateur |
| `app.py` | point d'entrée de l'application Windows / Mac (petite fenêtre, journal) |
| `.github/workflows/application.yml`, `outils-build/essai.py` | fabrication de l'app Windows / Mac par GitHub, et son essai |
| `ajouter.py` | téléchargement (yt-dlp) et analyse d'un morceau |
| `rythme.py` | suivi des temps (chaque temps du morceau, tempo local, « 1 » de la mesure) |
| `web/grille.js` | grille des temps commune aux pages (suivi ou tempo fixe, corrections) |
| `modules.py` | gestionnaire de modules (catalogue, téléchargement, activation, routes) |
| `taches.py` | tâches longues suivies par la page |
| `lancer.sh` | démarre le serveur s'il ne tourne pas et ouvre la page (utilisé par le raccourci) |
| `creer-raccourci.sh` | crée le raccourci sur le bureau Windows |
| `faire-base.sh` | fabrique le zip de l'application de base |
| `AGENTS.md`, `CLAUDE.md`, `SKILLS.md`, `.claude/skills/` | consignes et procédures pour les assistants de code (Claude Code, Codex…) |
| `web/index.html` | page Morceaux : lecteur + métronome |
| `web/modules.html`, `web/modules.js` | page 🧩 Modules |
| `web/vm.js` | commun à toutes les pages : menu, chargement des modules |
| `web/base.css` | styles communs |
| `modules/<id>/` | sources des modules ; `modules/catalog.json` = catalogue (`modules/catalogue.py`) |
| `installed/` | modules installés (non versionné) |
| `songs/`, `stems/`, `prises/`, `outils/` | morceaux, pistes séparées, prises filmées, outils téléchargés (non versionnés) |
