// Recognition pipeline. Every engine returns the same shape:
//   { lines: [{ text, conf, box:[x0,y0,x1,y1], words:[{ t, c, b:[x0,y0,x1,y1] }] }] }   (conf 0..100)
const invoke = window.__TAURI__?.core?.invoke;
export const RASHI_MIN_CONF = 82;   // a Tesseract Rashi line replaces the Windows line only above this mean confidence

// raw RGBA straight from the canvas: no PNG encode/decode round trip
const rawOf = c => ({ bytes: new Uint8Array(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data.buffer), w: c.width, h: c.height });
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const cropCanvas = (src, r) => {
  const c = document.createElement('canvas'), w = Math.max(1, r.x1 - r.x0), h = Math.max(1, r.y1 - r.y0);
  c.width = w; c.height = h; c.getContext('2d').drawImage(src, r.x0, r.y0, w, h, 0, 0, w, h); return c;
};
const shiftLines = (res, dx, dy) => {
  for (const l of res.lines) {
    l.box = [l.box[0] + dx, l.box[1] + dy, l.box[2] + dx, l.box[3] + dy];
    for (const w of l.words) w.b = [w.b[0] + dx, w.b[1] + dy, w.b[2] + dx, w.b[3] + dy];
  }
  return res;
};

// ---- engines -------------------------------------------------------------------------------
async function runOneOcr(c) {
  const r = rawOf(c);
  return JSON.parse(await invoke('ocr_cli', r.bytes, { headers: { engine: 'oneocr', lang: 'x', fmt: 'rgba', w: String(r.w), h: String(r.h) } }));
}
async function runNativeTess(c, model, psm) {
  const r = rawOf(c);
  return JSON.parse(await invoke('ocr_cli', r.bytes, { headers: { engine: 'tesseract', lang: model, psm: String(psm), fmt: 'rgba', w: String(r.w), h: String(r.h) } }));
}
let wasmWorker, wasmKey;
async function runWasm(c, model, psm, external, onProg) {
  const key = model + external;
  if (!wasmWorker || wasmKey !== key) {
    if (wasmWorker) await wasmWorker.terminate();
    wasmWorker = await Tesseract.createWorker(model, 1, {
      workerPath: 'vendor/worker.min.js', corePath: 'vendor/', gzip: false, cacheMethod: 'none',
      langPath: external ? 'http://models.localhost' : 'tessdata',
      logger: m => m.status === 'recognizing text' && onProg?.(m.progress),
    });
    wasmKey = key;
  }
  await wasmWorker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: String(psm) });
  const { data } = await wasmWorker.recognize(c, {}, { blocks: true, text: true });
  return fromTessJs(data);
}
function fromTessJs(data) {
  const mk = ws => {
    ws = ws.filter(w => w && w.bbox && String(w.text || '').trim());
    if (!ws.length) return null;
    const words = ws.map(w => ({ t: String(w.text).trim(), c: Math.round(Number(w.confidence) || 0), b: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1] }));
    return { text: words.map(w => w.t).join(' '), conf: Math.round(avg(words.map(w => w.c))), box: [Math.min(...words.map(w => w.b[0])), Math.min(...words.map(w => w.b[1])), Math.max(...words.map(w => w.b[2])), Math.max(...words.map(w => w.b[3]))], words };
  };
  const lines = [];
  const push = l => { const x = mk(l.words || []); if (x) lines.push(x); };
  if (Array.isArray(data.lines) && data.lines.length) data.lines.forEach(push);
  else if (Array.isArray(data.blocks)) data.blocks.forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(push)));
  else if (Array.isArray(data.words)) { // group by vertical position
    const ws = data.words.filter(w => w.bbox).sort((a, b) => (a.bbox.y0 + a.bbox.y1) - (b.bbox.y0 + b.bbox.y1)); let cur = [];
    for (const w of ws) { const cy = (w.bbox.y0 + w.bbox.y1) / 2; if (cur.length && Math.abs(cy - cur.cy) > Math.max(6, (cur.h || 10) * .6)) { push({ words: cur }); cur = []; } if (!cur.length) { cur.cy = cy; cur.h = w.bbox.y1 - w.bbox.y0; } cur.push(w); }
    if (cur.length) push({ words: cur });
  }
  return { lines };
}

// ---- engine availability / choice ---------------------------------------------------------
export function resolveEngine(pref, avail) {
  const has = { oneocr: !!avail.oneocr, tesseract: !!avail.tesseract, wasm: true };
  if (pref !== 'auto' && has[pref]) return pref;
  return has.oneocr ? 'oneocr' : has.tesseract ? 'tesseract' : 'wasm';
}
export const engineLabel = e => ({ oneocr: 'Windows OCR', tesseract: 'Tesseract', wasm: 'Tesseract מובנה' })[e] || e;

