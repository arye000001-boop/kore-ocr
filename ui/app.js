import { PALETTE, SEEDS } from './palette.js';
import { ICONS } from './icons.js';
import * as O from './ocr.js';
import * as S from './sys.js';
import * as E from './export.js';
import * as V from './viewer.js';
import { initLibrary } from './lib.js';
const $ = (s, r = document) => r.querySelector(s);
const T = window.__TAURI__;

// ---------- icons (Fluent, same set as Otzaria) + a few drawn here
const EXTRA = {
  wmin: '<path d="M4 9.5h12v1H4z"/>', wmax: '<path fill-rule="evenodd" d="M5 5h10v10H5zm1 1v8h8V6z"/>',
  spread: '<path fill-rule="evenodd" d="M2.5 4h7v12h-7zm1 1v10h5V5zM10.5 4h7v12h-7zm1 1v10h5V5z"/>', page1: '<path fill-rule="evenodd" d="M5.5 3h9v14h-9zm1 1v12h7V4z"/>',
  fs_enter: '<path d="M3 3.5a.5.5 0 0 1 .5-.5H7a.5.5 0 0 1 0 1H4v3a.5.5 0 0 1-1 0zM17 3.5a.5.5 0 0 0-.5-.5H13a.5.5 0 0 0 0 1h3v3a.5.5 0 0 0 1 0zM3 16.5a.5.5 0 0 0 .5.5H7a.5.5 0 0 0 0-1H4v-3a.5.5 0 0 0-1 0zM17 16.5a.5.5 0 0 1-.5.5H13a.5.5 0 0 1 0-1h3v-3a.5.5 0 0 1 1 0z"/>',
  fs_exit: '<path d="M6 3.5a.5.5 0 0 1 1 0V7H3.5a.5.5 0 0 1 0-1H6zM14 3.5a.5.5 0 0 0-1 0V7h3.5a.5.5 0 0 0 0-1H14zM6 16.5a.5.5 0 0 0 1 0V13H3.5a.5.5 0 0 0 0 1H6zM14 16.5a.5.5 0 0 1-1 0V13h3.5a.5.5 0 0 1 0 1H14z"/>',
  imm: '<path fill-rule="evenodd" d="M4.5 3h11A1.5 1.5 0 0 1 17 4.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15.5v-11A1.5 1.5 0 0 1 4.5 3zm0 1a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5v-11a.5.5 0 0 0-.5-.5zM7 6.5h6a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5V7a.5.5 0 0 1 .5-.5z"/>',
  palette: '<path fill-rule="evenodd" d="M10 2a8 8 0 1 0 0 16 2 2 0 0 0 1.5-3.3 1.4 1.4 0 0 1 1.1-2.3H14a4 4 0 0 0 4-4C18 4.6 14.4 2 10 2zM5.5 10a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm2-3.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm4 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm2.5 3a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/>',
};
const icon = n => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[n] || EXTRA[n] || ''}</svg>`;
const hydrate = r => r.querySelectorAll('[data-i]').forEach(e => { if (!e.querySelector(':scope>svg')) e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)); });

// ---------- settings & theme (everything is remembered)
const FONTS = [['Frank Ruehl CLM', 'פרנק ריהל'], ['Taamey David CLM', 'טעמי דוד'], ['Taamey Ashkenaz', 'טעמי אשכנז'], ['Keter YG', 'כתר'], ['Shofar', 'שופר'], ['Noto Serif Hebrew', 'נוטו סריף'], ['Noto Rashi Hebrew', 'נוטו רש״י'], ['Tinos', 'Tinos']];
const PAGE_THEMES = { white: ['רגיל', '#ffffff', 'none', 'normal'], sepia: ['ספיה', '#f3e7c9', 'none', 'multiply'], green: ['ירקרק', '#d5e8d0', 'none', 'multiply'], gray: ['אפור', '#d9d9d9', 'none', 'multiply'], night: ['לילה', '#171717', 'invert(.9) hue-rotate(180deg)', 'normal'], custom: ['צבע מותאם…', '', 'none', 'multiply'] };
const DEF = { mode: 'auto', seed: 'darkBrown', dens: 'normal', font: 20, ff: 'Frank Ruehl CLM', engine: 'auto', script: 'heb', op: 'ocr', modelHeb: 'heb4', modelRashi: 'DictaRashi', cols: true, sofit: true, side: true, sideTab: 'thumbs', overlay: false, ovMode: 'words', par: 'auto', screen: 'ocr', ocr: false, pcolor: 'white', pcustom: '#f3e7c9', spread: 0, fit: 'width', remember: true, sset: 'look', tight: false };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('kore') || '{}') }; } catch {}
V.setGap(cfg.tight);
const save = () => { try { localStorage.setItem('kore', JSON.stringify(cfg)); } catch {} S.storeSet('cfg', cfg); };
const isDark = () => cfg.mode === 'dark' || (cfg.mode === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
function applyTheme() {
  const d = isDark(), p = PALETTE[`${cfg.seed}-${d ? 'd' : 'l'}`] || PALETTE['darkBrown-l'], r = document.documentElement;
  r.classList.toggle('dark', d); r.classList.toggle('compact', cfg.dens === 'compact');
  for (const k in p) r.style.setProperty('--' + k, p[k]);
  r.style.setProperty('--fs', cfg.font + 'px'); r.style.setProperty('--read', `"${cfg.ff}","Frank Ruehl CLM","Taamey David CLM",serif`);
}
function applyPageTheme() {
  const t = PAGE_THEMES[cfg.pcolor] || PAGE_THEMES.white, v = $('#views');
  v.style.setProperty('--pgbg', cfg.pcolor === 'custom' ? cfg.pcustom : t[1]); v.style.setProperty('--pgfilter', t[2]); v.style.setProperty('--pgblend', t[3]);
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyTheme);
let toastT;
function status(s) { $('#statusText').textContent = s; }
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); status(m); }

// ---------- engines & models
let avail = { oneocr: false, tesseract: false, cpus: 2, pool: 1 }, oneocrErr = '', oneocrHow = '', external = new Set();
const BUILTIN = [['heb4', 'מרובע · heb4'], ['DictaRashi', 'רש״י · דיקטה'], ['heb_rashi7', 'רש״י · Boro']];
let models = BUILTIN;
async function detect() {
  let raw = {}; try { if (S.native) raw = await S.invoke('detect_engines'); } catch {}
  avail.tesseract = !!raw.tesseract; avail.cpus = raw.cpus || 2; avail.pool = raw.pool || 1;
  if (raw.oneocr) {
    try { oneocrHow = await S.invoke('engine_check'); avail.oneocr = true; oneocrErr = ''; } catch (e) { avail.oneocr = false; oneocrErr = String(e); }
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
  if (cfg.engine === 'oneocr' && !avail.oneocr && S.native && oneocrErr) cfg.engine = 'auto';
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
  chip.textContent = txt + (bad ? ` · Windows OCR לא זמין (${oneocrErr.slice(0, 110)})` : ''); chip.title = bad ? oneocrErr : txt;
  $('#statusEngine').textContent = O.engineLabel(e);
  document.querySelectorAll('#scriptSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === cfg.script));
  document.querySelectorAll('#modeSeg2 button').forEach(b => { b.setAttribute('aria-selected', b.dataset.v === cfg.op); b.classList.toggle('on', b.dataset.v === cfg.op); });
  $('#ocrOpts').hidden = cfg.op !== 'ocr'; $('#runRegion').hidden = cfg.op !== 'ocr';
  $('#modeHint').textContent = cfg.op === 'ocr' ? 'זיהוי הטקסט מתוך תמונת העמוד (לסריקות ולקבצים ללא טקסט).' : 'הוצאת הטקסט שכבר מוטבע בקובץ ה-PDF, ללא OCR. מהיר, ומדויק לקבצים דיגיטליים.';
}

// ---------- documents. PDFs open straight from disk (HTTP ranges): nothing big is ever copied into memory
const docs = [], closed = []; let cur = -1, busy = false, cancel = false, nid = 1;
const doc = () => docs[cur];
const sc = () => doc()?.v?.sc;
let pdfLib;
async function loadPdfLib() {
  if (!pdfLib) { pdfLib = await import('./vendor/pdf.min.js'); pdfLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', location.href).href; }
  return pdfLib;
}
const hashKey = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const isImgExt = e => ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp'].includes(e);
const newDoc = o => Object.assign({ id: nid++, name: '', path: null, kind: 'img', srcs: [], pages: [], zoom: 1, fit: cfg.fit, spread: cfg.spread, page: 0, text: '', edited: false, loaded: false, pdf: null, _pp: {}, key: null, v: null }, o);
const newLibTab = () => newDoc({ kind: 'lib', name: 'ספרייה', loaded: false, fit: null });
const bytesOfSrc = async s => s.path ? S.readFile(s.path) : new Uint8Array(await s.file.arrayBuffer());

// per-book reading position, kept for good (not just between two launches)
let posMap = {}, posT;
const posKey = d => d.path || (d.srcs.length === 1 && d.srcs[0].path) || null;
function savePos(d) {
  const k = d && cfg.remember && d.loaded && d.v && posKey(d); if (!k) return;
  const a = d.v.anchor || { i: d.page, f: 0 };
  posMap[k] = { page: a.i, f: a.f, zoom: d.zoom, fit: d.fit, spread: d.spread, t: Date.now() };
  clearTimeout(posT); posT = setTimeout(flushPos, 1500);
}
function flushPos() {
  const ks = Object.keys(posMap); if (ks.length > 3000) ks.sort((a, b) => posMap[a].t - posMap[b].t).slice(0, ks.length - 2500).forEach(k => delete posMap[k]);
  S.storeSet('pos', posMap);
}

function ensureView(d) {
  if (d.v) return;
  V.mount(d, $('#views'), $('#sidehost'), icon);
  d.v.onPage = x => { if (x === doc()) { syncUI(); syncThumbSel(x); } savePosSoon(x); };
  d.v.onBack = x => { if (x === doc()) syncUI(); };
  d.v.onLinkFail = m => toast(m);
  d.v.onRendered = (x, i) => { if (startupDone && x === doc()) reveal(); };
  d.v.sc.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); V.setZoom(d, d.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); syncUI(); savePosSoon(d); } }, { passive: false });
  d.v.thumbs.addEventListener('click', e => { const b = e.target.closest('.th'); if (b) { V.goTo(d, +b.dataset.i); d.v.sc.focus({ preventScroll: true }); } });
}
let psT; const savePosSoon = d => { clearTimeout(psT); psT = setTimeout(() => { savePos(d); schedSave(); }, 600); };
function syncThumbSel(d) { if (!d.v) return; d.v.ths.forEach((pic, i) => { const b = pic.parentElement; if (i === d.page) { b.setAttribute('aria-current', 'true'); if (!d.v.sd.querySelector('.thumbs').hidden) b.scrollIntoView({ block: 'nearest' }); } else b.removeAttribute('aria-current'); }); }

function loadDoc(d) {
  if (d.loading) return d.loading;
  d.loading = (async () => {
    try {
      ensureView(d);
      if (d.kind === 'pdf') {
        const lib = await loadPdfLib(), s = d.srcs[0];
        const mk = async () => ({ ...(s.path && S.native ? { url: S.fileUrl(s.path), rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: false } : { data: (d._data ||= await bytesOfSrc(s)).slice() }), isOffscreenCanvasSupported: false, ...(window.__koreOpts || {}) }); // images are decoded on the main thread: measured faster to first sharp page and ~50 MB less
        d.pdf = await lib.getDocument(await mk()).promise;
        d.reopen = async () => { try { d.pdf.destroy(); } catch {} d._pp = {}; d.pdf = await lib.getDocument(await mk()).promise; };
        const first = await d.pdf.getPage(1), vp = first.getViewport({ scale: 1 }); d._pp[0] = first;
        try { d.scanned = (await first.getTextContent()).items.length < 3; } catch {} // no real text on page 1: a scan
        d.pages = Array.from({ length: d.pdf.numPages }, (_, i) => ({ w: vp.width, h: vp.height, known: i === 0, result: null, text: '' }));
      } else {
        d.pages = d.srcs.map(src => ({ w: 1000, h: 1414, known: false, src, result: null, text: '' }));
      }
      await restoreResults(d);
      const q = cfg.remember && posKey(d) && posMap[posKey(d)];
      if (q) { d.spread = q.spread ?? d.spread; d.zoom = q.zoom || 1; d.fit = q.fit ?? null; d.page = Math.min(q.page || 0, d.pages.length - 1); } else d.fit = d.fit || cfg.fit;
      V.setAnchor(d, d.page, q ? q.f : 0); V.build(d);
      if (d.kind !== 'pdf') { for (let i = 0; i < Math.min(d.pages.length, 40); i++) await V.learn(d, i).catch(() => {}); }
      if (d.fit) d.zoom = V.fitZoom(d, d.fit);
      V.layout(d);
      d.loaded = true; if (d === doc()) { V.activate(d, true); afterSwitch(); }
    } catch (e) { d.error = String(e.message || e); toast('שגיאה בפתיחת ' + d.name + ': ' + d.error); }
    d.loading = null;
  })();
  return d.loading;
}
async function restoreResults(d) {
  if (!d.key) return; const r = await S.storeGet('res_' + d.key); if (!Array.isArray(r) || r.length !== d.pages.length) return;
  r.forEach((x, i) => { if (x) { d.pages[i].result = x.r; d.pages[i].text = x.t || ''; } });
}
async function persistResults(d) { if (!d.key || !d.loaded || !d._resDirty) return; d._resDirty = false; await S.storeSet('res_' + d.key, d.pages.map(p => p.result ? { r: p.result, t: p.text } : null)); }

/** New documents take the place of the library tab they were opened from (same tab); otherwise they are appended. */
function placeDocs(list) {
  const libIdx = doc()?.kind === 'lib' ? cur : -1;
  if (libIdx >= 0 && list.length) { docs.splice(libIdx, 1, ...list); } else docs.push(...list);
  return docs.indexOf(list[list.length - 1]);
}
async function openPaths(paths, activate = true) {
  paths = paths.filter(Boolean); if (!paths.length) return;
  const pdfs = paths.filter(p => S.fileExt(p) === 'pdf'), imgs = paths.filter(p => isImgExt(S.fileExt(p))), fresh = []; let existing = -1;
  for (const p of pdfs) { const ex = docs.findIndex(d => d.path === p); if (ex >= 0) { existing = ex; continue; } fresh.push(newDoc({ name: S.fileName(p), path: p, kind: 'pdf', srcs: [{ path: p }], key: hashKey(p) })); }
  if (imgs.length === 1) { const p = imgs[0], ex = docs.findIndex(d => d.path === p); if (ex >= 0) existing = ex; else fresh.push(newDoc({ name: S.fileName(p), path: p, kind: 'img', srcs: [{ path: p }], key: hashKey(p) })); }
  else if (imgs.length > 1) fresh.push(newDoc({ name: `${S.fileName(imgs[0])} +${imgs.length - 1}`, kind: 'img', srcs: imgs.map(path => ({ path })), key: hashKey(imgs.join('|')) }));
  if (!fresh.length && existing < 0) return toast('סוג קובץ שאינו נתמך');
  let target;
  if (fresh.length) target = placeDocs(fresh);
  else { target = existing; if (doc()?.kind === 'lib') { const lib = cur; docs.splice(lib, 1); if (target > lib) target--; } }
  if (activate) await select(target); else renderTabs();
  schedSave();
}
async function openFiles(files, name) { // browser / clipboard files: no path, so they are not restored later
  files = [...files]; if (!files.length) return;
  const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name), pdfs = files.filter(isPdf), imgs = files.filter(f => !isPdf(f)), fresh = [];
  for (const f of pdfs) fresh.push(newDoc({ name: f.name, kind: 'pdf', srcs: [{ file: f }] }));
  if (imgs.length) fresh.push(newDoc({ name: name || (imgs.length > 1 ? `${imgs[0].name} +${imgs.length - 1}` : imgs[0].name), kind: 'img', srcs: imgs.map(file => ({ file })) }));
  await select(placeDocs(fresh));
}
function openLibraryTab(reuse) {
  const ex = reuse ? docs.findIndex(d => d.kind === 'lib') : -1;
  if (ex >= 0) return select(ex);
  docs.push(newLibTab()); return select(docs.length - 1);
}
function showKind(k) { $('#library').classList.toggle('on', k === 'lib'); $('#ocr').classList.toggle('on', k !== 'lib'); document.body.classList.toggle('inlib', k === 'lib'); }
async function select(i) {
  const o = doc(); if (o?.v) { savePos(o); o.text = $('#text').value; V.activate(o, false); if (cur !== i) V.trimInactive(o); }
  cur = i; const d = doc(); renderTabs();
  if (!d) { showKind('lib'); return; }
  if (d.kind === 'lib') { showKind('lib'); docs.forEach(x => V.releaseAll(x)); lib?.show(); syncUI(); schedSave(); return; }
  showKind('doc'); ensureView(d); $('#text').value = d.text || ''; renderConf();
  if (d.loaded) { V.activate(d, true); afterSwitch(); } else { syncUI(); await loadDoc(d); if (doc() === d && !d.loaded) syncUI(); }
  schedSave();
}
function afterSwitch() { const d = doc(); if (!d) return; showSideTab(cfg.sideTab); syncUI(); syncThumbSel(d); applyPageTheme(); fitToolbar(); V.refresh(d); }
function closeTab(i) {
  const [d] = docs.splice(i, 1);
  if (d.kind !== 'lib') { savePos(d); persistResults(d); flushPos(); closed.push({ ...d, v: null, pdf: null, _pp: {}, loaded: false, loading: null }); V.unmount(d); while (closed.length > 10) closed.shift(); }
  if (!docs.length) { docs.push(newLibTab()); cur = -1; select(0); return; }
  cur = Math.min(i, docs.length - 1); const k = cur; cur = -1; select(k);
}
function reopenTab() { const d = closed.pop(); if (d) { docs.push(d); select(docs.length - 1); } }

// ---------- session: tabs, text and OCR results survive restarts (stored next to the exe)
let saveT;
function schedSave() { clearTimeout(saveT); saveT = setTimeout(saveSession, 900); }
async function saveSession() {
  const o = doc(); if (o) { savePos(o); if (!$('#text').hidden) o.text = $('#text').value; }
  const keep = docs.filter(d => d.kind === 'lib' || d.srcs.every(s => s.path));
  await S.storeSet('session', { cur: Math.max(0, keep.indexOf(o)), tabs: keep.map(d => d.kind === 'lib' ? { kind: 'lib', name: d.name } : ({ name: d.name, kind: d.kind, srcs: d.srcs.map(s => s.path), page: d.page, zoom: d.zoom, fit: d.fit, spread: d.spread, text: d.text, edited: d.edited, key: d.key })) });
  flushPos(); for (const d of docs) persistResults(d);
}
async function restoreSession() {
  const s = await S.storeGet('session'); if (!s || !Array.isArray(s.tabs) || !s.tabs.length) return false; if (!s.tabs.some(t => t.kind !== 'lib')) return false;
  for (const t of s.tabs) if (t.kind === 'lib') docs.push(newLibTab()); else docs.push(newDoc({ name: t.name, kind: t.kind, path: t.srcs.length === 1 ? t.srcs[0] : null, srcs: t.srcs.map(path => ({ path })), page: t.page || 0, zoom: t.zoom || 1, fit: t.fit ?? cfg.fit, spread: t.spread ?? cfg.spread, text: t.text || '', edited: !!t.edited, key: t.key }));
  await select(Math.min(s.cur || 0, docs.length - 1)); return true;
}

function renderTabs() {
  const el = $('#tabs'); el.innerHTML = '';
  docs.forEach((d, i) => {
    const t = document.createElement('div');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.tabIndex = i === cur ? 0 : -1; t.dataset.i = i;
    t.setAttribute('aria-selected', i === cur); t.title = d.path || d.name;
    t.innerHTML = `<span class="ti">${icon(d.kind === 'lib' ? 'library' : d.kind === 'pdf' ? 'document_pdf' : 'image')}</span><span class="n"></span><button class="x" tabindex="-1" aria-label="סגירת הכרטיסייה" title="סגירה (Ctrl+W)">${icon('dismiss')}</button>`;
    t.querySelector('.n').textContent = d.name; el.append(t);
  });
  fitTabs();
}
function fitTabs() {
  const n = docs.length; if (!n) return;
  const tb = $('#titlebar'); let used = 0;
  for (const c of tb.children) { if (c.id === 'tabs' || c.classList.contains('grow') || c.hidden) continue; const cs = getComputedStyle(c); used += c.offsetWidth + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0); }
  const room = tb.clientWidth - used - 28; // keep a strip of the bar free for dragging the window
  const w = Math.max(60, Math.min(140, Math.floor(room / n)));
  document.querySelectorAll('.tab').forEach(t => { t.style.width = t.style.flexBasis = w + 'px'; t.querySelector('.ti').hidden = w < 100; t.querySelector('.x').hidden = w < 80 && t.getAttribute('aria-selected') !== 'true'; });
}

// ---------- toolbar state
function syncUI() {
  const d = doc(), n = d?.pages.length || 0, ready = !!d?.loaded && d.kind !== 'lib';
  $('#pageIn').value = n ? d.page + 1 : 0; $('#pageIn').max = n; $('#pageTotal').textContent = n;
  $('#side').hidden = !cfg.side || false; $('#sideToggle').setAttribute('aria-pressed', !!cfg.side);
  $('#prev').disabled = !ready || d.page <= 0; $('#next').disabled = !ready || d.page >= n - 1;
  $('#backJump').hidden = !(d?.v?.back?.length);
  $('#zLab').textContent = ready ? V.realPct(d) + '%' : '—';
  for (const id of ['zIn', 'zOut', 'fitBtn', 'spreadBtn', 'pcolorBtn', 'zLab', 'ovToggle', 'regionBtn']) $('#' + id).disabled = !ready && id !== 'pcolorBtn';
  { const toPage = d?.fit === 'width'; $('#fitBtn').innerHTML = icon(toPage ? 'page_fit' : 'arrow_autofit_width'); $('#fitBtn').title = toPage ? 'התאמה לעמוד שלם (Ctrl+8)' : 'התאמה לרוחב (Ctrl+9)'; $('#fitBtn').setAttribute('aria-label', $('#fitBtn').title); $('#fitBtn').setAttribute('aria-pressed', !!d?.fit); }
  const sp = d?.spread || 0; $('#spreadBtn').setAttribute('aria-pressed', sp !== 0); $('#spreadBtn').title = sp === 0 ? 'עמוד יחיד — לחצו לשני עמודים (Ctrl+2)' : sp === 1 ? 'שני עמודים — לחצו ל"שני עמודים, הראשון לבד"' : 'שני עמודים, הראשון לבד — לחצו לעמוד יחיד';
  $('#spreadBtn').innerHTML = icon(sp ? 'spread' : 'page1');
  for (const id of ['runAll', 'runPage', 'runRegion', 'runRange', 'rangeGo']) $('#' + id).disabled = busy || !ready || (cfg.op === 'extract' && d?.kind !== 'pdf');
  $('#stopBtn').hidden = !busy;
  $('#ovToggle').setAttribute('aria-pressed', cfg.overlay); $('#ovMode').value = cfg.ovMode; $('#ovMode').hidden = !cfg.overlay; $('#legend').hidden = !cfg.overlay;
  $('#ocrToggle').setAttribute('aria-pressed', !!cfg.ocr); $('#textCard').hidden = !cfg.ocr; $('#tgrip').hidden = !cfg.ocr;
  syncFsUi();
  const rs = d ? d.pages.filter(p => p.result) : [];
  $('#textInfo').textContent = rs.length ? `${rs.length} עמ׳ זוהו · ביטחון ממוצע ${Math.round(rs.reduce((a, p) => a + p.result.conf, 0) / rs.length)}%` : '';
}
function showSideTab(t) {
  cfg.sideTab = t; const d = doc();
  document.querySelectorAll('.stabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  $('#searchBox').hidden = t !== 'search';
  if (d?.v) { d.v.thumbs.hidden = t !== 'thumbs'; d.v.outline.hidden = t !== 'outline'; d.v.search.hidden = t !== 'search'; if (t === 'outline' && d.loaded) V.loadOutline(d); if (t === 'thumbs') V.refresh(d, false); }
}
const setSide = v => { cfg.side = v ?? !cfg.side; save(); syncUI(); const d = doc(); if (d?.loaded) { V.layout(d); V.refresh(d); } };
const setOcr = v => { cfg.ocr = v ?? !cfg.ocr; save(); syncUI(); const d = doc(); if (d?.loaded) { V.layout(d); V.refresh(d); } fitToolbar(); };
function setSpread(m) { const d = doc(); if (!d?.loaded) return; V.setSpread(d, m); cfg.spread = m; save(); syncUI(); savePosSoon(d); }
function setPcolor(k) { cfg.pcolor = k; save(); applyPageTheme(); }

// ---------- overlay: what was recognised, where, and how sure
const cc = c => c >= 90 ? 'c1' : c >= 75 ? 'c2' : 'c3';
function buildOverlay(i) {
  const d = doc(), p = d?.pages[i], el = d?.v?.pgs[i]; if (!el) return;
  el.querySelector('.ov')?.remove(); if (!p?.result || !cfg.overlay) return;
  const r = p.result, ov = document.createElement('div'); ov.className = 'ov';
  const box = (b, c, tip) => `<i class="${cc(c)}" style="left:${(b[0] / r.w * 100).toFixed(3)}%;top:${(b[1] / r.h * 100).toFixed(3)}%;width:${((b[2] - b[0]) / r.w * 100).toFixed(3)}%;height:${((b[3] - b[1]) / r.h * 100).toFixed(3)}%" data-tip="${tip.replace(/"/g, '&quot;')}"></i>`;
  ov.innerHTML = r.lines.map(l => cfg.ovMode === 'lines' ? box(l.box, l.conf, `${l.text} · ביטחון ${l.conf}%`) : l.words.map(w => box(w.b, w.c, `${w.t} · ביטחון ${w.c}%`)).join('')).join('');
  el.append(ov);
}
const refreshOverlays = () => { const d = doc(); if (d) d.pages.forEach((p, i) => buildOverlay(i)); syncUI(); };
const tip = $('#tip');
$('#views').addEventListener('mousemove', e => {
  const t = e.target.closest('.ov i'); if (!t) { tip.hidden = true; return; }
  tip.textContent = t.dataset.tip; tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14)) + 'px'; tip.style.top = (e.clientY + 18) + 'px';
});
$('#views').addEventListener('mouseleave', () => { tip.hidden = true; });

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
  const w = e.target.closest('w'), h = e.target.closest('.pgh'), d = doc();
  if (h) return V.goTo(d, +h.dataset.p, { smooth: true });
  if (!w) return;
  const i = +w.dataset.p; if (!cfg.overlay) { cfg.overlay = true; cfg.ovMode = 'words'; save(); }
  V.goTo(d, i, { smooth: true }); refreshOverlays();
  const r = d.pages[i].result, wd = r.lines[+w.dataset.l].words[+w.dataset.w];
  setTimeout(() => { const t = [...(d.v.pgs[i]?.querySelectorAll('.ov i') || [])].find(x => Math.abs(parseFloat(x.style.left) - wd.b[0] / r.w * 100) < .01 && Math.abs(parseFloat(x.style.top) - wd.b[1] / r.h * 100) < .01); t?.classList.add('flash'); }, 350);
});
function setView(v) {
  document.querySelectorAll('.vtabs [role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.v === v));
  $('#text').hidden = v !== 'edit'; $('#confView').hidden = v !== 'conf'; if (v === 'conf') renderConf();
}

// ---------- recognition
async function ocrCanvas(d, i) {
  const p = d.pages[i]; await V.learn(d, i);
  const px = d.kind === 'pdf' ? 2400 : Math.round(p.w * Math.min(1, 5000 / Math.max(p.w, p.h)));
  return V.paintForOcr(d, i, px);
}
function targetPages(d, scope) {
  if (scope === 'cur') return [d.page];
  if (scope === 'range') return O.parseRange($('#range').value, d.pages.length);
  return d.pages.map((p, i) => i);
}
function assemble(d) { const t = d.pages.map(p => p.text).filter(Boolean).join('\n\n'); d.text = t; if (doc() === d) $('#text').value = t; }
function putText(d, p, t) {
  const old = p.text; p.text = t;
  if (!d.edited) return assemble(d);
  const cur = doc() === d ? $('#text').value : d.text;
  d.text = old && cur.includes(old) ? cur.replace(old, t) : cur + (cur ? '\n\n' : '') + t; if (doc() === d) $('#text').value = d.text;
}
const parN = eng => cfg.par !== 'auto' ? +cfg.par : eng === 'wasm' ? 1 : Math.max(1, Math.min(avail.pool || 1, 3));
let fellBack = false;
async function ocrOne(d, i, region) {
  const full = await ocrCanvas(d, i), FW = full.width, FH = full.height; let c = full, ox = 0, oy = 0;
  if (region) { ox = Math.round(region.x0 * FW); oy = Math.round(region.y0 * FH); const w = Math.max(8, Math.round((region.x1 - region.x0) * FW)), h = Math.max(8, Math.round((region.y1 - region.y0) * FH)); c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(full, ox, oy, w, h, 0, 0, w, h); }
  const base = () => ({ script: cfg.script, engine: effEngine(), avail, external, modelHeb: cfg.modelHeb, modelRashi: cfg.modelRashi, cols: cfg.cols && !region });
  let res;
  try { res = await O.recognizePage(c, { ...base(), onProgress: f => status(`מזהה עמוד ${i + 1} · ${Math.round(f * 100)}%`) }); }
  catch (e) {
    if (effEngine() === 'oneocr') { oneocrErr = String(e); avail.oneocr = false; fillSelects(); syncEngineUi(); if (!fellBack) { fellBack = true; toast('Windows OCR נכשל (' + String(e).slice(0, 90) + ') — ממשיך עם Tesseract'); } res = await O.recognizePage(c, { ...base(), engine: O.resolveEngine('auto', avail) }); }
    else throw e;
  }
  if (c !== full) c.width = 0; full.width = 0;
  if (region) for (const l of res.lines) { l.box = [l.box[0] + ox, l.box[1] + oy, l.box[2] + ox, l.box[3] + oy]; for (const w of l.words) w.b = [w.b[0] + ox, w.b[1] + oy, w.b[2] + ox, w.b[3] + oy]; }
  res.fullW = FW; res.fullH = FH; return res;
}
function finishPage(d, i, res, region) {
  const p = d.pages[i];
  if (region && p.result) { p.result.lines.push(...res.lines); const all = p.result.lines.flatMap(l => l.words.map(w => w.c)); p.result.conf = Math.round(all.reduce((a, x) => a + x, 0) / Math.max(1, all.length)); }
  else if (region) p.result = { ...res, w: res.fullW, h: res.fullH };
  else p.result = res;
  const t = O.pageText(res, cfg.sofit);
  if (region) { d.text = ($('#text').value || d.text); d.text += (d.text ? '\n\n' : '') + t; if (doc() === d) $('#text').value = d.text; p.text = (p.text ? p.text + '\n' : '') + t; d.edited = true; }
  else putText(d, p, t);
  d._resDirty = true;
  if (doc() === d && d.v) {
    d.v.ths[i]?.parentElement?.classList.add('done'); d.v.pgs[i]?.classList.add('done');
    buildOverlay(i); if (!$('#confView').hidden) renderConf(); syncUI();
  }
}
async function run(scope = 'all') {
  const d = doc(); if (busy || !d?.loaded) return; if (!cfg.ocr) setOcr(true);
  const list = targetPages(d, scope); if (!list.length) return toast('טווח העמודים ריק או לא תקין');
  busy = true; cancel = false; fellBack = false; syncUI(); $('#prog').classList.add('busy');
  const t0 = performance.now(); let n = 0, ok = 0;
  try {
    if (cfg.op === 'extract') {
      if (d.kind !== 'pdf') throw new Error('חילוץ טקסט זמין רק ל-PDF');
      for (const i of list) { if (cancel) break; status(`מחלץ עמוד ${i + 1} (${++n}/${list.length})`); const t = await E.embeddedText(await V.pdfPage(d, i)); putText(d, d.pages[i], t); ok += t ? 1 : 0; }
      toast(ok ? `חולץ טקסט מ-${ok} עמודים` : 'לא נמצא טקסט מוטבע בעמודים — עברו למצב "זיהוי OCR"');
    } else {
      let next = 0; const par = Math.min(parN(effEngine()), list.length);
      await Promise.all(Array.from({ length: par }, async () => {
        while (!cancel) { const k = next++; if (k >= list.length) return; const i = list[k]; status(`מזהה עמוד ${i + 1} · ${k + 1}/${list.length}`); const res = await ocrOne(d, i, null); finishPage(d, i, res, null); n++; }
      }));
      toast(cancel ? 'הזיהוי נעצר' : `הושלם: ${n} עמ׳ ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳`);
    }
  } catch (e) { toast('שגיאה: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); syncUI(); renderConf(); schedSave(); S.trimPool();
}
// region OCR: drag a rectangle on a page
let regionMode = false, sel = null;
function setRegionMode(v) { regionMode = v; const s = sc(); s?.classList.toggle('region', v); $('#regionBtn').setAttribute('aria-pressed', v); $('#runRegion').setAttribute('aria-pressed', v); if (v) { if (!cfg.ocr) setOcr(true); toast('גררו על הדף כדי לסמן אזור לזיהוי (Esc לביטול)'); } else document.querySelectorAll('.scroller.region').forEach(x => x.classList.remove('region')); }
$('#views').addEventListener('mousedown', e => {
  if (!regionMode || e.button !== 0) return; const pg = e.target.closest('.pg'); if (!pg) return; e.preventDefault();
  const r = pg.getBoundingClientRect(), el = document.createElement('div'); el.className = 'rsel'; pg.append(el); sel = { pg, r, x: e.clientX - r.left, y: e.clientY - r.top, el };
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
  busy = false; $('#prog').classList.remove('busy'); syncUI(); S.trimPool();
});

// ---------- files out
async function saveBlob(blob, name, desc, accept) {
  try {
    if (window.showSaveFilePicker) { const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept }] }); const w = await h.createWritable(); await w.write(blob); await w.close(); toast('נשמר: ' + h.name); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const baseName = () => (doc()?.name || 'ocr').replace(/\.[^.]+$/, '');

// ---------- search inside the document (side panel)
let searchTok = 0;
async function doSearch() {
  const d = doc(), q = $('#sq').value.trim(); if (!d?.loaded) return;
  const tok = ++searchTok, box = d.v.search; box.innerHTML = ''; $('#sInfo').textContent = q ? 'מחפש…' : ''; if (!q) { await V.search(d, '', () => {}, () => {}, () => false); return; }
  const n = await V.search(d, q, h => { const b = document.createElement('button'); b.className = 'hit'; b.innerHTML = `<b>עמוד ${h.page + 1}</b><span dir="auto"></span>`; b.lastChild.textContent = h.snip; b.onclick = () => V.goTo(d, h.page, { push: true }); box.append(b); }, (i, t) => { $('#sInfo').textContent = `נסרקו ${i} מתוך ${t} עמודים · ${box.childElementCount} תוצאות`; }, () => tok !== searchTok);
  if (tok === searchTok) $('#sInfo').textContent = n ? `${n} תוצאות` : 'לא נמצאו תוצאות' + (d.kind === 'pdf' ? ' (בטקסט המוטבע ובתוצאות הזיהוי)' : ' (בתוצאות הזיהוי)');
}
function openSearch() { if (!cfg.side) setSide(true); showSideTab('search'); $('#sq').focus(); $('#sq').select(); }

// ---------- fonts: Hebrew-capable fonts installed on this computer, no permission prompt
let sysFonts = [];
function fillFonts() {
  const all = [...FONTS, ...sysFonts.filter(f => !FONTS.some(x => x[0] === f)).map(f => [f, f])];
  $('#ffSel').innerHTML = `<optgroup label="גופני אוצריא">${FONTS.map(([v, l]) => `<option value="${v}" style="font-family:'${v}'">${l}</option>`).join('')}</optgroup>` + (sysFonts.length ? `<optgroup label="מותקנים במחשב (עבריים)">${sysFonts.filter(f => !FONTS.some(x => x[0] === f)).map(f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`).join('')}</optgroup>` : '');
  if (![...$('#ffSel').options].some(o => o.value === cfg.ff)) $('#ffSel').insertAdjacentHTML('afterbegin', `<option value="${cfg.ff}">${cfg.ff}</option>`);
  $('#ffSel').value = cfg.ff; $('#ffPrev').style.fontFamily = `"${cfg.ff}"`;
}

// ---------- screens, settings drawer
function buildSettings() {
  $('#swatches').innerHTML = SEEDS.map(([k, n, c]) => `<button class="sw${k === cfg.seed ? ' on' : ''}" data-k="${k}" title="${n}" aria-label="${n}" aria-pressed="${k === cfg.seed}" style="background:${c}">${k === cfg.seed ? icon('checkmark') : ''}</button>`).join('');
  $('#seedName').textContent = '· ' + SEEDS.find(s => s[0] === cfg.seed)[1];
  document.querySelectorAll('#modeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.mode); b.setAttribute('aria-pressed', b.dataset.v === cfg.mode); });
  document.querySelectorAll('#densSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.dens); b.setAttribute('aria-pressed', b.dataset.v === cfg.dens); });
  document.querySelectorAll('#gapSeg button').forEach(b => { const on = b.dataset.v === (cfg.tight ? 'tight' : 'gap'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('#fontRange').value = cfg.font; $('#fsLab').textContent = cfg.font; $('#sofit').checked = cfg.sofit; $('#cols').checked = cfg.cols; $('#remember').checked = cfg.remember; $('#sideOn').checked = cfg.side; $('#ocrOn').checked = cfg.ocr; $('#hiddenFiles').checked = !!lib?.hidden();
  $('#spreadSel').value = cfg.spread; $('#fitSel').value = cfg.fit; $('#pcSel').value = cfg.pcolor; fillFonts();
}
if (cfg.dwv !== 12) { delete cfg.dw; cfg.dwv = 12; } // the settings panel is a different size now: forget the old width
const clampDw = w => Math.max(340, Math.min(innerWidth - 24, w));
(function () {
  const dr = $('#drawer'), g = $('#dgrip'); let on = false;
  g.addEventListener('pointerdown', e => { on = true; g.setPointerCapture(e.pointerId); dr.classList.add('sizing'); e.preventDefault(); });
  g.addEventListener('pointermove', e => { if (!on) return; const w = clampDw(e.clientX - dr.getBoundingClientRect().left); dr.style.width = w + 'px'; });
  const end = () => { if (!on) return; on = false; dr.classList.remove('sizing'); cfg.dw = Math.round(dr.getBoundingClientRect().width); save(); }; g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const w = clampDw(dr.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 24 : -24)); dr.style.width = w + 'px'; cfg.dw = Math.round(w); save(); } });
})();
// recognition panel: drag the divider to change its width (double click: back to the default)
(function () {
  const g = $('#tgrip'), tc = $('#textCard'), work = $('.work'); let on = false, edge = 0, raf = 0, pend = 0;
  const clampTw = w => Math.round(Math.max(280, Math.min(work.clientWidth * .7, w)));
  const apply = w => tc.style.setProperty('--tw', w + 'px');
  if (cfg.tw) apply(cfg.tw);
  const finish = () => { cfg.tw = Math.round(tc.getBoundingClientRect().width); save(); const d = doc(); if (d?.loaded) { if (d.fit) d.zoom = V.fitZoom(d, d.fit); V.layout(d); V.refresh(d); syncUI(); } };
  g.addEventListener('pointerdown', e => { on = true; g.setPointerCapture(e.pointerId); edge = tc.getBoundingClientRect().right; g.classList.add('sizing'); document.body.classList.add('resizing'); e.preventDefault(); });
  g.addEventListener('pointermove', e => { if (!on) return; pend = clampTw(edge - e.clientX); if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(pend); }); });
  const end = () => { if (!on) return; on = false; if (raf) { cancelAnimationFrame(raf); raf = 0; apply(pend); } g.classList.remove('sizing'); document.body.classList.remove('resizing'); finish(); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('dblclick', () => { delete cfg.tw; tc.style.removeProperty('--tw'); save(); finish(); });
  g.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const w = clampTw(tc.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 24 : -24)); apply(w); cfg.tw = w; save(); } });
})();
let lastFocus;
function openDrawer(v = true) {
  const dr = $('#drawer'); if (v === dr.classList.contains('open')) return;
  if (v) { lastFocus = document.activeElement; buildSettings(); if (cfg.dw) dr.style.width = clampDw(cfg.dw) + 'px'; }
  dr.classList.toggle('open', v); dr.setAttribute('aria-hidden', !v); $('#scrim').hidden = !v;
  if (v) setTimeout(() => $('#closeSettings').focus(), 60); else lastFocus?.focus?.();
}
const isFs = () => document.body.classList.contains('fs'), isImm = () => document.body.classList.contains('imm');
function syncFsUi() {
  const on = isFs(), b = $('#fsBtn'); if (!b) return;
  const n = on ? 'fs_exit' : 'fs_enter'; if (b.dataset.i !== n) { b.dataset.i = n; b.innerHTML = icon(n); }
  b.title = on ? 'יציאה ממסך מלא (F11)' : 'מסך מלא (F11)'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', on);
  $('#immBtn').setAttribute('aria-pressed', isImm());
}
function relayoutSoon() { setTimeout(() => { const d = doc(); if (d?.loaded) { if (d.fit) d.zoom = V.fitZoom(d, d.fit); V.layout(d); V.refresh(d); } syncUI(); fitToolbar(); }, 220); }
async function setFs(on) {
  try { if (T?.window) await T.window.getCurrentWindow().setFullscreen(on); else if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch {}
  document.body.classList.toggle('fs', on);
  if (!on) document.body.classList.remove('imm', 'bar-show', 'idle');
  syncFsUi(); relayoutSoon();
}
const toggleFs = async () => { let f = isFs(); try { if (T?.window) f = await T.window.getCurrentWindow().isFullscreen(); } catch {} return setFs(!f); };
/** Full screen with nothing but the pages. The toolbar is hidden and slides in when the pointer touches the top edge. */
async function setImm(on) {
  const b = document.body;
  if (on) {
    document.querySelectorAll('.ctxmenu').forEach(m => { m.hidden = true; });
    b.classList.add('imm'); b.classList.remove('bar-show'); idleKick();
    if (!isFs()) await setFs(true); else { syncFsUi(); relayoutSoon(); }
    toast('מסך מלא ללא סרגל · Esc ליציאה · הזיזו את העכבר לשפה העליונה להצגת הסרגל');
  } else { b.classList.remove('imm', 'bar-show', 'idle'); clearTimeout(idleT); syncFsUi(); relayoutSoon(); }
}
let idleT; const idleKick = () => { const b = document.body; b.classList.remove('idle'); clearTimeout(idleT); if (isImm()) idleT = setTimeout(() => b.classList.add('idle'), 2200); };
addEventListener('mousemove', e => {
  const b = document.body; if (!isImm()) return; idleKick();
  const bar = $('#vbar'), menuOpen = !!document.querySelector('.ctxmenu:not([hidden])');
  if (e.clientY <= 6) b.classList.add('bar-show');
  else if (b.classList.contains('bar-show') && !menuOpen) { const inlib = b.classList.contains('inlib'), el = inlib ? $('#titlebar') : bar; if (e.clientY > (inlib ? 0 : 12) + el.offsetHeight + 28 && !el.contains(document.activeElement)) b.classList.remove('bar-show'); }
});
function popMenu(menu, anchor, items) {
  document.querySelectorAll('.ctxmenu').forEach(m => { if (m !== menu) m.hidden = true; });
  if (!menu.hidden) { menu.hidden = true; return; }
  menu.innerHTML = items.map((it, i) => it === '-' ? '<div class="sep"></div>' : `<button data-k="${i}" role="menuitem" aria-checked="${!!it.on}">${it.sw ? `<i class="sw3" style="background:${it.sw}"></i>` : ''}${it.ic ? icon(it.ic) : ''}${it.label}</button>`).join('');
  const r = anchor.getBoundingClientRect(); menu.hidden = false;
  menu.style.top = Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8) + 'px'; menu.style.left = Math.max(6, Math.min(innerWidth - menu.offsetWidth - 6, r.left)) + 'px';
  menu.onclick = e => { const b = e.target.closest('button'); if (!b) return; menu.hidden = true; items[+b.dataset.k].run(); };
}
document.addEventListener('click', e => { if (!e.target.closest('#zLab,#pcolorBtn,#moreBtn,.ctxmenu')) { $('#zmenu').hidden = true; $('#pcmenu').hidden = true; $('#mmenu').hidden = true; } });

// ---------- toolbar: one row at any width. The least important tools move into the "more" menu.
let ftT; function fitToolbar() { cancelAnimationFrame(ftT); ftT = requestAnimationFrame(doFitToolbar); }
function doFitToolbar() {
  const bar = $('#vbar'), more = $('#moreBtn'); if (!bar || bar.offsetParent === null) return;
  const cand = [...bar.querySelectorAll('[data-pri]')].filter(e => !e.hasAttribute('hidden'));
  bar.querySelectorAll('.gone').forEach(e => e.classList.remove('gone')); bar.querySelectorAll('.grp.hid').forEach(g => g.classList.remove('hid')); more.hidden = true;
  const over = () => bar.scrollWidth > bar.clientWidth + 1, gone = [];
  if (over()) {
    more.hidden = false;
    for (const e of cand.sort((a, b) => b.dataset.pri - a.dataset.pri)) { if (!over()) break; e.classList.add('gone'); gone.push(e); const g = e.closest('.grp'); if (g && [...g.children].every(c => c.classList.contains('gone') || c.hidden || c === more)) g.classList.add('hid'); }
    if (!gone.length) more.hidden = true;
  }
  bar._gone = gone;
}
new ResizeObserver(fitToolbar).observe($('#vbar'));
$('#moreBtn').onclick = () => { const g = ($('#vbar')._gone || []).filter(e => e.tagName === 'BUTTON'); popMenu($('#mmenu'), $('#moreBtn'), g.map(e => ({ label: e.title || e.getAttribute('aria-label') || '', ic: e.dataset.i || null, run: () => e.click() }))); };
$('#moreBtn').innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm6.5 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM18 10a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>';

// ---------- events
hydrate(document);
const pickOpen = async () => { if (S.native) { const f = await S.pickFiles(); if (f?.length) openPaths(f); } else $('#file').click(); };
$('#pick').onclick = $('#add2').onclick = pickOpen; $('#newTab').onclick = () => openLibraryTab();
$('#file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
$('#tabs').onclick = e => { const x = e.target.closest('.x'), t = e.target.closest('.tab'); if (!t) return; if (x) closeTab(+t.dataset.i); else select(+t.dataset.i); };
$('#tabs').onauxclick = e => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(+t.dataset.i); };
$('#tabs').onkeydown = e => {
  const t = e.target.closest('.tab'); if (!t) return; const i = +t.dataset.i;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } else if (e.key === 'Delete') closeTab(i);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const n = (i + (e.key === 'ArrowLeft' ? 1 : -1) + docs.length) % docs.length; select(n); $('#tabs').children[n]?.focus(); }
};
new ResizeObserver(() => { const d = doc(); if (d?.loaded) { if (d.fit) d.zoom = V.fitZoom(d, d.fit); V.layout(d); if (!document.body.classList.contains('resizing')) V.refresh(d); syncUI(); } fitTabs(); }).observe($('#views'));
addEventListener('resize', fitTabs);
// the canvases can go blank after minimise/restore or a GPU reset: redraw whatever is visible
document.addEventListener('visibilitychange', () => { if (document.hidden) docs.forEach(d => V.releaseAll(d)); else if (cfg.screen === 'ocr') V.refresh(doc()); });
addEventListener('focus', () => V.refresh(doc()));
const goTo = (i, o) => { const d = doc(); if (d?.loaded) V.goTo(d, i, o); };
$('#pageIn').onchange = e => goTo((+e.target.value || 1) - 1);
$('#pageIn').onkeydown = e => { if (e.key === 'Enter') { goTo((+e.target.value || 1) - 1); sc()?.focus({ preventScroll: true }); } };
$('#prev').onclick = () => goTo(doc().page - 1); $('#next').onclick = () => goTo(doc().page + 1);
$('#backJump').onclick = () => { const d = doc(); if (d?.v) V.goBack(d); };
const zoomBy = f => { const d = doc(); if (d?.loaded) { V.setZoom(d, d.zoom * f); syncUI(); savePosSoon(d); } };
$('#zIn').onclick = () => zoomBy(1.2); $('#zOut').onclick = () => zoomBy(1 / 1.2);
const fit = m => { const d = doc(); if (d?.loaded) { V.setFit(d, m); syncUI(); savePosSoon(d); } };
$('#fitBtn').onclick = () => fit(doc()?.fit === 'width' ? 'page' : 'width');
const actualPct = pct => { const d = doc(), p = d.pages[0]; V.setZoom(d, pct / 100 * p.w * 96 / 72 / V.baseW(d)); syncUI(); savePosSoon(d); };
$('#zLab').onclick = () => { const d = doc(); if (!d?.loaded) return; popMenu($('#zmenu'), $('#zLab'), [{ label: 'התאמה לרוחב', run: () => fit('width'), on: d.fit === 'width' }, { label: 'התאמה לעמוד שלם', run: () => fit('page'), on: d.fit === 'page' }, '-', ...[50, 75, 100, 125, 150, 200, 300, 400].map(p => ({ label: p + '%', run: () => actualPct(p) }))]); };
$('#spreadBtn').onclick = () => setSpread(((doc()?.spread || 0) + 1) % 3);
$('#pcolorBtn').innerHTML = icon('palette');
$('#pcolorBtn').onclick = () => popMenu($('#pcmenu'), $('#pcolorBtn'), Object.entries(PAGE_THEMES).map(([k, t]) => ({ label: t[0], sw: k === 'custom' ? cfg.pcustom : t[1], on: cfg.pcolor === k, run: () => { if (k === 'custom') { const i = document.createElement('input'); i.type = 'color'; i.value = cfg.pcustom; i.oninput = () => { cfg.pcustom = i.value; setPcolor('custom'); }; i.click(); } else setPcolor(k); } })));
$('#fsBtn').onclick = toggleFs; $('#immBtn').onclick = () => setImm(!isImm());
$('#sideClose').onclick = () => setSide(false); $('#sideToggle').onclick = () => setSide();
document.querySelectorAll('.stabs button').forEach(b => b.onclick = () => showSideTab(b.dataset.t));
$('#sGo').onclick = doSearch; $('#sq').onkeydown = e => { if (e.key === 'Enter') doSearch(); };
const toggleOv = v => { cfg.overlay = v ?? !cfg.overlay; save(); refreshOverlays(); fitToolbar(); };
$('#ovToggle').onclick = () => toggleOv(); $('#ovMode').onchange = e => { cfg.ovMode = e.target.value; save(); refreshOverlays(); };
$('#ocrToggle').onclick = () => setOcr();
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
  status('בונה PDF…');
  try { if (d.kind === 'pdf') d.bytes = await bytesOfSrc(d.srcs[0]); const r = await E.searchablePdf(d, V.pdfPage, (i, n) => status(`בונה PDF · עמוד ${i}/${n}`)); d.bytes = null; await saveBlob(new Blob([r.bytes], { type: 'application/pdf' }), baseName() + ' - OCR.pdf', 'PDF', { 'application/pdf': ['.pdf'] }); toast(`נשמר PDF עם שכבת טקסט: ${r.pages} עמ׳, ${r.words} מילים`); }
  catch (e) { d.bytes = null; toast('שמירת ה-PDF נכשלה: ' + (e.message || e)); }
};
$('#joinBtn').onclick = () => { const t = $('#text'); if (!t.value.trim()) return toast('אין טקסט לעיבוד'); t.value = O.joinText(t.value); if (doc()) { doc().text = t.value; doc().edited = true; } toast('מעברי השורה הוחלפו ברווח'); };
const fontStep = d => { cfg.font = Math.min(34, Math.max(14, cfg.font + d)); applyTheme(); save(); };
$('#fontPlus').onclick = () => fontStep(2); $('#fontMinus').onclick = () => fontStep(-2);
$('#openSettings').onclick = () => openDrawer(true); $('#closeSettings').onclick = () => openDrawer(false); $('#scrim').onclick = () => openDrawer(false);
$('#modelHeb').onchange = e => { cfg.modelHeb = e.target.value; save(); syncEngineUi(); };
$('#modelRashi').onchange = e => { cfg.modelRashi = e.target.value; save(); syncEngineUi(); };
$('#par').onchange = e => { cfg.par = e.target.value; save(); };
$('#ffSel').onchange = e => { cfg.ff = e.target.value; applyTheme(); save(); $('#ffPrev').style.fontFamily = `"${cfg.ff}"`; };
$('#modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.mode = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#densSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.dens = b.dataset.v; applyTheme(); save(); buildSettings(); const d = doc(); if (d?.loaded) { V.layout(d); V.refresh(d); } } };
$('#swatches').onclick = e => { const s = e.target.closest('.sw'); if (s) { cfg.seed = s.dataset.k; applyTheme(); save(); buildSettings(); } };
$('#fontRange').oninput = e => { cfg.font = +e.target.value; $('#fsLab').textContent = cfg.font; applyTheme(); save(); };
for (const [id, key] of [['sofit', 'sofit'], ['cols', 'cols'], ['remember', 'remember']]) $('#' + id).onchange = e => { cfg[key] = e.target.checked; save(); };
$('#sideOn').onchange = e => setSide(e.target.checked); $('#ocrOn').onchange = e => { cfg.ocr = e.target.checked; save(); setOcr(cfg.ocr); };
$('#spreadSel').onchange = e => { cfg.spread = +e.target.value; save(); setSpread(cfg.spread); };
$('#fitSel').onchange = e => { cfg.fit = e.target.value; save(); };
function applyGap() { $('#views').classList.toggle('tight', !!cfg.tight); V.setGap(cfg.tight); const d = doc(); if (d?.loaded) { if (d.fit) d.zoom = V.fitZoom(d, d.fit); V.layout(d); V.refresh(d); syncUI(); } }
$('#gapSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; cfg.tight = b.dataset.v === 'tight'; save(); applyGap(); buildSettings(); };
$('#pcSel').innerHTML = Object.entries(PAGE_THEMES).map(([k, t]) => `<option value="${k}">${t[0]}</option>`).join(''); $('#pcSel').onchange = e => setPcolor(e.target.value);
$('#hiddenFiles').onchange = e => lib.setHidden(e.target.checked);
$('#clearRecent').onclick = () => { lib.clearHistory(); toast('האחרונים וההיסטוריה נוקו'); };
$('#clearRes').onclick = async () => { const n = await S.storeClear('res_'); docs.forEach(d => { d._resDirty = false; }); toast(`נמחקו ${n} קובצי תוצאות זיהוי שמורים`); };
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
  const c = e.ctrlKey || e.metaKey, code = e.code, d = doc(), inOcr = !!d && d.kind !== 'lib', drawerOpen = $('#drawer').classList.contains('open');
  if (code === 'F11') { e.preventDefault(); return e.shiftKey ? setImm(!isImm()) : toggleFs(); }
  if (code === 'F5' && inOcr) { e.preventDefault(); return V.refresh(d, true); }
  if (code === 'Escape') { if (drawerOpen) { e.preventDefault(); return openDrawer(false); } if (regionMode) return setRegionMode(false); if (isFs()) return setFs(false); }
  if (inOcr && !c && !e.altKey && !e.shiftKey && d?.loaded && !typing(e.target) && !drawerOpen && !e.target.closest('.tab,button.th,.seg,.sw,.oi,.hit')) {
    const m = { ArrowLeft: 1, PageDown: 1, ArrowRight: -1, PageUp: -1 }[code], step = d.spread ? 2 : 1;
    if (m) { e.preventDefault(); return goTo(d.page + m * step); }
    if (code === 'Home') { e.preventDefault(); return goTo(0); }
    if (code === 'End') { e.preventDefault(); return goTo(d.pages.length - 1); }
    if (code === 'ArrowDown' && document.activeElement !== sc()) { e.preventDefault(); return sc().scrollBy(0, 70); }
    if (code === 'ArrowUp' && document.activeElement !== sc()) { e.preventDefault(); return sc().scrollBy(0, -70); }
  }
  if (e.altKey && code === 'ArrowRight' && d?.v) { e.preventDefault(); return V.goBack(d); }
  if (e.altKey && code === 'PageDown' && d) { e.preventDefault(); return goTo(d.page + 1); }
  if (e.altKey && code === 'PageUp' && d) { e.preventDefault(); return goTo(d.page - 1); }
  if (!c) return;
  if (code === 'Enter') { e.preventDefault(); run('all'); }
  else if (code === 'KeyO' && e.shiftKey) { e.preventDefault(); run('cur'); }
  else if (code === 'KeyA' && e.shiftKey) { e.preventDefault(); setRegionMode(!regionMode); }
  else if (code === 'KeyF' && e.shiftKey) { e.preventDefault(); openLibraryTab(true); setTimeout(() => $('#lq')?.focus(), 80); }
  else if (code === 'KeyF') { e.preventDefault(); if (inOcr) openSearch(); else $('#lq')?.focus(); }
  else if (code === 'KeyO') { e.preventDefault(); pickOpen(); }
  else if (code === 'KeyW') { e.preventDefault(); if (e.shiftKey) { while (docs.length) closeTab(docs.length - 1); } else if (cur >= 0) closeTab(cur); }
  else if (code === 'KeyU' && e.shiftKey) { e.preventDefault(); openDrawer(!drawerOpen); }
  else if (code === 'KeyN' && e.shiftKey) { e.preventDefault(); openLibraryTab(); }
  else if (code === 'KeyT' && e.shiftKey) { e.preventDefault(); reopenTab(); }
  else if (code === 'KeyT') { e.preventDefault(); openLibraryTab(); }
  else if (code === 'KeyE') { e.preventDefault(); setOcr(); }
  else if (code === 'Comma') { e.preventDefault(); openDrawer(!drawerOpen); }
  else if (code === 'KeyL' && e.shiftKey) { e.preventDefault(); setSide(); }
  else if (code === 'KeyM') { e.preventDefault(); toggleOv(); }
  else if (code === 'Tab' && docs.length > 1) { e.preventDefault(); select((cur + (e.shiftKey ? -1 : 1) + docs.length) % docs.length); }
  else if (code === 'Digit9' && d?.loaded) { e.preventDefault(); fit('width'); }
  else if (code === 'Digit8' && d?.loaded) { e.preventDefault(); fit('page'); }
  else if (code === 'Digit2' && d?.loaded) { e.preventDefault(); setSpread(d.spread ? 0 : 2); }
  else if (/^Digit[1-7]$/.test(code) && docs[+code.slice(5) - 1]) { e.preventDefault(); select(+code.slice(5) - 1); }
  else if ((code === 'Equal' || code === 'NumpadAdd') && d?.loaded) { e.preventDefault(); zoomBy(1.2); }
  else if ((code === 'Minus' || code === 'NumpadSubtract') && d?.loaded) { e.preventDefault(); zoomBy(1 / 1.2); }
  else if ((code === 'Digit0' || code === 'Numpad0') && d?.loaded) { e.preventDefault(); fit('width'); }
});
['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('#views').classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('#views').classList.remove('drag'); }));
addEventListener('drop', e => { if (!S.native) openFiles(e.dataTransfer.files); });
S.onFileDrop(paths => openPaths(paths), over => $('#views').classList.toggle('drag', over));
if (T?.window) {
  const w = T.window.getCurrentWindow(); $('#winctl').hidden = false;
  $('#wMin').onclick = () => w.minimize(); $('#wMax').onclick = () => w.toggleMaximize(); $('#wClose').onclick = async () => { await saveSession(); w.close(); };
}
addEventListener('beforeunload', () => { saveSession(); });

// ---------- library
const lib = initLibrary({ root: $('#library'), open: p => openPaths(p), toast, getPdfLib: loadPdfLib });

// ---------- start. The window is shown by the native side once the themed page exists (see app_ready), and the page content
// stays hidden (body.booting) until the first page of the open document is painted: no white / black flashes while tabs restore.
let startupDone = false, revealed = false;
function reveal() { if (revealed) return; revealed = true; requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('booting'))); }
(async () => {
  const stored = await S.storeGet('cfg'); if (stored) { cfg = { ...cfg, ...stored }; } // survives even if localStorage is cleared
  posMap = (await S.storeGet('pos')) || {};
  applyTheme(); applyPageTheme(); V.setGap(cfg.tight); $('#views').classList.toggle('tight', !!cfg.tight); if (cfg.tw) $('#textCard').style.setProperty('--tw', cfg.tw + 'px');
  S.appReady(); setTimeout(reveal, 3000);
  try { if (T?.window && await T.window.getCurrentWindow().isFullscreen()) { document.body.classList.add('fs'); syncFsUi(); } } catch {}
  fillFonts(); fillSelects(); syncEngineUi(); setView('edit'); $('#empty').hidden = true; syncUI(); showSideTab(cfg.sideTab);
  S.listFonts().then(l => { sysFonts = l; fillFonts(); });
  const args = await S.launchArgs(), detecting = detect();
  const restored = await restoreSession();
  if (args.length) await openPaths(args); else if (!restored) await openLibraryTab();
  startupDone = true; { const d = doc(); if (!d || d.kind === 'lib' || d.error || d.v?.pgs.some(el => el._cv)) reveal(); }
  await detecting;
})();
applyTheme(); renderTabs(); $('#range').value = ''; $('#pcolorBtn').innerHTML = icon('palette');

// ---------- test hooks used by CI
{
  const h = location.hash.slice(1).split(',');
  if (h.includes('dark')) { cfg.mode = 'dark'; applyTheme(); }
  if (h.includes('compact')) { cfg.dens = 'compact'; applyTheme(); }
  window.__kore = {
    cfg, docs, run, select, openPaths, getDoc: doc, avail: () => avail, busy: () => busy, applyTheme, how: () => oneocrHow, err: () => oneocrErr, V, S, setOcr, setSpread, openLib: openLibraryTab, setPcolor, flushPos, posMap: () => posMap, saveSession, openSearch,
    region: async (i, r) => { const d = doc(), res = await ocrOne(d, i, r); finishPage(d, i, res, true); },
    spdfTest: async () => { const d = doc(); if (d.kind === 'pdf') d.bytes = await bytesOfSrc(d.srcs[0]); const r = await E.searchablePdf(d, V.pdfPage), lib = await loadPdfLib(), pdf = await lib.getDocument({ data: r.bytes.slice() }).promise; const t = await E.embeddedText(await pdf.getPage(1)); d.bytes = null; return { pages: r.pages, words: r.words, size: r.bytes.length, text: t.slice(0, 160) }; },
  };
  if (h.includes('settings')) setTimeout(() => openDrawer(true), 300);
  if (h.includes('library')) setTimeout(() => openLibraryTab(true), 300);
  const o = h.find(x => x.startsWith('open='));
  if (o) setTimeout(async () => { const r = await fetch(o.slice(5)); await openFiles([new File([await r.blob()], o.slice(5), { type: 'application/pdf' })]); if (h.includes('run')) { cfg.engine = 'wasm'; await run('all'); } }, 400);
}
