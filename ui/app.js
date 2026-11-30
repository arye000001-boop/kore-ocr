import { PALETTE, SEEDS } from './palette.js';
const $ = (s, r = document) => r.querySelector(s);
const T = window.__TAURI__, invoke = T?.core?.invoke;

// ---------- icons
const IC = {
  add: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12l4.5 4.5L19 7', play: 'M8 5.5v13l10-6.5z',
  wmin: 'M5 12h14', wmax: 'M6 6h12v12H6z', wclose: 'M6 6l12 12M18 6L6 18',
  panel: 'M4 5h16v14H4zM9 5v14',
  copy: 'M9 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  scan: 'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9h8M8 12h8M8 15h5',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"/></svg>`;
const hydrate = r => r.querySelectorAll('[data-i]').forEach(e => { if (!e.querySelector(':scope>svg')) e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)); });

// ---------- settings & theme
const DEF = { mode: 'auto', seed: 'darkBrown', dens: 'normal', font: 20, engine: '', model: 'heb4', sofit: true, side: true };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('kore') || '{}') }; } catch {}
const save = () => { try { localStorage.setItem('kore', JSON.stringify(cfg)); } catch {} };
const isDark = () => cfg.mode === 'dark' || (cfg.mode === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
function applyTheme() {
  const d = isDark(), p = PALETTE[`${cfg.seed}-${d ? 'd' : 'l'}`] || PALETTE['darkBrown-l'], r = document.documentElement;
  r.classList.toggle('dark', d); r.classList.toggle('compact', cfg.dens === 'compact');
  for (const k in p) r.style.setProperty('--' + k, p[k]);
  r.style.setProperty('--fs', cfg.font + 'px');
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyTheme);

let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); status(m); }
function status(s) { $('#statusText').textContent = s; }

// ---------- engines & models
let engines = { tesseract: null, oneocr: null }, external = new Set();
const BUILTIN = [['heb4', 'מרובע'], ['DictaRashi', 'רש״י · דיקטה'], ['heb_rashi7', 'רש״י · Boro']];
const engineList = () => [
  ...(engines.oneocr ? [['oneocr', 'Windows OCR (מהיר)']] : []),
  ...(engines.tesseract ? [['tesseract', 'Tesseract']] : []),
  ['wasm', 'מובנה'],
];
let models = BUILTIN;
async function detect() {
  try { if (invoke) engines = await invoke('detect_engines'); } catch {}
  let ext = []; try { if (invoke) ext = await invoke('list_models'); } catch {}
  external = new Set(ext);
  models = [...BUILTIN, ...ext.filter(e => !BUILTIN.some(b => b[0] === e)).map(e => [e, e + ' · חיצוני'])];
  fillSelects();
}
function fillSelects() {
  const eo = engineList().map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  const mo = models.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  for (const id of ['engine', 'engineDef']) $('#' + id).innerHTML = eo;
  for (const id of ['model', 'modelDef']) $('#' + id).innerHTML = mo;
  if (!engineList().some(e => e[0] === cfg.engine)) cfg.engine = engineList()[0][0];
  if (!models.some(m => m[0] === cfg.model)) cfg.model = 'heb4';
  $('#engine').value = $('#engineDef').value = cfg.engine;
  $('#model').value = $('#modelDef').value = cfg.model;
  syncEngineUi();
}
function syncEngineUi() {
  $('#model').disabled = cfg.engine === 'oneocr';
  $('#model').title = cfg.engine === 'oneocr' ? 'Windows OCR לא משתמש במודל' : '';
  $('#statusEngine').textContent = engineList().find(e => e[0] === cfg.engine)?.[1] || '';
  $('#engineHint').textContent = engines.oneocr ? '' : 'Windows OCR לא נמצא ליד התוכנה (engines/oneocr)';
}

