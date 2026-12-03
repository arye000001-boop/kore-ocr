import { PALETTE, SEEDS } from './palette.js';
import { ICONS } from './icons.js';
import * as O from './ocr.js';
import * as S from './sys.js';
import * as E from './export.js';
import { initLibrary } from './lib.js';
const $ = (s, r = document) => r.querySelector(s);
const T = window.__TAURI__;

// ---------- icons (Fluent, same set as Otzaria)
const EXTRA = { wmin: '<path d="M4 9.5h12v1H4z"/>', wmax: '<path fill-rule="evenodd" d="M5 5h10v10H5zm1 1v8h8V6z"/>' };
const icon = n => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[n] || EXTRA[n] || ''}</svg>`;
const hydrate = r => r.querySelectorAll('[data-i]').forEach(e => { if (!e.querySelector(':scope>svg')) e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)); });

// ---------- settings & theme
const FONTS = [['Frank Ruehl CLM', 'פרנק ריהל'], ['Taamey David CLM', 'טעמי דוד'], ['Taamey Ashkenaz', 'טעמי אשכנז'], ['Keter YG', 'כתר'], ['Shofar', 'שופר'], ['Noto Serif Hebrew', 'נוטו סריף'], ['Noto Rashi Hebrew', 'נוטו רש״י'], ['Tinos', 'Tinos'], ['David Libre', 'דוד'], ['Arial', 'Arial'], ['Segoe UI', 'Segoe UI'], ['Tahoma', 'Tahoma'], ['Times New Roman', 'Times New Roman'], ['Calibri', 'Calibri'], ['David', 'David (מערכת)'], ['Narkisim', 'נרקיסים (מערכת)'], ['Miriam', 'מרים (מערכת)']];
const DEF = { mode: 'auto', seed: 'darkBrown', dens: 'normal', font: 20, ff: 'Frank Ruehl CLM', engine: 'auto', script: 'heb', op: 'ocr', modelHeb: 'heb4', modelRashi: 'DictaRashi', cols: true, sofit: true, side: true, overlay: false, ovMode: 'words', par: 'auto', screen: 'ocr' };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('kore') || '{}') }; } catch {}
const save = () => { try { localStorage.setItem('kore', JSON.stringify(cfg)); } catch {} };
const isDark = () => cfg.mode === 'dark' || (cfg.mode === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
function applyTheme() {
  const d = isDark(), p = PALETTE[`${cfg.seed}-${d ? 'd' : 'l'}`] || PALETTE['darkBrown-l'], r = document.documentElement;
  r.classList.toggle('dark', d); r.classList.toggle('compact', cfg.dens === 'compact');
  for (const k in p) r.style.setProperty('--' + k, p[k]);
  r.style.setProperty('--fs', cfg.font + 'px'); r.style.setProperty('--read', `"${cfg.ff}","Frank Ruehl CLM","Taamey David CLM",serif`);
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyTheme);
let toastT;
function status(s) { $('#statusText').textContent = s; }
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); status(m); }

// ---------- engines & models
let avail = { oneocr: false, tesseract: false, cpus: 2, pool: 2 }, oneocrErr = '', oneocrHow = '', external = new Set();
const BUILTIN = [['heb4', 'מרובע · heb4'], ['DictaRashi', 'רש״י · דיקטה'], ['heb_rashi7', 'רש״י · Boro']];
let models = BUILTIN;
async function detect() {
  let raw = {}; try { if (S.native) raw = await S.invoke('detect_engines'); } catch {}
  avail.tesseract = !!raw.tesseract; avail.cpus = raw.cpus || 2; avail.pool = raw.pool || 2;
  if (raw.oneocr) {
    status('בודק את Windows OCR…');
    try { oneocrHow = await S.invoke('engine_check'); avail.oneocr = true; oneocrErr = ''; } catch (e) { avail.oneocr = false; oneocrErr = String(e); }
    status('');
  } else if (S.native) oneocrErr = 'לא נמצאה תיקיית engines/oneocr ליד התוכנה';
  let ext = []; try { if (S.native) ext = await S.invoke('list_models'); } catch {}
  external = new Set(ext);
  models = [...BUILTIN, ...ext.filter(e => !BUILTIN.some(b => b[0] === e)).map(e => [e, e + ' · חיצוני'])];
  fillSelects(); syncEngineUi();
}
function fillSelects() {
  const eo = [['auto', 'אוטומטי (מומלץ)'], ['oneocr', 'Windows OCR' + (avail.oneocr ? '' : ' (לא זמין)')], ...(avail.tesseract ? [['tesseract', 'Tesseract (מהיר)']] : []), ['wasm', 'Tesseract מובנה (איטי)']];
  $('#engine').innerHTML = eo.map(([v, l]) => `<option value="${v}"${v === 'oneocr' && !avail.oneocr ? ' disabled' : ''}>${l}</option>`).join('');
  const mo = models.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  $('#modelHeb').innerHTML = mo; $('#modelRashi').innerHTML = mo;
  if (!models.some(m => m[0] === cfg.modelHeb)) cfg.modelHeb = 'heb4';
  if (!models.some(m => m[0] === cfg.modelRashi)) cfg.modelRashi = 'DictaRashi';
  if (cfg.engine === 'oneocr' && !avail.oneocr) cfg.engine = 'auto';
  $('#engine').value = cfg.engine; $('#modelHeb').value = cfg.modelHeb; $('#modelRashi').value = cfg.modelRashi; $('#par').value = cfg.par;
}
const effEngine = () => O.resolveEngine(cfg.engine, avail);
function syncEngineUi() {
  const e = effEngine(), chip = $('#engStatus'); let txt;
  if (cfg.script === 'rashi') txt = `רש״י: ${avail.tesseract ? 'Tesseract' : 'Tesseract מובנה'} עם המודל ${cfg.modelRashi}`;
  else if (cfg.script === 'mixed') txt = `מעורב: ${O.engineLabel(e)} למרובע + Tesseract (${cfg.modelRashi}) לרש״י`;
  else txt = `ירוץ עם ${O.engineLabel(e)}` + (e === 'oneocr' ? '' : ` · ${cfg.modelHeb}`);
  const bad = !avail.oneocr && oneocrErr && S.native && cfg.engine !== 'wasm' && cfg.engine !== 'tesseract';
  chip.className = 'status-chip ' + (bad ? 'bad' : 'ok');
  chip.textContent = txt + (bad ? ` · Windows OCR לא זמין (${oneocrErr.slice(0, 110)})` : '');
  chip.title = bad ? oneocrErr : txt;
  $('#statusEngine').textContent = O.engineLabel(e);
  document.querySelectorAll('#scriptSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === cfg.script));
  document.querySelectorAll('#modeSeg2 button').forEach(b => { b.setAttribute('aria-selected', b.dataset.v === cfg.op); b.classList.toggle('on', b.dataset.v === cfg.op); });
  $('#ocrOpts').hidden = cfg.op !== 'ocr'; $('#runRegion').hidden = cfg.op !== 'ocr';
  $('#modeHint').textContent = cfg.op === 'ocr' ? 'זיהוי הטקסט מתוך תמונת העמוד (לסריקות ולקבצים ללא טקסט).' : 'הוצאת הטקסט שכבר מוטבע בקובץ ה-PDF, ללא OCR. מהיר, ומדויק לקבצים דיגיטליים.';
}

// ---------- rendering (pdf.js pages are rendered one at a time; every task has a timeout; memory is capped)
let rq = Promise.resolve();
const enqueue = fn => (rq = rq.then(fn, fn));
const MAXPX = 3200, MAXAREA = 14e6;
const withTimeout = (p, ms, onTimeout) => Promise.race([p, new Promise((_, rej) => setTimeout(() => { try { onTimeout?.(); } catch {} rej(new Error('timeout')); }, ms))]);
async function renderPage(d, i, canvas, pxW, ms = 25000) {
  const p = d.pages[i], h = Math.max(1, Math.round(pxW * p.h / p.w));
  canvas.width = pxW; canvas.height = h;
  const g = canvas.getContext('2d');
  if (p.bitmap) { g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, h); g.drawImage(p.bitmap, 0, 0, pxW, h); return; }
  const pp = await getPdfPage(d, i); let task;
  g.fillStyle = '#fff'; g.fillRect(0, 0, pxW, h);
  task = pp.render({ canvasContext: g, viewport: pp.getViewport({ scale: pxW / p.w }) });
  await withTimeout(task.promise, ms, () => task.cancel());
}
const dpr = () => Math.min(window.devicePixelRatio || 1, 1.5);
function safePx(w, p) { let px = Math.min(Math.round(w), MAXPX); const h = px * p.h / p.w; if (px * h > MAXAREA) px = Math.floor(Math.sqrt(MAXAREA * p.w / p.h)); return Math.max(40, px); }

// ---------- documents (opened from real paths, so they can be restored)
const docs = [], closed = []; let cur = -1, busy = false, cancel = false, nid = 1;
const doc = () => docs[cur];
let pdfLib;
async function loadPdfLib() {
  if (!pdfLib) { pdfLib = await import('./vendor/pdf.min.js'); pdfLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', location.href).href; }
  return pdfLib;
}
const hashKey = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const isImgExt = e => ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp'].includes(e);
function newDoc(o) { return Object.assign({ id: nid++, name: '', path: null, kind: 'img', srcs: [], pages: [], zoom: 1, page: 0, scroll: 0, text: '', edited: false, loaded: false, bytes: null, pdf: null, _pp: {}, key: null }, o); }
async function bytesOfSrc(s) { return s.path ? S.readFile(s.path) : new Uint8Array(await s.file.arrayBuffer()); }

async function getPdfPage(d, i) {
  if (d._pp[i]) return d._pp[i];
  try { return d._pp[i] = await d.pdf.getPage(i + 1); }
  catch (e) { await reloadPdf(d); return d._pp[i] = await d.pdf.getPage(i + 1); }
}
async function reloadPdf(d) { // the pdf.js worker can die (memory, GPU): reopen from the bytes we kept
  try { d.pdf?.destroy(); } catch {}
  const lib = await loadPdfLib(); d._pp = {}; d.pdf = await lib.getDocument({ data: d.bytes.slice() }).promise;
}
function loadDoc(d) {
  if (d.loading) return d.loading;
  d.loading = (async () => {
    try {
      if (d.kind === 'pdf') {
        d.bytes = await bytesOfSrc(d.srcs[0]);
        const lib = await loadPdfLib(); d.pdf = await lib.getDocument({ data: d.bytes.slice() }).promise;
        const n = d.pdf.numPages, first = await d.pdf.getPage(1); d._pp[0] = first;
        const dims = []; for (let i = 0; i < n; i += 60) { const ps = await Promise.all(Array.from({ length: Math.min(60, n - i) }, (_, k) => d.pdf.getPage(i + k + 1).then(p => { const v = p.getViewport({ scale: 1 }); return [v.width, v.height]; }))); dims.push(...ps); if (doc() === d && i === 0) { d.pages = dims.map(([w, h]) => ({ w, h, result: null, text: '' })); rebuild(true); } }
        d.pages = dims.map(([w, h], i) => ({ w, h, result: null, text: '', ...(d.pages[i] && d.pages[i].result ? d.pages[i] : {}) }));
      } else {
        for (const s of d.srcs) {
          const bytes = await bytesOfSrc(s), ext = S.fileExt(s.path || s.file?.name || '');
          let bm; if (ext === 'tif' || ext === 'tiff') bm = await decodeTiff(bytes); else bm = await createImageBitmap(new Blob([bytes], { type: S.mimeOf(s.path || '') || s.file?.type || '' }));
          d.pages.push({ w: bm.width, h: bm.height, bitmap: bm, result: null, text: '' });
        }
      }
      await restoreResults(d);
      d.loaded = true;
    } catch (e) { d.error = String(e.message || e); toast('שגיאה בפתיחת ' + d.name + ': ' + d.error); }
    d.loading = null;
  })();
  return d.loading;
}
async function decodeTiff(bytes) { // browsers cannot show TIFF: use the plugin's UTIF decoder when present
  if (!window.UTIF) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/UTIF.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
  const ifds = UTIF.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); UTIF.decodeImage(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ifds[0]);
  const rgba = UTIF.toRGBA8(ifds[0]), c = document.createElement('canvas'); c.width = ifds[0].width; c.height = ifds[0].height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), c.width, c.height), 0, 0); return createImageBitmap(c);
}

async function openPaths(paths, activate = true) {
  paths = paths.filter(Boolean); if (!paths.length) return;
  const pdfs = paths.filter(p => S.fileExt(p) === 'pdf'), imgs = paths.filter(p => isImgExt(S.fileExt(p)));
  const made = [];
  for (const p of pdfs) { const ex = docs.findIndex(d => d.path === p); if (ex >= 0) { made.push(ex); continue; } docs.push(newDoc({ name: S.fileName(p), path: p, kind: 'pdf', srcs: [{ path: p }], key: hashKey(p) })); made.push(docs.length - 1); }
  if (imgs.length === 1) { const p = imgs[0], ex = docs.findIndex(d => d.path === p); if (ex >= 0) made.push(ex); else { docs.push(newDoc({ name: S.fileName(p), path: p, kind: 'img', srcs: [{ path: p }], key: hashKey(p) })); made.push(docs.length - 1); } }
  else if (imgs.length > 1) { docs.push(newDoc({ name: `${S.fileName(imgs[0])} +${imgs.length - 1}`, path: null, kind: 'img', srcs: imgs.map(path => ({ path })), key: hashKey(imgs.join('|')) })); made.push(docs.length - 1); }
  if (!made.length) return toast('סוג קובץ שאינו נתמך');
  if (activate) { select(made[made.length - 1]); screen('ocr'); }
  renderTabs(); schedSave();
}
async function openFiles(files, name) { // HTML5 files (browser / paste): no path, so not restored later
  files = [...files]; if (!files.length) return;
  const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name), pdfs = files.filter(isPdf), imgs = files.filter(f => !isPdf(f));
  for (const f of pdfs) docs.push(newDoc({ name: f.name, kind: 'pdf', srcs: [{ file: f }] }));
  if (imgs.length) docs.push(newDoc({ name: name || (imgs.length > 1 ? `${imgs[0].name} +${imgs.length - 1}` : imgs[0].name), kind: 'img', srcs: imgs.map(file => ({ file })) }));
  select(docs.length - 1); screen('ocr');
}
async function select(i) {
  const o = doc(); if (o) { o.scroll = $('#scroller').scrollTop; o.text = $('#text').value; }
  cur = i; const d = doc(); renderTabs(); $('#text').value = d?.text || ''; rebuild(false); renderConf();
  if (d && !d.loaded) { await loadDoc(d); if (doc() === d) { $('#text').value = d.text; rebuild(false); renderConf(); sc().focus({ preventScroll: true }); } }
  schedSave();
}
function closeTab(i) {
  const [d] = docs.splice(i, 1); closed.push(d); persistResults(d);
  cur = docs.length ? Math.min(i, docs.length - 1) : -1;
  if (cur >= 0) select(cur); else { rebuild(false); $('#text').value = ''; renderTabs(); renderConf(); schedSave(); }
}
function reopenTab() { const d = closed.pop(); if (d) { docs.push(d); select(docs.length - 1); } }

// ---------- session: tabs, position, text and OCR results survive restarts (stored next to the exe)
let saveT;
function schedSave() { clearTimeout(saveT); saveT = setTimeout(saveSession, 900); }
async function saveSession() {
  const o = doc(); if (o) { o.scroll = $('#scroller').scrollTop; if (!$('#text').hidden) o.text = $('#text').value; }
  const tabs = docs.filter(d => d.srcs.every(s => s.path)).map(d => ({ name: d.name, kind: d.kind, srcs: d.srcs.map(s => s.path), page: d.page, zoom: d.zoom, scroll: d.scroll, text: d.text, edited: d.edited, key: d.key }));
  const idx = o && o.srcs.every(s => s.path) ? docs.filter(d => d.srcs.every(s => s.path)).indexOf(o) : tabs.length - 1;
  await S.storeSet('session', { cur: Math.max(0, idx), tabs });
  for (const d of docs) persistResults(d);
}
async function persistResults(d) {
  if (!d.key || !d.loaded || !d._resDirty) return; d._resDirty = false;
  await S.storeSet('res_' + d.key, d.pages.map(p => p.result ? { r: p.result, t: p.text } : null));
}
async function restoreResults(d) {
  if (!d.key) return; const r = await S.storeGet('res_' + d.key); if (!Array.isArray(r) || r.length !== d.pages.length) return;
  r.forEach((x, i) => { if (x) { d.pages[i].result = x.r; d.pages[i].text = x.t || ''; } });
}
async function restoreSession() {
  const s = await S.storeGet('session'); if (!s || !Array.isArray(s.tabs) || !s.tabs.length) return false;
  for (const t of s.tabs) docs.push(newDoc({ name: t.name, kind: t.kind, path: t.srcs.length === 1 ? t.srcs[0] : null, srcs: t.srcs.map(path => ({ path })), page: t.page || 0, zoom: t.zoom || 1, scroll: t.scroll || 0, text: t.text || '', edited: !!t.edited, key: t.key }));
  await select(Math.min(s.cur || 0, docs.length - 1)); return true;
}

function renderTabs() {
  const el = $('#tabs'); el.innerHTML = '';
  docs.forEach((d, i) => {
    const t = document.createElement('div');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.tabIndex = i === cur ? 0 : -1; t.dataset.i = i;
    t.setAttribute('aria-selected', i === cur); t.title = d.path || d.name;
    t.innerHTML = `<span class="ti">${icon(d.kind === 'pdf' ? 'document_pdf' : 'image')}</span><span class="n"></span><button class="x" tabindex="-1" aria-label="סגירת הכרטיסייה" title="סגירה (Ctrl+W)">${icon('dismiss')}</button>`;
    t.querySelector('.n').textContent = d.name; el.append(t);
  });
  fitTabs();
}
function fitTabs() {
  const n = docs.length; if (!n) return;
  const room = $('#titlebar').clientWidth - $('#logo').offsetWidth - 40 - $('#winctl').offsetWidth - 70 - 40;
  const w = Math.max(60, Math.min(140, Math.floor(room / n)));
  document.querySelectorAll('.tab').forEach(t => { t.style.width = t.style.flexBasis = w + 'px'; t.querySelector('.ti').hidden = w < 100; t.querySelector('.x').hidden = w < 80 && t.getAttribute('aria-selected') !== 'true'; });
}

// ---------- viewer: continuous scroll, lazy and memory-capped
const sc = () => $('#scroller');
let tops = [];
const dispW = d => Math.max(160, (sc().clientWidth - 40) * d.zoom);
function rebuild(keepScroll) {
  const d = doc(), pages = $('#pages'), th = $('#thumbs'), st = sc().scrollTop;
  pages.innerHTML = ''; th.innerHTML = '';
  $('#empty').hidden = !!d;
  if (d && !d.pages.length) pages.innerHTML = `<div class="muted" style="padding:40px">${d.error ? 'שגיאה: ' + d.error : 'טוען…'}</div>`;
  if (d) d.pages.forEach((p, i) => {
    const el = document.createElement('div'); el.className = 'pg' + (p.result ? ' done' : ''); el.dataset.i = i;
    el.innerHTML = `<span class="badge">${icon('checkmark')}זוהה${p.result ? ' · ' + p.result.conf + '%' : ''}</span>`; pages.append(el);
    const b = document.createElement('button'); b.className = 'th' + (p.result ? ' done' : ''); b.dataset.i = i; b.setAttribute('role', 'listitem'); b.setAttribute('aria-label', `עמוד ${i + 1}`);
    b.innerHTML = `<span class="pic" style="aspect-ratio:${p.w}/${p.h}"></span><span class="no">${i + 1}<span class="ok" title="זוהה">${icon('checkmark')}<span class="cf">${p.result ? p.result.conf + '%' : ''}</span></span></span>`;
    th.append(b); if (p.result) buildOverlay(i);
  });
  layout(); sc().scrollTop = keepScroll ? st : (d?.scroll || 0); refresh(); syncUI();
}
function layout() {
  const d = doc(); if (!d || !d.pages.length) return;
  const W = dispW(d);
  [...$('#pages').children].forEach((el, i) => { const p = d.pages[i]; if (!p) return; el.style.width = W + 'px'; el.style.height = Math.round(W * p.h / p.w) + 'px'; el._key = null; });
  tops = [...$('#pages').children].map(e => e.offsetTop);
  $('#zPct').textContent = Math.round(d.zoom * 100) + '%';
}
async function ensure(el, d, i, pxW, holder) {
  if (el._key === pxW && el.querySelector(':scope>canvas')) return;
  el._key = pxW; const tok = el._tok = (el._tok || 0) + 1; el.classList.add('ld'); el.classList.remove('err');
  const tmp = document.createElement('canvas');
  try { await enqueue(() => renderPage(d, i, tmp, pxW)); }
  catch (e) {
    tmp.width = 0; el._key = null; el._fail = (el._fail || 0) + 1; el.classList.remove('ld');
    if (el._fail === 2) { try { await reloadPdf(d); } catch {} }
    if (el._fail < 4) setTimeout(refresh, 500 * el._fail); else el.classList.add('err');
    return;
  }
  if (el._tok !== tok || doc() !== d) { tmp.width = 0; return; }
  let c = el.querySelector(':scope>canvas'); if (!c) { c = document.createElement('canvas'); el.prepend(c); }
  c.width = tmp.width; c.height = tmp.height; c.getContext('2d').drawImage(tmp, 0, 0); tmp.width = 0;
  el._fail = 0; el.classList.remove('ld', 'err');
}
function drop(el) { el._tok = (el._tok || 0) + 1; el._key = null; const c = el.querySelector(':scope>canvas'); if (c) { c.width = 0; c.remove(); } }
let rafR = 0;
function refresh(force) { cancelAnimationFrame(rafR); rafR = requestAnimationFrame(() => doRefresh(force)); }
function doRefresh(force) {
  const d = doc(); if (!d || !d.pages.length) return;
  const s = sc(), top = s.scrollTop, bot = top + s.clientHeight, mid = (top + bot) / 2, M = 700, W = dispW(d), px = i => safePx(W * dpr(), d.pages[i]);
  const els = [...$('#pages').children]; if (force) els.forEach(el => { el._key = null; });
  const vis = []; els.forEach((el, i) => { const t = el.offsetTop, b = t + el.offsetHeight; if (b > top - M && t < bot + M) vis.push([Math.abs((t + b) / 2 - mid), i]); else if (el._key || el.querySelector(':scope>canvas')) drop(el); });
  vis.sort((a, b) => a[0] - b[0]);
  vis.forEach(([, i], k) => { if (k < 7) ensure(els[i], d, i, px(i)); else drop(els[i]); });
  const th = $('#thumbs'), tt = th.scrollTop, tb = tt + th.clientHeight;
  [...th.children].forEach((b, i) => { const pic = b.firstChild, t = b.offsetTop, e = t + b.offsetHeight; if (e > tt - 500 && t < tb + 500) { if (force) pic._key = null; ensure(pic, d, i, Math.round(190 * dpr())); } else if (pic._key) drop(pic); });
  updateCurrent();
}
function updateCurrent() {
  const d = doc(); if (!d || !d.pages.length || !tops.length) return;
  const mid = sc().scrollTop + sc().clientHeight * .35; let lo = 0, hi = tops.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tops[m] <= mid) lo = m; else hi = m - 1; }
  if (lo !== d.page) { d.page = lo; syncUI(); $('#thumbs').children[lo]?.scrollIntoView({ block: 'nearest' }); schedSave(); }
}
function goTo(i, smooth) {
  const d = doc(); if (!d || !d.pages.length) return; i = Math.max(0, Math.min(d.pages.length - 1, i));
  sc().scrollTo({ top: tops[i] - 12, behavior: smooth ? 'smooth' : 'auto' }); d.page = i; syncUI();
}
function setZoom(z) {
  const d = doc(); if (!d) return;
  const s = sc(), ratio = s.scrollHeight ? (s.scrollTop + s.clientHeight / 2) / s.scrollHeight : 0;
  d.zoom = Math.min(5, Math.max(.3, +z.toFixed(3))); layout();
  s.scrollTop = ratio * s.scrollHeight - s.clientHeight / 2; refresh(); schedSave();
}
function syncUI() {
  const d = doc(), n = d?.pages.length || 0;
  $('#pageIn').value = n ? d.page + 1 : 0; $('#pageIn').max = n; $('#pageTotal').textContent = n;
  [...$('#thumbs').children].forEach((b, i) => { if (d && i === d.page) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('#side').classList.toggle('off', !cfg.side); $('#sideToggle').setAttribute('aria-pressed', cfg.side);
  $('#prev').disabled = !d || d.page <= 0; $('#next').disabled = !d || d.page >= n - 1;
  for (const id of ['runAll', 'runPage', 'runRegion', 'runRange', 'rangeGo']) $('#' + id).disabled = busy || !n || (cfg.op === 'extract' && d?.kind !== 'pdf');
  $('#stopBtn').hidden = !busy;
  $('#zoombar').hidden = !n; $('#zPct').textContent = Math.round((d?.zoom || 1) * 100) + '%';
  $('#ovToggle').setAttribute('aria-pressed', cfg.overlay); $('#ovMode').value = cfg.ovMode; $('#ovMode').hidden = !cfg.overlay; $('#legend').hidden = !cfg.overlay;
  const rs = d ? d.pages.filter(p => p.result) : [];
  $('#textInfo').textContent = rs.length ? `${rs.length} עמ׳ זוהו · ביטחון ממוצע ${Math.round(rs.reduce((a, p) => a + p.result.conf, 0) / rs.length)}%` : '';
}

// ---------- overlay: what was recognised, where, and how sure
const cc = c => c >= 90 ? 'c1' : c >= 75 ? 'c2' : 'c3';
function buildOverlay(i) {
  const d = doc(), p = d?.pages[i], el = $('#pages').children[i]; if (!el) return;
  el.querySelector('.ov')?.remove();
  if (!p?.result || !cfg.overlay) return;
  const r = p.result, ov = document.createElement('div'); ov.className = 'ov';
  const box = (b, c, tip) => `<i class="${cc(c)}" style="left:${(b[0] / r.w * 100).toFixed(3)}%;top:${(b[1] / r.h * 100).toFixed(3)}%;width:${((b[2] - b[0]) / r.w * 100).toFixed(3)}%;height:${((b[3] - b[1]) / r.h * 100).toFixed(3)}%" data-tip="${tip.replace(/"/g, '&quot;')}"></i>`;
  ov.innerHTML = r.lines.map(l => cfg.ovMode === 'lines' ? box(l.box, l.conf, `${l.text} · ביטחון ${l.conf}%`) : l.words.map(w => box(w.b, w.c, `${w.t} · ביטחון ${w.c}%`)).join('')).join('');
  el.append(ov);
}
const refreshOverlays = () => { const d = doc(); if (d) d.pages.forEach((p, i) => buildOverlay(i)); syncUI(); };
const tip = $('#tip');
$('#pages').addEventListener('mousemove', e => {
  const t = e.target.closest('.ov i'); if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)) + 'px'; tip.style.top = (e.clientY + 18) + 'px';
});
$('#pages').addEventListener('mouseleave', () => { tip.hidden = true; });
$('#pages').addEventListener('click', e => { const pg = e.target.closest('.pg.err'); if (pg) { pg._fail = 0; pg.classList.remove('err'); refresh(true); } });

