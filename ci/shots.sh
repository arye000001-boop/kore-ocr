set +x
pip install -q pillow websocket-client
python ci/sample.py
(cd ui && python -m http.server 8123 >/dev/null 2>&1 &)
sleep 3
mkdir -p /tmp/shots
python ci/cdp.py "$(cygpath -m /tmp/shots)"
ls -l /tmp/shots
cd /tmp/shots && git init -q -b ci-shots && git config user.name ci && git config user.email ci@users.noreply.github.com
git add . && git commit -qm "screenshots ${GITHUB_SHA::7}" && git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" ci-shots
