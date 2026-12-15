#!/usr/bin/env python3
"""Sépare un morceau en pistes (batterie, basse, chant, guitare, piano, reste) avec Demucs.

S'exécute avec le Python de l'environnement IA (installé depuis l'encart Pistes) :
  <python de l'IA> separer.py <vidéo.mp4> <dossier de sortie>      (VM_FFMPEG = chemin de ffmpeg)

Écrit <dossier>/<piste>.m4a pour chaque piste. Sur la sortie standard :
  MSG <texte>        étape en cours
  PROGRESS <0-100>   avancement du calcul
Le serveur (serveur.py) lance ce script et relaie ces lignes à la page.
On lit et on écrit l'audio avec ffmpeg (pas avec torchaudio, dont les entrées/sorties
dépendent des versions).
"""
import os, subprocess, sys, types

SR = 44100
FFMPEG = os.environ.get("VM_FFMPEG") or "ffmpeg"
MODEL = "htdemucs_6s"


def say(kind, text):
    print(kind, text, flush=True)


def load_audio(path):
    import numpy as np
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "2", "-ar", str(SR),
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()   # [2, N]


def save_m4a(path, data):
    import numpy as np
    pcm = np.ascontiguousarray(np.clip(data, -1, 1).T, dtype=np.float32).tobytes()
    tmp = path + ".part.m4a"
    subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", tmp],
                   input=pcm, check=True)
    os.replace(tmp, path)


def report_progress():
    """Remplace la barre tqdm de Demucs par des lignes PROGRESS lisibles par le serveur."""
    import demucs.apply

    def tqdm(iterable, **_):
        items = list(iterable)
        for i, x in enumerate(items):
            say("PROGRESS", round(100 * i / max(1, len(items))))
            yield x
        say("PROGRESS", 100)
    demucs.apply.tqdm = types.SimpleNamespace(tqdm=tqdm)


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, out = sys.argv[1], sys.argv[2]
    say("MSG", "Chargement de l'IA…")
    import torch
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    report_progress()

    mps = getattr(torch.backends, "mps", None)
    device = "cuda" if torch.cuda.is_available() else "mps" if mps and mps.is_available() else "cpu"
    model = get_model(MODEL)      # téléchargé une seule fois (~80 Mo) dans TORCH_HOME (ou ~/.cache/torch)
    model.eval()

    say("MSG", "Lecture de l'audio…")
    wav = torch.from_numpy(load_audio(src))
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    say("MSG", "Séparation des pistes" + {"cuda": " (carte graphique)…", "mps": " (puce Apple)…"}.get(device, " (processeur, c'est plus long)…"))
    with torch.no_grad():
        stems = apply_model(model, ((wav - mean) / std)[None], device=device, shifts=1,
                            split=True, overlap=0.25, progress=True)[0]
    stems = (stems * std + mean).cpu().numpy()

    say("MSG", "Enregistrement des pistes…")
    os.makedirs(out, exist_ok=True)
    for name, data in zip(model.sources, stems):
        save_m4a(os.path.join(out, name + ".m4a"), data)
    say("DONE", ",".join(model.sources))


if __name__ == "__main__":
    main()
