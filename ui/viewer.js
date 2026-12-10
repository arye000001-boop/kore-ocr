// PDF/image viewer engine. Per-document DOM (tab switches never re-render), prioritised render queue where every
// request owns its canvas, a pixel budget, a stable scroll anchor (page + fraction), two-page spread, fit modes,
// internal links, outline and text search.
import * as S from './sys.js';
import { overlay } from './scrollbar.js';

const LOWPX = 520;
// knobs of the page cache (also tuned by the CI memory test)
// measured in CI on a 60-page 300 dpi scan at 2x display scaling: these values cut the whole app from ~1.15 GB to ~0.9 GB
export const TUNE = { dpr: 2, scanDpr: 1.5, maxPx: 4096, maxArea: 12e6, budget: 24e6, pages: 5, ahead: 1.4, sw: false };
export const tune = o => Object.assign(TUNE, o);
let GAPX = 6; // horizontal gap between the two pages of a spread (0 when pages are flush)
export const setGap = tight => { GAPX = tight ? 0 : 6; };
// scanned pages / images gain nothing from more device pixels than 1.5x, text and vector pages keep full sharpness
export const dpr = d => Math.min(window.devicePixelRatio || 1, d && (d.kind !== 'pdf' || d.scanned) ? TUNE.scanDpr : TUNE.dpr);

// ---------- render queue: lowest priority number first. A newer request for the same key supersedes the old one (the old
// caller is told 'cancelled'), so two callers can never share - and then destroy - the same canvas.
const Q = {
  list: [], busy: false,
  add(key, pri, fn) {
    this.drop(key);
    let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); p.catch(() => {});
    this.list.push({ key, pri, fn, res, rej }); this.pump(); return p;
  },
  drop(key) { const i = this.list.findIndex(t => t.key === key); if (i >= 0) { const [t] = this.list.splice(i, 1); t.rej(new Error('cancelled')); } },
  dropDoc(id) { this.list.filter(t => String(t.key).startsWith(id + ':')).forEach(t => this.drop(t.key)); },
  async pump() {
    if (this.busy) return; this.busy = true;
    while (this.list.length) { this.list.sort((a, b) => a.pri - b.pri); const t = this.list.shift(); try { t.res(await t.fn()); } catch (e) { t.rej(e); } }
    this.busy = false; scheduleSweep();
  },
};
// When nothing has been drawn for a few seconds, give back what pdf.js keeps for reuse (fonts, glyph and image caches, page objects).
// They are rebuilt on demand, so the only cost is a slightly slower first draw after a long pause.
const MOUNTED = new Set(); let sweepT = 0;
function scheduleSweep() {
  clearTimeout(sweepT);
  sweepT = setTimeout(() => {
    if (Q.busy || Q.list.length) return;
    for (const d of MOUNTED) { if (d.kind !== 'pdf' || !d.pdf) continue; for (const k of Object.keys(d._pp || {})) { try { d._pp[k].cleanup(); } catch {} delete d._pp[k]; } try { d.pdf.cleanup(); } catch {} }
  }, 4000);
}
export const enqueue = (key, pri, fn) => Q.add(key, pri, fn);
const withTimeout = (p, ms, onTimeout) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => { try { onTimeout?.(); } catch {} rej(new Error('timeout')); }, ms); })]).finally(() => clearTimeout(t)); };
const blank = cv => { try { cv.width = 0; cv.height = 0; } catch {} };

// ---------- memory: pixels held by page canvases; the farthest from view (and inactive tabs first) are released
const Mem = {
  items: new Set(),
  add(el, d) { el._d = d; this.items.add(el); }, del(el) { this.items.delete(el); },
  total() { let n = 0; for (const el of this.items) if (el._cv) n += el._cv.width * el._cv.height; return n; },
  enforce(active) {
    let t = this.total(); if (t <= TUNE.budget) return;
    const dist = el => el._d === active ? (el._dist || 0) : 1e12 + (el._dist || 0);
    for (const el of [...this.items].filter(e => e._cv).sort((a, b) => dist(b) - dist(a))) { if (t <= TUNE.budget * .75) break; if (el._d === active && (el._dist || 0) < 1200) continue; t -= el._cv.width * el._cv.height; free(el); }
  },
};
function free(el) { el._tok = (el._tok || 0) + 1; el._want = 0; el._px = 0; el._low = false; if (el._cv) { const c = el._cv; el._cv = null; c.remove(); blank(c); } Mem.del(el); }
export function releaseAll(d) { if (!d?.v) return; Q.dropDoc(d.id); d.v.pgs.forEach(free); d.v.ths.forEach(t => { t._want = 0; if (t._cv) { const c = t._cv; t._cv = null; c.remove(); blank(c); } }); }

