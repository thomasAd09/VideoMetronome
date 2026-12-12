#!/usr/bin/env bash
# Crée sur le bureau Windows un raccourci « Vidéo + métronome » qui lance l'application.
# À lancer une fois depuis WSL : bash creer-raccourci.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DISTRO="${WSL_DISTRO_NAME:?Ce script se lance depuis WSL (Ubuntu…)}"
cd /mnt/c
powershell.exe -NoProfile -Command "
\$desk = [Environment]::GetFolderPath('Desktop')
\$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path \$desk 'Vidéo + métronome.lnk'))
\$s.TargetPath = 'C:\Windows\System32\wsl.exe'
\$s.Arguments = '-d $DISTRO -- bash \"$HERE/lancer.sh\"'
\$s.WindowStyle = 7
\$s.Description = 'Lecteur vidéo + métronome'
\$s.Save()
Write-Output ('Raccourci créé : ' + (Join-Path \$desk 'Vidéo + métronome.lnk'))
"
