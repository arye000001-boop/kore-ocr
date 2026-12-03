"""End-to-end test of the REAL app (WebView2 + native engines) driven over the DevTools protocol."""
import os, sys, json, time, subprocess, base64, urllib.request, shutil, glob
from websocket import create_connection
from rapidfuzz.distance import Levenshtein
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(sys.argv[1]); OUT = sys.argv[2]; os.makedirs(OUT, exist_ok=True)
EXE = os.path.join(ROOT, "kore-ocr.exe"); PORT = 9333
SAMPLES = os.path.join(ROOT, "samples"); os.makedirs(SAMPLES, exist_ok=True)
for f in ["ui/sample.pdf"] + glob.glob("ci/rashi/*.png"): shutil.copy(f, SAMPLES)
log = []
def say(*a):
    m = " ".join(str(x) for x in a); log.append(m); print(m, flush=True)

class App:
    def __init__(self, args=(), root=ROOT):
        env = dict(os.environ, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={PORT} --remote-allow-origins=*")
        self.p = subprocess.Popen([os.path.join(root, "kore-ocr.exe"), *args], env=env, cwd=root)
        t0 = time.time(); self.ws = None
        while time.time() - t0 < 60 and not self.ws:
            try:
                tabs = [t for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)) if t.get("type") == "page"]
                if tabs: self.ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=180)
            except Exception: time.sleep(1)
        if not self.ws:
            diag = [f"alive={self.p.poll() is None}"]
            try: diag.append(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/version", timeout=3).read().decode()[:160])
            except Exception as e: diag.append("version: " + str(e)[:100])
            try: diag.append(subprocess.run("netstat -ano | findstr :" + str(PORT), shell=True, capture_output=True, text=True).stdout[:200])
            except Exception: pass
            diag.append("data: " + str(os.path.isdir(os.path.join(root, "data"))))
            raise RuntimeError("could not attach to the app window: " + " | ".join(diag))
        self.id = 0; self.errs = []
        self.call("Runtime.enable"); self.call("Page.enable")
    def call(self, m, params=None):
        self.id += 1; self.ws.send(json.dumps({"id": self.id, "method": m, "params": params or {}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == self.id: return r
            if r.get("method") == "Runtime.exceptionThrown": self.errs.append(str(r["params"]["exceptionDetails"].get("exception", {}).get("description", ""))[:200])
    def ev(self, js):
        r = self.call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True})
        res = r.get("result", {})
        if "exceptionDetails" in res: return "JSERR: " + str(res["exceptionDetails"].get("exception", {}).get("description", res["exceptionDetails"].get("text")))[:300]
        return res.get("result", {}).get("value")
    def wait(self, js, t=60, step=0.5):
        t0 = time.time()
        while time.time() - t0 < t:
            v = self.ev(js)
            if v and not str(v).startswith("JSERR"): return v
            time.sleep(step)
        return None
    def shot(self, name):
        r = self.call("Page.captureScreenshot", {"format": "png"}); open(f"{OUT}/{name}.png", "wb").write(base64.b64decode(r["result"]["data"]))
    def key(self, code, vk):
        for t in ("keyDown", "keyUp"): self.call("Input.dispatchKeyEvent", {"type": t, "key": code, "code": code, "windowsVirtualKeyCode": vk})
    def close(self):
        try: self.ws.close()
        except Exception: pass
        self.p.kill(); self.p.wait(); time.sleep(1.5)

def run_ocr(app, script, label):
    app.ev(f"document.querySelector('#scriptSeg [data-v=\"{script}\"]').click()")
    app.ev("document.querySelector('#modeSeg2 [data-v=\"ocr\"]').click()")
    t0 = time.time(); app.ev("document.querySelector('#runAll').click()")
    time.sleep(1); app.wait("!__kore.busy()", 240)
    return round(time.time() - t0, 1)
def page_text(app):
    return app.ev("document.querySelector('#text').value") or ""
def norm(s): return "".join(c for c in s if "\u05d0" <= c <= "\u05ea")

def step(name):
    def deco(f):
        try: f()
        except Exception as e: say(f"[{name}] EXCEPTION {type(e).__name__}: {str(e)[:200]}")
        return f
    return deco

try: app = App([os.path.join(SAMPLES, "sample.pdf")])
except Exception as e:
    say("[attach] FAILED:", e); open(f"{OUT}/e2e.log", "w", encoding="utf8").write("\n".join(log)); sys.exit(0)
@step("start")
def _():
    say("[start] tauri:", app.ev("!!window.__TAURI__"), "| engines:", app.ev("JSON.stringify(__kore.avail())"), "| oneocr how:", app.ev("__kore.how()"), "| err:", (app.ev("__kore.err()") or "")[:160])
    ok = app.wait("document.querySelectorAll('.pg').length>=3 && document.querySelectorAll('.pg>canvas').length>=2", 40)
    say("[open-from-path] pages:", app.ev("document.querySelectorAll('.pg').length"), "canvases:", app.ev("document.querySelectorAll('.pg>canvas').length"), "title:", app.ev("document.querySelector('.tab[aria-selected=true] .n').textContent"))
    app.shot("1-pdf")
@step("arrows")
def _():
    p0 = app.ev("document.querySelector('#pageIn').value"); app.key("ArrowLeft", 37); time.sleep(1); p1 = app.ev("document.querySelector('#pageIn').value"); app.key("ArrowRight", 39); time.sleep(1); p2 = app.ev("document.querySelector('#pageIn').value")
    say("[arrows] start", p0, "left->", p1, "right->", p2)
@step("ocr-heb")
def _():
    sec = run_ocr(app, "heb", "heb")
    say("[ocr-heb] seconds:", sec, "| status:", app.ev("document.querySelector('#statusText').textContent"), "| engine:", app.ev("__kore.getDoc().pages[0].result&&__kore.getDoc().pages[0].result.engine"), "| conf:", app.ev("__kore.getDoc().pages[0].result&&__kore.getDoc().pages[0].result.conf"), "| text:", page_text(app)[:90].replace("\n", " / "))
    app.ev("document.querySelector('#ovToggle').click()"); time.sleep(1.5); app.shot("2-overlay")
@step("region")
def _():
    n0 = app.ev("__kore.getDoc().pages[0].result.lines.length"); app.ev("__kore.region(0,{x0:.05,y0:.05,x1:.95,y1:.3})")
    time.sleep(6); say("[region] lines before/after:", n0, app.ev("__kore.getDoc().pages[0].result.lines.length"))
@step("spdf")
def _(): say("[searchable-pdf]", app.ev("__kore.spdfTest().then(r=>JSON.stringify(r))"))
@step("rashi")
def _():
    for name in ("002_p3.png", "003_p1.png", "004_p1.png"):
        ref = norm(open(f"ci/rashi/{name}.txt", encoding="utf8").read())
        app.ev(f"__kore.openPaths([{json.dumps(os.path.join(SAMPLES, name))}])"); app.wait("__kore.getDoc().loaded&&__kore.getDoc().pages.length>0", 30)
        for script in ("rashi", "mixed", "heb"):
            app.ev("document.querySelector('#text').value=''; __kore.getDoc().text=''; __kore.getDoc().edited=false;")
            sec = run_ocr(app, script, name); txt = page_text(app); cer = Levenshtein.distance(ref, norm(txt)) / max(1, len(ref))
            say(f"[rashi:{name}:{script}] CER={cer*100:.1f}% chars={len(norm(txt))}/{len(ref)} sec={sec} status={app.ev('document.querySelector(\"#statusText\").textContent')[:70]!r}")
        if name == "002_p3.png": app.ev("document.querySelector('#scriptSeg [data-v=\"rashi\"]').click()"); app.shot("3-rashi")
@step("compact")
def _():
    app.ev("__kore.cfg.dens='compact'; __kore.applyTheme(); 1"); time.sleep(1); app.shot("4-compact"); app.ev("__kore.cfg.dens='normal'; __kore.applyTheme(); 1")
@step("library")
def _():
    app.ev("document.querySelector('[data-screen=library]').click()"); time.sleep(1.5)
    app.ev(f"(()=>{{const i=document.querySelector('#lpath'); i.value={json.dumps(SAMPLES)}; i.dispatchEvent(new KeyboardEvent('keydown',{{key:'Enter'}}))}})()"); time.sleep(2)
    say("[library] status:", app.ev("document.querySelector('#lstat').textContent"), "| rows:", app.ev("document.querySelectorAll('#llist .row').length"), "| names:", app.ev("[...document.querySelectorAll('#llist .row .t')].map(x=>x.textContent).join(', ')"))
    app.shot("5-library")
    app.ev("document.querySelector('#lview').click()"); time.sleep(5); app.shot("6-library-grid"); app.ev("document.querySelector('#lview').click()")
    app.ev("(()=>{const q=document.querySelector('#lq'); q.value='002_p3'; q.dispatchEvent(new Event('input'))})()"); time.sleep(4)
    say("[library-search] status:", app.ev("document.querySelector('#lstat').textContent"), "| rows:", app.ev("document.querySelectorAll('#llist .row').length"))
    app.ev("document.querySelector('#lq').value=''; document.querySelector('#lq').dispatchEvent(new Event('input'))")
    app.ev("document.querySelector('[data-screen=ocr]').click()"); time.sleep(1)
@step("session-save")
def _():
    time.sleep(2.5); f = os.path.join(ROOT, "data", "store", "session.json"); say("[session-file] exists:", os.path.exists(f), "| tabs:", len(json.load(open(f, encoding="utf8"))["tabs"]) if os.path.exists(f) else "-", "| res files:", len(glob.glob(os.path.join(ROOT, "data", "store", "res_*.json"))))
say("[js-errors]", app.errs[:5]); app.close()
# restart: tabs, page, text and OCR results must come back
app2 = App([])
@step("restore")
def _():
    app2.wait("__kore.docs.length>0", 30); time.sleep(4)
    say("[restore] tabs:", app2.ev("__kore.docs.length"), "| active:", app2.ev("__kore.getDoc()&&__kore.getDoc().name"), "| pages with results:", app2.ev("__kore.getDoc()&&__kore.getDoc().pages.filter(p=>p.result).length"), "| text chars:", len(page_text(app2)))
    app2.ev("document.querySelector('.tab:first-child').click()"); time.sleep(4)
    say("[restore-first-tab]", app2.ev("__kore.getDoc().name"), "| pages:", app2.ev("__kore.getDoc().pages.length"), "| results:", app2.ev("__kore.getDoc().pages.filter(p=>p.result).length"), "| canvases:", app2.ev("document.querySelectorAll('.pg>canvas').length"))
    app2.shot("7-restored")
@step("minimize-restore")
def _():
    app2.ev("document.querySelectorAll('.pg>canvas').forEach(c=>{c.width=c.width})"); time.sleep(.5)  # simulate blank canvases
    app2.ev("window.dispatchEvent(new Event('focus'))"); time.sleep(3)
    blank = app2.ev("[...document.querySelectorAll('.pg>canvas')].filter(c=>{const g=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<g.length;i+=4000)if(g[i]<250)n++;return n===0}).length")
    say("[blank-canvas-recovery] still blank after focus:", blank)
app2.close()
# Hebrew / accented folder names
for folder in ("עברית בדיקה", "café test"):
    try:
        dst = os.path.join(os.environ.get("RUNNER_TEMP", "."), folder); shutil.rmtree(dst, ignore_errors=True); shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns("data", "samples"))
        a = App([], root=dst); time.sleep(8)
        say(f"[path:{folder}] oneocr how:", a.ev("__kore.how()"), "| available:", a.ev("__kore.avail().oneocr"), "| err:", (a.ev("__kore.err()") or "")[:140]); a.close()
    except Exception as e: say(f"[path:{folder}] EXCEPTION {e}")
open(f"{OUT}/e2e.log", "w", encoding="utf8").write("\n".join(log))
