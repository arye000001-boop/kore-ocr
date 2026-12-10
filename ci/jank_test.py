"""A page that draws one huge picture many times (a real-world scan export): how long until the page is sharp, and does the UI freeze meanwhile?"""
import os, sys, json, time, subprocess, urllib.request, shutil
import psutil
from websocket import create_connection
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(sys.argv[1]); OUT = sys.argv[2]; PORT = 9446
PDF = os.path.join(ROOT, "samples", "strips.pdf"); IMG = os.path.join(ROOT, "samples", "huge.jpg")
os.makedirs(os.path.dirname(PDF), exist_ok=True)
W, H = 6414, 8348
im = Image.new("L", (W, H), 245); d = ImageDraw.Draw(im)
for r in range(120):
    y = 400 + r * 62; x = W - 500
    while x > 500:
        w = 60 + (r * 37 + x) % 300; d.rectangle([x - w, y, x, y + 40], fill=30); x -= w + 30
im = Image.blend(im, Image.effect_noise((W, H), 25), .08); im.save(IMG, quality=60)
c = canvas.Canvas(PDF, pagesize=(595, 842))
for page in range(6):
    n = 52 if page in (0, 3) else 1
    sh = 800.0 / n
    for k in range(n):
        c.saveState(); p = c.beginPath(); p.rect(20, 21 + k * sh, 555, sh); c.clipPath(p, stroke=0, fill=0)
        c.drawImage(IMG, 20, 21, 555, 800); c.restoreState()
    c.showPage()
c.save(); print("pdf MB", os.path.getsize(PDF) // 1048576, flush=True)
class C:
    def __init__(s, ws): s.ws, s.i = ws, 0
    def call(s, m, p=None):
        s.i += 1; s.ws.send(json.dumps({"id": s.i, "method": m, "params": p or {}}))
        while True:
            r = json.loads(s.ws.recv())
            if r.get("id") == s.i: return r.get("result", {})
    def ev(s, js): return s.call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True}).get("result", {}).get("value")
def rss(pid):
    p = psutil.Process(pid); t = 0
    for x in [p] + p.children(recursive=True):
        try: t += x.memory_info().rss
        except Exception: pass
    return t // 1048576
MEASURE = """(async(idx)=>{const V=__kore.V,d=__kore.getDoc();window.__g=[];let last=performance.now(),run=true;(function f(){const n=performance.now();window.__g.push(n-last);last=n;if(run)requestAnimationFrame(f)})();
V.releaseAll(d);d.pages[idx].heavy=false;V.goTo(d,idx);const t=performance.now();V.refresh(d,true);
while(performance.now()-t<25000){const el=d.v.pgs[idx];if(el._cv&&!el._low)break;await new Promise(r=>setTimeout(r,40))}
const el0=d.v.pgs[idx];const dt=performance.now()-t;run=false;await new Promise(r=>setTimeout(r,100));return {state:[d.loaded,!!d.v,d.pages.length,el0.className,!!el0._cv,el0._low,el0._fail,el0.offsetHeight,d.v.sc.clientHeight,d.v.el.className],sharp_ms:Math.round(dt),max_frame_gap_ms:Math.round(Math.max(...__g)),frames_over_100ms:__g.filter(x=>x>100).length}})(%d)"""
lines = []
for name, popts in [("default (worker decode)", {}), ("main-thread decode", {"isOffscreenCanvasSupported": False})]:
    env = dict(os.environ, KORE_DEBUG_PORT=str(PORT)); shutil.rmtree(os.path.join(ROOT, "data"), ignore_errors=True)
    p = subprocess.Popen([os.path.join(ROOT, "kore-ocr.exe"), PDF], env=env, cwd=ROOT); ws = None; t0 = time.time()
    while time.time() - t0 < 60 and not ws:
        try:
            tabs = [t for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)) if t.get("type") == "page"]
            if tabs: ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=240)
        except Exception: time.sleep(1)
    if not ws: lines.append(f"{name}: could not attach"); p.kill(); continue
    c = C(ws); c.call("Emulation.setDeviceMetricsOverride", {"width": 1700, "height": 950, "deviceScaleFactor": 2, "mobile": False})
    t1 = time.time()
    while time.time() - t1 < 120 and not c.ev("(()=>{const d=__kore.getDoc();return !!(d&&d.loaded&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length)})()"): time.sleep(.2)
    c.ev(f"(async()=>{{window.__koreOpts={json.dumps(popts)};await __kore.getDoc().reopen()}})()"); time.sleep(2)
    res = {}; print('loaded?', c.ev("(()=>{const d=__kore.getDoc();return JSON.stringify([d&&d.loaded,d&&d.kind,d&&d.pages&&d.pages.length,document.title])})()"), flush=True)
    try:
        import base64; open(f'{OUT}/jank-{name[:4]}.png','wb').write(base64.b64decode(c.call('Page.captureScreenshot',{'format':'png'})['data']))
    except Exception as e: print('shot failed', e)
    for idx in (0, 1, 3):
        res[f"page{idx + 1}"] = c.ev(MEASURE % idx); time.sleep(1)
    lines.append(f"{name:24s} {json.dumps(res)} RSS={rss(p.pid)}MB"); print(lines[-1], flush=True)
    try: ws.close()
    except Exception: pass
    p.kill(); p.wait(); time.sleep(2)
open(f"{OUT}/jank.log", "w", encoding="utf8").write("\n".join(lines))
