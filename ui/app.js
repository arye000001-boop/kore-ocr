// Kore OCR — thin UI. Engines: winocr (Windows OCR backend) > tesseract (native) > wasm (built-in, zero-install)
const $ = id => document.getElementById(id);
const pages = []; // {name, canvas, thumb, text}
let cur = -1, busy = false, engines = { tesseract: null, winocr: null }, pdfjs;
const invoke = window.__TAURI__?.core?.invoke;

// ---------- engines
async function detect() {
  try { if (invoke) engines = await invoke('detect_engines'); } catch {}
  const o = [['wasm', 'מובנה (ללא התקנה)']];
  if (engines.tesseract) o.unshift(['tesseract', 'Tesseract מהיר']);
  if (engines.winocr) o.unshift(['winocr', 'Windows OCR']);
  $('engine').innerHTML = o.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
}

// models: built-in (embedded) + external (<exe>/models). Rashi first-class.
const BUILTIN = [['heb4', 'מרובע'], ['DictaRashi', 'רש״י · Dicta'], ['heb_rashi7', 'רש״י · Boro']];
let external = new Set();
async function loadModels() {
  let ext = []; try { if (invoke) ext = await invoke('list_models'); } catch {}
  external = new Set(ext);
  const opts = [...BUILTIN, ...ext.filter(e => !BUILTIN.some(b => b[0] === e)).map(e => [e, e])];
  $('script').innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}${external.has(v) ? ' ·ext' : ''}</option>`).join('');
}

let wasmWorker, wasmLang;
async function wasmOcr(canvas, lang, onProg) {
  if (!wasmWorker || wasmLang !== lang) {
    if (wasmWorker) await wasmWorker.terminate();
    wasmWorker = await Tesseract.createWorker(lang, 1, {
      workerPath: 'vendor/worker.min.js', corePath: 'vendor/', gzip: false, cacheMethod: 'none',
      langPath: external.has(lang) ? 'http://models.localhost' : 'tessdata',
      logger: m => m.status === 'recognizing text' && onProg?.(m.progress),
    });
    await wasmWorker.setParameters({ preserve_interword_spaces: '1' });
    wasmLang = lang;
  }
  return (await wasmWorker.recognize(canvas)).data.text;
}

async function cliOcr(engine, canvas, lang) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  const buf = new Uint8Array(await blob.arrayBuffer());
  return invoke('ocr_cli', buf, { headers: { engine, lang } });
}

// sofit letters in mid-word are always wrong
const fixSofit = t => t.replace(/ך(?=[א-ת])/g, 'כ').replace(/ם(?=[א-ת])/g, 'מ').replace(/ן(?=[א-ת])/g, 'נ').replace(/ף(?=[א-ת])/g, 'פ').replace(/ץ(?=[א-ת])/g, 'צ');

// ---------- input
async function loadPdf() {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', location.href).href;
  }
  return pdfjs;
}
function addCanvas(name, canvas) {
  const t = document.createElement('canvas'); const s = 160 / canvas.width;
  t.width = 160; t.height = Math.max(1, Math.round(canvas.height * s));
  t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
  pages.push({ name, canvas, thumb: t.toDataURL('image/jpeg', .6), text: null });
  render(); if (cur < 0) select(0);
}
async function addFile(f) {
  try {
    if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
      const lib = await loadPdf(), doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      for (let i = 1; i <= doc.numPages; i++) {
        status(`טוען ${f.name} ${i}/${doc.numPages}`);
        const p = await doc.getPage(i), vp = p.getViewport({ scale: 2.2 }), c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height;
        await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        addCanvas(`${f.name} · ${i}`, c);
      }
    } else {
      const bm = await createImageBitmap(f), c = document.createElement('canvas');
      c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0);
      addCanvas(f.name, c);
    }
    status('');
  } catch (e) { status('שגיאה בטעינת ' + f.name); }
}
const addFiles = async fs => { for (const f of fs) await addFile(f); };

// ---------- ui
function status(s) { $('status').textContent = s; }
function render() {
  $('thumbs').innerHTML = pages.map((p, i) => `<div class="t${i === cur ? ' on' : ''}${p.text != null ? ' done' : ''}" data-i="${i}"><b>${i + 1}</b><img src="${p.thumb}"></div>`).join('');
  $('empty').hidden = pages.length > 0;
}
function select(i) {
  if (cur >= 0 && pages[cur] && pages[cur].text != null) pages[cur].text = $('text').value;
  cur = i; const p = pages[i];
  $('pageImg').hidden = !p; if (p) $('pageImg').src = p.canvas.toDataURL('image/jpeg', .85);
  $('text').value = fullText(); render();
}
const fullText = () => pages.filter(p => p.text != null).map(p => p.text).join('\n\n');

async function run() {
  if (busy || !pages.length) return; busy = true; $('run').disabled = true;
  const engine = $('engine').value, lang = $('script').value;
  const todo = pages.filter(p => p.text == null);
  const t0 = performance.now(); let n = 0;
  try {
    for (const p of todo) {
      status(`עמוד ${pages.indexOf(p) + 1} (${++n}/${todo.length})`);
      const prog = f => { $('prog').hidden = false; $('prog').firstChild.style.width = Math.round(((n - 1 + f) / todo.length) * 100) + '%'; };
      let t = engine === 'wasm' ? await wasmOcr(p.canvas, lang, prog)
            : await cliOcr(engine, p.canvas, lang);
      p.text = fixSofit(t.trim()); prog(1); $('text').value = fullText(); render();
    }
    status(`הושלם ב-${((performance.now() - t0) / 1000).toFixed(1)} שנ׳`);
  } catch (e) { status('שגיאה: ' + (e.message || e)); }
  $('prog').hidden = true; busy = false; $('run').disabled = false;
}

$('open').onclick = () => $('file').click();
$('file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
$('run').onclick = run;
$('thumbs').onclick = e => { const t = e.target.closest('.t'); if (t) select(+t.dataset.i); };
$('copy').onclick = async () => { await navigator.clipboard.writeText($('text').value); status('הועתק'); };
$('save').onclick = () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + $('text').value], { type: 'text/plain' }));
  a.download = 'ocr.txt'; a.click(); URL.revokeObjectURL(a.href);
};
async function pasteImg(items) {
  for (const it of items) for (const ty of it.types) if (ty.startsWith('image/')) await addFiles([new File([await it.getType(ty)], 'הדבקה.png', { type: ty })]);
}
$('paste').onclick = async () => { try { await pasteImg(await navigator.clipboard.read()); } catch { status('אין תמונה בלוח'); } };
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) addFiles(f); });
addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'Enter') run(); });
['dragover', 'dragenter'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('view').classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => addEventListener(ev, e => { e.preventDefault(); $('view').classList.remove('drag'); }));
addEventListener('drop', e => addFiles([...e.dataTransfer.files]));
detect(); loadModels();
