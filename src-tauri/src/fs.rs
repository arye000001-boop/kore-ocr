//! File-system access for the library (a small real file explorer): roots, listing, streaming search, reading, dialogs.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Emitter;

static SEARCHES: Mutex<Option<HashMap<u64, Arc<AtomicBool>>>> = Mutex::new(None);

fn is_hidden(md: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    { use std::os::windows::fs::MetadataExt; md.file_attributes() & 0x6 != 0 }
    #[cfg(not(windows))]
    { let _ = md; false }
}

fn entry(p: &Path, md: &std::fs::Metadata) -> Value {
    let m = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| p.to_string_lossy().to_string());
    let ext = if md.is_dir() { String::new() } else { p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() };
    let c = md.created().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(m);
    json!({"n": name, "p": p.to_string_lossy(), "d": md.is_dir(), "s": if md.is_dir() { 0 } else { md.len() }, "m": m, "c": c, "e": ext})
}

#[tauri::command]
pub fn fs_roots() -> Value {
    let mut drives = vec![];
    for c in b'A'..=b'Z' {
        let p = format!("{}:\\", c as char);
        if Path::new(&p).exists() { drives.push(json!({"name": format!("{}:", c as char), "path": p})); }
    }
    let mut places = vec![];
    if let Some(h) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
        for (n, d) in [("שולחן העבודה", "Desktop"), ("מסמכים", "Documents"), ("הורדות", "Downloads"), ("תמונות", "Pictures")] {
            let p = h.join(d); if p.is_dir() { places.push(json!({"name": n, "path": p.to_string_lossy()})); }
        }
        places.insert(0, json!({"name": "התיקייה שלי", "path": h.to_string_lossy()}));
        if let Ok(rd) = std::fs::read_dir(&h) {
            for e in rd.flatten() { let n = e.file_name().to_string_lossy().to_string(); if n.starts_with("OneDrive") && e.path().is_dir() { places.push(json!({"name": n, "path": e.path().to_string_lossy()})); } }
        }
    }
    json!({"drives": drives, "places": places})
}

#[tauri::command]
pub fn fs_list(path: String, hidden: bool) -> Result<Value, String> {
    let p = PathBuf::from(&path);
    let rd = std::fs::read_dir(&p).map_err(|e| format!("{}: {}", path, e))?;
    let mut out = vec![];
    for e in rd.flatten() {
        let Ok(md) = e.metadata() else { continue };
        if !hidden && is_hidden(&md) { continue; }
        out.push(entry(&e.path(), &md));
    }
    Ok(json!({"path": path, "parent": p.parent().map(|x| x.to_string_lossy().to_string()), "entries": out}))
}

#[tauri::command]
pub fn fs_read(path: String) -> Result<tauri::ipc::Response, String> {
    std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("{}: {}", path, e))
}

#[tauri::command]
pub fn fs_stat(path: String) -> Option<Value> {
    let p = PathBuf::from(&path); p.metadata().ok().map(|md| entry(&p, &md))
}

#[tauri::command]
pub fn fs_reveal(path: String) {
    let mut c = std::process::Command::new("explorer");
    c.arg(format!("/select,{}", path));
    #[cfg(windows)] { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let _ = c.spawn();
}

#[tauri::command]
pub async fn pick_files() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new().set_title("פתיחת קבצים")
            .add_filter("PDF ותמונות", &["pdf", "png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"])
            .add_filter("כל הקבצים", &["*"]).pick_files()
            .map(|v| v.into_iter().map(|p| p.to_string_lossy().to_string()).collect()).unwrap_or_default()
    }).await.unwrap_or_default()
}

#[tauri::command]
pub async fn pick_folder() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| rfd::FileDialog::new().set_title("בחירת תיקייה").pick_folder().map(|p| p.to_string_lossy().to_string())).await.ok().flatten()
}

#[tauri::command]
pub async fn pick_save(name: String, ext: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || rfd::FileDialog::new().set_file_name(&name).add_filter(&ext, &[ext.as_str()]).save_file().map(|p| p.to_string_lossy().to_string())).await.ok().flatten()
}

#[tauri::command]
pub fn fs_write(path: String, data: Vec<u8>) -> Result<(), String> { std::fs::write(&path, data).map_err(|e| e.to_string()) }

const SKIP: [&str; 9] = ["windows", "$recycle.bin", "system volume information", "node_modules", ".git", "appdata", "program files", "program files (x86)", "programdata"];

/// Streams hits as `kore-search` events: {id, hits:[entry], done:bool, scanned}
#[tauri::command]
pub fn fs_search(app: tauri::AppHandle, id: u64, root: String, query: String, exts: Vec<String>, dirs_too: bool) {
    let flag = Arc::new(AtomicBool::new(false));
    SEARCHES.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, flag.clone());
    std::thread::spawn(move || {
        let terms: Vec<String> = query.to_lowercase().split_whitespace().map(|s| s.to_string()).collect();
        let mut stack = vec![PathBuf::from(&root)];
        let (mut batch, mut scanned, mut total) = (vec![], 0u64, 0usize);
        let user_scan = !root.to_lowercase().contains("appdata");
        while let Some(dir) = stack.pop() {
            if flag.load(Ordering::Relaxed) || total >= 1500 { break; }
            let Ok(rd) = std::fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                let Ok(md) = e.metadata() else { continue };
                if is_hidden(&md) { continue; }
                let p = e.path(); let name = e.file_name().to_string_lossy().to_string(); let low = name.to_lowercase();
                scanned += 1;
                if md.is_dir() {
                    if !SKIP.contains(&low.as_str()) || !user_scan { stack.push(p.clone()); }
                    if dirs_too && terms.iter().all(|t| low.contains(t)) { batch.push(entry(&p, &md)); total += 1; }
                } else {
                    let ext = p.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
                    if (exts.is_empty() || exts.contains(&ext)) && terms.iter().all(|t| low.contains(t)) { batch.push(entry(&p, &md)); total += 1; }
                }
                if batch.len() >= 40 { let _ = app.emit("kore-search", json!({"id": id, "hits": std::mem::take(&mut batch), "done": false, "scanned": scanned})); }
            }
        }
        let _ = app.emit("kore-search", json!({"id": id, "hits": batch, "done": true, "scanned": scanned, "cancelled": flag.load(Ordering::Relaxed)}));
        if let Some(m) = SEARCHES.lock().unwrap().as_mut() { m.remove(&id); }
    });
}

#[tauri::command]
pub fn fs_search_cancel(id: u64) {
    if let Some(m) = SEARCHES.lock().unwrap().as_ref() { if let Some(f) = m.get(&id) { f.store(true, Ordering::Relaxed); } }
}

#[tauri::command]
pub fn open_url(url: String) {
    if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("mailto:")) { return; }
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; let _ = std::process::Command::new("explorer").arg(&url).creation_flags(0x0800_0000).spawn(); }
}
