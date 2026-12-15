"""Application autonome (Windows .exe, Mac .app) : le serveur, la page dans le navigateur,
et une petite fenêtre pour savoir que ça tourne (la fermer arrête l'application).

Options : --port 8765, --no-browser, --no-gui (sans fenêtre, pour les tests).
"""
import json, os, sys, time, traceback, urllib.request


def arg(name, default=None):
    a = sys.argv[1:]
    return a[a.index(name) + 1] if name in a and a.index(name) + 1 < len(a) else default


def main():
    import plateforme
    if plateforme.FROZEN or sys.stdout is None:   # pas de console : tout va dans un journal
        log = open(os.path.join(plateforme.DATA, "journal.txt"), "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
        print(f"\n--- {time.strftime('%Y-%m-%d %H:%M:%S')} démarrage")
    import serveur
    port = int(arg("--port", os.environ.get("VM_PORT", "8765")))
    gui, browser = "--no-gui" not in sys.argv, "--no-browser" not in sys.argv
    url = f"http://localhost:{port}/"
    if serveur.already_running(port):            # déjà lancée : on rouvre juste la page
        if browser:
            plateforme.open_url(url)
        return
    try:
        serveur.start(port)
    except OSError as e:
        msg = f"Impossible de démarrer sur le port {port} : il est utilisé par un autre logiciel.\n({e})"
        print(msg)
        if gui:
            try:
                import tkinter, tkinter.messagebox
                tkinter.Tk().withdraw()
                tkinter.messagebox.showerror("Vidéo + métronome", msg)
            except Exception:
                pass
        sys.exit(1)
    print(f"Vidéo + métronome {serveur.VERSION} : {url} (données : {plateforme.DATA})")
    if browser:
        plateforme.open_url(url)
    if gui:
        try:
            return window(port, url)
        except Exception:
            traceback.print_exc()     # pas d'interface graphique : on continue sans fenêtre
    while True:
        time.sleep(3600)


def window(port, url):
    import tkinter as tk
    import plateforme
    root = tk.Tk()
    root.title("Vidéo + métronome")
    root.resizable(False, False)
    box = tk.Frame(root, padx=22, pady=16)
    box.pack()
    tk.Label(box, text="Vidéo + métronome", font=("TkDefaultFont", 15, "bold")).pack(anchor="w")
    state = tk.StringVar(value="Démarrage…")
    tk.Label(box, textvariable=state, justify="left", wraplength=360).pack(anchor="w", pady=(6, 10))
    row = tk.Frame(box)
    row.pack(anchor="w")
    tk.Button(row, text="Ouvrir dans le navigateur", command=lambda: plateforme.open_url(url)).pack(side="left")
    tk.Button(row, text="Quitter", command=root.destroy).pack(side="left", padx=(10, 0))
    tk.Label(box, text="Laisse cette fenêtre ouverte pendant que tu joues :\nla fermer arrête l'application.",
             justify="left", fg="#666").pack(anchor="w", pady=(12, 0))

    def get(path):
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=2) as r:
            return json.load(r)

    def poll():
        try:
            t = get("/api/tools")
            if t.get("job"):
                j = get("/api/job/" + t["job"])
                state.set("Préparation (une seule fois) : " + j.get("message", "…"))
            elif t.get("error"):
                state.set("⚠ " + t["error"])
            elif not t.get("ready"):
                state.set("Il manque : " + ", ".join(t.get("missing", [])) + ". Relance l'application.")
            else:
                state.set(f"Prêt : {url}")
        except Exception:
            state.set(f"Démarrage… ({url})")
        root.after(1000, poll)

    if plateforme.MAC:   # Mac : un double-clic sur l'app déjà ouverte rouvre la page
        root.createcommand("tk::mac::ReopenApplication", lambda *a: plateforme.open_url(url))
        root.createcommand("tk::mac::Quit", root.destroy)
    root.protocol("WM_DELETE_WINDOW", root.destroy)
    poll()
    root.mainloop()


if __name__ == "__main__":
    main()
