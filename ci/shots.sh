set +x
pip install -q pillow websocket-client rapidfuzz psutil reportlab pypdf
python ci/sample.py
python ci/fetch_rashi.py
python ci/make_pdfs.py
mkdir -p /tmp/shots
python ci/e2e.py dist/KoreOCR "$(cygpath -m /tmp/shots)"
python ci/memtest.py dist/KoreOCR "$(cygpath -m /tmp/shots)" || true
pip install -q psutil websocket-client pillow >/dev/null 2>&1 || true
python ci/memtest_img.py dist/KoreOCR "$(cygpath -m /tmp/shots)" || true
python ci/jank_test.py dist/KoreOCR "$(cygpath -m /tmp/shots)" || true
cd /tmp/shots && git init -q -b ci-shots && git config user.name ci && git config user.email ci@users.noreply.github.com
git add . && git commit -qm "screenshots ${GITHUB_SHA::7}" && git push -qf "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" ci-shots
