import { PALETTE, SEEDS } from './palette.js';
const $ = (s, r = document) => r.querySelector(s);
const invoke = window.__TAURI__?.core?.invoke;

// ---------- icons (24px, stroke)
const IC = {
  add: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12l4.5 4.5L19 7', play: 'M8 5.5v13l10-6.5z',
  chevR: 'M9 6l6 6-6 6', chevL: 'M15 6l-6 6 6 6',
  copy: 'M9 9h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  zoomIn: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5M8 10.5h5M10.5 8v5', zoomOut: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5M8 10.5h5',
  scan: 'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9h8M8 12h8M8 15h5',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};
const icon = n => `<svg viewBox="0 0 24 24"><path d="${IC[n]}"/></svg>`;
const hydrate = r => r.querySelectorAll('[data-i]').forEach(e => e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)));

// ---------- settings
const DEF = { mode: 'auto', seed: 'darkBrown', font: 20, engine: '', model: 'heb4', sofit: true };
let cfg = { ...DEF };
try { cfg = { ...DEF, ...JSON.parse(localStorage.getItem('kore') || '{}') }; } catch {}
const save = () => { try { localStorage.setItem('kore', JSON.stringify(cfg)); } catch {} };
const dark = () => cfg.mode === 'dark' || (cfg.mode === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
function applyTheme() {
  const d = dark(), p = PALETTE[`${cfg.seed}-${d ? 'd' : 'l'}`] || PALETTE['darkBrown-l'], r = document.documentElement;
  r.classList.toggle('dark', d);
  for (const k in p) r.style.setProperty('--' + k, p[k]);
  r.style.setProperty('--fs', cfg.font + 'px');
}
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', applyTheme);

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
  $('#model').title = cfg.engine === 'oneocr' ? 'Windows OCR לא משתמש במודל' : 'מודל';
  $('#statusEngine').textContent = engineList().find(e => e[0] === cfg.engine)?.[1] || '';
  $('#engineHint').textContent = engines.oneocr ? '' : 'Windows OCR לא נמצא ליד התוכנה (engines/oneocr)';
}

