"""Synthetic benchmark of the recognition engines (printed as annotations). Not a real-scan benchmark."""
import sys, os, random, subprocess, json, glob
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from rapidfuzz.distance import Levenshtein
root = sys.argv[1]            # dist/KoreOCR
exe = os.path.join(root, "kore-ocr.exe"); tess = os.path.join(root, "engines", "tesseract", "tesseract.exe"); models = os.path.join(root, "models")
corpus = open("ci/corpus.txt", encoding="utf8").read().split("\n"); random.seed(11)
FONTS = [f for f in ["david.ttf", "nrkis.ttf", "miriam.ttf", "arial.ttf", "times.ttf"] if os.path.exists("C:/Windows/Fonts/" + f)]
def page(fontname, size, lines, degrade, hard=False):
    f = ImageFont.truetype("C:/Windows/Fonts/" + fontname, size); W, H = 1500, 80 + int(len(lines) * size * 1.6)
    im = Image.new("L", (W, H), 255); d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        r = l[::-1]; w = d.textlength(r, font=f); d.text((W - 80 - w, 40 + i * size * 1.6), r, font=f, fill=20)
    if degrade:
        im = im.filter(ImageFilter.GaussianBlur(1.4 if hard else 0.9)).rotate(1.3 if hard else 0.6, expand=False, fillcolor=255, resample=Image.BICUBIC)
        px = im.load(); rnd = random.Random(3); amp = 110 if hard else 70
        for _ in range(W * H // (8 if hard else 25)): x, y = rnd.randrange(W), rnd.randrange(H); px[x, y] = max(0, min(255, px[x, y] + rnd.randint(-amp, amp)))
        if hard:
            import io; b = io.BytesIO(); im.save(b, "JPEG", quality=25); im = Image.open(io.BytesIO(b.getvalue())).convert("L")
    return im
def norm(s): return "".join(ch for ch in s if "\u05d0" <= ch <= "\u05ea")
def run_one(path):
    out = {}
    try:
        subprocess.run([exe, "--selftest", path, path + ".txt"], timeout=120)
        out["oneocr"] = open(path + ".txt", encoding="utf8").read()
    except Exception as e: out["oneocr"] = ""
    for lang in ("heb4", "DictaRashi"):
        try: out["tess:" + lang] = subprocess.run([tess, path, "stdout", "-l", lang, "--psm", "3", "--tessdata-dir", models], capture_output=True, timeout=180, encoding="utf8").stdout
        except Exception as e: out["tess:" + lang] = ""
    return out
scores = {}; n = 0
for fi, fn in enumerate(FONTS):
    for size, degrade, hard, label in ((38, False, False, "clean"), (22, True, False, "small+noisy"), (17, True, True, "hard")):
        lines = random.sample(corpus, 10); im = page(fn, size, lines, degrade, hard); p = f"bench_{fi}_{size}.png"; ; im.save(p)
        ref = norm("".join(lines)); res = run_one(p)
        for eng, txt in res.items():
            hyp = norm(txt); cer = Levenshtein.distance(ref, hyp) / max(1, len(ref))
            scores.setdefault((label, eng), []).append(cer)
for (label, eng), v in sorted(scores.items()):
    print(f"{label:12s} {eng:18s} CER={sum(v)/len(v)*100:5.1f}%  (n={len(v)}, best={min(v)*100:.1f}% worst={max(v)*100:.1f}%)")
print("fonts:", FONTS)
