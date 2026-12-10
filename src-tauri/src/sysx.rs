//! kfile:// (HTTP range access to local files, so big PDFs are never loaded whole), Hebrew system fonts, window state.
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::Mutex;

pub fn exe_dir() -> PathBuf { std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default() }
pub fn data_dir() -> Option<PathBuf> { let d = exe_dir().join("data"); std::fs::create_dir_all(&d).ok()?; Some(d) }

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes(); let mut o = Vec::with_capacity(b.len()); let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() { if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) { o.push(v); i += 3; continue; } }
        o.push(b[i]); i += 1;
    }
    String::from_utf8_lossy(&o).to_string()
}

const OK_EXT: [&str; 8] = ["pdf", "png", "jpg", "jpeg", "tif", "tiff", "bmp", "webp"];

/// GET with Range support: pdf.js asks only for the bytes it needs.
pub fn kfile(req: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    let mut b = tauri::http::Response::builder()
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Headers", "Range")
        .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges")
        .header("Accept-Ranges", "bytes");
    if req.method() == tauri::http::Method::OPTIONS { return b.status(204).body(vec![]).unwrap(); }
    let path = pct_decode(req.uri().path().trim_start_matches('/'));
    let ext = std::path::Path::new(&path).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !OK_EXT.contains(&ext.as_str()) { return b.status(403).body(vec![]).unwrap(); }
    let Ok(mut f) = std::fs::File::open(&path) else { return b.status(404).body(vec![]).unwrap(); };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let mime = if ext == "pdf" { "application/pdf" } else { "application/octet-stream" };
    let range = req.headers().get("range").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("bytes=")).and_then(|v| {
        let (a, e) = v.split_once('-')?; let start: u64 = a.parse().ok()?; let end: u64 = if e.is_empty() { len.saturating_sub(1) } else { e.parse().ok()? };
        Some((start, end.min(len.saturating_sub(1))))
    });
    match range {
        Some((s, e)) if s <= e && s < len => {
            let mut buf = vec![0u8; (e - s + 1) as usize];
            if f.seek(SeekFrom::Start(s)).is_err() || f.read_exact(&mut buf).is_err() { return b.status(500).body(vec![]).unwrap(); }
            b = b.header("Content-Type", mime).header("Content-Range", format!("bytes {}-{}/{}", s, e, len)).header("Content-Length", buf.len().to_string());
            b.status(206).body(buf).unwrap()
        }
        _ => {
            let mut buf = Vec::with_capacity(len as usize);
            if f.read_to_end(&mut buf).is_err() { return b.status(500).body(vec![]).unwrap(); }
            b.header("Content-Type", mime).header("Content-Length", buf.len().to_string()).status(200).body(buf).unwrap()
        }
    }
}

// ---------- Hebrew-capable installed fonts (filtered by glyph coverage, cached)
fn font_dirs() -> Vec<PathBuf> {
    let mut v = vec![PathBuf::from(r"C:\Windows\Fonts")];
    if let Some(w) = std::env::var_os("WINDIR") { v.insert(0, PathBuf::from(w).join("Fonts")); }
    if let Some(l) = std::env::var_os("LOCALAPPDATA") { v.push(PathBuf::from(l).join("Microsoft/Windows/Fonts")); }
    v
}
#[tauri::command]
pub async fn list_fonts() -> Vec<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut files = vec![]; let mut sig = 0u64;
        for d in font_dirs() {
            if let Ok(rd) = std::fs::read_dir(&d) { for e in rd.flatten() {
                let p = e.path(); let ext = p.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
                if ["ttf", "otf", "ttc", "otc"].contains(&ext.as_str()) { let l = e.metadata().map(|m| m.len()).unwrap_or(0); sig = sig.wrapping_mul(31).wrapping_add(l); files.push(p); }
            } }
        }
        let sig = format!("{}-{}", files.len(), sig);
        let cache = data_dir().map(|d| d.join("store").join("fonts.json"));
        if let Some(c) = &cache { if let Ok(t) = std::fs::read_to_string(c) { if let Ok(v) = serde_json::from_str::<Value>(&t) { if v["sig"] == json!(sig) { return v["fonts"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(); } } } }
        let mut set = BTreeSet::new();
        for p in &files {
            let Ok(data) = std::fs::read(p) else { continue };
            let n = ttf_parser::fonts_in_collection(&data).unwrap_or(1);
            for i in 0..n {
                let Ok(face) = ttf_parser::Face::parse(&data, i) else { continue };
                if face.glyph_index('\u{05D0}').is_none() { continue; }
                let pick = |id: u16| face.names().into_iter().find(|nm| nm.name_id == id && nm.is_unicode()).and_then(|nm| nm.to_string());
                if let Some(f) = pick(16).or_else(|| pick(1)) { set.insert(f); }
            }
        }
        let list: Vec<String> = set.into_iter().collect();
        if let Some(c) = &cache { if let Some(dir) = c.parent() { let _ = std::fs::create_dir_all(dir); } let _ = std::fs::write(c, json!({"sig": sig, "fonts": list}).to_string()); }
        list
    }).await.unwrap_or_default()
}

// ---------- window size / position / maximised state
#[derive(Default, Clone)]
pub struct Win { pub x: i32, pub y: i32, pub w: u32, pub h: u32, pub max: bool, pub fs: bool, pub set: bool }
/// false while the window is being restored and shown: move / resize events in that phase must not overwrite the saved state
pub static LIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static WIN: Mutex<Win> = Mutex::new(Win { x: 0, y: 0, w: 0, h: 0, max: false, fs: false, set: false });
fn win_file() -> Option<PathBuf> { Some(data_dir()?.join("store").join("window.json")) }
pub fn win_load() -> Option<Win> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(win_file()?).ok()?).ok()?;
    Some(Win { x: v["x"].as_i64()? as i32, y: v["y"].as_i64()? as i32, w: v["w"].as_u64()? as u32, h: v["h"].as_u64()? as u32, max: v["max"].as_bool().unwrap_or(false), fs: v["fs"].as_bool().unwrap_or(false), set: true })
}
pub fn win_save() {
    let w = WIN.lock().unwrap().clone(); if !w.set || w.w < 300 || w.h < 200 { return; }
    if let Some(f) = win_file() { if let Some(d) = f.parent() { let _ = std::fs::create_dir_all(d); } let _ = std::fs::write(f, json!({"x": w.x, "y": w.y, "w": w.w, "h": w.h, "max": w.max, "fs": w.fs}).to_string()); }
}

pub fn win_save_throttled() {
    static LAST: Mutex<Option<std::time::Instant>> = Mutex::new(None);
    let mut l = LAST.lock().unwrap();
    if l.map_or(true, |t| t.elapsed() > std::time::Duration::from_millis(800)) { *l = Some(std::time::Instant::now()); drop(l); win_save(); }
}