const safePx = (w, p) => { let px = Math.min(Math.round(w), TUNE.maxPx); const h = px * p.h / p.w; if (px * h > TUNE.maxArea) px = Math.floor(Math.sqrt(TUNE.maxArea * p.w / p.h)); return Math.max(40, px); };

// ---------- bitmap cache for image documents (decoded lazily, small LRU)
const bmCache = new Map();
async function getBitmap(d, i) {
  const p = d.pages[i], k = d.id + ':' + i; if (bmCache.has(k)) { const v = bmCache.get(k); bmCache.delete(k); bmCache.set(k, v); return v; }
  const s = p.src, bytes = s.path ? await S.readFile(s.path) : new Uint8Array(await s.file.arrayBuffer());
  const ext = S.fileExt(s.path || s.file?.name || ''); let bm;
  if (ext === 'tif' || ext === 'tiff') bm = await decodeTiff(bytes); else bm = await createImageBitmap(new Blob([bytes], { type: S.mimeOf(s.path || '') || s.file?.type || '' }));
  bmCache.set(k, bm); let px = 0; for (const b of bmCache.values()) px += b.width * b.height;
  while (px > 28e6 && bmCache.size > 1) { const [kk, b] = bmCache.entries().next().value; px -= b.width * b.height; b.close?.(); bmCache.delete(kk); }
  return bm;
}
async function decodeTiff(bytes) {
  if (!window.UTIF) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/UTIF.js'; s.onload = res; s.onerror = rej; document.head.append(s); });
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ifds = UTIF.decode(buf); UTIF.decodeImage(buf, ifds[0]);
  const rgba = UTIF.toRGBA8(ifds[0]), c = document.createElement('canvas'); c.width = ifds[0].width; c.height = ifds[0].height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), c.width, c.height), 0, 0); return createImageBitmap(c);
}
export function dropBitmaps(d) { for (const k of [...bmCache.keys()]) if (k.startsWith(d.id + ':')) { bmCache.get(k).close?.(); bmCache.delete(k); } }

export async function pdfPage(d, i) {
  if (d._pp[i]) return d._pp[i];
  const pp = await d.pdf.getPage(i + 1); d._pp[i] = pp;
  const keys = Object.keys(d._pp); if (keys.length > 24) for (const k of keys.slice(0, keys.length - 16)) { try { d._pp[k].cleanup(); } catch {} delete d._pp[k]; }
  return pp;
}
/** Real page size; pages not met yet use the first page's size until they are rendered. */
export async function learn(d, i) {
  const p = d.pages[i]; if (p.known) return;
  let w, h;
  if (d.kind === 'pdf') { const v = (await pdfPage(d, i)).getViewport({ scale: 1 }); w = v.width; h = v.height; }
  else { const bm = await getBitmap(d, i); w = bm.width; h = bm.height; }
  p.known = true;
  if (Math.abs(w - p.w) > 1 || Math.abs(h - p.h) > 1) { p.w = w; p.h = h; if (d.v) { d.v.dirty = true; clearTimeout(d.v._rl); d.v._rl = setTimeout(() => { if (d.v?.dirty) { d.v.dirty = false; layout(d); refresh(d); } }, 80); } }
}

/** Draws page i into a NEW canvas of the requested pixel width. */
async function paint(d, i, px, ms = 120000) {
  await learn(d, i); const t0 = performance.now();
  const p = d.pages[i], h = Math.max(1, Math.round(px * p.h / p.w)), cv = document.createElement('canvas'); cv.width = px; cv.height = h;
  const g = cv.getContext('2d', TUNE.sw ? { alpha: false, willReadFrequently: true } : { alpha: false }); // sw: plain memory instead of a GPU-backed surface g.fillStyle = '#fff'; g.fillRect(0, 0, px, h);
  try {
    if (d.kind === 'pdf') {
      const pp = await pdfPage(d, i), task = pp.render({ canvasContext: g, viewport: pp.getViewport({ scale: px / p.w }), intent: 'display' });
      try { await withTimeout(task.promise, ms, () => task.cancel()); } finally { try { pp.cleanup(); } catch {} }
    } else { const bm = await getBitmap(d, i); g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, px, h); }
  } catch (e) { blank(cv); throw e; }
  if (performance.now() - t0 > 700) d.pages[i].heavy = true; // e.g. one huge picture drawn many times: never pay for a second, preview pass
  return cv;
}
export const paintForOcr = (d, i, px) => enqueue(d.id + ':ocr:' + i + ':' + Math.random(), -1, () => paint(d, i, px, 180000));

