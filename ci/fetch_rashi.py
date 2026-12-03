"""Real Rashi pages with line transcriptions from the public DICTA test set (fetched at CI time, not stored in the repo)."""
import json, os, sys, urllib.request
tok = os.environ.get("GH_TOKEN", ""); base = "https://api.github.com/repos/Dicta-Israel-Center-for-Text-Analysis/dicta_ocr/contents/test-set/"
def get(p):
    r = urllib.request.Request(base + p, headers={"Authorization": "Bearer " + tok, "Accept": "application/vnd.github.raw"} if tok else {"Accept": "application/vnd.github.raw"})
    return urllib.request.urlopen(r, timeout=60).read()
os.makedirs("ci/rashi", exist_ok=True)
lines = json.loads(get("lines.json").decode("utf8"))
for name in ("002_p3.png", "003_p1.png", "004_p1.png"):
    open("ci/rashi/" + name, "wb").write(get("images/" + name))
    ref = "\n".join(l["text"] for l in sorted((l for l in lines if l["image"] == name), key=lambda l: l["line"]))
    open("ci/rashi/" + name + ".txt", "w", encoding="utf8").write(ref)
print("fetched", os.listdir("ci/rashi"))