// ---------- OCR backends
let wasmWorker, wasmKey;
async function wasmOcr(canvas, lang, onProg) {
  const ext = external.has(lang), key = lang + ext;
  if (!wasmWorker || wasmKey !== key) {
    if (wasmWorker) await wasmWorker.terminate();
    wasmWorker = await Tesseract.createWorker(lang, 1, {
      workerPath: 'vendor/worker.min.js', corePath: 'vendor/', gzip: false, cacheMethod: 'none',
      langPath: ext ? 'http://models.localhost' : 'tessdata',
      logger: m => m.status === 'recognizing text' && onProg?.(m.progress),
    });
    await wasmWorker.setParameters({ preserve_interword_spaces: '1' });
    wasmKey = key;
  }
  return (await wasmWorker.recognize(canvas)).data.text;
}
async function cliOcr(engine, canvas, lang) {
  if (!invoke) throw new Error('המנוע זמין רק באפליקציה');
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return invoke('ocr_cli', new Uint8Array(await blob.arrayBuffer()), { headers: { engine, lang } });
}
const fixSofit = t => t.replace(/[ךםןףץ](?=[א-ת])/g, c => ({ 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' })[c]);

// ---------- rendering queue (pdf.js pages are rendered one at a time)
let rq = Promise.resolve();
const enqueue = fn => (rq = rq.then(fn, fn));
async function renderPage(p, canvas, pxW) {
  const h = Math.max(1, Math.round(pxW * p.h / p.w));
  canvas.width = pxW; canvas.height = h;
  const g = canvas.getContext('2d');
  if (p.pdfPage) await p.pdfPage.render({ canvasContext: g, viewport: p.pdfPage.getViewport({ scale: pxW / p.w }) }).promise;
  else { g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, h); g.drawImage(p.bitmap, 0, 0, pxW, h); }
}
const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

// ---------- documents
const docs = [], closed = []; let cur = -1, busy = false, nid = 1;
const doc = () => docs[cur];
let pdfLib;
async function loadPdfLib() {
  if (!pdfLib) { pdfLib = await import('./vendor/pdf.min.mjs'); pdfLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', location.href).href; }
  return pdfLib;
}
async function openFiles(files, name) {
  files = [...files]; if (!files.length) return;
  const d = { id: nid++, name: name || (files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name), pages: [], zoom: 1, page: 0, scroll: 0, text: '' };
  docs.push(d); select(docs.length - 1); screen('ocr');
  try {
    for (const f of files) {
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const lib = await loadPdfLib(), pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const pp = await pdf.getPage(i), vp = pp.getViewport({ scale: 1 });
          d.pages.push({ w: vp.width, h: vp.height, pdfPage: pp, done: false });
          if (d.pages.length === 1 || i === pdf.numPages) { if (doc() === d) rebuild(true); }
          if (i % 25 === 0) status(`טוען ${f.name} · ${i}/${pdf.numPages}`);
        }
      } else {
        const bm = await createImageBitmap(f);
        d.pages.push({ w: bm.width, h: bm.height, bitmap: bm, done: false });
        if (doc() === d) rebuild(true);
      }
    }
    status('');
  } catch (e) { toast('שגיאה בטעינת הקובץ: ' + (e.message || e)); }
  if (doc() === d) rebuild(true);
}
function select(i) {
  const o = doc(); if (o) { o.scroll = $('#scroller').scrollTop; o.text = $('#text').value; }
  cur = i; rebuild(false); $('#text').value = doc()?.text || ''; renderTabs();
}
function closeTab(i) {
  const [d] = docs.splice(i, 1); closed.push(d);
  cur = docs.length ? Math.min(i, docs.length - 1) : -1;
  rebuild(false); $('#text').value = doc()?.text || ''; renderTabs();
}
function reopenTab() { const d = closed.pop(); if (d) { docs.push(d); select(docs.length - 1); } }

function renderTabs() {
  const el = $('#tabs'); el.innerHTML = '';
  docs.forEach((d, i) => {
    const t = document.createElement('div');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.tabIndex = i === cur ? 0 : -1; t.dataset.i = i;
    t.setAttribute('aria-selected', i === cur); t.title = d.name;
    t.innerHTML = `<span class="n"></span><button class="x" tabindex="-1" aria-label="סגירת הכרטיסייה" title="סגירה (Ctrl+W)">${icon('close')}</button>`;
    t.querySelector('.n').textContent = d.name; el.append(t);
  });
}

// ---------- viewer
const sc = () => $('#scroller');
let tops = [];
const dispW = d => Math.max(160, (sc().clientWidth - 40) * d.zoom);
function rebuild(keepScroll) {
  const d = doc(), pages = $('#pages'), th = $('#thumbs'), st = sc().scrollTop;
  pages.innerHTML = ''; th.innerHTML = '';
  $('#empty').hidden = !!d;
  if (d) d.pages.forEach((p, i) => {
    const el = document.createElement('div'); el.className = 'pg' + (p.done ? ' done' : ''); el.dataset.i = i;
    el.innerHTML = `<span class="badge">${icon('check')}זוהה</span>`; pages.append(el);
    const b = document.createElement('button'); b.className = 'th' + (p.done ? ' done' : ''); b.dataset.i = i; b.setAttribute('role', 'listitem');
    b.setAttribute('aria-label', `עמוד ${i + 1}`);
    b.innerHTML = `<span class="pic" style="aspect-ratio:${p.w}/${p.h}"></span><span class="no">${i + 1}<span class="ok" title="זוהה">${icon('check')}</span></span>`;
    th.append(b);
  });
  layout();
  sc().scrollTop = keepScroll ? st : (d?.scroll || 0);
  refresh(); syncUI();
}
function layout() {
  const d = doc(); if (!d) return;
  const W = dispW(d);
  [...$('#pages').children].forEach((el, i) => { const p = d.pages[i]; el.style.width = W + 'px'; el.style.height = Math.round(W * p.h / p.w) + 'px'; el._key = null; });
  tops = [...$('#pages').children].map(e => e.offsetTop);
  $('#zPct').textContent = Math.round(d.zoom * 100) + '%';
}
async function ensure(el, d, i, holder, pxW) {
  if (el._key === pxW && el.querySelector('canvas')) return;
  el._key = pxW; const tok = el._tok = (el._tok || 0) + 1;
  const tmp = document.createElement('canvas');
  try { await enqueue(() => renderPage(d.pages[i], tmp, pxW)); } catch { return; }
  if (el._tok !== tok || doc() !== d) return;
  let c = el.querySelector('canvas'); if (!c) { c = document.createElement('canvas'); el.prepend(c); }
  c.width = tmp.width; c.height = tmp.height; c.getContext('2d').drawImage(tmp, 0, 0);
}
function drop(el) { el._tok = (el._tok || 0) + 1; el._key = null; el.querySelector('canvas')?.remove(); }
let rafR = 0;
function refresh() { cancelAnimationFrame(rafR); rafR = requestAnimationFrame(doRefresh); }
function doRefresh() {
  const d = doc(); if (!d) return;
  const s = sc(), top = s.scrollTop, bot = top + s.clientHeight, M = 1400, W = dispW(d);
  [...$('#pages').children].forEach((el, i) => {
    const t = el.offsetTop, b = t + el.offsetHeight;
    if (b > top - M && t < bot + M) ensure(el, d, i, null, Math.round(W * dpr())); else if (el._key) drop(el);
  });
  const th = $('#thumbs'), tt = th.scrollTop, tb = tt + th.clientHeight;
  [...th.children].forEach((b, i) => {
    const pic = b.firstChild, t = b.offsetTop, e = t + b.offsetHeight;
    if (e > tt - 600 && t < tb + 600) ensure(pic, d, i, null, Math.round(190 * dpr())); else if (pic._key) drop(pic);
  });
  updateCurrent();
}
function updateCurrent() {
  const d = doc(); if (!d || !d.pages.length) return;
  const mid = sc().scrollTop + sc().clientHeight * .35; let lo = 0, hi = tops.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tops[m] <= mid) lo = m; else hi = m - 1; }
  if (lo !== d.page) { d.page = lo; syncUI(); const b = $('#thumbs').children[lo]; if (b) b.scrollIntoView({ block: 'nearest' }); }
}
function goTo(i, smooth) {
  const d = doc(); if (!d) return; i = Math.max(0, Math.min(d.pages.length - 1, i));
  sc().scrollTo({ top: tops[i] - 12, behavior: smooth ? 'smooth' : 'auto' }); d.page = i; syncUI();
}
function setZoom(z, anchor = true) {
  const d = doc(); if (!d) return;
  const s = sc(), ratio = s.scrollHeight ? (s.scrollTop + s.clientHeight / 2) / s.scrollHeight : 0;
  d.zoom = Math.min(5, Math.max(.3, +z.toFixed(3))); layout();
  if (anchor) s.scrollTop = ratio * s.scrollHeight - s.clientHeight / 2;
  refresh();
}
function syncUI() {
  const d = doc(), n = d?.pages.length || 0;
  $('#pageIn').value = n ? d.page + 1 : 0; $('#pageIn').max = n; $('#pageTotal').textContent = n;
  [...$('#thumbs').children].forEach((b, i) => { b.toggleAttribute('aria-current', i === d.page); if (i === d.page) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('#side').classList.toggle('off', !cfg.side); $('#sideOpen').hidden = cfg.side;
  $('#runAll').disabled = busy || !n; $('#runPage').disabled = busy || !n;
  $('#zoombar').hidden = !n; $('#zPct').textContent = Math.round((d?.zoom || 1) * 100) + '%';
}
const markDone = i => { const d = doc(); if (!d) return; d.pages[i].done = true; $('#pages').children[i]?.classList.add('done'); $('#thumbs').children[i]?.classList.add('done'); };

// ---------- recognition
async function ocrCanvas(p) {
  const c = document.createElement('canvas');
  if (p.pdfPage) await enqueue(() => renderPage(p, c, 2400));
  else { const k = Math.min(1, 5000 / Math.max(p.w, p.h)); await enqueue(() => renderPage(p, c, Math.round(p.w * k))); }
  return c;
}
async function run(all) {
  const d = doc(); if (busy || !d?.pages.length) return;
  let list = all ? d.pages.map((p, i) => i).filter(i => !d.pages[i].done) : [d.page];
  if (all && !list.length) { d.pages.forEach(p => p.done = false); document.querySelectorAll('.pg.done,.th.done').forEach(e => e.classList.remove('done')); d.text = ''; $('#text').value = ''; list = d.pages.map((p, i) => i); }
  busy = true; syncUI(); $('#prog').classList.add('busy');
  const eng = cfg.engine, lang = cfg.model, t0 = performance.now(); let n = 0;
  try {
    for (const i of list) {
      status(`מזהה עמוד ${i + 1} (${++n}/${list.length})`);
      const c = await ocrCanvas(d.pages[i]);
      let t = eng === 'wasm' ? await wasmOcr(c, lang, f => status(`מזהה עמוד ${i + 1} · ${Math.round(f * 100)}%`)) : await cliOcr(eng, c, lang);
      t = (t || '').trim(); if (cfg.sofit) t = fixSofit(t);
      d.text = $('#text').value; d.text += (d.text ? '\n\n' : '') + t;
      if (doc() === d) { $('#text').value = d.text; markDone(i); } else d.pages[i].done = true;
    }
    toast(`הושלם: ${list.length} עמ׳ ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳`);
  } catch (e) { toast('שגיאה בזיהוי: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); syncUI();
}

// ---------- settings screen
function buildSettings() {
  $('#swatches').innerHTML = SEEDS.map(([k, n, c]) => `<button class="sw${k === cfg.seed ? ' on' : ''}" data-k="${k}" title="${n}" aria-label="${n}" aria-pressed="${k === cfg.seed}" style="background:${c}">${k === cfg.seed ? icon('check') : ''}</button>`).join('');
  $('#seedName').textContent = '· ' + SEEDS.find(s => s[0] === cfg.seed)[1];
  document.querySelectorAll('#modeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.mode); b.setAttribute('aria-pressed', b.dataset.v === cfg.mode); });
  document.querySelectorAll('#densSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.dens); b.setAttribute('aria-pressed', b.dataset.v === cfg.dens); });
  $('#fontRange').value = cfg.font; $('#sofit').checked = cfg.sofit;
}
function screen(n) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === n));
  document.querySelectorAll('.rail-item').forEach(b => { b.classList.toggle('on', b.dataset.screen === n); b.toggleAttribute('aria-current', b.dataset.screen === n); });
  if (n === 'settings') buildSettings(); else refresh();
}

// ---------- events
hydrate(document);
$('#newTab').onclick = $('#pick').onclick = $('#add2').onclick = () => $('#file').click();
$('#file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
$('#tabs').onclick = e => {
  const x = e.target.closest('.x'), t = e.target.closest('.tab'); if (!t) return;
  if (x) closeTab(+t.dataset.i); else select(+t.dataset.i);
};
$('#tabs').onauxclick = e => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(+t.dataset.i); };
$('#tabs').onkeydown = e => {
  const t = e.target.closest('.tab'); if (!t) return; const i = +t.dataset.i;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); }
  else if (e.key === 'Delete') closeTab(i);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const n = (i + (e.key === 'ArrowLeft' ? 1 : -1) + docs.length) % docs.length; select(n); $('#tabs').children[n]?.focus(); }
};
$('#thumbs').onclick = e => { const b = e.target.closest('.th'); if (b) goTo(+b.dataset.i); };
$('#thumbs').addEventListener('scroll', refresh);
sc().addEventListener('scroll', refresh, { passive: true });
sc().addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); const d = doc(); if (d) setZoom(d.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
addEventListener('resize', () => { if (doc()) { layout(); refresh(); } });
new ResizeObserver(() => { if (doc()) { layout(); refresh(); } }).observe(sc());
$('#pageIn').onchange = e => goTo((+e.target.value || 1) - 1);
$('#pageIn').onkeydown = e => { if (e.key === 'Enter') { goTo((+e.target.value || 1) - 1); sc().focus(); } };
$('#zIn').onclick = () => setZoom(doc().zoom * 1.2); $('#zOut').onclick = () => setZoom(doc().zoom / 1.2); $('#zReset').onclick = () => setZoom(1);
const toggleSide = v => { cfg.side = v ?? !cfg.side; save(); syncUI(); layout(); refresh(); };
$('#sideClose').onclick = () => toggleSide(false); $('#sideOpen').onclick = () => toggleSide(true);
$('#runAll').onclick = () => run(true); $('#runPage').onclick = () => run(false);
$('#text').oninput = () => { if (doc()) doc().text = $('#text').value; };
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#text').value); toast('הטקסט הועתק ללוח'); } catch { toast('ההעתקה נכשלה'); } };
$('#save').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + $('#text').value], { type: 'text/plain' }));
  a.download = (doc()?.name || 'ocr').replace(/\.[^.]+$/, '') + '.txt'; a.click(); URL.revokeObjectURL(a.href);
};
const fontStep = d => { cfg.font = Math.min(34, Math.max(14, cfg.font + d)); applyTheme(); save(); };
$('#fontPlus').onclick = () => fontStep(2); $('#fontMinus').onclick = () => fontStep(-2);
$('#engine').onchange = e => { cfg.engine = e.target.value; $('#engineDef').value = cfg.engine; save(); syncEngineUi(); };
$('#model').onchange = e => { cfg.model = e.target.value; $('#modelDef').value = cfg.model; save(); };
$('#engineDef').onchange = e => { $('#engine').value = e.target.value; $('#engine').onchange({ target: e.target }); };
$('#modelDef').onchange = e => { $('#model').value = e.target.value; $('#model').onchange({ target: e.target }); };
document.querySelectorAll('.rail-item').forEach(b => b.onclick = () => screen(b.dataset.screen));
$('#modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.mode = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#densSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.dens = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#swatches').onclick = e => { const s = e.target.closest('.sw'); if (s) { cfg.seed = s.dataset.k; applyTheme(); save(); buildSettings(); } };
$('#fontRange').oninput = e => { cfg.font = +e.target.value; applyTheme(); save(); };
$('#sofit').onchange = e => { cfg.sofit = e.target.checked; save(); };
async function pasteImg(items) {
  const fs = [];
  for (const it of items) for (const ty of it.types) if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'הדבקה.png', { type: ty }));
  if (fs.length) openFiles(fs, 'הדבקה'); else toast('אין תמונה בלוח');
}
$('#paste').onclick = async () => { try { await pasteImg(await navigator.clipboard.read()); } catch { toast('אין תמונה בלוח'); } };
addEventListener('paste', e => { if (e.target.id === 'text') return; const f = [...(e.clipboardData?.files || [])]; if (f.length) openFiles(f, 'הדבקה'); });
addEventListener('contextmenu', e => { if (!e.target.closest('textarea,input')) e.preventDefault(); });
addEventListener('keydown', e => {
  const c = e.ctrlKey || e.metaKey, code = e.code;
  if (code === 'F5') return e.preventDefault();
  if (e.altKey && code === 'PageDown') { e.preventDefault(); const d = doc(); if (d) goTo(d.page + 1); return; }
  if (e.altKey && code === 'PageUp') { e.preventDefault(); const d = doc(); if (d) goTo(d.page - 1); return; }
  if (!c) return;
  const d = doc();
  if (code === 'Enter') { e.preventDefault(); run(true); }
  else if (code === 'KeyO') { e.preventDefault(); $('#file').click(); }
  else if (code === 'KeyW') { e.preventDefault(); if (e.shiftKey) { while (docs.length) closeTab(docs.length - 1); } else if (cur >= 0) closeTab(cur); }
  else if (code === 'KeyT' && e.shiftKey) { e.preventDefault(); reopenTab(); }
  else if (code === 'KeyR') { e.preventDefault(); screen('ocr'); }
  else if (code === 'Comma') { e.preventDefault(); screen('settings'); }
  else if (code === 'KeyL' && e.shiftKey) { e.preventDefault(); toggleSide(); }
  else if (code === 'Tab' && docs.length > 1) { e.preventDefault(); select((cur + (e.shiftKey ? -1 : 1) + docs.length) % docs.length); }
  else if (/^Digit[1-9]$/.test(code) && docs[+code.slice(5) - 1]) { e.preventDefault(); select(+code.slice(5) - 1); }
  else if ((code === 'Equal' || code === 'NumpadAdd') && d) { e.preventDefault(); setZoom(d.zoom * 1.2); }
  else if ((code === 'Minus' || code === 'NumpadSubtract') && d) { e.preventDefault(); setZoom(d.zoom / 1.2); }
  else if ((code === 'Digit0' || code === 'Numpad0') && d) { e.preventDefault(); setZoom(1); }
});
['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); sc().classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); sc().classList.remove('drag'); }));
addEventListener('drop', e => openFiles(e.dataTransfer.files));

// window controls (custom title bar)
if (T?.window) {
  const w = T.window.getCurrentWindow(); $('#winctl').hidden = false;
  $('#wMin').onclick = () => w.minimize(); $('#wMax').onclick = () => w.toggleMaximize(); $('#wClose').onclick = () => w.close();
} else $('#titlebar').style.paddingLeft = '8px';

applyTheme(); renderTabs(); rebuild(false); detect();

// ---------- test hooks used by CI screenshots: #dark  #settings  #demo  #open=file.pdf  #run
{
  const h = location.hash.slice(1).split(',');
  if (h.includes('dark')) { cfg.mode = 'dark'; applyTheme(); }
  if (h.includes('settings')) screen('settings');
  if (h.includes('demo')) {
    const mk = () => { const c = document.createElement('canvas'); c.width = 1000; c.height = 1400; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1400); g.fillStyle = '#111'; g.font = '44px "David Libre",serif'; g.direction = 'rtl'; g.textAlign = 'right'; ['בראשית ברא אלהים את השמים ואת הארץ.', 'והארץ היתה תהו ובהו וחשך על פני תהום', 'ורוח אלהים מרחפת על פני המים.'].forEach((l, i) => g.fillText(l, 920, 160 + i * 80)); return createImageBitmap(c); };
    const bm = await mk();
    const d1 = { id: nid++, name: 'דוגמה.pdf', pages: [0, 1, 2, 3].map(() => ({ w: 1000, h: 1400, bitmap: bm, done: false })), zoom: 1, page: 0, scroll: 0, text: 'בראשית ברא אלהים את השמים ואת הארץ.\nוהארץ היתה תהו ובהו וחשך על פני תהום\nורוח אלהים מרחפת על פני המים.' };
    d1.pages[0].done = true; docs.push(d1, { id: nid++, name: 'עמוד 2.png', pages: [{ w: 1000, h: 1400, bitmap: bm, done: false }], zoom: 1, page: 0, scroll: 0, text: '' });
    select(0);
  }
  const o = h.find(x => x.startsWith('open='));
  if (o) { const r = await fetch(o.slice(5)); await openFiles([new File([await r.blob()], o.slice(5), { type: 'application/pdf' })]); }
  if (h.includes('run')) { cfg.engine = 'wasm'; await run(true); }
}
