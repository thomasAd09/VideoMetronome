"""Essai de l'application fabriquée (lancé par GitHub après la fabrication) :
démarre l'app, attend qu'elle ait téléchargé ses outils, installe les modules,
filme une fausse prise et l'exporte, ajoute un vrai morceau YouTube
(si YouTube veut bien : il bloque souvent les serveurs de GitHub), puis l'arrête.

  python outils-build/essai.py <chemin de l'exécutable>
"""
import json, os, subprocess, sys, tempfile, time, urllib.request

PORT = 8770
BASE = f"http://127.0.0.1:{PORT}"


def get(path, data=None, method=None):
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def wait_job(jid, limit):
    for _ in range(limit):
        j = get("/api/job/" + jid)
        if j["state"] != "running":
            return j
        time.sleep(2)
    raise SystemExit("tâche trop longue : " + json.dumps(j, ensure_ascii=False))


def main():
    exe = sys.argv[1]
    data = tempfile.mkdtemp(prefix="vm-essai-")
    env = dict(os.environ, VM_DATA=data, VM_RECORDINGS=os.path.join(data, "videos"))
    p = subprocess.Popen([exe, "--port", str(PORT), "--no-browser", "--no-gui"], env=env)
    try:
        for _ in range(60):
            try:
                print("ping :", get("/api/ping"))
                break
            except OSError:
                time.sleep(1)
        else:
            raise SystemExit("l'application ne répond pas")
        for _ in range(300):
            t = get("/api/tools")
            if t["ready"] and not t["job"]:
                break
            if t.get("error"):
                raise SystemExit("outils : " + t["error"])
            time.sleep(2)
        print("outils :", t["tools"])
        assert all(t["tools"].values()), t
        for page in ("/", "/modules.html", "/vm.js", "/base.css"):
            with urllib.request.urlopen(BASE + page, timeout=10) as r:
                assert r.status == 200 and r.read(), page
        for m in ("pistes", "boucle", "tonalite", "jam", "outils", "enregistrer"):
            get(f"/api/modules/{m}/install", b"{}", "POST")
        print("modules :", [m["id"] for m in get("/api/modules")])
        print("IA :", get("/api/separation"))
        print("dossier vidéos :", get("/api/recordings"))
        # une prise filmée (fabriquée avec le ffmpeg téléchargé), montée et exportée en MP4
        take = os.path.join(data, "prise.webm")
        subprocess.run([t["tools"]["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=d=3:s=320x240",
                        "-f", "lavfi", "-i", "sine=d=3", "-c:v", "libvpx", "-c:a", "libopus", take], check=True)
        with open(take, "rb") as f:
            req = urllib.request.Request(BASE + "/api/takes", data=f.read(), method="POST",
                                         headers={"Content-Type": "video/webm", "X-Take-Meta": "{}"})
        with urllib.request.urlopen(req, timeout=60) as r:
            tk = json.load(r)
        print("prise :", tk["id"], tk["duration"], "s")
        assert 2.5 < tk["duration"] < 3.5, tk
        r = get(f"/api/takes/{tk['id']}/export", json.dumps(
            {"segments": [[0.5, 2.5]], "mode": "joined", "name": "essai", "delete": True}).encode(), "POST")
        j = wait_job(r["job"], 60)
        print("export :", j["state"], j.get("files"))
        assert j["state"] == "done" and os.path.getsize(j["files"][0]) > 1000, j
        r = get("/api/add", json.dumps({"url": "https://www.youtube.com/watch?v=jNQXAC9IVRw"}).encode(), "POST")
        j = wait_job(r["job"], 120)
        # YouTube bloque parfois les serveurs de GitHub : on le signale sans faire échouer l'essai
        print("ajout d'un morceau :", j["state"], j.get("message"), (j.get("song") or {}).get("bpm"))
        print("ESSAI RÉUSSI")
    finally:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
        with open(os.path.join(data, "journal.txt"), encoding="utf-8", errors="replace") if os.path.exists(
                os.path.join(data, "journal.txt")) else open(os.devnull) as f:
            print("--- journal de l'app ---\n" + f.read()[-4000:])


if __name__ == "__main__":
    main()