// ---------- per-document DOM
export function mount(d, views, side, icon) {
  const el = document.createElement('div'); el.className = 'dv off'; el.innerHTML = '<div class="scroller noscroll" tabindex="0" aria-label="עמודי המסמך. גללו, או עברו עמוד בחצים"><div class="pages"></div></div>';
  views.append(el); MOUNTED.add(d);
  const sd = document.createElement('div'); sd.className = 'sd off';
  sd.innerHTML = '<div class="pane thumbs noscroll" role="list" tabindex="-1"></div><div class="pane outline noscroll" hidden></div><div class="pane search noscroll" hidden></div>';
  side.append(sd);
  d.v = { el, sc: el.firstChild, pages: el.querySelector('.pages'), sd, thumbs: sd.querySelector('.thumbs'), outline: sd.querySelector('.outline'), search: sd.querySelector('.search'), pgs: [], ths: [], tops: [], alive: true, back: [], icon, q: '', hits: [], anchor: { i: d.page || 0, f: 0 } };
  overlay(d.v.sc); overlay(d.v.thumbs); overlay(d.v.outline); overlay(d.v.search);
  d.v.sc.addEventListener('scroll', () => { anchorNow(d); refreshSoon(d); }, { passive: true });
  d.v.thumbs.addEventListener('scroll', () => refreshSoon(d), { passive: true });
  d.v.pages.addEventListener('click', e => { const a = e.target.closest('a.lk'); if (a) { e.preventDefault(); followLink(d, d.pages[+a.dataset.p].links?.[+a.dataset.k], d.pages[+a.dataset.p]); } const err = e.target.closest('.pg.err'); if (err) { err._fail = 0; err.classList.remove('err'); refresh(d, true); } });
  return d.v;
}
export function unmount(d) {
  if (!d.v) return; MOUNTED.delete(d); d.v.alive = false; Q.dropDoc(d.id);
  d.v.pgs.forEach(free); d.v.ths.forEach(t => { t._want = 0; }); d.v.el.remove(); d.v.sd.remove(); dropBitmaps(d);
  try { d.pdf?.destroy(); } catch {} d.pdf = null; d._pp = {}; d.v = null;
}
/** A tab that is no longer shown keeps only the pages around its reading position (instant return), everything else is released. */
export function trimInactive(d) {
  const v = d?.v; if (!v) return; scheduleSweep(); const a = v.anchor ? v.anchor.i : d.page;
  v.pgs.forEach((el, i) => { if (Math.abs(i - a) > 1 && (el._cv || el._want)) { Q.drop(d.id + ':' + i); Q.drop(d.id + ':l' + i); free(el); } });
  v.ths.forEach((t, i) => { Q.drop(d.id + ':t' + i); t._want = 0; if (t._cv) { const c = t._cv; t._cv = null; c.remove(); blank(c); } });
}
export function activate(d, on) { if (!d.v) return; d.v.el.classList.toggle('off', !on); d.v.sd.classList.toggle('off', !on); if (on) { layout(d); refresh(d); } }

