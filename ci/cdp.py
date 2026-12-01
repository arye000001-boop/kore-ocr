import json, subprocess, time, base64, urllib.request, os, sys, tempfile
from websocket import create_connection
sys.stdout.reconfigure(encoding="utf-8")
E = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
p = subprocess.Popen([E, "--headless=new", "--disable-gpu", "--remote-debugging-port=9222", "--user-data-dir=" + tempfile.mkdtemp(), "--hide-scrollbars", "about:blank"])
time.sleep(5)
tabs = [t for t in json.load(urllib.request.urlopen("http://127.0.0.1:9222/json")) if t.get("type") == "page"]
ws = create_connection(tabs[0]["webSocketDebuggerUrl"], timeout=120)
_id = 0; logs = []
def call(m, params=None):
    global _id; _id += 1; ws.send(json.dumps({"id": _id, "method": m, "params": params or {}}))
    while True:
        r = json.loads(ws.recv())
        if r.get("id") == _id: return r
        if r.get("method") == "Runtime.exceptionThrown": logs.append("EXC " + json.dumps(r["params"]["exceptionDetails"].get("exception", {}).get("description", r["params"]["exceptionDetails"].get("text")))[:300])
        if r.get("method") == "Runtime.consoleAPICalled" and r["params"]["type"] in ("error", "warning"): logs.append("CON " + " ".join(str(a.get("value", a.get("description", ""))) for a in r["params"]["args"])[:300])
def ev(js):
    r = call("Runtime.evaluate", {"expression": js, "returnByValue": True, "awaitPromise": True})
    return r.get("result", {}).get("result", {}).get("value")
call("Runtime.enable"); call("Page.enable")
call("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 800, "deviceScaleFactor": 1, "mobile": False})
def shot(name, h, until=None, maxwait=10):
    call("Page.navigate", {"url": f"http://localhost:8123/index.html?{name}#{h}"})
    t0 = time.time(); time.sleep(2)
    while time.time() - t0 < maxwait:
        if until and ev(until): break
        time.sleep(1)
    time.sleep(1)
    r = call("Page.captureScreenshot", {"format": "png"})
    open(f"{out}/{name}.png", "wb").write(base64.b64decode(r["result"]["data"]))
    print(name, "status:", ev("document.querySelector('#statusText').textContent"), "| pages:", ev("document.querySelectorAll('.pg').length"), "| text:", (ev("document.querySelector('#text').value") or "")[:90].replace("\n", " / "))
shot("demo", "demo", maxwait=3)
shot("demo-overlay", "demo,overlay", maxwait=3)
shot("demo-conf", "demo,conf", maxwait=3)
shot("demo-dark", "demo,dark,overlay", maxwait=3)
shot("drawer", "demo,drawer", maxwait=3)
shot("pdf", "open=sample.pdf", until="document.querySelectorAll('.pg').length>=3 && document.querySelectorAll('.pg>canvas').length>=2", maxwait=30)
def key(code, vk):
    for t in ("keyDown", "keyUp"): call("Input.dispatchKeyEvent", {"type": t, "key": code, "code": code, "windowsVirtualKeyCode": vk})
p0 = ev("document.querySelector('#pageIn').value"); key("ArrowLeft", 37); time.sleep(1); p1 = ev("document.querySelector('#pageIn').value"); key("ArrowRight", 39); time.sleep(1); p2 = ev("document.querySelector('#pageIn').value")
print("ARROWS: start", p0, "-> left", p1, "-> right", p2)
shot("pdf-run", "open=sample.pdf,run", until="document.querySelector('#statusText').textContent.includes('הושלם') || document.querySelector('#statusText').textContent.includes('שגיאה')", maxwait=120)
print("LOGS:", logs[:12])
p.kill()
