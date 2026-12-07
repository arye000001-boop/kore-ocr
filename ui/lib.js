// Library: a small real file explorer (tree, details/grid view, history, sorting, selection, keyboard) plus streaming file search.
import { ICONS } from './icons.js';
import * as S from './sys.js';
import { overlay } from './scrollbar.js';
const $ = (s, r = document) => r.querySelector(s);
const icon = n => `<svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const OPENABLE = new Set(['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp']);
const IMG = new Set(['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'webp']);
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
const fmtDate = s => s ? new Date(s * 1000).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '';
const typeOf = e => e.d ? 'תיקייה' : e.e === 'pdf' ? 'PDF' : IMG.has(e.e) ? 'תמונה' : (e.e ? e.e.toUpperCase() : 'קובץ');
const iconOf = e => e.d ? 'folder' : e.e === 'pdf' ? 'document_pdf' : IMG.has(e.e) ? 'image' : 'document';
const parentOf = p => { const m = p.replace(/[\\/]+$/, ''); const i = Math.max(m.lastIndexOf('\\'), m.lastIndexOf('/')); return i <= 2 && /^[A-Za-z]:/.test(m) ? (m.length > 3 ? m.slice(0, 3) : null) : i > 0 ? m.slice(0, i) : null; };

export function initLibrary(ctx) {
  // ctx: { open(paths), toast(msg), getPdfLib(), root: element }
  const root = ctx.root;
  const st = { path: '', hist: [], hi: -1, entries: [], sel: new Set(), last: '', scope: 'here', q: '', hidden: false, view: 'details', sort: ['n', 1], filter: 'docs', search: null, hits: [], fav: [], recent: [], roots: null, hidden: false };
  S.storeGet('lib').then(v => { if (v) { Object.assign(st, { view: v.view || 'details', filter: v.filter || 'docs', fav: v.fav || [], recent: v.recent || [], sort: v.sort || ['n', 1], scope: v.scope || 'here', hidden: !!v.hidden }); st.start = v.path; st.q = v.q || ''; } build(); init(); });
  const persist = () => S.storeSet('lib', { view: st.view, filter: st.filter, fav: st.fav, recent: st.recent.slice(0, 40), sort: st.sort, path: st.path, scope: st.scope, hidden: st.hidden });

  function build() {
    root.innerHTML = `
    <div class="lib-top">
      <div class="lib-search"><span class="si">${icon('search')}</span><input id="lq" type="search" placeholder="חיפוש קבצים במחשב (שם קובץ)…" aria-label="חיפוש קבצים במחשב" autocomplete="off" spellcheck="false"><button class="icon-btn" id="lqx" title="ניקוי החיפוש" aria-label="ניקוי החיפוש" hidden>${icon('dismiss')}</button></div>
      <select id="lscope" aria-label="היקף החיפוש"><option value="here">בתיקייה הנוכחית ומתחתיה</option><option value="all">בכל הכוננים</option></select>
      <select id="lfilter" aria-label="סוג קבצים"><option value="docs">PDF ותמונות</option><option value="pdf">PDF בלבד</option><option value="img">תמונות בלבד</option><option value="all">כל הקבצים</option></select>
    </div>
    <div class="lib-nav" role="toolbar" aria-label="ניווט בתיקיות">
      <button class="icon-btn" id="lback" title="אחורה (Alt+→)" aria-label="אחורה">${icon('chevron_right')}</button>
      <button class="icon-btn" id="lfwd" title="קדימה (Alt+←)" aria-label="קדימה">${icon('chevron_left')}</button>
      <button class="icon-btn" id="lup" title="תיקייה אחת למעלה (Backspace)" aria-label="תיקייה אחת למעלה">${icon('chevron_up')}</button>
      <button class="icon-btn" id="lref" title="רענון (F5)" aria-label="רענון">${icon('arrow_clockwise')}</button>
      <input id="lpath" class="path" type="text" dir="ltr" spellcheck="false" aria-label="נתיב התיקייה (Ctrl+L)">
      <button class="icon-btn" id="lopen" title="פתיחת קבצים…" aria-label="פתיחת קבצים">${icon('open')}</button>
      <button class="icon-btn" id="lview" title="תצוגה: פירוט / סמלים" aria-label="החלפת תצוגה">${icon('grid')}</button>
    </div>
    <div class="lib-body">
      <nav class="lib-tree card" aria-label="תיקיות" id="ltree"></nav>
      <section class="lib-main card"><div class="lib-status" id="lstat" role="status" aria-live="polite"></div><div class="lib-list" id="llist" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="קבצים"></div></section>
    </div>
    <div id="lmenu" class="ctxmenu" hidden role="menu"></div>`;
    $('#lq', root).addEventListener('input', onQuery);
    $('#lq', root).addEventListener('keydown', e => { if (e.key === 'Escape') clearSearch(); if (e.key === 'Enter') runSearch(); });
    $('#lqx', root).onclick = clearSearch;
    $('#lscope', root).value = st.scope; $('#lscope', root).onchange = e => { st.scope = e.target.value; persist(); if ($('#lq', root).value.trim()) runSearch(); };
    $('#lfilter', root).value = st.filter; $('#lfilter', root).onchange = e => { st.filter = e.target.value; persist(); if (st.search) runSearch(); else render(); };
    $('#lback', root).onclick = () => go(st.hi - 1, true); $('#lfwd', root).onclick = () => go(st.hi + 1, true);
    $('#lup', root).onclick = up; $('#lref', root).onclick = () => nav(st.path, false, true);
    $('#lopen', root).onclick = async () => { const f = await S.pickFiles(); if (f?.length) ctx.open(f); };
    $('#lview', root).onclick = () => { st.view = st.view === 'details' ? 'grid' : 'details'; persist(); render(); };
    $('#lpath', root).addEventListener('keydown', e => { if (e.key === 'Enter') nav(e.target.value.trim(), true); });
    $('#llist', root).addEventListener('keydown', onKey);
    $('#llist', root).addEventListener('click', onClick);
    $('#llist', root).addEventListener('dblclick', e => { const r = e.target.closest('[data-i]'); if (r) openEntry(shown[+r.dataset.i]); });
    $('#llist', root).addEventListener('contextmenu', e => { e.preventDefault(); const r = e.target.closest('[data-i]'); if (r) { const it = shown[+r.dataset.i]; if (it && !st.sel.has(it.p)) { st.sel = new Set([it.p]); st.last = it.p; paintSel(); } menu(e.clientX, e.clientY); } });
    $('#llist', root).addEventListener('scroll', lazyThumbs, { passive: true });
    document.addEventListener('click', () => { $('#lmenu', root).hidden = true; });
    $('#ltree', root).addEventListener('click', onTree); overlay($('#llist', root)); overlay($('#ltree', root));
    root.addEventListener('keydown', e => { if (e.ctrlKey && e.code === 'KeyL') { e.preventDefault(); $('#lpath', root).select(); } if (e.ctrlKey && e.code === 'KeyF') { e.preventDefault(); $('#lq', root).focus(); } });
  }

  async function init() {
    try { st.roots = await S.fsRoots(); } catch { st.roots = { drives: [], places: [] }; }
    renderTree();
    const start = st.start || (st.roots.places[0] && st.roots.places[0].path) || (st.roots.drives[0] && st.roots.drives[0].path) || '';
    if (start) { await nav(start, true); } else { $('#lstat', root).textContent = 'אין גישה למערכת הקבצים (מצב דפדפן)'; }
  }

  // ----- navigation
  async function nav(path, push, refresh) {
    if (!path) return;
    try {
      const r = await S.fsList(path, st.hidden);
      st.path = r.path; st.parent = r.parent; st.entries = r.entries; st.sel = new Set(); st.last = ''; st.search = null; st.hits = [];
      $('#lq', root).value = ''; $('#lqx', root).hidden = true;
      if (push && !refresh) { st.hist = st.hist.slice(0, st.hi + 1); st.hist.push(path); st.hi = st.hist.length - 1; }
      $('#lpath', root).value = st.path; persist(); render();
    } catch (e) { ctx.toast('לא ניתן לפתוח את התיקייה: ' + String(e).slice(0, 120)); $('#lpath', root).value = st.path; }
  }
  function go(i, load) { if (i < 0 || i >= st.hist.length) return; st.hi = i; nav(st.hist[i], false); }
  function up() { const p = parentOf(st.path); if (p) nav(p, true); }
  async function openEntry(e) {
    if (!e) return;
    if (e.d) return nav(e.p, true);
    if (OPENABLE.has(e.e)) { st.recent = [e.p, ...st.recent.filter(x => x !== e.p)].slice(0, 30); persist(); ctx.open([e.p]); }
    else ctx.toast('סוג קובץ שאינו נתמך לפתיחה: ' + (e.e || 'ללא סיומת'));
  }

  // ----- listing
  const passes = e => st.filter === 'all' || e.d || (st.filter === 'pdf' ? e.e === 'pdf' : st.filter === 'img' ? IMG.has(e.e) : (e.e === 'pdf' || IMG.has(e.e)));
  function list() {
    const base = st.search ? st.hits : st.entries.filter(passes);
    if (st.search && !st.userSort) return base.slice(0, 1500);
    const [k, dir] = st.sort, cmp = (a, b) => k === 'n' ? a.n.localeCompare(b.n, 'he', { numeric: true, sensitivity: 'base' }) : k === 'm' ? a.m - b.m : k === 'c' ? (a.c || 0) - (b.c || 0) : k === 's' ? a.s - b.s : typeOf(a).localeCompare(typeOf(b), 'he');
    return base.slice(0, 3000).sort((a, b) => (b.d - a.d) || cmp(a, b) * dir);
  }
  let shown = [];
  function render() {
    shown = list(); const el = $('#llist', root), keepTop = el.scrollTop;
    $('#lback', root).disabled = st.hi <= 0; $('#lfwd', root).disabled = st.hi >= st.hist.length - 1; $('#lup', root).disabled = !st.parent;
    $('#lview', root).innerHTML = icon(st.view === 'details' ? 'grid' : 'list'); $('#lview', root).title = st.view === 'details' ? 'מעבר לתצוגת סמלים' : 'מעבר לתצוגת פירוט';
    const nd = shown.filter(e => e.d).length, nf = shown.length - nd;
    $('#lstat', root).textContent = st.search ? `חיפוש: ${shown.length} תוצאות${st.search.running ? ' · סורק…' : ''}` : `${nd} תיקיות · ${nf} קבצים`;
    if (!shown.length) { el.scrollTop = 0; el.innerHTML = `<div class="lib-empty">${st.search ? (st.search.running ? 'מחפש…' : 'לא נמצאו קבצים') : 'התיקייה ריקה (או שאין בה קבצים מהסוג שנבחר)'}</div>`; return; }
    const sel = e => st.sel.has(e.p) ? ' sel' : '';
    if (st.view === 'details') {
      const th = (k, t) => `<span class="h" data-k="${k}" role="columnheader">${t}${st.sort[0] === k ? (st.sort[1] > 0 ? ' ▲' : ' ▼') : ''}</span>`;
      el.className = 'lib-list details';
      el.innerHTML = `<div class="hdr" role="row">${th('n', 'שם')}${th('m', 'תאריך שינוי')}${th('c', 'תאריך יצירה')}${th('t', 'סוג')}${th('s', 'גודל')}</div>` + shown.map((e, i) => `<div class="row${sel(e)}" data-i="${i}" role="option" aria-selected="${st.sel.has(e.p)}"><span class="c n"><i class="${e.d ? 'dir' : ''}">${icon(iconOf(e))}</i><span class="t" dir="auto">${esc(e.n)}</span>${st.search ? `<small class="loc" dir="ltr">${esc(parentOf(e.p) || '')}</small>` : ''}</span><span class="c m"><bdi dir="ltr">${fmtDate(e.m)}</bdi></span><span class="c m"><bdi dir="ltr">${fmtDate(e.c)}</bdi></span><span class="c y">${typeOf(e)}</span><span class="c s"><bdi dir="ltr">${e.d ? '' : fmtSize(e.s)}</bdi></span></div>`).join('');
    } else {
      el.className = 'lib-list grid';
      el.innerHTML = shown.map((e, i) => `<div class="tile${sel(e)}" data-i="${i}" role="option" aria-selected="${st.sel.has(e.p)}"><div class="th">${e.d ? `<i class="big dir">${icon('folder')}</i>` : `<canvas data-t="${i}"></canvas><i class="big">${icon(iconOf(e))}</i>`}</div><div class="t" dir="auto" title="${esc(e.n)}">${esc(e.n)}</div></div>`).join('');
      lazyThumbs();
    }
    el.scrollTop = keepTop;
  }
  $('#llist', root)?.addEventListener?.('x', () => {});
  root.addEventListener('click', e => { const h = e.target.closest('.h'); if (!h) return; st.userSort = true; const k = h.dataset.k; st.sort = [k, st.sort[0] === k ? -st.sort[1] : 1]; persist(); render(); });

  // ----- selection / keyboard (selection is kept by path and updated in place, so double-click and highlight stay stable)
  const rowEls = () => [...root.querySelectorAll('#llist [data-i]')];
  function paintSel() { rowEls().forEach(r => { const e = shown[+r.dataset.i]; const on = !!e && st.sel.has(e.p); r.classList.toggle('sel', on); r.setAttribute('aria-selected', on); }); }
  function onClick(e) {
    const r = e.target.closest('[data-i]'); if (!r) { st.sel = new Set(); paintSel(); return; }
    const i = +r.dataset.i, it = shown[i]; if (!it) return;
    if (e.shiftKey && st.last) { const a = shown.findIndex(x => x.p === st.last), lo = Math.min(a < 0 ? i : a, i), hi = Math.max(a < 0 ? i : a, i); st.sel = new Set(shown.slice(lo, hi + 1).map(x => x.p)); }
    else if (e.ctrlKey) { st.sel.has(it.p) ? st.sel.delete(it.p) : st.sel.add(it.p); st.last = it.p; }
    else { st.sel = new Set([it.p]); st.last = it.p; }
    paintSel(); $('#llist', root).focus({ preventScroll: true });
  }
  const selected = () => shown.filter(x => st.sel.has(x.p));
  function openSelected() {
    const sel = selected(); if (!sel.length) return;
    if (sel.length === 1 && sel[0].d) return openEntry(sel[0]);
    const f = sel.filter(x => !x.d && OPENABLE.has(x.e)).map(x => x.p); if (f.length) { st.recent = [...f, ...st.recent.filter(x => !f.includes(x))].slice(0, 40); persist(); ctx.open(f); }
  }
  function onKey(e) {
    const n = shown.length, cols = st.view === 'grid' ? Math.max(1, Math.floor($('#llist', root).clientWidth / 150)) : 1;
    const cur = shown.findIndex(x => x.p === st.last);
    const move = d => { if (!n) return; const i = Math.max(0, Math.min(n - 1, (cur < 0 ? (d > 0 ? -1 : n) : cur) + d)); if (e.shiftKey && cur >= 0) { const lo = Math.min(i, cur), hi = Math.max(i, cur); st.sel = new Set(shown.slice(lo, hi + 1).map(x => x.p)); st.last = shown[cur].p; st.cursor = shown[i].p; } else { st.sel = new Set([shown[i].p]); st.last = shown[i].p; } paintSel(); root.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }); };
    if (e.key === 'ArrowDown') { e.preventDefault(); move(cols); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-cols); }
    else if (e.key === 'ArrowLeft' && cols > 1) { e.preventDefault(); move(1); } else if (e.key === 'ArrowRight' && cols > 1) { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); st.last = ''; move(1); } else if (e.key === 'End') { e.preventDefault(); st.last = ''; move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); openSelected(); }
    else if (e.key === 'Backspace') { e.preventDefault(); up(); } else if (e.key === 'F5') { e.preventDefault(); nav(st.path, false, true); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); go(st.hi - 1); } else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); go(st.hi + 1); }
    else if (e.ctrlKey && e.code === 'KeyA') { e.preventDefault(); st.sel = new Set(shown.map(x => x.p)); paintSel(); }
    else if (e.key === 'Escape' && st.search) clearSearch();
  }
  function menu(x, y) {
    const sel = selected(), one = sel[0]; if (!one) return;
    const m = $('#lmenu', root), canOpen = sel.some(s => s.d ? sel.length === 1 : OPENABLE.has(s.e));
    const isFav = st.fav.includes(one.p);
    m.innerHTML = `<button data-a="open" ${canOpen ? '' : 'disabled'}>${icon('open')}פתיחה</button>${one.d ? `<button data-a="fav">${icon('book_open')}${isFav ? 'הסרה מהמועדפים' : 'הוספה למועדפים'}</button>` : ''}<button data-a="reveal">${icon('folder_open')}הצגה בסייר של Windows</button><button data-a="copy">${icon('copy')}העתקת הנתיב</button>`;
    m.hidden = false; m.style.left = Math.min(x, innerWidth - 240) + 'px'; m.style.top = Math.min(y, innerHeight - 160) + 'px';
    m.onclick = async ev => {
      const a = ev.target.closest('button')?.dataset.a; m.hidden = true; if (!a) return;
      if (a === 'open') { if (sel.length === 1 && one.d) openEntry(one); else { const f = sel.filter(x => !x.d && OPENABLE.has(x.e)).map(x => x.p); if (f.length) ctx.open(f); } }
      else if (a === 'reveal') S.reveal(one.p);
      else if (a === 'copy') { try { await navigator.clipboard.writeText(sel.map(s => s.p).join('\n')); ctx.toast('הנתיב הועתק'); } catch {} }
      else if (a === 'fav') { st.fav = isFav ? st.fav.filter(x => x !== one.p) : [...st.fav, one.p]; persist(); renderTree(); }
    };
  }

  // ----- tree
  function renderTree() {
    const r = st.roots || { drives: [], places: [] }, node = (name, path, ic, kind) => `<div class="node" data-p="${esc(path)}" data-k="${kind || ''}" role="treeitem" tabindex="-1"><button class="exp" tabindex="-1" aria-label="הרחבה">${icon('chevron_left')}</button><span class="lbl">${icon(ic)}<span>${esc(name)}</span></span></div><div class="kids" hidden></div>`;
    const favs = st.fav.map(p => node(p.split(/[\\/]/).filter(Boolean).pop() || p, p, 'folder')).join('');
    const rec = [...new Set(st.recent.map(p => parentOf(p)).filter(Boolean))].slice(0, 6).map(p => node(p.split(/[\\/]/).filter(Boolean).pop() || p, p, 'history')).join('');
    $('#ltree', root).innerHTML = `${favs ? `<h4>מועדפים</h4>${favs}` : ''}${rec ? `<h4>אחרונים</h4>${rec}` : ''}<h4>מקומות</h4>${r.places.map(p => node(p.name, p.path, 'folder')).join('')}<h4>מחשב זה</h4>${r.drives.map(d => node(d.name, d.path, 'library')).join('')}`;
  }
  async function onTree(e) {
    const n = e.target.closest('.node'); if (!n) return;
    const kids = n.nextElementSibling;
    if (e.target.closest('.exp')) {
      if (!kids.hidden) { kids.hidden = true; n.classList.remove('open'); return; }
      if (!kids.dataset.loaded) { try { const r = await S.fsList(n.dataset.p, false); kids.innerHTML = r.entries.filter(x => x.d).sort((a, b) => a.n.localeCompare(b.n, 'he', { numeric: true })).map(x => `<div class="node" data-p="${esc(x.p)}" role="treeitem" tabindex="-1"><button class="exp" tabindex="-1" aria-label="הרחבה">${icon('chevron_left')}</button><span class="lbl">${icon('folder')}<span>${esc(x.n)}</span></span></div><div class="kids" hidden></div>`).join('') || '<div class="none">אין תיקיות</div>'; kids.dataset.loaded = '1'; } catch { kids.innerHTML = '<div class="none">אין גישה</div>'; } }
      kids.hidden = false; n.classList.add('open'); return;
    }
    root.querySelectorAll('#ltree .node.cur').forEach(x => x.classList.remove('cur')); n.classList.add('cur'); nav(n.dataset.p, true);
  }

  // ----- search
  let rT = 0; function scheduleRender(now) { if (now) { clearTimeout(rT); rT = 0; render(); return; } if (!rT) rT = setTimeout(() => { rT = 0; render(); }, 450); }
  let timer;
  function onQuery() { const v = $('#lq', root).value; st.q = v; persist(); $('#lqx', root).hidden = !v; clearTimeout(timer); if (!v.trim()) return clearSearch(); timer = setTimeout(runSearch, 450); }
  function clearSearch() { st.search?.h?.cancel?.(); st.search = null; st.hits = []; st.q = ''; persist(); $('#lq', root).value = ''; $('#lqx', root).hidden = true; render(); }
  async function runSearch() {
    const q = $('#lq', root).value.trim(); if (!q) return clearSearch();
    st.search?.h?.cancel?.(); st.hits = []; const token = {}; st.userSort = false; st.search = { q, running: true, token };
    const exts = st.filter === 'pdf' ? ['pdf'] : st.filter === 'img' ? [...IMG] : st.filter === 'docs' ? ['pdf', ...IMG] : [];
    const roots = st.scope === 'all' ? (st.roots?.drives || []).map(d => d.path) : [st.path];
    let pending = roots.length;
    for (const r of roots) {
      const h = await S.searchFiles(r, q, exts, false, p => {
        if (st.search?.token !== token) return;
        if (st.hits.length < 1500) st.hits.push(...p.hits); if (p.done && --pending <= 0) st.search.running = false;
        scheduleRender(p.done);
      });
      st.search.h = { cancel: () => h.cancel() };
    }
    render();
  }

  // ----- thumbnails (first page of PDFs, downsized images), lazily and one at a time
  const thumbCache = new Map(); let thumbBusy = false;
  async function lazyThumbs() {
    if (st.view !== 'grid' || thumbBusy) return; thumbBusy = true;
    try {
      const el = $('#llist', root), box = el.getBoundingClientRect();
      for (const c of [...el.querySelectorAll('canvas[data-t]')]) {
        const r = c.getBoundingClientRect(); if (r.bottom < box.top - 200 || r.top > box.bottom + 200 || c.dataset.done) continue;
        const e = shown[+c.dataset.t]; if (!e) continue; c.dataset.done = '1';
        let url = thumbCache.get(e.p);
        if (!url) {
          try {
            const tmp = document.createElement('canvas');
            if (e.e === 'pdf') { const lib = await ctx.getPdfLib(), pdf = await lib.getDocument(S.native ? { url: S.fileUrl(e.p), rangeChunkSize: 1 << 18, disableAutoFetch: true } : { data: await S.readFile(e.p) }).promise, pg = await pdf.getPage(1), vp = pg.getViewport({ scale: 1 }), k = 220 / vp.width; tmp.width = 220; tmp.height = Math.round(vp.height * k); await pg.render({ canvasContext: tmp.getContext('2d'), viewport: pg.getViewport({ scale: k }) }).promise; pdf.destroy(); }
            else { const bm = await createImageBitmap(new Blob([await S.readFile(e.p)])); const k = 220 / bm.width; tmp.width = 220; tmp.height = Math.round(bm.height * k); tmp.getContext('2d').drawImage(bm, 0, 0, tmp.width, tmp.height); bm.close(); }
            url = tmp.toDataURL('image/jpeg', .7); tmp.width = 0; thumbCache.set(e.p, url); if (thumbCache.size > 120) thumbCache.delete(thumbCache.keys().next().value);
          } catch { continue; }
        }
        const im = new Image(); im.onload = () => { c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); c.parentElement.querySelector('.big')?.remove(); }; im.src = url;
      }
    } finally { thumbBusy = false; }
  }

  return { show() { if (!st.path) return; render(); }, focus() { $('#llist', root)?.focus(); }, recent: () => st.recent, search: q => { $('#lq', root).value = q; onQuery(); }, setHidden(v) { st.hidden = v; persist(); if (st.path) nav(st.path, false, true); }, clearHistory() { st.recent = []; st.hist = st.hist.slice(-1); st.hi = st.hist.length - 1; persist(); renderTree(); }, hidden: () => st.hidden };
}