// ---------- layout. The scroll position is kept as an anchor (page index + fraction) so no resize, zoom, page-size
// discovery or tab switch can move the reader to a different place in the book.
const cols = d => d.spread ? 2 : 1;
export function baseW(d) { const w = d.v.sc.clientWidth; return Math.max(160, (w - (cols(d) - 1) * GAPX) / cols(d)); }
export function pageW(d) { return Math.max(100, baseW(d) * d.zoom); }
export function realPct(d) { const p = d.pages[0]; return p ? Math.round(pageW(d) / (p.w * 96 / 72) * 100) : 100; }
function anchorNow(d) {
  const v = d.v; if (!v || !v.tops.length || v.el.classList.contains('off') || v._lock) return;
  const st = v.sc.scrollTop; let lo = 0, hi = v.tops.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (v.tops[m] <= st + 1) lo = m; else hi = m - 1; }
  const h = v.pgs[lo]?.offsetHeight || 1; v.anchor = { i: lo, f: Math.max(0, Math.min(1, (st - v.tops[lo]) / h)) };
}
export function setAnchor(d, i, f) { if (d.v) d.v.anchor = { i, f: f || 0 }; }
export function build(d) {
  const v = d.v; if (!v) return; v.pages.innerHTML = ''; v.thumbs.innerHTML = ''; v.pgs = []; v.ths = [];
  v.pages.className = 'pages' + (d.spread ? ' sp2' + (d.spread === 2 ? ' cv' : '') : '');
  d.pages.forEach((p, i) => {
    p.linksDone = false;
    const el = document.createElement('div'); el.className = 'pg' + (p.result ? ' done' : ''); el.dataset.i = i; v.pages.append(el); v.pgs.push(el);
    const b = document.createElement('button'); b.className = 'th' + (p.result ? ' done' : ''); b.dataset.i = i; b.setAttribute('role', 'listitem'); b.setAttribute('aria-label', `עמוד ${i + 1}`);
    b.innerHTML = `<span class="pic"></span><span class="no">${i + 1}<span class="ok" title="זוהה">${v.icon('checkmark')}</span></span>`;
    v.thumbs.append(b); v.ths.push(b.firstChild);
  });
  layout(d);
}
export function layout(d) {
  const v = d.v; if (!v || !v.pgs.length) return;
  const sc = v.sc, a = v.anchor, W = Math.round(pageW(d)), changed = v.lastW !== W; v.lastW = W; v._lock = true;
  v.pgs.forEach((el, i) => { const p = d.pages[i], h = Math.round(W * p.h / p.w); if (el._w !== W || el._h !== h) { el.style.width = W + 'px'; el.style.height = h + 'px'; el._w = W; el._h = h; } if (changed) el._px = 0; });
  v.ths.forEach((el, i) => { el.style.aspectRatio = `${d.pages[i].w}/${d.pages[i].h}`; });
  v.tops = v.pgs.map(e => e.offsetTop);
  if (a && v.tops[a.i] != null) sc.scrollTop = v.tops[a.i] + a.f * (v.pgs[a.i].offsetHeight || 0);
  v._lock = false; v.anchor = a;
}
export function fitZoom(d, mode) {
  const p = d.pages[Math.min(d.page, d.pages.length - 1)] || d.pages[0]; if (!p) return 1;
  if (mode === 'width') return 1;
  const availH = d.v.sc.clientHeight - 16, bw = baseW(d), z = availH / (bw * p.h / p.w);
  return Math.max(.2, Math.min(1, z));
}
export function setFit(d, mode) { d.fit = mode; d.zoom = fitZoom(d, mode); layout(d); refresh(d); }
export function setZoom(d, z) { d.fit = null; d.zoom = Math.min(8, Math.max(.2, +z.toFixed(3))); layout(d); refresh(d); }
export function setSpread(d, m) { const a = d.v.anchor; d.spread = m; if (d.fit) d.zoom = fitZoom(d, d.fit); build(d); d.v.anchor = a; layout(d); refresh(d, true); }

