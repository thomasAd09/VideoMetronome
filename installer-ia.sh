#!/usr/bin/env bash
# Installe l'IA de séparation des pistes (Demucs + PyTorch) pour le lecteur vidéo + métronome.
# Une seule fois : bash installer-ia.sh   (~3 Go à télécharger, prérequis : sudo apt install python3-venv)
# L'environnement est rangé dans le disque Linux (bien plus rapide que /mnt/c).
set -euo pipefail
VENV="${VM_VENV:-$HOME/.local/share/videometronome-ia/venv}"
HERE="$(cd "$(dirname "$0")" && pwd)"

if [ ! -x "$VENV/bin/python" ]; then
  echo "Création de l'environnement dans $VENV"
  mkdir -p "$(dirname "$VENV")"
  python3 -m venv "$VENV"
fi
PY="$VENV/bin/python"
"$PY" -m pip install --upgrade pip

if command -v nvidia-smi >/dev/null 2>&1; then
  echo "Carte graphique NVIDIA détectée : PyTorch avec CUDA"
  "$PY" -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu128
else
  echo "Pas de carte NVIDIA : PyTorch pour processeur (séparation plus lente)"
  "$PY" -m pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu
fi
"$PY" -m pip install demucs numpy

echo "Téléchargement du modèle et vérification…"
"$PY" - <<'EOF'
import torch
from demucs.pretrained import get_model
m = get_model("htdemucs_6s")
print("Pistes :", ", ".join(m.sources))
print("Carte graphique :", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "non (processeur)")
EOF
echo "IA prête. Relance l'application si elle était ouverte."
