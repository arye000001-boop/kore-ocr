"""Memory of the reader on a heavy scanned (image) PDF at 2x display scaling: how much RAM for which page-cache settings?
Measures the whole process tree (app + WebView2 renderer / GPU / workers), while scrolling and after a pause, and how often
a page the reader is looking at is blurry (low-res preview) or still empty."""
import os, sys, json, time, subprocess, urllib.request, shutil, random
import psutil
from websocket import create_connection
from PIL import Image, ImageDraw, ImageChops
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(sys.argv[1]); OUT = sys.argv[2]; PORT = 9445
PDF = os.path.join(ROOT, "samples", "scan300.pdf"); os.makedirs(os.path.dirname(PDF), exist_ok=True)
def make(n=60):
    rnd = random.Random(7); pages = []
    for k in range(n):
        im = Image.new("RGB", (2480, 3508), (244, 238, 226)); d = ImageDraw.Draw(im)
        for r in range(46):
            y = 260 + r * 66; x = 2200
            while x > 300:
                w = rnd.randint(40, 220); d.rectangle([x - w, y, x, y + 34], fill=(30, 28, 26)); x -= w + rnd.randint(14, 30)
        noise = Image.effect_noise((2480, 3508), 38).convert("RGB")
        pages.append(ImageChops.multiply(im, Image.blend(Image.new("RGB", im.size, (255, 255, 255)), noise, .18)))
    pages[0].save(PDF, save_all=True, append_images=pages[1:], resolution=300.0, quality=78)
make(); print("pdf MB", os.path.getsize(PDF) // 1048576, flush=True)
VARIANTS = [("current", {}), ("dpr1.5", {"dpr": 1.5}), ("lean", {"dpr": 1.5, "maxArea": 9e6, "budget": 20e6, "pages": 4}), ("leaner", {"dpr": 1.25, "maxArea": 7e6, "budget": 14e6, "pages": 4}), ("lean-noahead", {"dpr": 1.5, "maxArea": 9e6, "budget": 20e6, "pages": 4, "ahead": .6})]
class C:
    def __init__(s, ws): s.ws, s.i = ws, 0
    def call(s, m, p=None):
        s.i += 1; s.ws.send(json.dumps({"id": s.i, "method": m, "params": p or {}}))
        while True:
            r = json.loads(s.ws.recv())
            if r.get("id") == s.i: return r.get("result", {})
    def ev(s, js): return s.call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True}).get("result", {}).get("value")
def rss(pid):
    p = psutil.Process(pid); tot = 0
    for x in [p] + p.children(recursive=True):
        try: tot += x.memory_info().rss
        except Exception: pass
    return tot // 1048576
STATE = "(()=>{const d=__kore.getDoc(),s=d.v.sc,r=s.getBoundingClientRect();let sharp=0,low=0,none=0;for(const el of d.v.pgs){const b=el.getBoundingClientRect();if(b.bottom>r.top+30&&b.top<r.bottom-30){const c=el.querySelector(':scope>canvas');if(!c)none++;else if(el._low)low++;else sharp++}}return [sharp,low,none]})()"
lines = []
for name, tune in VARIANTS:
    env = dict(os.environ, KORE_DEBUG_PORT=str(PORT)); shutil.rmtree(os.path.join(ROOT, "data"), ignore_errors=True)
    p = subprocess.Popen([os.path.join(ROOT, "kore-ocr.exe"), PDF], env=env, cwd=ROOT); ws = None; t0 = time.time()
    while time.time() - t0 < 60 and not ws:
        try:
            tabs = [t for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)) if t.get("type") == "page"]
            if tabs: ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=180)
        except Exception: time.sleep(1)
    if not ws: lines.append(f"{name}: could not attach"); p.kill(); continue
    c = C(ws); c.call("Emulation.setDeviceMetricsOverride", {"width": 1700, "height": 950, "deviceScaleFactor": 2, "mobile": False})
    t1 = time.time()
    while time.time() - t1 < 90 and not c.ev("(()=>{const d=__kore.getDoc();return !!(d&&d.loaded&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length)})()"): time.sleep(.2)
    c.ev(f"(()=>{{const V=__kore.V,d=__kore.getDoc();V.tune({json.dumps(tune)});V.releaseAll(d);V.refresh(d,true)}})()"); time.sleep(2)
    peak = 0; sh = lo = no = 0
    for step in range(110):
        c.ev("(()=>{const s=__kore.getDoc().v.sc;s.scrollTop+=520})()"); time.sleep(.16)
        a, b, n = c.ev(STATE) or [0, 0, 0]; sh += a; lo += b; no += n
        if step % 10 == 9: peak = max(peak, rss(p.pid))
    during = rss(p.pid); time.sleep(10); idle = rss(p.pid); tot = max(1, sh + lo + no)
    lines.append(f"{name:13s} peak={peak}MB end={during}MB after-10s-idle={idle}MB | visible pages: sharp {sh*100//tot}% blurry {lo*100//tot}% empty {no*100//tot}%  {json.dumps(tune)}")
    print(lines[-1], flush=True)
    try: ws.close()
    except Exception: pass
    p.kill(); p.wait(); time.sleep(2)
open(f"{OUT}/memtest_img.log", "w", encoding="utf8").write("\n".join(lines))
