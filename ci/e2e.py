"""End-to-end test of the REAL app (WebView2 + native engines) driven over the DevTools protocol."""
import os, sys, json, time, subprocess, base64, urllib.request, shutil, glob, random
import psutil
from websocket import create_connection
from rapidfuzz.distance import Levenshtein
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(sys.argv[1]); OUT = sys.argv[2]; os.makedirs(OUT, exist_ok=True)
PORT = 9333; SAMPLES = os.path.join(ROOT, "samples"); os.makedirs(SAMPLES, exist_ok=True)
for f in ["ui/sample.pdf"] + glob.glob("ci/rashi/*.png") + glob.glob("ci/docs/*.pdf"): shutil.copy(f, SAMPLES)
SP = lambda n: os.path.join(SAMPLES, n)
log = []
def say(*a):
    m = " ".join(str(x) for x in a); log.append(m); print(m, flush=True)

class App:
    def __init__(self, args=(), root=ROOT):
        env = dict(os.environ, KORE_DEBUG_PORT=str(PORT)); self.root = root
        self.p = subprocess.Popen([os.path.join(root, "kore-ocr.exe"), *args], env=env, cwd=root)
        t0 = time.time(); self.ws = None
        while time.time() - t0 < 60 and not self.ws:
            try:
                tabs = [t for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)) if t.get("type") == "page"]
                if tabs: self.ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=240)
            except Exception: time.sleep(1)
        if not self.ws:
            try: self.p.kill()
            except Exception: pass
            raise RuntimeError("could not attach to the app window")
        self.id = 0; self.errs = []
        self.call("Runtime.enable"); self.call("Page.enable")
    def call(self, m, params=None):
        self.id += 1; self.ws.send(json.dumps({"id": self.id, "method": m, "params": params or {}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == self.id: return r
            if r.get("method") == "Runtime.exceptionThrown": self.errs.append(str(r["params"]["exceptionDetails"].get("exception", {}).get("description", ""))[:240])
    def ev(self, js):
        r = self.call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True}); res = r.get("result", {})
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
    def click(self, x, y, n=1):
        for c in range(1, n + 1):
            for t in ("mousePressed", "mouseReleased"): self.call("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": "left", "clickCount": c})
            time.sleep(0.05)
    def rss(self):
        try:
            p = psutil.Process(self.p.pid); tot = 0; by = {}
            for x in [p] + p.children(recursive=True):
                try: m = x.memory_info().rss; tot += m; by[x.name()] = by.get(x.name(), 0) + m
                except Exception: pass
            top = sorted(by.items(), key=lambda kv: -kv[1])[:3]
            parts = ', '.join(k.replace('.exe', '') + '=' + str(v // 1048576) for k, v in top)
            return str(tot // 1048576) + 'MB total (' + parts + ')'
        except Exception as e: return "?" + str(e)[:40]
    def close(self, graceful=False):
        try:
            if graceful: self.ev("window.__TAURI__.window.getCurrentWindow().close()"); self.p.wait(timeout=25)
        except Exception: pass
        try: self.ws.close()
        except Exception: pass
        try: self.p.kill(); self.p.wait(timeout=10)
        except Exception: pass
        time.sleep(1.5)

def step(name):
    def deco(f):
        try: f()
        except Exception as e: say(f"[{name}] EXCEPTION {type(e).__name__}: {str(e)[:220]}")
        return f
    return deco
def norm(s): return "".join(c for c in s if "\u05d0" <= c <= "\u05ea")
def run_ocr(app, script):
    app.ev(f"document.querySelector('#scriptSeg [data-v=\"{script}\"]').click()"); app.ev("document.querySelector('#modeSeg2 [data-v=\"ocr\"]').click()")
    t0 = time.time(); app.ev("document.querySelector('#runAll').click()"); time.sleep(1); app.wait("!__kore.busy()", 240); return round(time.time() - t0, 1)
VIS = "(()=>{const d=__kore.getDoc(),s=d.v.sc,r=s.getBoundingClientRect();let vis=0,ok=0;d.v.pgs.forEach(el=>{const b=el.getBoundingClientRect();if(b.bottom>r.top+20&&b.top<r.bottom-20){vis++;if(el.querySelector(':scope>canvas'))ok++}});return JSON.stringify({vis,ok,canvases:document.querySelectorAll('.pg>canvas').length})})()"

app = App([SP("sample.pdf")])
@step("start")
def _():
    app.wait("document.querySelectorAll('.pg>canvas').length>=2", 40)
    say("[start] tauri:", app.ev("!!window.__TAURI__"), "| pages:", app.ev("document.querySelectorAll('.dv:not(.off) .pg').length"), "canvases:", app.ev("document.querySelectorAll('.pg>canvas').length"), "| OCR panel hidden by default:", app.ev("document.querySelector('#textCard').hidden"), "| rss:", app.rss())
    c = app.ev("(()=>{const c=document.querySelector('.pg>canvas'),el=c.parentElement;return JSON.stringify({canvasW:c.width,cssW:el.clientWidth,dpr:devicePixelRatio})})()"); say("[sharpness] canvas vs css width:", c)
    app.shot("01-pdf")
@step("arrows")
def _():
    p0 = app.ev("document.querySelector('#pageIn').value"); app.key("ArrowLeft", 37); time.sleep(1); p1 = app.ev("document.querySelector('#pageIn').value"); app.key("ArrowRight", 39); time.sleep(1)
    say("[arrows] start", p0, "left->", p1, "right->", app.ev("document.querySelector('#pageIn').value"))
@step("ocr-heb")
def _():
    sec = run_ocr(app, "heb"); r = app.ev("(()=>{const p=__kore.getDoc().pages[0].result;return p?p.engine+'/'+p.conf:null})()")
    say("[ocr-heb] seconds:", sec, "| engine/conf:", r, "| panel opened by run:", app.ev("!document.querySelector('#textCard').hidden"), "| text:", (app.ev("document.querySelector('#text').value") or "")[:80].replace("\n", " / "), "| rss:", app.rss())
    app.ev("__kore.S.trimPool()"); time.sleep(1); say("[rss after trim]", app.rss())
    app.ev("document.querySelector('#ovToggle').click()"); time.sleep(1.5); app.shot("02-overlay")
@step("region")
def _():
    n0 = app.ev("__kore.getDoc().pages[0].result.lines.length"); app.ev("__kore.region(0,{x0:.05,y0:.05,x1:.95,y1:.3})"); time.sleep(6); say("[region] lines before/after:", n0, app.ev("__kore.getDoc().pages[0].result.lines.length"))
@step("spdf")
def _(): say("[searchable-pdf]", app.ev("__kore.spdfTest().then(r=>JSON.stringify(r))"))
@step("rashi")
def _():
    for name in ("002_p3.png", "003_p1.png", "004_p1.png"):
        ref = norm(open(f"ci/rashi/{name}.txt", encoding="utf8").read())
        app.ev(f"__kore.openPaths([{json.dumps(SP(name))}])"); app.wait("__kore.getDoc().name==={json.dumps(name)}&&__kore.getDoc().loaded&&__kore.getDoc().pages.length>0".replace("{json.dumps(name)}", json.dumps(name)), 40)
        for script in ("rashi", "mixed", "heb"):
            app.ev("document.querySelector('#text').value=''; __kore.getDoc().text=''; __kore.getDoc().edited=false;")
            sec = run_ocr(app, script); txt = app.ev("document.querySelector('#text').value") or ""; cer = Levenshtein.distance(ref, norm(txt)) / max(1, len(ref))
            say(f"[rashi:{name}:{script}] CER={cer*100:.1f}% chars={len(norm(txt))}/{len(ref)} sec={sec}")
        if name == "002_p3.png": app.ev("document.querySelector('#scriptSeg [data-v=\"rashi\"]').click()"); app.shot("03-rashi")
@step("big-pdf")
def _():
    rss0 = app.rss(); t0 = time.time(); app.ev(f"__kore.openPaths([{json.dumps(SP('big.pdf'))}])")
    ok = app.wait("__kore.getDoc().name==='big.pdf'&&__kore.getDoc().loaded&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length>=1", 120)
    say(f"[big-pdf] opened={bool(ok)} first page after {time.time()-t0:.1f}s | pages:", app.ev("__kore.getDoc().pages.length"), "| size MB:", os.path.getsize(SP('big.pdf')) // 1048576, "| rss before:", rss0, "| after open:", app.rss())
    for k in range(40): app.ev(f"__kore.V.goTo(__kore.getDoc(), {random.randint(0, 239)})"); time.sleep(0.12)
    time.sleep(5); say("[big-pdf stress: 40 random jumps] visible/rendered:", app.ev(VIS), "| rss:", app.rss())
    app.ev("__kore.V.goTo(__kore.getDoc(), 100)"); time.sleep(3); say("[big-pdf jump to 101] page:", app.ev("document.querySelector('#pageIn').value"), app.ev(VIS))
    app.shot("04-bigpdf")
    app.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').forEach(c=>c.__t='keep'); 1")
    for k in range(6): app.ev("document.querySelector('.tab:nth-child(1)').click()"); time.sleep(.6); app.ev("document.querySelector('.tab[title$=\"big.pdf\"]').click()"); time.sleep(.6)
    say("[tab switching] canvases kept (no reload):", app.ev("[...document.querySelectorAll('.dv:not(.off) .pg>canvas')].filter(c=>c.__t==='keep').length"), "of", app.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').length"), "| rss:", app.rss())
@step("links-outline-search")
def _():
    app.ev(f"__kore.openPaths([{json.dumps(SP('links.pdf'))}])"); app.wait("__kore.getDoc().name==='links.pdf'&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length>=1", 40); time.sleep(2)
    say("[links] clickable link areas on page 1:", app.ev("document.querySelectorAll('.dv:not(.off) .lk').length"))
    app.ev("[...document.querySelectorAll('.dv:not(.off) .lk')].find(a=>a.title.includes('יעד')).click()"); time.sleep(2)
    say("[link click] page now:", app.ev("document.querySelector('#pageIn').value"), "(expected 6) | back button shown:", app.ev("!document.querySelector('#backJump').hidden"))
    app.ev("document.querySelector('#backJump').click()"); time.sleep(1.5); say("[back jump] page:", app.ev("document.querySelector('#pageIn').value"), "(expected 1)")
    app.ev("document.querySelector('.stabs [data-t=outline]').click()"); time.sleep(2.5)
    say("[outline] items:", app.ev("document.querySelectorAll('.sd:not(.off) .outline .oi').length"))
    app.ev("document.querySelectorAll('.sd:not(.off) .outline .oi')[3].querySelector('.ot').click()"); time.sleep(2); say("[outline click item 4] page:", app.ev("document.querySelector('#pageIn').value"), "(expected 4)")
    app.ev("document.querySelector('.stabs [data-t=search]').click(); document.querySelector('#sq').value='needleword'; document.querySelector('#sGo').click()"); time.sleep(3)
    say("[search] hits:", app.ev("document.querySelectorAll('.sd:not(.off) .hit').length"), "| info:", app.ev("document.querySelector('#sInfo').textContent"))
    app.ev("document.querySelector('.sd:not(.off) .hit').click()"); time.sleep(2.5); say("[search click] page:", app.ev("document.querySelector('#pageIn').value"), "| highlights:", app.ev("document.querySelectorAll('.dv:not(.off) .hll i').length"))
    app.shot("05-search")
@step("spread-color-fit")
def _():
    app.ev("__kore.setSpread(2)"); time.sleep(2.5)
    say("[spread] cover-alone layout:", app.ev("(()=>{const p=[...document.querySelectorAll('.dv:not(.off) .pg')];return JSON.stringify({sp2:document.querySelector('.dv:not(.off) .pages').className,sameRow:p[1].offsetTop===p[2].offsetTop,coverAlone:p[0].offsetTop!==p[1].offsetTop,rightFirst:p[1].offsetLeft>p[2].offsetLeft})})()"))
    app.ev("__kore.setPcolor('sepia')"); time.sleep(1); app.shot("06-spread-sepia"); app.ev("__kore.setPcolor('night')"); time.sleep(1); app.shot("07-night"); app.ev("__kore.setPcolor('white'); __kore.setSpread(0)")
    
@step("fullscreen")
def _():
    app.ev("document.querySelector('#fsBtn').click()"); time.sleep(2.5); a = app.ev("window.__TAURI__.window.getCurrentWindow().isFullscreen()"); b = app.ev("document.body.classList.contains('fs')")
    app.ev("document.querySelector('#fsBtn').click()"); time.sleep(2.5); say("[fullscreen] on:", a, "ui class:", b, "| off again:", app.ev("window.__TAURI__.window.getCurrentWindow().isFullscreen()"))
@step("fonts")
def _():
    f = app.ev("__kore.S.listFonts().then(l=>JSON.stringify(l))"); l = json.loads(f) if f and f.startswith("[") else []
    say("[fonts] Hebrew system fonts found without any prompt:", len(l), l[:12])
@step("settings")
def _():
    app.ev("document.querySelector('#openSettings').click()"); time.sleep(1); app.shot("08-settings-look")
    for s in ("read", "ocr"): app.ev(f"document.querySelector('.snav [data-s={s}]').click()"); time.sleep(.6); app.shot(f"09-settings-{s}")
    app.ev("document.querySelector('#closeSettings').click()")
@step("compact")
def _():
    app.ev("__kore.cfg.dens='compact'; __kore.applyTheme(); 1"); time.sleep(1); app.shot("10-compact")
    say("[compact] text vertical centring offsets (px, should be ~0):", app.ev("(()=>{const out=[];for(const sel of ['.tab .n','#zLab','#runAll .at','.act.primary','#ovToggle','select#engine','.seg button','.rail-item .lbl']){const e=document.querySelector(sel);if(!e)continue;const r=document.createRange();r.selectNodeContents(e);const tb=r.getBoundingClientRect(),eb=(e.closest('button,select,.tab')||e).getBoundingClientRect();if(!tb.height||!eb.height)continue;out.push(sel+':'+Math.round(((tb.top+tb.bottom)/2-(eb.top+eb.bottom)/2)*10)/10)}return out.join(' ')})()"))
    app.ev("__kore.cfg.dens='normal'; __kore.applyTheme(); 1")
NOBLACK = "(()=>{const out={black:0,zero:0,total:0};for(const c of document.querySelectorAll('.dv:not(.off) .pg>canvas')){out.total++;if(!c.width){out.zero++;continue}const g=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let lit=0;for(let i=0;i<g.length;i+=997*4)if(g[i]>40)lit++;if(!lit)out.black++}return JSON.stringify(out)})()"
@step("black-pages")
def _():
    app.ev(f"__kore.openPaths([{json.dumps(SP('big.pdf'))}])"); app.wait("__kore.getDoc().name==='big.pdf'&&__kore.getDoc().loaded", 60); time.sleep(2)
    for k in range(40):
        app.ev("window.dispatchEvent(new Event('focus'))"); app.ev(f"__kore.V.goTo(__kore.getDoc(), {random.randint(0, 239)})"); time.sleep(0.08)
        if k % 7 == 0: app.ev("__kore.V.setZoom(__kore.getDoc(), __kore.getDoc().zoom*1.1)")
    time.sleep(4); say("[black pages after 40 forced refreshes + jumps + zooms]", app.ev(NOBLACK))
@step("position-and-tabs")
def _():
    app.ev("document.querySelector('.tab[title$=\"big.pdf\"]').click()"); time.sleep(1.5)
    app.ev("__kore.V.setFit(__kore.getDoc(),'width'); __kore.V.goTo(__kore.getDoc(), 149); 1"); time.sleep(2)
    a0 = app.ev("JSON.stringify(__kore.getDoc().v.anchor)"); p0 = app.ev("document.querySelector('#pageIn').value")
    app.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').forEach(c=>c.__t='keep'); 1")
    for k in range(8):
        app.ev("document.querySelector('.tab:nth-child(1)').click()"); time.sleep(.5)
        if k == 3: app.ev("__kore.setOcr()"); time.sleep(.5)
        app.ev("document.querySelector('.tab[title$=\"big.pdf\"]').click()"); time.sleep(.6)
    app.ev("__kore.setOcr(false)"); time.sleep(1.5)
    say("[position across 8 tab switches + panel toggles] page before/after:", p0, app.ev("document.querySelector('#pageIn').value"), "| anchor:", a0, "->", app.ev("JSON.stringify(__kore.getDoc().v.anchor)"), "| canvases kept:", app.ev("[...document.querySelectorAll('.dv:not(.off) .pg>canvas')].filter(c=>c.__t==='keep').length"), "/", app.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').length"))
@step("edge-to-edge")
def _():
    say("[fit width edge to edge]", app.ev("(()=>{const s=__kore.getDoc().v.sc,p=document.querySelector('.dv:not(.off) .pg');return JSON.stringify({scroller:s.clientWidth,page:p.offsetWidth,scrollbarWidth:getComputedStyle(s).scrollbarWidth,overlayBar:!!s._osb,nativeBarPx:s.offsetWidth-s.clientWidth})})()"))
    app.ev("(()=>{const b=__kore.getDoc().v.sc._osb;return 1})()"); app.shot("14-edge-to-edge")
@step("toolbar-widths")
def _():
    for w in (1300, 1000, 820):
        app.ev(f"(async()=>{{const x=__TAURI__.window.getCurrentWindow();await x.setSize(new __TAURI__.dpi.PhysicalSize({w},760));return 1}})()"); time.sleep(1.2)
        for ocr in (False, True):
            app.ev(f"__kore.setOcr({'true' if ocr else 'false'})"); time.sleep(1)
            say(f"[toolbar width={w} ocr_panel={ocr}] height:", app.ev("document.querySelector('#vbar').offsetHeight"), "| overflow:", app.ev("document.querySelector('#vbar').scrollWidth>document.querySelector('#vbar').clientWidth+1"), "| in more menu:", app.ev("(document.querySelector('#vbar')._gone||[]).length"))
        if w == 820: app.shot("15-toolbar-820-ocr")
    app.ev("__kore.setOcr(false); (async()=>{const x=__TAURI__.window.getCurrentWindow();await x.setSize(new __TAURI__.dpi.PhysicalSize(1180,740));return 1})()"); time.sleep(1.2)
@step("links-two-producers")
def _():
    for name in ("links.pdf", "links2.pdf"):
        app.ev(f"__kore.openPaths([{json.dumps(SP(name))}])"); app.wait(f"__kore.getDoc().name==='{name}'&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length>=1", 40); time.sleep(2.5)
        n = app.ev("document.querySelectorAll('.dv:not(.off) .pg:first-child .lk').length"); res = []
        for k in range(int(n or 0)):
            app.ev("__kore.V.goTo(__kore.getDoc(),0)"); time.sleep(.6)
            app.ev(f"[...document.querySelectorAll('.dv:not(.off) .pg:first-child .lk')][{k}].click()"); time.sleep(1.8)
            res.append(f"link{k}->page {app.ev('document.querySelector(\"#pageIn\").value')}")
        say(f"[{name}] link areas on page 1: {n} |", "; ".join(res), "| toast:", app.ev("document.querySelector('#toast').textContent")[:60])
        app.ev("document.querySelector('.stabs [data-t=outline]').click()"); time.sleep(2); k = app.ev("document.querySelectorAll('.sd:not(.off) .outline .oi').length")
        app.ev("document.querySelectorAll('.sd:not(.off) .outline .oi')[2].querySelector('.ot').click()"); time.sleep(1.8)
        say(f"[{name}] outline items: {k} | click 3rd -> page", app.ev("document.querySelector('#pageIn').value"), "(expected 3)")
@step("badge")
def _(): say("[clean UI] 'זוהה' badges present:", app.ev("document.querySelectorAll('.badge').length"), "| thumbs with check:", app.ev("document.querySelectorAll('.th.done').length"))
@step("library-stability")
def _():
    app.ev("__kore.openLib(true)"); time.sleep(1.5)
    say("[library tab] active kind:", app.ev("__kore.getDoc().kind"), "| reader hidden:", app.ev("!document.querySelector('#ocr').classList.contains('on')"), "| canvases left while in library:", app.ev("document.querySelectorAll('.pg>canvas').length"), "| rail removed:", app.ev("!document.querySelector('#rail')"), "| rss:", app.rss())
    app.ev("(()=>{const s=document.querySelector('#lscope'); s.value='all'; s.dispatchEvent(new Event('change'));const q=document.querySelector('#lq'); q.value='pdf'; q.dispatchEvent(new Event('input'))})()"); time.sleep(3)
    names = lambda: app.ev("[...document.querySelectorAll('#llist .row .t')].slice(0,12).map(x=>x.textContent).join('|')")
    n1 = names(); time.sleep(2.5); n2 = names()
    say("[library: first rows while the search streams] unchanged:", n1 == n2, "| rows:", app.ev("document.querySelectorAll('#llist .row').length"), "| status:", app.ev("document.querySelector('#lstat').textContent"))
    time.sleep(6); say("[library after long search] rss:", app.rss(), "| rows in DOM:", app.ev("document.querySelectorAll('#llist .row').length"))
    app.ev("document.querySelector('#lqx').click()"); app.ev("(()=>{const s=document.querySelector('#lscope'); s.value='here'; s.dispatchEvent(new Event('change'))})()"); time.sleep(1)
@step("library")
def _():
    app.ev("__kore.openLib(true)"); time.sleep(1)
    app.ev(f"(()=>{{const i=document.querySelector('#lpath'); i.value={json.dumps(SAMPLES)}; i.dispatchEvent(new KeyboardEvent('keydown',{{key:'Enter'}}))}})()"); time.sleep(2)
    say("[library] status:", app.ev("document.querySelector('#lstat').textContent"), "| rows:", app.ev("document.querySelectorAll('#llist .row').length"))
    ROW = "(()=>{const r=document.querySelectorAll('#llist .row')[2].getBoundingClientRect();return JSON.stringify([r.left,r.top,r.width,r.height])})()"
    r0 = json.loads(app.ev(ROW)); x, y = r0[0] + r0[2] / 2, r0[1] + r0[3] / 2
    app.click(x, y, 1); time.sleep(.6); r1 = json.loads(app.ev(ROW))
    say("[library list: click] row rect before/after:", [round(v) for v in r0], [round(v) for v in r1], "| moved:", r0 != r1, "| position:", app.ev("getComputedStyle(document.querySelectorAll('#llist .row')[2]).position"), "| selected:", app.ev("document.querySelectorAll('#llist .row.sel').length"))
    app.ev("document.querySelector('#lview').click()"); time.sleep(4)
    TILE = "(()=>{const r=document.querySelectorAll('#llist .tile')[1].getBoundingClientRect();return JSON.stringify([r.left,r.top,r.width,r.height])})()"
    t0 = json.loads(app.ev(TILE)); app.click(t0[0] + t0[2] / 2, t0[1] + t0[3] / 2, 1); time.sleep(.6); t1 = json.loads(app.ev(TILE))
    say("[library grid: click] tile rect before/after:", [round(v) for v in t0], [round(v) for v in t1], "| moved:", t0 != t1, "| position:", app.ev("getComputedStyle(document.querySelectorAll('#llist .tile')[1]).position"))
    app.shot("12-library-grid"); app.ev("document.querySelector('#lview').click()"); time.sleep(1)
    app.ev("document.querySelector('#llist .hdr .h[data-k=c]').click()"); time.sleep(.5); say("[library sort by creation date] header:", app.ev("document.querySelector('#llist .hdr .h[data-k=c]').textContent")); app.ev("document.querySelector('#llist .hdr .h[data-k=n]').click()"); time.sleep(.5)
    app.shot("11-library")
    r0 = json.loads(app.ev(ROW)); x, y = r0[0] + r0[2] / 2, r0[1] + r0[3] / 2
    n0 = app.ev("__kore.docs.length"); k0 = app.ev("__kore.getDoc().kind"); app.click(x, y, 2); time.sleep(3)
    say("[library double click] tabs before/after:", n0, app.ev("__kore.docs.length"), "| active before/after:", k0, "->", app.ev("__kore.getDoc().kind + ':' + __kore.getDoc().name"), "| the library tab was replaced (no lib tab left):", app.ev("!__kore.docs.some(d=>d.kind==='lib')"))
@step("plus-tab")
def _():
    n0 = app.ev("__kore.docs.length"); app.ev("document.querySelector('#newTab').click()"); time.sleep(1.2)
    say("[+ button] tabs", n0, "->", app.ev("__kore.docs.length"), "| active:", app.ev("__kore.getDoc().kind"), "| library visible:", app.ev("document.querySelector('#library').classList.contains('on')"), "| tab title:", app.ev("document.querySelector('.tab[aria-selected=true] .n').textContent"))
    app.ev(f"(()=>{{const i=document.querySelector('#lpath'); i.value={json.dumps(SAMPLES)}; i.dispatchEvent(new KeyboardEvent('keydown',{{key:'Enter'}}))}})()"); time.sleep(2)
    app.ev("document.querySelectorAll('#llist .row').forEach(r=>{if(r.textContent.includes('sample.pdf'))r.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))})"); time.sleep(3)
    say("[open from the new tab] tabs:", app.ev("__kore.docs.length"), "| the new tab now holds:", app.ev("__kore.getDoc().kind+':'+__kore.getDoc().name"))
@step("fit-toggle")
def _():
    f0 = app.ev("__kore.getDoc().fit"); app.ev("document.querySelector('#fitBtn').click()"); time.sleep(1); f1 = app.ev("__kore.getDoc().fit"); z1 = app.ev("__kore.getDoc().zoom"); t1 = app.ev("document.querySelector('#fitBtn').title")
    app.ev("document.querySelector('#fitBtn').click()"); time.sleep(1); say("[fit button] fit:", f0, "->", f1, "->", app.ev("__kore.getDoc().fit"), "| zoom at 'page':", z1, "| tooltip after first click:", t1, "| old buttons gone:", app.ev("!document.querySelector('#fitW')&&!document.querySelector('#fitP')"))
@step("drawer-resize")
def _():
    app.ev("document.querySelector('#openSettings').click()"); time.sleep(1.2); w0 = app.ev("document.querySelector('#drawer').getBoundingClientRect().width")
    g = json.loads(app.ev("(()=>{const r=document.querySelector('#dgrip').getBoundingClientRect();return JSON.stringify([r.left+r.width/2,r.top+r.height/2])})()")); 
    for t, x in (("mousePressed", g[0]), ("mouseMoved", g[0] + 120), ("mouseMoved", g[0] + 260), ("mouseReleased", g[0] + 260)): app.call("Input.dispatchMouseEvent", {"type": t, "x": x, "y": g[1], "button": "left", "buttons": 1, "clickCount": 1}); time.sleep(.15)
    time.sleep(.5); say("[settings width] before/after drag:", round(w0), round(app.ev("document.querySelector('#drawer').getBoundingClientRect().width")), "| saved in settings:", app.ev("__kore.cfg.dw")); app.shot("16-settings-wide"); app.ev("document.querySelector('#closeSettings').click()")
@step("position-memory")
def _():
    app.ev("document.querySelector('.tab[title$=\"links.pdf\"]').click()"); time.sleep(2)
    app.ev("__kore.V.goTo(__kore.getDoc(), 5); 1"); time.sleep(1.5); app.ev("__kore.flushPos(); 1")
    app.ev("document.querySelector('.tab[aria-selected=true] .x').click()"); time.sleep(1.5)
    app.ev(f"__kore.openPaths([{json.dumps(SP('links.pdf'))}])"); app.wait("__kore.getDoc().name==='links.pdf'&&__kore.getDoc().loaded", 30); time.sleep(2.5)
    say("[position memory] closed tab at page 6, reopened file -> page:", app.ev("document.querySelector('#pageIn').value"))
@step("window")
def _():
    app.ev("(async()=>{const w=__TAURI__.window.getCurrentWindow();await w.setSize(new __TAURI__.dpi.PhysicalSize(1100,700));await w.setPosition(new __TAURI__.dpi.PhysicalPosition(40,30));return 1})()"); time.sleep(2)
    say("[window] set to:", app.ev("(async()=>{const w=__TAURI__.window.getCurrentWindow();const s=await w.outerSize(),p=await w.outerPosition();return JSON.stringify({w:s.width,h:s.height,x:p.x,y:p.y})})()"))
@step("session-save")
def _():
    time.sleep(2.5); f = os.path.join(ROOT, "data", "store", "session.json"); say("[session-file] exists:", os.path.exists(f), "| tabs:", len(json.load(open(f, encoding="utf8"))["tabs"]) if os.path.exists(f) else "-", "| res files:", len(glob.glob(os.path.join(ROOT, "data", "store", "res_*.json"))), "| pos file:", os.path.exists(os.path.join(ROOT, "data", "store", "pos.json")))
say("[js-errors]", app.errs[:6]); app.close(graceful=True)
wf = os.path.join(ROOT, "data", "store", "window.json"); say("[window.json after graceful close]", open(wf).read() if os.path.exists(wf) else "MISSING")
try: app2 = App([])
except Exception as e: say("[restart] FAILED", e); open(f"{OUT}/e2e.log", "w", encoding="utf8").write("\n".join(log)); sys.exit(0)
@step("restore")
def _():
    app2.wait("__kore.docs.length>0", 30); time.sleep(5)
    say("[restore] tabs:", app2.ev("__kore.docs.length"), "| active:", app2.ev("__kore.getDoc()&&__kore.getDoc().name"), "page:", app2.ev("__kore.getDoc().page"), "| canvases:", app2.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').length"), "| rss:", app2.rss())
    say("[restored window]", app2.ev("(async()=>{const w=__TAURI__.window.getCurrentWindow();const s=await w.outerSize(),p=await w.outerPosition();return JSON.stringify({w:s.width,h:s.height,x:p.x,y:p.y})})()"))
    say("[restored library settings] scope:", app2.ev("document.querySelector('#lscope').value"), "| query:", app2.ev("document.querySelector('#lq').value"), "| path:", app2.ev("document.querySelector('#lpath').value"))
    app2.ev("document.querySelector('.tab:first-child').click()"); time.sleep(4)
    say("[restore-first-tab]", app2.ev("__kore.getDoc().name"), "| results:", app2.ev("__kore.getDoc().pages.filter(p=>p.result).length"), "| canvases:", app2.ev("document.querySelectorAll('.dv:not(.off) .pg>canvas').length")); app2.shot("13-restored")
@step("minimize-restore")
def _():
    app2.ev("document.querySelectorAll('.pg>canvas').forEach(c=>{c.width=c.width})"); time.sleep(.5); app2.ev("window.dispatchEvent(new Event('focus'))"); time.sleep(3)
    say("[blank-canvas-recovery] still blank after focus:", app2.ev("[...document.querySelectorAll('.dv:not(.off) .pg>canvas')].filter(c=>{const g=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<g.length;i+=4000)if(g[i]<250)n++;return n===0}).length"))
app2.close()
for folder in ("עברית בדיקה", "café test"):
    try:
        dst = os.path.join(os.environ.get("RUNNER_TEMP", "."), folder); shutil.rmtree(dst, ignore_errors=True); shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns("data", "samples"))
        a = App([], root=dst); time.sleep(8); say(f"[path:{folder}] oneocr how:", a.ev("__kore.how()"), "| available:", a.ev("__kore.avail().oneocr"), "| err:", (a.ev("__kore.err()") or "")[:140]); a.close()
    except Exception as e: say(f"[path:{folder}] EXCEPTION {e}")
open(f"{OUT}/e2e.log", "w", encoding="utf8").write("\n".join(log))
