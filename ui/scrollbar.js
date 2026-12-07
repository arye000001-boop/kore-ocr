// Overlay scrollbars: take no space (content runs edge to edge), fully transparent track, thumb flush with the edge,
// visible only while the pointer is over the scrollbar strip (or while dragging it).
export function overlay(el) {
  if (!el || el._osb) return; const host = el.parentElement; if (!host) return;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  el.classList.add('noscroll');
  const bar = document.createElement('div'); bar.className = 'osb'; bar.innerHTML = '<i></i>'; host.append(bar); const thumb = bar.firstChild; el._osb = bar;
  function upd() {
    const sh = el.scrollHeight, ch = el.clientHeight, st = el.scrollTop;
    if (!ch || sh <= ch + 1) { bar.style.display = 'none'; return; }
    bar.style.display = 'block'; const r = el.getBoundingClientRect(), hr = host.getBoundingClientRect();
    bar.style.top = (r.top - hr.top + host.scrollTop) + 'px'; bar.style.height = ch + 'px'; bar.style.left = (r.left - hr.left) + 'px';
    const th = Math.max(40, ch * ch / sh); thumb.style.height = th + 'px'; thumb.style.transform = `translateY(${(ch - th) * st / (sh - ch)}px)`;
  }
  el.addEventListener('scroll', upd, { passive: true });
  const ro = new ResizeObserver(upd); ro.observe(el); ro.observe(host); new MutationObserver(upd).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
  let drag = null;
  thumb.addEventListener('pointerdown', e => { e.preventDefault(); thumb.setPointerCapture(e.pointerId); drag = { y: e.clientY, st: el.scrollTop }; bar.classList.add('on'); });
  thumb.addEventListener('pointermove', e => { if (!drag) return; const sh = el.scrollHeight, ch = el.clientHeight, th = thumb.offsetHeight; el.scrollTop = drag.st + (e.clientY - drag.y) * (sh - ch) / Math.max(1, ch - th); });
  const end = () => { drag = null; bar.classList.remove('on'); }; thumb.addEventListener('pointerup', end); thumb.addEventListener('pointercancel', end);
  bar.addEventListener('pointerdown', e => { if (e.target === thumb) return; const r = thumb.getBoundingClientRect(); el.scrollBy({ top: (e.clientY < r.top ? -1 : 1) * el.clientHeight * .9, behavior: 'smooth' }); });
  requestAnimationFrame(upd); setTimeout(upd, 400);
}