// ---------- which pages are drawn. Visible page first, in low resolution if nothing is there yet, then sharp.
let raf = 0; const refreshSoon = d => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => refresh(d)); };
export function refresh(d, force) {
  const v = d?.v; if (!v || v.el.classList.contains('off') || !v.pgs.length) return;
  const sc = v.sc; if (!sc.clientHeight || !sc.clientWidth || !sc.offsetParent) { return; } // hidden (library tab, minimised): draw nothing
  const top = sc.scrollTop, bot = top + sc.clientHeight, mid = (top + bot) / 2, H = sc.clientHeight;
  if (top !== v._lt) { v._dir = v._lt == null || top >= v._lt ? 1 : -1; v._lt = top; }
  // pages are prepared ahead of the reading direction, so a page is already sharp by the time it scrolls into view
  const far = Math.max(700, H * TUNE.ahead), near = 300, lo = top - (v._dir === 1 ? near : far), hi = bot + (v._dir === 1 ? far : near);
  const vis = [];
  v.pgs.forEach((el, i) => { const t = el.offsetTop, b = t + el.offsetHeight; el._dist = Math.abs((t + b) / 2 - mid); el._vis = b > top && t < bot; if (b > lo && t < hi) vis.push(i); else if (el._cv || el._want) { Q.drop(d.id + ':' + i); free(el); } });
  vis.sort((a, b) => (v.pgs[a]._vis ? 0 : 1) - (v.pgs[b]._vis ? 0 : 1) || v.pgs[a]._dist - v.pgs[b]._dist);
  vis.forEach((i, k) => { if (k < TUNE.pages || v.pgs[i]._vis) { ensure(d, i, k, force); if (d.kind === 'pdf' && !d.pages[i].linksDone) buildLinks(d, i); } else { Q.drop(d.id + ':' + i); free(v.pgs[i]); } });
  const th = v.thumbs, tt = th.scrollTop, tb = tt + th.clientHeight, thOn = !v.sd.classList.contains('off') && !th.hidden;
  v.ths.forEach((pic, i) => { const b = pic.parentElement, t = b.offsetTop, e = t + b.offsetHeight; if (thOn && e > tt - 400 && t < tb + 400) thumb(d, i, pic); else if (pic._cv) { const c = pic._cv; pic._cv = null; c.remove(); blank(c); pic._want = 0; } });
  Mem.enforce(d); current(d);
}
async function ensure(d, i, rank, force) {
  const v = d.v, el = v.pgs[i], p = d.pages[i], px = safePx(parseFloat(el.style.width) * dpr(d), p);
  if (!force && el._px === px && el._cv) return; if (!force && el._want === px) return;
  const tok = el._tok = (el._tok || 0) + 1; el._want = px; el.classList.add('ld');
  const stale = () => !d.v || el._tok !== tok;
  // 1) a quick low-resolution paint so a page is never empty while the sharp one is on its way
  if (!el._cv && el._vis && !p.heavy && px > LOWPX * 1.5) { // a blurry preview is only worth showing for a page the reader is already looking at
    try { const lo = await Q.add(d.id + ':l' + i, rank * 10, () => paint(d, i, LOWPX)); if (stale() || el._cv) { blank(lo); } else { el.prepend(lo); el._cv = lo; el._low = true; Mem.add(el, d); } } catch {}
    if (stale()) return;
  }
  // 2) the sharp one
  let cv; try { cv = await Q.add(d.id + ':' + i, rank * 10 + 1, () => paint(d, i, px)); }
  catch (e) {
    if (stale()) return; el.classList.remove('ld'); if (String(e.message) === 'cancelled') return; el._want = 0; el._fail = (el._fail || 0) + 1;
    if (el._fail === 3 && d.kind === 'pdf' && /destroyed|worker|Transport/i.test(String(e.message))) { try { await d.reopen?.(); } catch {} }
    if (el._fail < 5) setTimeout(() => d.v && refresh(d), 600 * el._fail); else el.classList.add('err');
    return;
  }
  if (stale()) { blank(cv); return; }
  const old = el._cv; el.prepend(cv); el._cv = cv; el._px = px; el._low = false; el._fail = 0; if (old) { old.remove(); blank(old); }
  el.classList.remove('ld', 'err'); Mem.add(el, d);
  if (!p.linksDone && d.kind === 'pdf') buildLinks(d, i); if (v.q) highlight(d, i);
  if (el._cv === cv && d.kind === 'pdf' && i + 1 < d.pages.length) pdfPage(d, i + 1).catch(() => {}); // warm the next page
  v.onRendered?.(d, i);
}
async function thumb(d, i, pic) {
  const px = Math.round(190 * dpr(d)); if (pic._want === px) return; pic._want = px;
  try {
    const cv = await Q.add(d.id + ':t' + i, 500 + i, () => paint(d, i, px)); if (!d.v || pic._want !== px) { blank(cv); return; }
    if (pic._cv) { const o = pic._cv; o.remove(); blank(o); } pic.append(cv); pic._cv = cv;
  } catch { pic._want = 0; }
}
function current(d) {
  const v = d.v, mid = v.sc.scrollTop + v.sc.clientHeight * .35; let lo = 0, hi = v.tops.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (v.tops[m] <= mid) lo = m; else hi = m - 1; }
  while (lo > 0 && v.tops[lo - 1] === v.tops[lo]) lo--;
  if (lo !== d.page) { d.page = lo; v.onPage?.(d); }
}
export function goTo(d, i, o = {}) {
  const v = d.v; if (!v || !d.pages.length) return; i = Math.max(0, Math.min(d.pages.length - 1, i));
  if (o.push && i !== d.page) { v.back.push({ page: d.page, top: v.sc.scrollTop }); if (v.back.length > 30) v.back.shift(); v.onBack?.(d); }
  v.sc.scrollTo({ top: v.tops[i] - 4 + (o.offset || 0), behavior: o.smooth ? 'smooth' : 'auto' }); d.page = i; anchorNow(d); v.onPage?.(d);
}
export function goBack(d) { const b = d.v.back.pop(); if (b) { d.v.sc.scrollTop = b.top; anchorNow(d); d.v.onBack?.(d); } }