// ---- one canvas -> result --------------------------------------------------------------------
async function tess(c, model, psm, o) {
  if (o.engine === 'tesseract' || (o.avail.tesseract && o.engine !== 'wasm')) return runNativeTess(c, model, psm);
  return runWasm(c, model, psm, o.external.has(model), o.onProgress);
}
async function recognizeRegion(c, psm, o) {
  const base = async () => o.engine === 'oneocr' ? runOneOcr(c) : tess(c, o.modelHeb, psm, o);
  if (o.script === 'rashi') return tess(c, o.modelRashi, psm, { ...o, engine: o.avail.tesseract ? 'tesseract' : 'wasm' });
  if (o.script === 'heb') return base();
  // mixed: base engine for square script, Tesseract Rashi model replaces the lines it is sure about
  const b = await base();
  const r = await tess(c, o.modelRashi, psm, { ...o, engine: o.avail.tesseract ? 'tesseract' : 'wasm' });
  return hybridMerge(b, r);
}
export function hybridMerge(base, rashi) {
  const rw = []; rashi.lines.forEach(l => l.words.forEach(w => rw.push({ ...w, cx: (w.b[0] + w.b[2]) / 2, cy: (w.b[1] + w.b[3]) / 2, i: rw.length })));
  const used = new Set(), out = [];
  for (const ln of base.lines) {
    const bb = ln.box, inside = rw.filter(w => !used.has(w) && w.cx >= bb[0] - 4 && w.cx <= bb[2] + 4 && w.cy >= bb[1] && w.cy <= bb[3]);
    const mean = avg(inside.map(w => w.c));
    if (inside.length && mean >= RASHI_MIN_CONF) {
      inside.forEach(w => used.add(w));
      out.push({ text: inside.map(w => w.t).join(' '), conf: Math.round(mean), box: bb, words: inside.map(({ t, c, b }) => ({ t, c, b })), src: 'rashi' });
    } else out.push(ln);
  }
  const rest = rw.filter(w => !used.has(w)).sort((a, b) => a.cy - b.cy), groups = []; let cur = null;
  for (const w of rest) {
    if (cur && Math.abs(w.cy - cur.cy) <= Math.max(6, cur.h * .6)) { cur.ws.push(w); cur.cy = avg(cur.ws.map(x => x.cy)); }
    else { cur = { ws: [w], cy: w.cy, h: Math.max(1, w.b[3] - w.b[1]) }; groups.push(cur); }
  }
  for (const g of groups) {
    const mean = avg(g.ws.map(w => w.c)); if (mean < RASHI_MIN_CONF) continue;
    const ws = g.ws.slice().sort((a, b) => a.i - b.i);
    const line = { text: ws.map(w => w.t).join(' '), conf: Math.round(mean), box: [Math.min(...ws.map(w => w.b[0])), Math.min(...ws.map(w => w.b[1])), Math.max(...ws.map(w => w.b[2])), Math.max(...ws.map(w => w.b[3]))], words: ws.map(({ t, c, b }) => ({ t, c, b })), src: 'rashi' };
    const at = out.findIndex(l => l.box[1] > line.box[1]); if (at < 0) out.push(line); else out.splice(at, 0, line);
  }
  return { lines: out };
}

/** o: { script:'heb'|'rashi'|'mixed', engine (resolved), avail, external:Set, modelHeb, modelRashi, cols, onProgress } */
export async function recognizePage(canvas, o) {
  const W = canvas.width, H = canvas.height, t0 = performance.now();
  let regs = null;
  if (o.cols && W > 400 && H > 300 && window.PV?.columns?.readingRegionsCanvas) { try { regs = window.PV.columns.readingRegionsCanvas(canvas); } catch { regs = null; } }
  const lines = [];
  if (regs && regs.length > 1) {
    for (let k = 0; k < regs.length; k++) {
      const r = regs[k], res = await recognizeRegion(cropCanvas(canvas, r), '6', { ...o, onProgress: p => o.onProgress?.((k + p) / regs.length) });
      lines.push(...shiftLines(res, r.x0, r.y0).lines);
    }
  } else lines.push(...(await recognizeRegion(canvas, W > 400 && H > 400 ? '3' : '6', o)).lines);
  const clean = lines.filter(l => l.text && l.text.trim());
  const all = clean.flatMap(l => l.words.map(w => w.c));
  return { lines: clean, w: W, h: H, engine: o.engine, script: o.script, regions: regs ? regs.length : 1, conf: Math.round(avg(all)), ms: Math.round(performance.now() - t0) };
}

// ---- text helpers ---------------------------------------------------------------------------
export const fixSofit = t => t.replace(/[ךםןףץ](?=[א-ת])/g, c => ({ 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' })[c]);
export const joinText = t => String(t || '').replace(/[ \t\u00a0]*(?:\r\n|[\n\r\u2028\u2029\u0085\u000b\u000c])(?:[ \t\u00a0]*(?:\r\n|[\n\r\u2028\u2029\u0085\u000b\u000c]))*[ \t\u00a0]*/g, ' ').trim();
export const pageText = (res, sofit) => { let t = res.lines.map(l => l.text).join('\n'); return sofit ? fixSofit(t) : t; };
export function parseRange(s, n) {
  const out = new Set();
  for (const part of String(s).split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/); if (!m) continue;
    let a = +m[1], b = m[2] ? +m[2] : a; if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(n, b); i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

// ---- DOCX (RTL paragraphs) ----------------------------------------------------------------
const xmlEsc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
export async function buildDocx(text) {
  const para = line => {
    if (!line.trim()) return '<w:p/>';
    const rtl = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(line), rpr = rtl ? '<w:rPr><w:rtl/></w:rPr>' : '';
    return '<w:p><w:pPr>' + (rtl ? '<w:bidi/>' : '') + '</w:pPr><w:r>' + rpr + '<w:t xml:space="preserve">' + xmlEsc(line) + '</w:t></w:r></w:p>';
  };
  const zip = new window.JSZip(), put = (n, d) => zip.file(n, d, { createFolders: false }), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  put('[Content_Types].xml', H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  put('_rels/.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  put('word/_rels/document.xml.rels', H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  put('word/styles.xml', H + '<w:styles ' + WNS + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="he-IL"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>');
  put('word/document.xml', H + '<w:document ' + WNS + '><w:body>' + String(text).replace(/\r\n?/g, '\n').split('\n').map(para).join('') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
