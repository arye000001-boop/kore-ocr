// Embedded-text extraction and searchable-PDF export (text layer placed word by word), built on the plugin's PdfText / ReadOrder cores.
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('failed to load ' + src)); document.head.append(s); });

/** Text already embedded in the PDF page, in reading order (handles visual-order Hebrew, columns, mirrored brackets). */
export async function embeddedText(pdfPage) {
  const tc = await pdfPage.getTextContent();
  const RO = window.ReadOrder; let out = '';
  const seq = RO && RO.sequence(tc.items);
  if (seq) { for (const e of seq) { const s = tc.items[e.i].str; if (e.sp) out += ' '; out += seq.mirror ? RO.mirror(s) : s; if (e.eol) out += '\n'; } }
  else {
    const sp = RO ? RO.spaces(tc.items) : [];
    tc.items.forEach((it, i) => { if (typeof it.str !== 'string') return; if (sp[i]) out += ' '; out += it.str; if (it.hasEOL) out += '\n'; });
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const quad = b => [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]];

/** d: document with .bytes (PDF) or image pages; getPdfPage(i) gives a pdf.js page. Returns Uint8Array of a PDF with an invisible text layer. */
export async function searchablePdf(d, getPdfPage, onProgress) {
  if (!window.PDFLib) await loadScript('vendor/pdf-lib.min.js');
  if (!window.PdfText) await loadScript('vendor/pdftext.js');
  const L = window.PDFLib, PT = window.PdfText;
  const pages = d.pages, wordsOf = r => r.lines.flatMap(l => l.words.map(w => ({ t: w.t, b: w.b })));
  let doc, fontRef = null, done = 0, words = 0;
  if (d.kind === 'pdf') {
    doc = await L.PDFDocument.load(d.bytes, { updateMetadata: false });
    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i + 1, pages.length);
      const r = pages[i].result; if (!r || !r.lines.length) continue;
      const vp1 = (await getPdfPage(d, i)).getViewport({ scale: 1 }), sx = r.w / vp1.width, sy = r.h / vp1.height;
      const user = wordsOf(r).map(w => Object.assign({ text: w.t }, PT.wordToUser(vp1, sx, sy, quad(w.b))));
      if (!fontRef) fontRef = PT.embedFont(L, doc);
      const res = PT.applyLayer(L, doc, doc.getPage(i), fontRef, user, { replace: true });
      done++; words += res.words;
    }
  } else {
    doc = await L.PDFDocument.create();
    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i + 1, pages.length);
      const p = pages[i], c = document.createElement('canvas'); c.width = p.w; c.height = p.h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, p.w, p.h); g.drawImage(p.bitmap, 0, 0);
      const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .92))).arrayBuffer()); c.width = 0;
      const img = await doc.embedJpg(jpg), page = doc.addPage([p.w, p.h]); page.drawImage(img, { x: 0, y: 0, width: p.w, height: p.h });
      const r = p.result; if (!r || !r.lines.length) continue;
      const vp1 = { convertToPdfPoint: (x, y) => [x, p.h - y] }, sx = r.w / p.w, sy = r.h / p.h;
      const user = wordsOf(r).map(w => Object.assign({ text: w.t }, PT.wordToUser(vp1, sx, sy, quad(w.b))));
      if (!fontRef) fontRef = PT.embedFont(L, doc);
      const res = PT.applyLayer(L, doc, page, fontRef, user, { replace: false });
      done++; words += res.words;
    }
  }
  if (!done) throw new Error('אין עמודים שזוהו — הרץ זיהוי קודם');
  return { bytes: await doc.save(), pages: done, words };
}