// ---------- links, outline
async function buildLinks(d, i) {
  const p = d.pages[i]; p.linksDone = true;
  try {
    const pp = await pdfPage(d, i), anns = await pp.getAnnotations({ intent: 'display' }), vp = pp.getViewport({ scale: 1 }); p.links = [];
    const wrap = document.createElement('div'); wrap.className = 'lkl';
    for (const a of anns) {
      if (a.subtype !== 'Link' || !a.rect) continue;
      const url = a.url || a.unsafeUrl, dest = a.dest, act = a.action, ac = a.actions && (a.actions.Action || a.actions.U); if (!url && !dest && !act && !ac) continue;
      const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect), k = p.links.push({ url, dest, action: act, from: i }) - 1, el = document.createElement('a');
      el.className = 'lk'; el.href = '#'; el.dataset.p = i; el.dataset.k = k; el.title = url ? url : 'מעבר ליעד הקישור';
      Object.assign(el.style, { left: Math.min(x1, x2) / vp.width * 100 + '%', top: Math.min(y1, y2) / vp.height * 100 + '%', width: Math.abs(x2 - x1) / vp.width * 100 + '%', height: Math.abs(y2 - y1) / vp.height * 100 + '%' }); wrap.append(el);
    }
    if (d.v?.pgs[i]) { d.v.pgs[i].querySelector('.lkl')?.remove(); if (wrap.childElementCount) d.v.pgs[i].append(wrap); }
  } catch { p.linksDone = false; }
}
export async function resolveDest(d, dest) {
  if (!dest) return null; if (typeof dest === 'string') dest = await d.pdf.getDestination(dest); if (!Array.isArray(dest)) return null;
  const ref = dest[0]; let idx = typeof ref === 'number' ? ref : await d.pdf.getPageIndex(ref);
  let off = 0; const t = dest[1] && dest[1].name;
  if (t === 'XYZ' || t === 'FitH' || t === 'FitBH') { const y = t === 'XYZ' ? dest[3] : dest[2]; if (typeof y === 'number') { try { const vp = (await pdfPage(d, idx)).getViewport({ scale: 1 }), el = d.v.pgs[idx]; off = vp.convertToViewportPoint(0, y)[1] / vp.height * el.offsetHeight; } catch {} } }
  return { page: idx, offset: off };
}
export async function followLink(d, l) {
  if (!l) return d.v?.onLinkFail?.('לא נמצא יעד לקישור');
  if (l.url) return S.openUrl(l.url);
  if (l.action === 'NextPage') return goTo(d, d.page + 1, { push: true }); if (l.action === 'PrevPage') return goTo(d, d.page - 1, { push: true });
  if (l.action === 'FirstPage') return goTo(d, 0, { push: true }); if (l.action === 'LastPage') return goTo(d, d.pages.length - 1, { push: true });
  const r = await resolveDest(d, l.dest).catch(() => null); if (r) goTo(d, r.page, { push: true, offset: r.offset }); else d.v?.onLinkFail?.('לא ניתן היה למצוא את היעד של הקישור הזה');
}
export async function loadOutline(d, onGo) {
  const box = d.v.outline; if (d.outlineDone) return; d.outlineDone = true; box.innerHTML = '<p class="muted pad">טוען…</p>';
  let items = null; try { items = d.kind === 'pdf' ? await d.pdf.getOutline() : null; } catch {}
  if (!items || !items.length) { box.innerHTML = '<p class="muted pad">אין תוכן עניינים במסמך הזה.</p>'; return; }
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), nodes = [];
  const mk = (list, lvl) => `<ul>${list.map(it => { const id = nodes.push(it) - 1; return `<li><div class="oi" data-n="${id}" style="padding-inline-start:${8 + lvl * 14}px" role="treeitem" tabindex="0">${it.items?.length ? `<button class="exp" tabindex="-1" aria-label="הרחבה">${d.v.icon('chevron_left')}</button>` : '<span class="exp"></span>'}<span class="ot" dir="auto">${esc(it.title || '—')}</span></div>${it.items?.length ? `<div class="ok-kids" hidden>${mk(it.items, lvl + 1)}</div>` : ''}</li>`; }).join('')}</ul>`;
  box.innerHTML = mk(items, 0);
  box.onclick = async e => {
    const oi = e.target.closest('.oi'); if (!oi) return;
    if (e.target.closest('button.exp')) { const k = oi.nextElementSibling; if (k) { k.hidden = !k.hidden; oi.classList.toggle('open', !k.hidden); } return; }
    const it = nodes[+oi.dataset.n]; if (it.url) return S.openUrl(it.url);
    const r = await resolveDest(d, it.dest).catch(() => null); if (r) { goTo(d, r.page, { push: true, offset: r.offset }); onGo?.(); } else d.v?.onLinkFail?.('לא ניתן היה למצוא את היעד של הפריט');
  };
  box.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.closest('.oi')?.click(); } };
}