// ---------- confidence text view
function renderConf() {
  const el = $('#confView'), d = doc(); if (!d) { el.innerHTML = ''; return; }
  let h = '';
  d.pages.forEach((p, i) => {
    if (!p.result) return;
    h += `<div class="pgh" data-p="${i}">עמוד ${i + 1} · ביטחון ממוצע ${p.result.conf}% · ${O.engineLabel(p.result.engine)}</div>`;
    p.result.lines.forEach((l, li) => { h += '<span class="ln">' + l.words.map((w, wi) => `<w class="${cc(w.c)}" data-p="${i}" data-l="${li}" data-w="${wi}" title="ביטחון ${w.c}%">${w.t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w>`).join(' ') + '</span>'; });
  });
  el.innerHTML = h || '<p class="muted">אחרי הזיהוי יוצג כאן הטקסט עם צבע לפי אחוז הביטחון של כל מילה. לחיצה על מילה מראה אותה על הדף.</p>';
}
$('#confView').addEventListener('click', e => {
  const w = e.target.closest('w'), h = e.target.closest('.pgh');
  if (h) return goTo(+h.dataset.p, true);
  if (!w) return;
  const i = +w.dataset.p; if (!cfg.overlay) { cfg.overlay = true; cfg.ovMode = 'words'; save(); }
  goTo(i, true); refreshOverlays();
  const r = doc().pages[i].result, wd = r.lines[+w.dataset.l].words[+w.dataset.w];
  setTimeout(() => { const t = [...$('#pages').children[i].querySelectorAll('.ov i')].find(x => Math.abs(parseFloat(x.style.left) - wd.b[0] / r.w * 100) < .01 && Math.abs(parseFloat(x.style.top) - wd.b[1] / r.h * 100) < .01); t?.classList.add('flash'); }, 350);
});
function setView(v) {
  document.querySelectorAll('.vtabs [role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.v === v));
  $('#text').hidden = v !== 'edit'; $('#confView').hidden = v !== 'conf'; if (v === 'conf') renderConf();
}

// ---------- recognition
async function ocrCanvas(d, i) {
  const p = d.pages[i], c = document.createElement('canvas');
  if (p.bitmap) { const k = Math.min(1, 5000 / Math.max(p.w, p.h)); await enqueue(() => renderPage(d, i, c, Math.round(p.w * k))); }
  else await enqueue(() => renderPage(d, i, c, 2400, 60000));
  return c;
}
function targetPages(d, scope) {
  if (scope === 'cur') return [d.page];
  if (scope === 'range') return O.parseRange($('#range').value, d.pages.length);
  return d.pages.map((p, i) => i);
}
function assemble(d) {
  const t = d.pages.map(p => p.text).filter(Boolean).join('\n\n');
  d.text = t; if (doc() === d) $('#text').value = t;
}
function putText(d, p, t) {
  const old = p.text; p.text = t;
  if (!d.edited) return assemble(d);
  const cur = doc() === d ? $('#text').value : d.text; // user has edited: keep their text, replace this page's block or append
  d.text = old && cur.includes(old) ? cur.replace(old, t) : cur + (cur ? '\n\n' : '') + t; if (doc() === d) $('#text').value = d.text;
}
const parN = eng => cfg.par !== 'auto' ? +cfg.par : eng === 'wasm' ? 1 : Math.max(1, Math.min(avail.pool || 2, 3));
let fellBack = false;
async function ocrOne(d, i, region) {
  const p = d.pages[i], full = await ocrCanvas(d, i), FW = full.width, FH = full.height; let c = full, ox = 0, oy = 0;
  if (region) { ox = Math.round(region.x0 * full.width); oy = Math.round(region.y0 * full.height); const w = Math.max(8, Math.round((region.x1 - region.x0) * full.width)), h = Math.max(8, Math.round((region.y1 - region.y0) * full.height)); c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(full, ox, oy, w, h, 0, 0, w, h); }
  const base = () => ({ script: cfg.script, engine: effEngine(), avail, external, modelHeb: cfg.modelHeb, modelRashi: cfg.modelRashi, cols: cfg.cols && !region });
  let res;
  try { res = await O.recognizePage(c, { ...base(), onProgress: f => status(`מזהה עמוד ${i + 1} · ${Math.round(f * 100)}%`) }); }
  catch (e) {
    if (effEngine() === 'oneocr') { oneocrErr = String(e); avail.oneocr = false; fillSelects(); syncEngineUi(); if (!fellBack) { fellBack = true; toast('Windows OCR נכשל (' + String(e).slice(0, 90) + ') — ממשיך עם Tesseract'); } res = await O.recognizePage(c, { ...base(), engine: O.resolveEngine('auto', avail) }); }
    else throw e;
  }
  if (region) { c.width = 0; full.width = 0; }
  if (region) for (const l of res.lines) { l.box = [l.box[0] + ox, l.box[1] + oy, l.box[2] + ox, l.box[3] + oy]; for (const w of l.words) w.b = [w.b[0] + ox, w.b[1] + oy, w.b[2] + ox, w.b[3] + oy]; }
  res.fullW = FW; res.fullH = FH;
  return res;
}
function finishPage(d, i, res, region) {
  const p = d.pages[i];
  if (region && p.result) { p.result.lines.push(...res.lines); const all = p.result.lines.flatMap(l => l.words.map(w => w.c)); p.result.conf = Math.round(all.reduce((a, x) => a + x, 0) / Math.max(1, all.length)); }
  else if (region) { p.result = { ...res, w: res.fullW, h: res.fullH }; }
  else p.result = res;
  const t = O.pageText(res, cfg.sofit);
  if (region) { d.text = ($('#text').value || d.text); d.text += (d.text ? '\n\n' : '') + t; if (doc() === d) $('#text').value = d.text; p.text = (p.text ? p.text + '\n' : '') + t; d.edited = true; }
  else putText(d, p, t);
  d._resDirty = true;
  if (doc() === d) {
    const b = $('#thumbs').children[i], el = $('#pages').children[i];
    b?.classList.add('done'); el?.classList.add('done');
    if (b) b.querySelector('.cf').textContent = p.result.conf + '%'; if (el) el.querySelector('.badge').lastChild.textContent = `זוהה · ${p.result.conf}%`;
    buildOverlay(i); if (!$('#confView').hidden) renderConf(); syncUI();
  }
}
async function run(scope = 'all') {
  const d = doc(); if (busy || !d?.pages.length) return;
  const list = targetPages(d, scope); if (!list.length) return toast('טווח העמודים ריק או לא תקין');
  busy = true; cancel = false; fellBack = false; syncUI(); $('#prog').classList.add('busy');
  const t0 = performance.now(); let n = 0, ok = 0;
  try {
    if (cfg.op === 'extract') {
      if (d.kind !== 'pdf') throw new Error('חילוץ טקסט זמין רק ל-PDF');
      for (const i of list) { if (cancel) break; status(`מחלץ עמוד ${i + 1} (${++n}/${list.length})`); const t = await E.embeddedText(await getPdfPage(d, i)); putText(d, d.pages[i], t); ok += t ? 1 : 0; }
      toast(ok ? `חולץ טקסט מ-${ok} עמודים` : 'לא נמצא טקסט מוטבע בעמודים — עברו למצב "זיהוי OCR"');
    } else {
      let next = 0; const par = Math.min(parN(effEngine()), list.length);
      await Promise.all(Array.from({ length: par }, async () => {
        while (!cancel) {
          const k = next++; if (k >= list.length) return; const i = list[k]; status(`מזהה עמוד ${i + 1} · ${k + 1}/${list.length}`);
          const res = await ocrOne(d, i, null); finishPage(d, i, res, null); n++;
        }
      }));
      toast(cancel ? 'הזיהוי נעצר' : `הושלם: ${n} עמ׳ ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳`);
    }
  } catch (e) { toast('שגיאה: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); syncUI(); renderConf(); schedSave();
}
// region OCR: drag a rectangle on a page
let regionMode = false, sel = null;
function setRegionMode(v) { regionMode = v; sc().classList.toggle('region', v); $('#regionBtn').setAttribute('aria-pressed', v); $('#runRegion').setAttribute('aria-pressed', v); if (v) toast('גררו על הדף כדי לסמן אזור לזיהוי (Esc לביטול)'); }
sc().addEventListener('mousedown', e => {
  if (!regionMode || e.button !== 0) return; const pg = e.target.closest('.pg'); if (!pg) return; e.preventDefault();
  const r = pg.getBoundingClientRect(), el = document.createElement('div'); el.className = 'sel'; pg.append(el); sel = { pg, r, x: e.clientX - r.left, y: e.clientY - r.top, el };
});
addEventListener('mousemove', e => {
  if (!sel) return; const x = Math.max(0, Math.min(sel.r.width, e.clientX - sel.r.left)), y = Math.max(0, Math.min(sel.r.height, e.clientY - sel.r.top));
  Object.assign(sel.el.style, { left: Math.min(x, sel.x) + 'px', top: Math.min(y, sel.y) + 'px', width: Math.abs(x - sel.x) + 'px', height: Math.abs(y - sel.y) + 'px' }); sel.cx = x; sel.cy = y;
});
addEventListener('mouseup', async () => {
  if (!sel) return; const s = sel; sel = null; s.el.remove();
  const x0 = Math.min(s.x, s.cx ?? s.x), x1 = Math.max(s.x, s.cx ?? s.x), y0 = Math.min(s.y, s.cy ?? s.y), y1 = Math.max(s.y, s.cy ?? s.y);
  if (x1 - x0 < 14 || y1 - y0 < 14) return; setRegionMode(false);
  const d = doc(), i = +s.pg.dataset.i; if (busy || !d) return; busy = true; syncUI(); $('#prog').classList.add('busy');
  try { const res = await ocrOne(d, i, { x0: x0 / s.r.width, y0: y0 / s.r.height, x1: x1 / s.r.width, y1: y1 / s.r.height }); finishPage(d, i, res, true); toast('האזור זוהה'); }
  catch (e) { toast('שגיאה בזיהוי האזור: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); syncUI();
});

// ---------- files out
async function saveBlob(blob, name, desc, accept) {
  try {
    if (window.showSaveFilePicker) { const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept }] }); const w = await h.createWritable(); await w.write(blob); await w.close(); toast('נשמר: ' + h.name); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const baseName = () => (doc()?.name || 'ocr').replace(/\.[^.]+$/, '');

// ---------- screens, settings drawer
function screen(n) {
  cfg.screen = n; document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === n));
  document.querySelectorAll('.rail-item').forEach(b => { b.classList.toggle('on', b.dataset.screen === n); if (b.dataset.screen === n) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (n === 'ocr') { layout(); refresh(true); } else lib?.show();
}
function buildSettings() {
  $('#swatches').innerHTML = SEEDS.map(([k, n, c]) => `<button class="sw${k === cfg.seed ? ' on' : ''}" data-k="${k}" title="${n}" aria-label="${n}" aria-pressed="${k === cfg.seed}" style="background:${c}">${k === cfg.seed ? icon('checkmark') : ''}</button>`).join('');
  $('#seedName').textContent = '· ' + SEEDS.find(s => s[0] === cfg.seed)[1];
  document.querySelectorAll('#modeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.mode); b.setAttribute('aria-pressed', b.dataset.v === cfg.mode); });
  document.querySelectorAll('#densSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.dens); b.setAttribute('aria-pressed', b.dataset.v === cfg.dens); });
  $('#fontRange').value = cfg.font; $('#sofit').checked = cfg.sofit; $('#cols').checked = cfg.cols;
  if (![...$('#ffSel').options].some(o => o.value === cfg.ff)) $('#ffSel').insertAdjacentHTML('afterbegin', `<option value="${cfg.ff}">${cfg.ff}</option>`);
  $('#ffSel').value = cfg.ff;
}
function fillFonts(extra = []) {
  const all = [...FONTS, ...extra.filter(f => !FONTS.some(x => x[0] === f)).map(f => [f, f])];
  $('#ffSel').innerHTML = all.map(([v, l]) => `<option value="${v}" style="font-family:'${v}'">${l}</option>`).join(''); $('#ffSel').value = cfg.ff;
  $('#ffSys').hidden = !window.queryLocalFonts;
}
let lastFocus;
function openDrawer(v = true) {
  const dr = $('#drawer'); if (v === dr.classList.contains('open')) return;
  if (v) { lastFocus = document.activeElement; buildSettings(); }
  dr.classList.toggle('open', v); dr.setAttribute('aria-hidden', !v); $('#scrim').hidden = !v;
  if (v) setTimeout(() => $('#closeSettings').focus(), 60); else lastFocus?.focus?.();
}

// ---------- events
hydrate(document);
const pickOpen = async () => { if (S.native) { const f = await S.pickFiles(); if (f?.length) openPaths(f); } else $('#file').click(); };
$('#newTab').onclick = $('#pick').onclick = $('#add2').onclick = pickOpen;
$('#file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
$('#tabs').onclick = e => { const x = e.target.closest('.x'), t = e.target.closest('.tab'); if (!t) return; if (x) closeTab(+t.dataset.i); else select(+t.dataset.i); };
$('#tabs').onauxclick = e => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(+t.dataset.i); };
$('#tabs').onkeydown = e => {
  const t = e.target.closest('.tab'); if (!t) return; const i = +t.dataset.i;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } else if (e.key === 'Delete') closeTab(i);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const n = (i + (e.key === 'ArrowLeft' ? 1 : -1) + docs.length) % docs.length; select(n); $('#tabs').children[n]?.focus(); }
};
$('#thumbs').onclick = e => { const b = e.target.closest('.th'); if (b) { goTo(+b.dataset.i); sc().focus({ preventScroll: true }); } };
$('#thumbs').addEventListener('scroll', () => refresh());
sc().addEventListener('scroll', () => { refresh(); schedSave(); }, { passive: true });
sc().addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); const d = doc(); if (d) setZoom(d.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
new ResizeObserver(() => { if (doc()) { layout(); refresh(); } fitTabs(); }).observe(sc());
addEventListener('resize', fitTabs);
// the canvases can go blank after minimise/restore or a GPU reset: redraw whatever is visible
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(true); });
addEventListener('focus', () => refresh(true));
$('#pageIn').onchange = e => goTo((+e.target.value || 1) - 1);
$('#pageIn').onkeydown = e => { if (e.key === 'Enter') { goTo((+e.target.value || 1) - 1); sc().focus({ preventScroll: true }); } };
$('#prev').onclick = () => goTo(doc().page - 1); $('#next').onclick = () => goTo(doc().page + 1);
$('#zIn').onclick = () => setZoom(doc().zoom * 1.2); $('#zOut').onclick = () => setZoom(doc().zoom / 1.2); $('#zReset').onclick = () => setZoom(1);
const toggleSide = v => { cfg.side = v ?? !cfg.side; save(); syncUI(); layout(); refresh(); };
$('#sideClose').onclick = () => toggleSide(false); $('#sideToggle').onclick = () => toggleSide();
const toggleOv = v => { cfg.overlay = v ?? !cfg.overlay; save(); refreshOverlays(); };
$('#ovToggle').onclick = () => toggleOv(); $('#ovMode').onchange = e => { cfg.ovMode = e.target.value; save(); refreshOverlays(); };
$('#regionBtn').onclick = $('#runRegion').onclick = () => setRegionMode(!regionMode);
$('#runAll').onclick = () => run('all'); $('#runPage').onclick = () => run('cur'); $('#stopBtn').onclick = () => { cancel = true; status('עוצר…'); };
$('#runRange').onclick = () => { const b = $('#rangeBox'); b.hidden = !b.hidden; $('#runRange').setAttribute('aria-expanded', !b.hidden); if (!b.hidden) $('#range').focus(); };
$('#rangeGo').onclick = () => run('range'); $('#range').onkeydown = e => { if (e.key === 'Enter') run('range'); };
$('#scriptSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.script = b.dataset.v; save(); syncEngineUi(); } };
$('#modeSeg2').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.op = b.dataset.v; save(); syncEngineUi(); syncUI(); } };
$('#engine').onchange = e => { cfg.engine = e.target.value; save(); syncEngineUi(); };
document.querySelectorAll('.vtabs [role=tab]').forEach(b => b.onclick = () => setView(b.dataset.v));
$('#text').oninput = () => { if (doc()) { doc().text = $('#text').value; doc().edited = true; schedSave(); } };
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#text').value); toast('הטקסט הועתק ללוח'); } catch { toast('ההעתקה נכשלה'); } };
$('#save').onclick = () => saveBlob(new Blob(['\ufeff' + $('#text').value], { type: 'text/plain' }), baseName() + '.txt', 'טקסט', { 'text/plain': ['.txt'] });
$('#docx').onclick = async () => { if (!$('#text').value.trim()) return toast('אין טקסט לייצוא'); try { saveBlob(await O.buildDocx($('#text').value), baseName() + '.docx', 'Word', { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] }); } catch (e) { toast('הייצוא נכשל: ' + e.message); } };
$('#spdf').onclick = async () => {
  const d = doc(); if (!d || !d.pages.some(p => p.result)) return toast('אין עמודים שזוהו — הריצו זיהוי ואז שמרו');
  status('בונה PDF…'); try { const r = await E.searchablePdf(d, getPdfPage, (i, n) => status(`בונה PDF · עמוד ${i}/${n}`)); await saveBlob(new Blob([r.bytes], { type: 'application/pdf' }), baseName() + ' - OCR.pdf', 'PDF', { 'application/pdf': ['.pdf'] }); toast(`נשמר PDF עם שכבת טקסט: ${r.pages} עמ׳, ${r.words} מילים`); }
  catch (e) { toast('שמירת ה-PDF נכשלה: ' + (e.message || e)); }
};
$('#joinBtn').onclick = () => { const t = $('#text'); if (!t.value.trim()) return toast('אין טקסט לעיבוד'); t.value = O.joinText(t.value); if (doc()) { doc().text = t.value; doc().edited = true; } toast('מעברי השורה הוחלפו ברווח'); };
const fontStep = d => { cfg.font = Math.min(34, Math.max(14, cfg.font + d)); applyTheme(); save(); };
$('#fontPlus').onclick = () => fontStep(2); $('#fontMinus').onclick = () => fontStep(-2);
$('#openSettings').onclick = () => openDrawer(true); $('#closeSettings').onclick = () => openDrawer(false); $('#scrim').onclick = () => openDrawer(false);
$('#modelHeb').onchange = e => { cfg.modelHeb = e.target.value; save(); syncEngineUi(); };
$('#modelRashi').onchange = e => { cfg.modelRashi = e.target.value; save(); syncEngineUi(); };
$('#par').onchange = e => { cfg.par = e.target.value; save(); };
$('#ffSel').onchange = e => { cfg.ff = e.target.value; applyTheme(); save(); $('#ffPrev').style.fontFamily = `"${cfg.ff}"`; };
$('#ffSys').onclick = async () => { try { const f = await window.queryLocalFonts(); fillFonts([...new Set(f.map(x => x.family))].sort()); $('#ffSys').hidden = true; } catch { toast('אין הרשאה לרשימת גופנים'); } };
$('#modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.mode = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#densSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.dens = b.dataset.v; applyTheme(); save(); buildSettings(); layout(); refresh(true); } };
$('#swatches').onclick = e => { const s = e.target.closest('.sw'); if (s) { cfg.seed = s.dataset.k; applyTheme(); save(); buildSettings(); } };
$('#fontRange').oninput = e => { cfg.font = +e.target.value; applyTheme(); save(); };
$('#sofit').onchange = e => { cfg.sofit = e.target.checked; save(); }; $('#cols').onchange = e => { cfg.cols = e.target.checked; save(); };
document.querySelectorAll('.rail-item').forEach(b => b.onclick = () => { screen(b.dataset.screen); save(); });
async function pasteImg(items) {
  const fs = [];
  for (const it of items) for (const ty of it.types) if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'הדבקה.png', { type: ty }));
  if (fs.length) openFiles(fs, 'הדבקה'); else toast('אין תמונה בלוח');
}
$('#paste').onclick = async () => { try { await pasteImg(await navigator.clipboard.read()); } catch { toast('אין תמונה בלוח'); } };
addEventListener('paste', e => { if (e.target.closest?.('textarea,input')) return; const f = [...(e.clipboardData?.files || [])]; if (f.length) openFiles(f, 'הדבקה'); });
addEventListener('contextmenu', e => { if (!e.target.closest('textarea,input')) e.preventDefault(); });
const typing = t => t.closest?.('textarea,input,select,[contenteditable]');
addEventListener('keydown', e => {
  const c = e.ctrlKey || e.metaKey, code = e.code, d = doc(), inOcr = cfg.screen === 'ocr';
  if (code === 'F5' && inOcr) { e.preventDefault(); return refresh(true); }
  if (code === 'Escape') { if ($('#drawer').classList.contains('open')) { e.preventDefault(); return openDrawer(false); } if (regionMode) return setRegionMode(false); }
  if (inOcr && !c && !e.altKey && !e.shiftKey && d && d.pages.length && !typing(e.target) && !$('#drawer').classList.contains('open') && !e.target.closest('.tab,button.th,.seg,.sw')) {
    const m = { ArrowLeft: 1, PageDown: 1, ArrowRight: -1, PageUp: -1 }[code];
    if (m) { e.preventDefault(); return goTo(d.page + m); }
    if (code === 'Home') { e.preventDefault(); return goTo(0); }
    if (code === 'End') { e.preventDefault(); return goTo(d.pages.length - 1); }
    if (code === 'ArrowDown' && document.activeElement !== sc()) { e.preventDefault(); return sc().scrollBy(0, 70); }
    if (code === 'ArrowUp' && document.activeElement !== sc()) { e.preventDefault(); return sc().scrollBy(0, -70); }
  }
  if (e.altKey && code === 'PageDown' && d) { e.preventDefault(); return goTo(d.page + 1); }
  if (e.altKey && code === 'PageUp' && d) { e.preventDefault(); return goTo(d.page - 1); }
  if (!c) return;
  if (code === 'Enter') { e.preventDefault(); run('all'); }
  else if (code === 'KeyO' && e.shiftKey) { e.preventDefault(); run('cur'); }
  else if (code === 'KeyA' && e.shiftKey) { e.preventDefault(); setRegionMode(!regionMode); }
  else if (code === 'KeyF' && e.shiftKey) { e.preventDefault(); screen('library'); setTimeout(() => $('#lq')?.focus(), 50); }
  else if (code === 'KeyO') { e.preventDefault(); pickOpen(); }
  else if (code === 'KeyW') { e.preventDefault(); if (e.shiftKey) { while (docs.length) closeTab(docs.length - 1); } else if (cur >= 0) closeTab(cur); }
  else if (code === 'KeyT' && e.shiftKey) { e.preventDefault(); reopenTab(); }
  else if (code === 'KeyR') { e.preventDefault(); screen('ocr'); }
  else if (code === 'Comma') { e.preventDefault(); openDrawer(!$('#drawer').classList.contains('open')); }
  else if (code === 'KeyL' && e.shiftKey) { e.preventDefault(); toggleSide(); }
  else if (code === 'KeyM') { e.preventDefault(); toggleOv(); }
  else if (code === 'Tab' && docs.length > 1) { e.preventDefault(); select((cur + (e.shiftKey ? -1 : 1) + docs.length) % docs.length); }
  else if (/^Digit[1-9]$/.test(code) && docs[+code.slice(5) - 1]) { e.preventDefault(); select(+code.slice(5) - 1); }
  else if ((code === 'Equal' || code === 'NumpadAdd') && d) { e.preventDefault(); setZoom(d.zoom * 1.2); }
  else if ((code === 'Minus' || code === 'NumpadSubtract') && d) { e.preventDefault(); setZoom(d.zoom / 1.2); }
  else if ((code === 'Digit0' || code === 'Numpad0') && d) { e.preventDefault(); setZoom(1); }
});
['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); sc().classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); sc().classList.remove('drag'); }));
addEventListener('drop', e => { if (!S.native) openFiles(e.dataTransfer.files); });
S.onFileDrop(paths => openPaths(paths), over => sc().classList.toggle('drag', over));
if (T?.window) {
  const w = T.window.getCurrentWindow(); $('#winctl').hidden = false;
  $('#wMin').onclick = () => w.minimize(); $('#wMax').onclick = () => w.toggleMaximize(); $('#wClose').onclick = async () => { await saveSession(); w.close(); };
}
addEventListener('beforeunload', () => { saveSession(); });

// ---------- library
const lib = initLibrary({ root: $('#library'), open: p => openPaths(p), toast, getPdfLib: loadPdfLib });

// ---------- start
$('#range').value = ''; fillFonts(); applyTheme(); renderTabs(); rebuild(false); fillSelects(); syncEngineUi(); screen(cfg.screen === 'library' ? 'library' : 'ocr');
(async () => {
  await detect();
  const args = await S.launchArgs();
  const restored = await restoreSession();
  if (args.length) await openPaths(args);
  else if (!restored && cfg.screen !== 'library') screen('library');
})();

// ---------- test hooks used by CI: #dark #compact #drawer #demo #overlay #conf #open=file.pdf #run #library
{
  const h = location.hash.slice(1).split(',');
  if (h.includes('dark')) { cfg.mode = 'dark'; applyTheme(); }
  if (h.includes('compact')) { cfg.dens = 'compact'; applyTheme(); }
  if (h.includes('demo')) {
    const lines = ['בראשית ברא אלהים את השמים ואת הארץ.', 'והארץ היתה תהו ובהו וחשך על פני תהום', 'ורוח אלהים מרחפת על פני המים.'];
    const c = document.createElement('canvas'); c.width = 1000; c.height = 1400; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1400); g.fillStyle = '#111'; g.font = '44px "Frank Ruehl CLM",serif'; g.direction = 'rtl'; g.textAlign = 'right';
    lines.forEach((l, i) => g.fillText(l, 920, 160 + i * 80)); const bm = await createImageBitmap(c);
    const confs = [98, 96, 91, 88, 73, 99, 95, 62, 97, 94, 90, 85, 99, 97, 93, 96]; let k = 0;
    const result = { w: 1000, h: 1400, engine: 'oneocr', conf: 90, lines: lines.map((l, i) => { let x = 920; const words = l.split(' ').map(t => { const wd = t.length * 24; x -= wd; const b = [x, 160 + i * 80 - 38, x + wd, 160 + i * 80 + 14]; x -= 12; return { t, c: confs[k++ % confs.length], b }; }); return { text: l, conf: 90, box: [words.at(-1).b[0], 160 + i * 80 - 38, 920, 160 + i * 80 + 14], words }; }) };
    const mk = (name, kind, n) => newDoc({ name, kind, loaded: true, pages: Array.from({ length: n }, () => ({ w: 1000, h: 1400, bitmap: bm, result: null, text: '' })), text: kind === 'pdf' ? lines.join('\n') : '' });
    const d1 = mk('דוגמה.pdf', 'pdf', 4), d2 = mk('עמוד 2.png', 'img', 1); d1.pages[0].result = result; d1.pages[0].text = lines.join('\n'); docs.length = 0; docs.push(d1, d2); screen('ocr'); await select(0);
  }
  if (h.includes('overlay')) { cfg.overlay = true; refreshOverlays(); }
  if (h.includes('conf')) setView('conf');
  if (h.includes('drawer')) openDrawer(true);
  if (h.includes('library')) screen('library');
  const o = h.find(x => x.startsWith('open='));
  if (o) { const r = await fetch(o.slice(5)); await openFiles([new File([await r.blob()], o.slice(5), { type: 'application/pdf' })]); }
  if (h.includes('run')) { cfg.engine = 'wasm'; await run('all'); }
  window.__kore = {
    cfg, docs, run, select, openPaths, getDoc: doc, avail: () => avail, busy: () => busy, applyTheme, how: () => oneocrHow, err: () => oneocrErr,
    region: async (i, r) => { const d = doc(), res = await ocrOne(d, i, r); finishPage(d, i, res, true); },
    spdfTest: async () => { const d = doc(), r = await E.searchablePdf(d, getPdfPage), lib = await loadPdfLib(), pdf = await lib.getDocument({ data: r.bytes }).promise; const t = await E.embeddedText(await pdf.getPage(1)); return { pages: r.pages, words: r.words, size: r.bytes.length, text: t.slice(0, 160) }; },
  };
}
