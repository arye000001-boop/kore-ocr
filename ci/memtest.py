"""Which WebView2 flags give the lowest memory for the reader, without making pages slower? (measured, not guessed)"""
import os, sys, json, time, subprocess, urllib.request, glob, shutil, random
import psutil
from websocket import create_connection
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.abspath(sys.argv[1]); OUT = sys.argv[2]; PORT = 9444
BIG = os.path.join(ROOT, "samples", "big.pdf")
VARIANTS = [("default", ""), ("disable-gpu", "--disable-gpu"), ("gpu-in-process", "--in-process-gpu"), ("low-end-device", "--enable-low-end-device-mode"), ("v8-lite", "--js-flags=--lite-mode"), ("gpu-off+low-end", "--disable-gpu --enable-low-end-device-mode"), ("single-renderer", "--renderer-process-limit=1 --disable-site-isolation-trials")]
class C:
    def __init__(s, ws): s.ws, s.i = ws, 0
    def ev(s, js):
        s.i += 1; s.ws.send(json.dumps({"id": s.i, "method": "Runtime.evaluate", "params": {"expression": js, "returnByValue": True, "awaitPromise": True}}))
        while True:
            r = json.loads(s.ws.recv())
            if r.get("id") == s.i: return r.get("result", {}).get("result", {}).get("value")
def rss(pid):
    p = psutil.Process(pid); tot = 0
    for x in [p] + p.children(recursive=True):
        try: tot += x.memory_info().rss
        except Exception: pass
    return tot // 1048576
lines = []
for name, flags in VARIANTS:
    env = dict(os.environ, KORE_DEBUG_PORT=str(PORT), KORE_WV_ARGS=flags)
    d = os.path.join(ROOT, "data"); shutil.rmtree(d, ignore_errors=True)
    p = subprocess.Popen([os.path.join(ROOT, "kore-ocr.exe"), BIG], env=env, cwd=ROOT); ws = None; t0 = time.time()
    while time.time() - t0 < 60 and not ws:
        try:
            tabs = [t for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)) if t.get("type") == "page"]
            if tabs: ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=120)
        except Exception: time.sleep(1)
    if not ws: lines.append(f"{name}: could not attach"); p.kill(); continue
    c = C(ws); t1 = time.time()
    ok = False
    while time.time() - t1 < 90:
        if c.ev("(()=>{const d=__kore.getDoc();return !!(d&&d.loaded&&document.querySelectorAll('.dv:not(.off) .pg>canvas').length)})()"): ok = True; break
        time.sleep(.1)
    first = time.time() - t1; lat = []
    for k in range(25):
        j = random.randint(0, 239); c.ev(f"__kore.V.goTo(__kore.getDoc(), {j})"); t2 = time.time()
        while time.time() - t2 < 8:
            if c.ev("(()=>{const d=__kore.getDoc(),s=d.v.sc,r=s.getBoundingClientRect();for(const el of d.v.pgs){const b=el.getBoundingClientRect();if(b.bottom>r.top+40&&b.top<r.bottom-40&&el.querySelector(':scope>canvas'))return 1}return 0})()"): break
            time.sleep(.02)
        lat.append(time.time() - t2)
    time.sleep(6); m = rss(p.pid)
    lines.append(f"{name:18s} first_page={first:5.2f}s  jump_latency_avg={sum(lat)/len(lat)*1000:5.0f}ms max={max(lat)*1000:5.0f}ms  RSS={m}MB  [{flags or '-'}]")
    print(lines[-1], flush=True)
    try: ws.close()
    except Exception: pass
    p.kill(); p.wait(); time.sleep(2)
open(f"{OUT}/memtest.log", "w", encoding="utf8").write("\n".join(lines))
