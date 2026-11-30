set -x
pip install -q pillow
python ci/sample.py
(cd ui && python -m http.server 8123 >/dev/null 2>&1 &)
sleep 3
E="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
mkdir -p /tmp/shots
shot() { "$E" --headless=new --disable-gpu --hide-scrollbars --window-size=1280,800 --virtual-time-budget=$3 --screenshot="$(cygpath -w /tmp/shots/$1.png)" "http://localhost:8123/index.html#$2" >/dev/null 2>&1 || true; }
shot demo demo 8000
shot demo-dark demo,dark 8000
shot settings settings 6000
shot pdf open=sample.pdf 12000
shot pdf-run open=sample.pdf,run 60000
ls -l /tmp/shots
cd /tmp/shots && git init -q -b ci-shots && git config user.name ci && git config user.email ci@users.noreply.github.com
git add . && git commit -qm "screenshots ${GITHUB_SHA::7}" && git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" ci-shots
