# SKILLS.md — procédures du projet

Les gestes qui reviennent souvent, pas à pas. Les règles générales sont dans [AGENTS.md](AGENTS.md).
Chaque procédure existe aussi en skill Claude Code dans `.claude/skills/<nom>/SKILL.md` (même texte : modifier les deux).

| Skill | Quand |
|---|---|
| [`modifier-module`](.claude/skills/modifier-module/SKILL.md) | créer ou changer un module (`modules/<id>/`) |
| [`essayer-l-app`](.claude/skills/essayer-l-app/SKILL.md) | vérifier une modification pour de vrai, sans toucher aux données de l'utilisateur |
| [`fabriquer-l-app`](.claude/skills/fabriquer-l-app/SKILL.md) | fabriquer et essayer l'app Windows / Mac avec GitHub Actions |
| [`publier-une-release`](.claude/skills/publier-une-release/SKILL.md) | publier une nouvelle version (après accord de l'utilisateur) |

## modifier-module
1. Travailler sur une branche (`git switch -c <nom>`).
2. Modifier `modules/<id>/`. Tout nouveau fichier doit être listé dans `files` du `module.json`.
3. Partie serveur : `handle(h, method, path)` renvoie `True` si elle a répondu ; `import plateforme`
   dans un `try` (repli pour l'ancienne base) ; outils via `plateforme.cmd(...)`, données sous `plateforme.DATA`.
4. Monter la `version` du `module.json` (1.2.0 → 1.3.0 pour une nouveauté, → 1.2.1 pour une correction).
5. `python3 modules/catalogue.py`, puis vérifier la syntaxe (`py_compile`, `bun build` pour le JS).
6. Essayer (skill `essayer-l-app`), committer, pousser la branche, laisser l'utilisateur essayer.

## essayer-l-app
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

## fabriquer-l-app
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

## publier-une-release
Seulement après l'accord explicite de l'utilisateur (c'est public).
1. `main` à jour et poussé ; prendre les fichiers fabriqués par le workflow sur le dernier commit de `main`.
2. `bash faire-base.sh` et copier `dist/VideoMetronome-base.zip` à côté.
3. Vérifier l'absence de données personnelles dans le zip de base (adresse e-mail, chemins personnels).
4. Monter `VERSION` dans `serveur.py` si besoin, puis :
   `gh release create vX.Y.Z --target main --title "…" --notes-file notes.md <les 4 fichiers>`.
   Les notes (en français) disent quel fichier prendre selon le système et comment ouvrir une app
   non signée (Windows : *Informations complémentaires → Exécuter quand même* ; Mac : clic droit → Ouvrir).
5. Vérifier le lien `releases/latest/download/VideoMetronome.exe` (code 200).
