import { PALETTE, SEEDS } from './palette.js';
import { ICONS } from './icons.js';
import * as O from './ocr.js';
const $ = (s, r = document) => r.querySelector(s);
const T = window.__TAURI__, invoke = T?.core?.invoke;

// ---------- icons (Fluent, same set as Otzaria)
const EXTRA = { wmin: '<path d="M4 9.5h12v1H4z"/>', wmax: '<path fill-rule="evenodd" d="M5 5h10v10H5zm1 1v8h8V6z"/>' };
const icon = n => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[n] || EXTRA[n] || ''}</svg>`;
const hydrate = r => r.querySelectorAll('[data-i]').forEach(e => { if (!e.querySelector(':scope>svg')) e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)); });

// ---------- settings & theme
const DEF = { mode: 'auto', seed: 'darkBrown', dens: 'normal', font: 20, engine: 'auto', script: 'heb', modelHeb: 'heb4', modelRashi: 'DictaRashi', cols: true, sofit: true, side: true, overlay: false, ovMode: 'words', scope: 'all' };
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
function status(s) { $('#statusText').textContent = s; }
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3600); status(m); }

// ---------- engines & models
let avail = { oneocr: false, tesseract: false }, oneocrErr = '', oneocrHow = '', external = new Set();
const BUILTIN = [['heb4', 'מרובע · heb4'], ['DictaRashi', 'רש״י · דיקטה'], ['heb_rashi7', 'רש״י · Boro']];
let models = BUILTIN;
async function detect() {
  let raw = {}; try { if (invoke) raw = await invoke('detect_engines'); } catch {}
  avail.tesseract = !!raw.tesseract;
  if (raw.oneocr) {
    status('בודק את Windows OCR…');
    try { oneocrHow = await invoke('engine_check'); avail.oneocr = true; oneocrErr = ''; }
    catch (e) { avail.oneocr = false; oneocrErr = String(e); }
    status('');
  } else if (invoke) oneocrErr = 'לא נמצאה תיקיית engines/oneocr ליד התוכנה';
  let ext = []; try { if (invoke) ext = await invoke('list_models'); } catch {}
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
  $('#engine').value = cfg.engine; $('#modelHeb').value = cfg.modelHeb; $('#modelRashi').value = cfg.modelRashi;
}
const effEngine = () => O.resolveEngine(cfg.engine, avail);
function syncEngineUi() {
  const e = effEngine(), chip = $('#engStatus'); let txt;
  if (cfg.script === 'rashi') txt = `רש״י: ${avail.tesseract ? 'Tesseract' : 'Tesseract מובנה'} עם המודל ${cfg.modelRashi}`;
  else if (cfg.script === 'mixed') txt = `מעורב: ${O.engineLabel(e)} למרובע + Tesseract (${cfg.modelRashi}) לרש״י`;
  else txt = `ירוץ עם ${O.engineLabel(e)}` + (e === 'oneocr' ? '' : ` · ${cfg.modelHeb}`);
  const bad = !avail.oneocr && oneocrErr && cfg.engine !== 'wasm' && cfg.engine !== 'tesseract';
  chip.className = 'status-chip ' + (bad ? 'bad' : 'ok');
  chip.textContent = txt + (bad ? ` · Windows OCR לא זמין (${oneocrErr.slice(0, 90)})` : '');
  chip.title = bad ? oneocrErr : txt;
  $('#statusEngine').textContent = O.engineLabel(e);
  document.querySelectorAll('#scriptSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === cfg.script));
}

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
const docs = [], closed = []; let cur = -1, busy = false, cancel = false, nid = 1;
const doc = () => docs[cur];
let pdfLib;
async function loadPdfLib() {
  if (!pdfLib) { pdfLib = await import('./vendor/pdf.min.js'); pdfLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.js', location.href).href; }
  return pdfLib;
}
async function openFiles(files, name) {
  files = [...files]; if (!files.length) return;
  const isPdf = f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
  const d = { id: nid++, name: name || (files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name), kind: files.every(isPdf) ? 'pdf' : 'img', pages: [], zoom: 1, page: 0, scroll: 0, text: '' };
  docs.push(d); select(docs.length - 1);
  try {
    for (const f of files) {
      if (isPdf(f)) {
        const lib = await loadPdfLib(), pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
        for (let i = 1; i <= pdf.numPages; i++) {
          const pp = await pdf.getPage(i), vp = pp.getViewport({ scale: 1 });
          d.pages.push({ w: vp.width, h: vp.height, pdfPage: pp, result: null, text: '' });
          if (d.pages.length === 1 || i === pdf.numPages) { if (doc() === d) rebuild(true); }
          if (i % 25 === 0) status(`טוען ${f.name} · ${i}/${pdf.numPages}`);
        }
      } else {
        const bm = await createImageBitmap(f);
        d.pages.push({ w: bm.width, h: bm.height, bitmap: bm, result: null, text: '' });
        if (doc() === d) rebuild(true);
      }
    }
    status('');
  } catch (e) { toast('שגיאה בטעינת הקובץ: ' + (e.message || e)); }
  if (doc() === d) { rebuild(true); sc().focus({ preventScroll: true }); }
}
function select(i) {
  const o = doc(); if (o) { o.scroll = $('#scroller').scrollTop; o.text = $('#text').value; }
  cur = i; rebuild(false); $('#text').value = doc()?.text || ''; renderTabs(); renderConf();
}
function closeTab(i) {
  const [d] = docs.splice(i, 1); closed.push(d);
  cur = docs.length ? Math.min(i, docs.length - 1) : -1;
  rebuild(false); $('#text').value = doc()?.text || ''; renderTabs(); renderConf();
}
function reopenTab() { const d = closed.pop(); if (d) { docs.push(d); select(docs.length - 1); } }
function renderTabs() {
  const el = $('#tabs'); el.innerHTML = '';
  docs.forEach((d, i) => {
    const t = document.createElement('div');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.tabIndex = i === cur ? 0 : -1; t.dataset.i = i;
    t.setAttribute('aria-selected', i === cur); t.title = d.name;
    t.innerHTML = `<span class="ti">${icon(d.kind === 'pdf' ? 'document_pdf' : 'image')}</span><span class="n"></span><button class="x" tabindex="-1" aria-label="סגירת הכרטיסייה" title="סגירה (Ctrl+W)">${icon('dismiss')}</button>`;
    t.querySelector('.n').textContent = d.name; el.append(t);
  });
  fitTabs();
}
function fitTabs() { // like Otzaria: tabs share the space, down to a minimum width
  const n = docs.length; if (!n) return;
  const room = $('#titlebar').clientWidth - $('#logo').offsetWidth - 40 - $('#winctl').offsetWidth - 70 - 40;
  const w = Math.max(60, Math.min(140, Math.floor(room / n)));
  document.querySelectorAll('.tab').forEach(t => { t.style.width = t.style.flexBasis = w + 'px'; t.querySelector('.ti').hidden = w < 100; t.querySelector('.x').hidden = w < 80 && t.getAttribute('aria-selected') !== 'true'; });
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
    const el = document.createElement('div'); el.className = 'pg' + (p.result ? ' done' : ''); el.dataset.i = i;
    el.innerHTML = `<span class="badge">${icon('checkmark')}זוהה${p.result ? ' · ' + p.result.conf + '%' : ''}</span>`; pages.append(el);
    const b = document.createElement('button'); b.className = 'th' + (p.result ? ' done' : ''); b.dataset.i = i; b.setAttribute('role', 'listitem');
    b.setAttribute('aria-label', `עמוד ${i + 1}`);
    b.innerHTML = `<span class="pic" style="aspect-ratio:${p.w}/${p.h}"></span><span class="no">${i + 1}<span class="ok" title="זוהה">${icon('checkmark')}<span class="cf">${p.result ? p.result.conf + '%' : ''}</span></span></span>`;
    th.append(b);
    if (p.result) buildOverlay(i);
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
async function ensure(el, d, i, pxW) {
  if (el._key === pxW && el.querySelector(':scope>canvas')) return;
  el._key = pxW; const tok = el._tok = (el._tok || 0) + 1;
  const tmp = document.createElement('canvas');
  try { await enqueue(() => renderPage(d.pages[i], tmp, pxW)); } catch { return; }
  if (el._tok !== tok || doc() !== d) return;
  let c = el.querySelector(':scope>canvas'); if (!c) { c = document.createElement('canvas'); el.prepend(c); }
  c.width = tmp.width; c.height = tmp.height; c.getContext('2d').drawImage(tmp, 0, 0);
}
function drop(el) { el._tok = (el._tok || 0) + 1; el._key = null; el.querySelector(':scope>canvas')?.remove(); }
let rafR = 0;
function refresh() { cancelAnimationFrame(rafR); rafR = requestAnimationFrame(doRefresh); }
function doRefresh() {
  const d = doc(); if (!d) return;
  const s = sc(), top = s.scrollTop, bot = top + s.clientHeight, M = 1400, W = dispW(d);
  [...$('#pages').children].forEach((el, i) => {
    const t = el.offsetTop, b = t + el.offsetHeight;
    if (b > top - M && t < bot + M) ensure(el, d, i, Math.round(W * dpr())); else if (el._key) drop(el);
  });
  const th = $('#thumbs'), tt = th.scrollTop, tb = tt + th.clientHeight;
  [...th.children].forEach((b, i) => {
    const pic = b.firstChild, t = b.offsetTop, e = t + b.offsetHeight;
    if (e > tt - 600 && t < tb + 600) ensure(pic, d, i, Math.round(190 * dpr())); else if (pic._key) drop(pic);
  });
  updateCurrent();
}
function updateCurrent() {
  const d = doc(); if (!d || !d.pages.length) return;
  const mid = sc().scrollTop + sc().clientHeight * .35; let lo = 0, hi = tops.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tops[m] <= mid) lo = m; else hi = m - 1; }
  if (lo !== d.page) { d.page = lo; syncUI(); $('#thumbs').children[lo]?.scrollIntoView({ block: 'nearest' }); }
}
function goTo(i, smooth) {
  const d = doc(); if (!d) return; i = Math.max(0, Math.min(d.pages.length - 1, i));
  sc().scrollTo({ top: tops[i] - 12, behavior: smooth ? 'smooth' : 'auto' }); d.page = i; syncUI();
}
function setZoom(z) {
  const d = doc(); if (!d) return;
  const s = sc(), ratio = s.scrollHeight ? (s.scrollTop + s.clientHeight / 2) / s.scrollHeight : 0;
  d.zoom = Math.min(5, Math.max(.3, +z.toFixed(3))); layout();
  s.scrollTop = ratio * s.scrollHeight - s.clientHeight / 2; refresh();
}
function syncUI() {
  const d = doc(), n = d?.pages.length || 0;
  $('#pageIn').value = n ? d.page + 1 : 0; $('#pageIn').max = n; $('#pageTotal').textContent = n;
  [...$('#thumbs').children].forEach((b, i) => { if (d && i === d.page) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  $('#side').classList.toggle('off', !cfg.side); $('#sideToggle').setAttribute('aria-pressed', cfg.side);
  $('#prev').disabled = !d || d.page <= 0; $('#next').disabled = !d || d.page >= n - 1;
  $('#runBtn').disabled = busy || !n; $('#runBtn').hidden = busy; $('#stopBtn').hidden = !busy;
  $('#zoombar').hidden = !n; $('#zPct').textContent = Math.round((d?.zoom || 1) * 100) + '%';
  $('#ovToggle').setAttribute('aria-pressed', cfg.overlay); $('#ovMode').value = cfg.ovMode; $('#ovMode').hidden = !cfg.overlay;
  $('#legend').hidden = !cfg.overlay;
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
  const box = (b, c, tip, extra = '') => `<i class="${cc(c)}${extra}" style="left:${(b[0] / r.w * 100).toFixed(3)}%;top:${(b[1] / r.h * 100).toFixed(3)}%;width:${((b[2] - b[0]) / r.w * 100).toFixed(3)}%;height:${((b[3] - b[1]) / r.h * 100).toFixed(3)}%" data-tip="${tip.replace(/"/g, '&quot;')}" data-c="${c}"></i>`;
  ov.innerHTML = r.lines.map((l, li) => cfg.ovMode === 'lines' ? box(l.box, l.conf, `${l.text} · ביטחון ${l.conf}%`) : l.words.map((w, wi) => box(w.b, w.c, `${w.t} · ביטחון ${w.c}%`, '')).join('')).join('');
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
  const l = doc().pages[i].result.lines[+w.dataset.l], wd = l.words[+w.dataset.w], r = doc().pages[i].result;
  setTimeout(() => { const t = [...$('#pages').children[i].querySelectorAll('.ov i')].find(x => x.dataset.tip.startsWith(wd.t + ' ·') && Math.abs(parseFloat(x.style.left) - wd.b[0] / r.w * 100) < .01); t?.classList.add('flash'); }, 350);
});
function setView(v) {
  document.querySelectorAll('.vtabs [role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.v === v));
  $('#text').hidden = v !== 'edit'; $('#confView').hidden = v !== 'conf'; if (v === 'conf') renderConf();
}

// ---------- recognition
async function ocrCanvas(p) {
  const c = document.createElement('canvas');
  if (p.pdfPage) await enqueue(() => renderPage(p, c, 2400));
  else { const k = Math.min(1, 5000 / Math.max(p.w, p.h)); await enqueue(() => renderPage(p, c, Math.round(p.w * k))); }
  return c;
}
function targetPages(d) {
  if (cfg.scope === 'cur') return [d.page];
  if (cfg.scope === 'range') { const r = O.parseRange($('#range').value, d.pages.length); return r.length ? r : []; }
  return d.pages.map((p, i) => i);
}
async function run() {
  const d = doc(); if (busy || !d?.pages.length) return;
  const list = targetPages(d); if (!list.length) return toast('טווח העמודים ריק או לא תקין');
  busy = true; cancel = false; syncUI(); $('#prog').classList.add('busy');
  const t0 = performance.now(); let n = 0, fails = 0;
  const base = () => ({ script: cfg.script, engine: effEngine(), avail, external, modelHeb: cfg.modelHeb, modelRashi: cfg.modelRashi, cols: cfg.cols });
  try {
    for (const i of list) {
      if (cancel) break;
      status(`מזהה עמוד ${i + 1} (${++n}/${list.length})`);
      const p = d.pages[i], c = await ocrCanvas(p);
      let res;
      try { res = await O.recognizePage(c, { ...base(), onProgress: f => status(`מזהה עמוד ${i + 1} · ${Math.round(f * 100)}%`) }); }
      catch (e) {
        if (effEngine() === 'oneocr') { oneocrErr = String(e); avail.oneocr = false; fillSelects(); syncEngineUi(); toast('Windows OCR נכשל (' + String(e).slice(0, 80) + ') — ממשיך עם Tesseract'); res = await O.recognizePage(c, { ...base(), engine: O.resolveEngine('auto', avail), onProgress: null }); }
        else throw e;
      }
      p.result = res;
      const t = O.pageText(res, cfg.sofit); d.text = $('#text').value;
      d.text = p.text && d.text.includes(p.text) ? d.text.replace(p.text, t) : d.text + (d.text ? '\n\n' : '') + t; p.text = t;
      if (doc() === d) {
        $('#text').value = d.text; const b = $('#thumbs').children[i], el = $('#pages').children[i];
        b?.classList.add('done'); el?.classList.add('done');
        if (b) b.querySelector('.cf').textContent = res.conf + '%'; if (el) el.querySelector('.badge').lastChild.textContent = `זוהה · ${res.conf}%`;
        buildOverlay(i); if (!$('#confView').hidden) renderConf(); syncUI();
      }
    }
    toast(cancel ? 'הזיהוי נעצר' : `הושלם: ${n} עמ׳ ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳`);
  } catch (e) { toast('שגיאה בזיהוי: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); syncUI(); renderConf();
}

// ---------- files out
async function saveBlob(blob, name, desc, accept) {
  try {
    if (window.showSaveFilePicker) {
      const h = await showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept }] });
      const w = await h.createWritable(); await w.write(blob); await w.close(); toast('נשמר: ' + h.name); return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const baseName = () => (doc()?.name || 'ocr').replace(/\.[^.]+$/, '');

// ---------- settings drawer
function buildSettings() {
  $('#swatches').innerHTML = SEEDS.map(([k, n, c]) => `<button class="sw${k === cfg.seed ? ' on' : ''}" data-k="${k}" title="${n}" aria-label="${n}" aria-pressed="${k === cfg.seed}" style="background:${c}">${k === cfg.seed ? icon('checkmark') : ''}</button>`).join('');
  $('#seedName').textContent = '· ' + SEEDS.find(s => s[0] === cfg.seed)[1];
  document.querySelectorAll('#modeSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.mode); b.setAttribute('aria-pressed', b.dataset.v === cfg.mode); });
  document.querySelectorAll('#densSeg button').forEach(b => { b.classList.toggle('on', b.dataset.v === cfg.dens); b.setAttribute('aria-pressed', b.dataset.v === cfg.dens); });
  $('#fontRange').value = cfg.font; $('#sofit').checked = cfg.sofit; $('#cols').checked = cfg.cols;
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
$('#newTab').onclick = $('#pick').onclick = $('#add2').onclick = () => $('#file').click();
$('#file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
$('#tabs').onclick = e => { const x = e.target.closest('.x'), t = e.target.closest('.tab'); if (!t) return; if (x) closeTab(+t.dataset.i); else select(+t.dataset.i); };
$('#tabs').onauxclick = e => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(+t.dataset.i); };
$('#tabs').onkeydown = e => {
  const t = e.target.closest('.tab'); if (!t) return; const i = +t.dataset.i;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(i); } else if (e.key === 'Delete') closeTab(i);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); const n = (i + (e.key === 'ArrowLeft' ? 1 : -1) + docs.length) % docs.length; select(n); $('#tabs').children[n]?.focus(); }
};
$('#thumbs').onclick = e => { const b = e.target.closest('.th'); if (b) { goTo(+b.dataset.i); sc().focus({ preventScroll: true }); } };
$('#thumbs').addEventListener('scroll', refresh);
sc().addEventListener('scroll', refresh, { passive: true });
sc().addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); const d = doc(); if (d) setZoom(d.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
new ResizeObserver(() => { if (doc()) { layout(); refresh(); } fitTabs(); }).observe(sc());
addEventListener('resize', fitTabs);
$('#pageIn').onchange = e => goTo((+e.target.value || 1) - 1);
$('#pageIn').onkeydown = e => { if (e.key === 'Enter') { goTo((+e.target.value || 1) - 1); sc().focus({ preventScroll: true }); } };
$('#prev').onclick = () => goTo(doc().page - 1); $('#next').onclick = () => goTo(doc().page + 1);
$('#zIn').onclick = () => setZoom(doc().zoom * 1.2); $('#zOut').onclick = () => setZoom(doc().zoom / 1.2); $('#zReset').onclick = () => setZoom(1);
const toggleSide = v => { cfg.side = v ?? !cfg.side; save(); syncUI(); layout(); refresh(); };
$('#sideClose').onclick = () => toggleSide(false); $('#sideToggle').onclick = () => toggleSide();
const toggleOv = v => { cfg.overlay = v ?? !cfg.overlay; save(); refreshOverlays(); };
$('#ovToggle').onclick = () => toggleOv(); $('#ovMode').onchange = e => { cfg.ovMode = e.target.value; save(); refreshOverlays(); };
$('#runBtn').onclick = run; $('#stopBtn').onclick = () => { cancel = true; status('עוצר…'); };
$('#scriptSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.script = b.dataset.v; save(); syncEngineUi(); } };
$('#engine').onchange = e => { cfg.engine = e.target.value; save(); syncEngineUi(); };
$('#scope').onchange = e => { cfg.scope = e.target.value; save(); $('#range').hidden = cfg.scope !== 'range'; if (!$('#range').hidden) $('#range').focus(); };
document.querySelectorAll('.vtabs [role=tab]').forEach(b => b.onclick = () => setView(b.dataset.v));
$('#text').oninput = () => { if (doc()) doc().text = $('#text').value; };
$('#copy').onclick = async () => { try { await navigator.clipboard.writeText($('#text').value); toast('הטקסט הועתק ללוח'); } catch { toast('ההעתקה נכשלה'); } };
$('#save').onclick = () => saveBlob(new Blob(['\ufeff' + $('#text').value], { type: 'text/plain' }), baseName() + '.txt', 'טקסט', { 'text/plain': ['.txt'] });
$('#docx').onclick = async () => { if (!$('#text').value.trim()) return toast('אין טקסט לייצוא'); try { saveBlob(await O.buildDocx($('#text').value), baseName() + '.docx', 'Word', { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] }); } catch (e) { toast('הייצוא נכשל: ' + e.message); } };
$('#joinBtn').onclick = () => { const t = $('#text'); if (!t.value.trim()) return toast('אין טקסט לעיבוד'); t.value = O.joinText(t.value); if (doc()) doc().text = t.value; toast('מעברי השורה הוחלפו ברווח'); };
const fontStep = d => { cfg.font = Math.min(34, Math.max(14, cfg.font + d)); applyTheme(); save(); };
$('#fontPlus').onclick = () => fontStep(2); $('#fontMinus').onclick = () => fontStep(-2);
$('#openSettings').onclick = () => openDrawer(true); $('#closeSettings').onclick = () => openDrawer(false); $('#scrim').onclick = () => openDrawer(false);
$('#modelHeb').onchange = e => { cfg.modelHeb = e.target.value; save(); syncEngineUi(); };
$('#modelRashi').onchange = e => { cfg.modelRashi = e.target.value; save(); syncEngineUi(); };
$('#modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.mode = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#densSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.dens = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#swatches').onclick = e => { const s = e.target.closest('.sw'); if (s) { cfg.seed = s.dataset.k; applyTheme(); save(); buildSettings(); } };
$('#fontRange').oninput = e => { cfg.font = +e.target.value; applyTheme(); save(); };
$('#sofit').onchange = e => { cfg.sofit = e.target.checked; save(); }; $('#cols').onchange = e => { cfg.cols = e.target.checked; save(); };
async function pasteImg(items) {
  const fs = [];
  for (const it of items) for (const ty of it.types) if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'הדבקה.png', { type: ty }));
  if (fs.length) openFiles(fs, 'הדבקה'); else toast('אין תמונה בלוח');
}
$('#paste').onclick = async () => { try { await pasteImg(await navigator.clipboard.read()); } catch { toast('אין תמונה בלוח'); } };
addEventListener('paste', e => { if (e.target.id === 'text') return; const f = [...(e.clipboardData?.files || [])]; if (f.length) openFiles(f, 'הדבקה'); });
addEventListener('contextmenu', e => { if (!e.target.closest('textarea,input')) e.preventDefault(); });
const typing = t => t.closest?.('textarea,input,select,[contenteditable]');
addEventListener('keydown', e => {
  const c = e.ctrlKey || e.metaKey, code = e.code, d = doc();
  if (code === 'F5') return e.preventDefault();
  if (code === 'Escape' && $('#drawer').classList.contains('open')) { e.preventDefault(); return openDrawer(false); }
  // page turning with the arrows (RTL book: left = next)
  if (!c && !e.altKey && !e.shiftKey && d && !typing(e.target) && !$('#drawer').classList.contains('open') && !e.target.closest('.tab,button.th,.seg,.sw')) {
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
  if (code === 'Enter') { e.preventDefault(); run(); }
  else if (code === 'KeyO') { e.preventDefault(); $('#file').click(); }
  else if (code === 'KeyW') { e.preventDefault(); if (e.shiftKey) { while (docs.length) closeTab(docs.length - 1); } else if (cur >= 0) closeTab(cur); }
  else if (code === 'KeyT' && e.shiftKey) { e.preventDefault(); reopenTab(); }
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
addEventListener('drop', e => openFiles(e.dataTransfer.files));
if (T?.window) {
  const w = T.window.getCurrentWindow(); $('#winctl').hidden = false;
  $('#wMin').onclick = () => w.minimize(); $('#wMax').onclick = () => w.toggleMaximize(); $('#wClose').onclick = () => w.close();
}
$('#scope').value = cfg.scope; $('#range').hidden = cfg.scope !== 'range';
applyTheme(); renderTabs(); rebuild(false); fillSelects(); syncEngineUi(); detect();

// ---------- test hooks used by CI: #dark #drawer #demo #overlay #conf #open=file.pdf #run
{
  const h = location.hash.slice(1).split(',');
  if (h.includes('dark')) { cfg.mode = 'dark'; applyTheme(); }
  if (h.includes('demo')) {
    const lines = ['בראשית ברא אלהים את השמים ואת הארץ.', 'והארץ היתה תהו ובהו וחשך על פני תהום', 'ורוח אלהים מרחפת על פני המים.'];
    const c = document.createElement('canvas'); c.width = 1000; c.height = 1400; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1400); g.fillStyle = '#111'; g.font = '44px "David Libre",serif'; g.direction = 'rtl'; g.textAlign = 'right';
    lines.forEach((l, i) => g.fillText(l, 920, 160 + i * 80)); const bm = await createImageBitmap(c);
    const confs = [98, 96, 91, 88, 73, 99, 95, 62, 97, 94, 90, 85, 99, 97, 93, 96]; let k = 0;
    const result = { w: 1000, h: 1400, engine: 'oneocr', conf: 90, lines: lines.map((l, i) => { let x = 920; const words = l.split(' ').map(t => { const wd = t.length * 24; x -= wd; const b = [x, 160 + i * 80 - 38, x + wd, 160 + i * 80 + 14]; x -= 12; return { t, c: confs[k++ % confs.length], b }; }); return { text: l, conf: 90, box: [words.at(-1).b[0], 160 + i * 80 - 38, 920, 160 + i * 80 + 14], words }; }) };
    const d1 = { id: nid++, name: 'דוגמה.pdf', kind: 'pdf', pages: [0, 1, 2, 3].map(() => ({ w: 1000, h: 1400, bitmap: bm, result: null, text: '' })), zoom: 1, page: 0, scroll: 0, text: lines.join('\n') };
    d1.pages[0].result = result; docs.push(d1, { id: nid++, name: 'עמוד 2.png', kind: 'img', pages: [{ w: 1000, h: 1400, bitmap: bm, result: null, text: '' }], zoom: 1, page: 0, scroll: 0, text: '' });
    select(0);
  }
  if (h.includes('overlay')) { cfg.overlay = true; refreshOverlays(); }
  if (h.includes('conf')) setView('conf');
  if (h.includes('drawer')) openDrawer(true);
  const o = h.find(x => x.startsWith('open='));
  if (o) { const r = await fetch(o.slice(5)); await openFiles([new File([await r.blob()], o.slice(5), { type: 'application/pdf' })]); }
  if (h.includes('run')) { cfg.engine = 'wasm'; await run(); }
}
