# AGENTS.md — guide pour les agents de code

Instructions pour tout assistant de code (Claude Code, Codex, Cursor…) qui travaille sur ce dépôt.
Le [README](README.md) décrit l'application pour ses utilisateurs ; ce fichier dit comment y travailler.
Les procédures pas à pas sont dans [SKILLS.md](SKILLS.md).

## Le projet en bref

**Vidéo + métronome** : application locale pour travailler la guitare sur des morceaux YouTube
(téléchargement, détection du tempo, métronome calé, boucle, pistes séparées par IA, se filmer…).
Un serveur Python local sert une page web ouverte dans le navigateur. Tout reste sur l'ordinateur.

- Langue : **français** partout (interface, messages d'erreur, commentaires, commits, README).
  L'utilisateur est guitariste, pas forcément développeur : messages simples et concrets.
- Dépôt **public** sous licence MIT. Tout le code est écrit avec Claude (le README le dit).

## Architecture

| Partie | Fichiers | Rôle |
|---|---|---|
| Cœur (base) | `serveur.py`, `ajouter.py`, `rythme.py`, `modules.py`, `taches.py`, `plateforme.py` | serveur HTTP, ajout des morceaux, suivi des temps, gestion des modules, tâches longues, dépendances au système |
| App autonome | `app.py`, `.github/workflows/application.yml`, `outils-build/essai.py` | exécutable Windows / .app Mac (PyInstaller), fabriqué et essayé par GitHub Actions |
| Pages | `web/index.html` (Morceaux), `web/modules.html`, `web/vm.js`, `web/grille.js`, `web/base.css` | interface ; `vm.js` est commun à toutes les pages ; `grille.js` = grille des temps (à utiliser pour tout ce qui se cale sur le morceau) |
| Modules | `modules/<id>/` + `module.json` | fonctions en plus, installées depuis la page 🧩 Modules |

Modules actuels : `pistes` (IA Demucs), `boucle`, `tonalite`, `jam` (requiert `tonalite`), `outils`
(métronome + accordeur), `enregistrer` (Me filmer). Le contrat d'un module est décrit dans le README,
section « Créer ou modifier un module », et en tête de `modules.py`.

### Règles d'architecture
- **Cœur en Python standard uniquement** : pas de pip, pas de dépendance externe. Outils externes :
  ffmpeg, yt-dlp, deno (et uv pour l'IA), appelés via `plateforme.cmd("ffmpeg")` / `plateforme.tool()`,
  jamais par leur nom en dur. `plateforme` les télécharge au besoin.
- **Chemins** : les données vont dans `plateforme.DATA` (`songs/`, `stems/`, `prises/`, `installed/`,
  `outils/`, `ia/`) ; le code et `web/` sont dans `plateforme.APP_DIR`. Ne jamais supposer que les deux
  sont le même dossier (ils diffèrent dans l'app autonome).
- **Trois systèmes** : Windows natif, Mac (puce Apple et Intel), Linux / WSL. Pas de `bash`, `cmd.exe`,
  `explorer.exe` en dur : passer par `plateforme.open_url()`, `open_folder()`, `videos_dir()`.
  `encoding="utf-8"` explicite pour les fichiers texte et les sorties de sous-processus.
- **Modules compatibles avec l'ancienne base** : la partie serveur d'un module fait
  `try: import plateforme / except ImportError: plateforme = None` et garde un repli.
  Si un module importe un module de la bibliothèque standard que le cœur n'importe pas, l'ajouter
  aux `--hidden-import` du workflow (l'app PyInstaller ne l'embarquerait pas sinon).
- Tâches longues (téléchargement, séparation, export) : `taches.run()`, suivies par la page via `GET /api/job/<id>`.
- Pages : HTML + JS sans framework ni étape de build.

## Commandes

```bash
python3 serveur.py --port 8765 --no-browser     # lancer depuis le code
python3 modules/catalogue.py                    # refaire modules/catalog.json après un changement de module
python3 -m py_compile serveur.py ajouter.py rythme.py modules.py taches.py plateforme.py app.py
bash faire-base.sh                              # dist/VideoMetronome-base.zip (base sans modules)
```

- Vérifier un fichier JS : `bun build fichier.js --outfile=/dev/null` (si bun est installé).
- `VM_DATA=<dossier>` met les données ailleurs : **toujours** tester avec un dossier de données
  jetable, jamais celui de l'utilisateur (ses morceaux, ses prises). `VM_RECORDINGS=<dossier>` fait
  de même pour les vidéos exportées (sinon elles vont dans son vrai dossier Vidéos).
- `VM_MODULES_SOURCE=<dossier ou URL>` choisit d'où s'installent les modules (par défaut : `modules/`
  local s'il a un `catalog.json`, sinon GitHub `main`).
- Pas de suite de tests automatique : essayer pour de vrai (API avec curl, page dans un navigateur),
  voir [SKILLS.md](SKILLS.md).

## Façon de travailler

1. **Une branche par fonctionnalité**, jamais directement sur `main` pour du code.
2. L'utilisateur essaie la branche.
3. Sur son accord seulement : fusion dans `main` (`git merge --no-ff`), push, puis suppression de la
   branche en local et sur GitHub.
4. Un module modifié = **version montée** dans son `module.json` + `python3 modules/catalogue.py`
   (sinon les utilisateurs ne voient pas la mise à jour).

## Sécurité et vie privée (dépôt public)

- Ne jamais committer : `songs/`, `stems/`, `prises/`, `installed/`, `outils/`, `ia/`, `dist/`,
  `journal.txt` (déjà dans `.gitignore`).
- Avant chaque commit ou publication : vérifier qu'aucune donnée personnelle (adresse e-mail,
  chemin contenant un nom d'utilisateur, nom réel) n'est dans les fichiers ajoutés.
- Les commits utilisent l'adresse « noreply » GitHub déjà réglée dans la configuration locale du dépôt :
  ne pas la changer.
- Une Release GitHub est une publication publique : la proposer, ne jamais la publier sans accord.
- Ne pas arrêter de programmes qu'on n'a pas lancés soi-même.