// ---------- OCR backends
let wasmWorker, wasmKey;
async function wasmOcr(canvas, lang, onProg) {
  const useExt = external.has(lang), key = lang + useExt;
  if (!wasmWorker || wasmKey !== key) {
    if (wasmWorker) await wasmWorker.terminate();
    wasmWorker = await Tesseract.createWorker(lang, 1, {
      workerPath: 'vendor/worker.min.js', corePath: 'vendor/', gzip: false, cacheMethod: 'none',
      langPath: useExt ? 'http://models.localhost' : 'tessdata',
      logger: m => m.status === 'recognizing text' && onProg?.(m.progress),
    });
    await wasmWorker.setParameters({ preserve_interword_spaces: '1' });
    wasmKey = key;
  }
  return (await wasmWorker.recognize(canvas)).data.text;
}
async function cliOcr(engine, canvas, lang) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return invoke('ocr_cli', new Uint8Array(await blob.arrayBuffer()), { headers: { engine, lang } });
}
const fixSofit = t => t.replace(/[ךםןףץ](?=[א-ת])/g, c => ({ 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' })[c]);

// ---------- documents
const docs = []; let cur = -1, zoom = 1, busy = false, nid = 1;
const doc = () => docs[cur];
const pg = () => doc()?.pages[doc().page];
function status(s) { $('#statusText').textContent = s; }

function thumbOf(canvas) {
  const t = document.createElement('canvas'), s = 160 / canvas.width;
  t.width = 160; t.height = Math.max(1, Math.round(canvas.height * s));
  t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', .6);
}
const pageUrl = async p => p.url ||= URL.createObjectURL(await new Promise(r => p.canvas.toBlob(r, 'image/jpeg', .88)));

async function loadPdfLib() {
  const lib = await import('./vendor/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', location.href).href;
  return lib;
}
async function fileToPages(f, push) {
  if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
    const lib = await loadPdfLib(), d = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
    for (let i = 1; i <= d.numPages; i++) {
      status(`טוען ${f.name} · ${i}/${d.numPages}`);
      const p = await d.getPage(i), vp = p.getViewport({ scale: 2.2 }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      push(c); if (i % 4 === 0) await new Promise(r => setTimeout(r));
    }
  } else {
    const bm = await createImageBitmap(f), c = document.createElement('canvas');
    c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); push(c);
  }
}
async function addFiles(files, name) {
  files = [...files]; if (!files.length) return;
  const d = { id: nid++, name: name || (files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name), pages: [], page: 0, text: '' };
  docs.push(d); cur = docs.length - 1; renderAll();
  try { for (const f of files) await fileToPages(f, c => { d.pages.push({ canvas: c, thumb: thumbOf(c), done: false }); if (d.pages.length === 1) showPage(); renderThumbs(); }); status(''); }
  catch (e) { status('שגיאה בטעינה: ' + (e.message || e)); }
}

// ---------- rendering
function renderTabs() {
  $('#tabs').innerHTML = docs.map((d, i) => `<div class="tab${i === cur ? ' on' : ''}" data-i="${i}" role="tab" title="${d.name.replace(/"/g, '&quot;')}"><span class="n" dir="auto"></span><span class="x" data-x="${i}">${icon('close')}</span></div>`).join('');
  [...$('#tabs').children].forEach((t, i) => t.querySelector('.n').textContent = docs[i].name);
}
function renderThumbs() {
  const d = doc(), el = $('#thumbs');
  el.classList.toggle('has', !!d && d.pages.length > 1);
  el.innerHTML = d ? d.pages.map((p, i) => `<div class="th${i === d.page ? ' on' : ''}${p.done ? ' done' : ''}" data-i="${i}"><b>${i + 1}</b><img src="${p.thumb}"></div>`).join('') : '';
  $('#pageNo').textContent = d && d.pages.length ? `${d.page + 1} / ${d.pages.length}` : '–';
  $('#prev').disabled = !d || d.page <= 0; $('#next').disabled = !d || d.page >= d.pages.length - 1;
}
async function showPage() {
  const p = pg(), img = $('#pageImg');
  $('#empty').hidden = !!docs.length; img.hidden = !p;
  if (!p) return;
  img.src = await pageUrl(p); applyZoom();
}
function applyZoom() { const img = $('#pageImg'), w = $('#view').clientWidth - 32; img.style.width = Math.max(120, w * zoom) + 'px'; }
function renderAll() {
  renderTabs(); renderThumbs(); showPage();
  $('#text').value = doc()?.text || '';
  const has = !!doc()?.pages.length;
  for (const id of ['runPage', 'runAll', 'copy', 'save']) $('#' + id).disabled = !has && id.startsWith('run');
}
function closeTab(i) {
  docs.splice(i, 1); cur = Math.min(cur, docs.length - 1); if (i < cur) cur--;
  renderAll();
}

// ---------- recognition
async function run(all) {
  const d = doc(); if (busy || !d?.pages.length) return;
  busy = true; $('#runAll').disabled = $('#runPage').disabled = true; $('#prog').classList.add('busy');
  const list = all ? d.pages.map((p, i) => i).filter(i => !d.pages[i].done) : [d.page];
  const t0 = performance.now(); let n = 0;
  const eng = cfg.engine, lang = cfg.model;
  try {
    for (const i of list) {
      status(`מזהה עמוד ${i + 1} (${++n}/${list.length})`);
      const p = d.pages[i];
      let t = eng === 'wasm' ? await wasmOcr(p.canvas, lang, f => status(`מזהה עמוד ${i + 1} · ${Math.round(f * 100)}%`))
            : await cliOcr(eng, p.canvas, lang);
      t = t.trim(); if (cfg.sofit) t = fixSofit(t);
      d.text += (d.text ? '\n\n' : '') + t; p.done = true;
      if (doc() === d) { $('#text').value = d.text; renderThumbs(); }
    }
    status(`הושלם ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳ · ${list.length} עמ׳`);
  } catch (e) { status('שגיאה: ' + (e.message || e)); }
  busy = false; $('#prog').classList.remove('busy'); renderAll();
}

// ---------- settings screen
function buildSettings() {
  $('#swatches').innerHTML = SEEDS.map(([k, n, c]) => `<div class="sw${k === cfg.seed ? ' on' : ''}" data-k="${k}" title="${n}" style="background:${c}">${k === cfg.seed ? icon('check') : ''}</div>`).join('');
  $('#seedName').textContent = '· ' + SEEDS.find(s => s[0] === cfg.seed)[1];
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === cfg.mode));
  $('#fontRange').value = cfg.font; $('#sofit').checked = cfg.sofit;
}
function screen(n) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === n));
  document.querySelectorAll('.rail-item').forEach(b => b.classList.toggle('on', b.dataset.screen === n));
}

