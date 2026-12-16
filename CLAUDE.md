# CLAUDE.md

Les règles du projet sont dans **[AGENTS.md](AGENTS.md)** (à lire en premier) et les procédures
dans **[SKILLS.md](SKILLS.md)** ; elles valent aussi pour Claude Code.

@AGENTS.md

## Spécifique à Claude Code

- Répondre à l'utilisateur **en français**, simplement : il est guitariste avant d'être développeur.
- Les procédures de [SKILLS.md](SKILLS.md) existent aussi en skills Claude Code dans `.claude/skills/`
  (`modifier-module`, `essayer-l-app`, `fabriquer-l-app`, `publier-une-release`).
- Terminer chaque message de commit par :
  `Co-Authored-By: Claude <noreply@anthropic.com>` (avec le nom du modèle utilisé).
- Avant une fusion dans `main`, un push de `main` ou une Release : attendre l'accord explicite de l'utilisateur.