// ---------- text search (embedded text of PDFs, plus recognised words) with in-page highlights
const normQ = s => String(s).toLowerCase().replace(/[\u0591-\u05c7]/g, '');
export async function search(d, q, onHit, onProgress, isCancelled) {
  d.v.q = normQ(q).trim(); d.v.hits = []; d.v.pgs.forEach((_, i) => clearHl(d, i)); if (!d.v.q) return 0;
  let n = 0;
  for (let i = 0; i < d.pages.length && !isCancelled(); i++) {
    const p = d.pages[i]; let text = '';
    if (d.kind === 'pdf') { try { if (p._txt == null) { const tc = await (await pdfPage(d, i)).getTextContent(); p._txt = tc.items.map(x => x.str).join(' '); } text = p._txt; } catch {} }
    if (p.result) text += ' ' + p.result.lines.map(l => l.text).join(' ');
    const nt = normQ(text); let at = nt.indexOf(d.v.q), c = 0;
    while (at >= 0 && c < 20) { const hit = { page: i, snip: text.slice(Math.max(0, at - 28), at + d.v.q.length + 40).replace(/\s+/g, ' ') }; d.v.hits.push(hit); onHit(hit); n++; c++; at = nt.indexOf(d.v.q, at + d.v.q.length); if (n > 800) break; }
    if (n > 800) break; if (i % 8 === 0) { onProgress(i + 1, d.pages.length); await new Promise(r => setTimeout(r)); }
  }
  d.v.pgs.forEach((el, i) => { if (el._cv) highlight(d, i); });
  return n;
}
export function clearHl(d, i) { d.v?.pgs[i]?.querySelector('.hll')?.remove(); }
async function highlight(d, i) {
  clearHl(d, i); const v = d.v, q = v.q, p = d.pages[i], el = v.pgs[i]; if (!q || !el) return;
  const wrap = document.createElement('div'); wrap.className = 'hll';
  if (d.kind === 'pdf') {
    try {
      const pp = await pdfPage(d, i), vp = pp.getViewport({ scale: 1 }), tc = await pp.getTextContent();
      for (const it of tc.items) { if (!it.str || !normQ(it.str).includes(q)) continue; const [x1, y1, x2, y2] = vp.convertToViewportRectangle([it.transform[4], it.transform[5], it.transform[4] + it.width, it.transform[5] + (it.height || Math.abs(it.transform[3]))]); const b = document.createElement('i'); Object.assign(b.style, { left: Math.min(x1, x2) / vp.width * 100 + '%', top: Math.min(y1, y2) / vp.height * 100 + '%', width: Math.abs(x2 - x1) / vp.width * 100 + '%', height: Math.abs(y2 - y1) / vp.height * 100 + '%' }); wrap.append(b); }
    } catch {}
  }
  if (p.result) for (const l of p.result.lines) for (const w of l.words) if (normQ(w.t).includes(q)) { const r = p.result, b = document.createElement('i'); Object.assign(b.style, { left: w.b[0] / r.w * 100 + '%', top: w.b[1] / r.h * 100 + '%', width: (w.b[2] - w.b[0]) / r.w * 100 + '%', height: (w.b[3] - w.b[1]) / r.h * 100 + '%' }); wrap.append(b); }
  if (wrap.childElementCount && d.v) el.append(wrap);
}