// ---------- events
hydrate(document);
$('#newTab').onclick = $('#pick').onclick = () => $('#file').click();
$('#file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('#tabs').onclick = e => {
  const x = e.target.closest('[data-x]'); if (x) return closeTab(+x.dataset.x);
  const t = e.target.closest('.tab'); if (t) { cur = +t.dataset.i; zoom = 1; renderAll(); }
};
$('#tabs').onauxclick = e => { const t = e.target.closest('.tab'); if (t && e.button === 1) closeTab(+t.dataset.i); };
$('#thumbs').onclick = e => { const t = e.target.closest('.th'); if (t) { doc().page = +t.dataset.i; renderThumbs(); showPage(); } };
$('#prev').onclick = () => { doc().page--; renderThumbs(); showPage(); };
$('#next').onclick = () => { doc().page++; renderThumbs(); showPage(); };
$('#zoomIn').onclick = () => { zoom = Math.min(4, zoom * 1.2); applyZoom(); };
$('#zoomOut').onclick = () => { zoom = Math.max(.3, zoom / 1.2); applyZoom(); };
addEventListener('resize', () => docs.length && applyZoom());
$('#runAll').onclick = () => run(true);
$('#runPage').onclick = () => run(false);
$('#text').oninput = () => { if (doc()) doc().text = $('#text').value; };
$('#copy').onclick = async () => { await navigator.clipboard.writeText($('#text').value); status('הועתק ללוח'); };
$('#save').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + $('#text').value], { type: 'text/plain' }));
  a.download = (doc()?.name || 'ocr').replace(/\.[^.]+$/, '') + '.txt'; a.click(); URL.revokeObjectURL(a.href);
};
const fontStep = d => { cfg.font = Math.min(34, Math.max(14, cfg.font + d)); applyTheme(); save(); $('#fontRange').value = cfg.font; };
$('#fontPlus').onclick = () => fontStep(2); $('#fontMinus').onclick = () => fontStep(-2);
$('#engine').onchange = e => { cfg.engine = e.target.value; $('#engineDef').value = cfg.engine; save(); syncEngineUi(); };
$('#model').onchange = e => { cfg.model = e.target.value; $('#modelDef').value = cfg.model; save(); };
$('#engineDef').onchange = e => { $('#engine').value = e.target.value; $('#engine').onchange({ target: e.target }); };
$('#modelDef').onchange = e => { $('#model').value = e.target.value; $('#model').onchange({ target: e.target }); };
document.querySelectorAll('.rail-item').forEach(b => b.onclick = () => { screen(b.dataset.screen); if (b.dataset.screen === 'settings') buildSettings(); });
$('#modeSeg').onclick = e => { const b = e.target.closest('button'); if (b) { cfg.mode = b.dataset.v; applyTheme(); save(); buildSettings(); } };
$('#swatches').onclick = e => { const s = e.target.closest('.sw'); if (s) { cfg.seed = s.dataset.k; applyTheme(); save(); buildSettings(); } };
$('#fontRange').oninput = e => { cfg.font = +e.target.value; applyTheme(); save(); };
$('#sofit').onchange = e => { cfg.sofit = e.target.checked; save(); };
async function pasteImg(items) {
  const fs = [];
  for (const it of items) for (const ty of it.types) if (ty.startsWith('image/')) fs.push(new File([await it.getType(ty)], 'הדבקה.png', { type: ty }));
  if (fs.length) addFiles(fs, 'הדבקה'); else status('אין תמונה בלוח');
}
$('#paste').onclick = async () => { try { await pasteImg(await navigator.clipboard.read()); } catch { status('אין תמונה בלוח'); } };
addEventListener('paste', e => { if (e.target.id === 'text') return; const f = [...(e.clipboardData?.files || [])]; if (f.length) addFiles(f, 'הדבקה'); });
addEventListener('keydown', e => {
  if (!e.ctrlKey) return;
  if (e.key === 'Enter') run(true); else if (e.key === 'o') { e.preventDefault(); $('#file').click(); } else if (e.key === 'w' && cur >= 0) closeTab(cur);
});
['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('#view').classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('#view').classList.remove('drag'); }));
addEventListener('drop', e => { screen('ocr'); addFiles(e.dataTransfer.files); });

applyTheme(); renderAll(); detect();

// URL hash options (#settings, #dark, #demo) — used for automated UI screenshots
{
  const h = location.hash.slice(1).split(',');
  if (h.includes('dark')) { cfg.mode = 'dark'; applyTheme(); }
  if (h.includes('demo')) {
    const c = document.createElement('canvas'); c.width = 1000; c.height = 1400;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 1400);
    g.fillStyle = '#111'; g.font = '44px "David Libre",serif'; g.direction = 'rtl'; g.textAlign = 'right';
    ['בראשית ברא אלהים את השמים ואת הארץ.', 'והארץ היתה תהו ובהו וחשך על פני תהום', 'ורוח אלהים מרחפת על פני המים.'].forEach((l, i) => g.fillText(l, 920, 160 + i * 80));
    docs.push({ id: nid++, name: 'דוגמה.pdf', pages: [{ canvas: c, thumb: thumbOf(c), done: true }, { canvas: c, thumb: thumbOf(c), done: false }], page: 0, text: 'בראשית ברא אלהים את השמים ואת הארץ.\nוהארץ היתה תהו ובהו וחשך על פני תהום\nורוח אלהים מרחפת על פני המים.' });
    docs.push({ id: nid++, name: 'עמוד 2.png', pages: [{ canvas: c, thumb: thumbOf(c), done: false }], page: 0, text: '' });
    cur = 0; renderAll();
  }
  if (h.includes('settings')) { screen('settings'); buildSettings(); }
}
