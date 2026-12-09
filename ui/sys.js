// Bridge to the native side, with browser fallbacks (used by the automated UI tests).
const T = window.__TAURI__;
export const native = !!T?.core;
const inv = (c, a, o) => T.core.invoke(c, a, o);
export const invoke = inv;

export async function readFile(path) { return new Uint8Array(await inv('fs_read', { path })); }
export const fsRoots = () => inv('fs_roots');
export const fsList = (path, hidden = false) => inv('fs_list', { path, hidden });
export const fsStat = path => inv('fs_stat', { path });
export const reveal = path => inv('fs_reveal', { path });
export const pickFiles = () => inv('pick_files');
export const pickFolder = () => inv('pick_folder');
export const launchArgs = () => native ? inv('launch_args') : Promise.resolve([]);

let searchId = 1;
export async function searchFiles(root, query, exts, dirsToo, onBatch) {
  const id = searchId++;
  const un = await T.event.listen('kore-search', e => { if (e.payload.id === id) { onBatch(e.payload); if (e.payload.done) un(); } });
  await inv('fs_search', { id, root, query, exts, dirsToo });
  return { cancel: () => inv('fs_search_cancel', { id }) };
}

// persistent store: <exe>/data/store/*.json in the app, localStorage in a browser
export async function storeGet(key) {
  try { if (native) { const t = await inv('store_read', { key }); return t ? JSON.parse(t) : null; } return JSON.parse(localStorage.getItem('kore.' + key) || 'null'); } catch { return null; }
}
export async function storeSet(key, val) {
  try { const t = JSON.stringify(val); if (native) await inv('store_write', { key, text: t }); else localStorage.setItem('kore.' + key, t); } catch {}
}
export const storeDel = key => { try { native ? inv('store_delete', { key }) : localStorage.removeItem('kore.' + key); } catch {} };

export async function onFileDrop(cb, onOver) {
  if (!native || !T.webview) return false;
  try {
    await T.webview.getCurrentWebview().onDragDropEvent(e => {
      const p = e.payload;
      if (p.type === 'drop') { onOver?.(false); cb(p.paths); } else if (p.type === 'enter' || p.type === 'over') onOver?.(true); else onOver?.(false);
    });
    return true;
  } catch { return false; }
}
export const fileName = p => String(p).split(/[\\/]/).pop();
export const fileExt = p => (fileName(p).match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
export const mimeOf = p => ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', webp: 'image/webp' })[fileExt(p)] || '';

export const fileUrl = path => 'http://kfile.localhost/' + encodeURIComponent(path);
export const openUrl = url => { try { native ? inv('open_url', { url }) : window.open(url, '_blank'); } catch {} };
export const listFonts = () => native ? inv('list_fonts') : Promise.resolve([]);
export const trimPool = () => native ? inv('ocr_trim') : Promise.resolve(0);
export const storeClear = prefix => native ? inv('store_clear', { prefix }) : Promise.resolve(0);

// tells the native side that the page is themed and ready, so the (hidden) window can be shown
export const appReady = () => { try { if (native) inv('app_ready'); } catch {} };
