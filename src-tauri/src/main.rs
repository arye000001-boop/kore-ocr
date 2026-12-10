#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod fs;
mod oneocr;
mod sysx;

use serde_json::{json, Value};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

fn exe_dir() -> PathBuf { sysx::exe_dir() }

fn find_tesseract() -> Option<PathBuf> {
    let d = exe_dir();
    let mut c = vec![
        d.join("engines/tesseract/tesseract.exe"),
        d.join("tesseract/tesseract.exe"),
        PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
    ];
    if let Some(l) = std::env::var_os("LOCALAPPDATA") { c.push(PathBuf::from(l).join("HebrewBooks/OCR/tesseract/tesseract.exe")); }
    if let Some(p) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&p) { c.push(dir.join("tesseract.exe")); c.push(dir.join("tesseract")); }
    }
    c.into_iter().find(|p| p.is_file())
}

// ---- Windows OCR: a small pool of engine instances so several pages can be recognised in parallel
static POOL: Mutex<Vec<Arc<Mutex<oneocr::OneOcr>>>> = Mutex::new(Vec::new());

fn pool_max() -> usize {
    std::env::var("KORE_POOL").ok().and_then(|v| v.parse().ok())
        .unwrap_or_else(|| (std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2) / 3).clamp(1, 3))
}

fn with_oneocr<T>(f: impl FnOnce(&oneocr::OneOcr) -> Result<T, String>) -> Result<T, String> {
    let mut f = Some(f);
    loop {
        let candidates: Vec<Arc<Mutex<oneocr::OneOcr>>> = POOL.lock().map_err(|_| "lock")?.clone();
        for c in &candidates {
            if let Ok(g) = c.try_lock() { return (f.take().unwrap())(&g); }
        }
        {
            let mut pool = POOL.lock().map_err(|_| "lock")?;
            if pool.len() < pool_max() || pool.is_empty() {
                let dir = oneocr::find_dir().ok_or("מנוע Windows OCR לא נמצא (engines/oneocr)")?;
                let inst = Arc::new(Mutex::new(oneocr::OneOcr::new(&dir)?));
                pool.push(inst.clone());
                drop(pool);
                let g = inst.lock().map_err(|_| "lock")?;
                return (f.take().unwrap())(&g);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(4));
    }
}

#[tauri::command]
fn detect_engines() -> Value {
    json!({
        "tesseract": find_tesseract().map(|p| p.to_string_lossy().to_string()),
        "oneocr": oneocr::find_dir().map(|p| p.to_string_lossy().to_string()),
        "cpus": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(2),
        "pool": pool_max(),
    })
}

/// Actually initialises Windows OCR so the UI can show a real status (and the reason when it fails).
#[tauri::command]
async fn engine_check() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| with_oneocr(|o| Ok(o.how.clone()))).await.map_err(|e| e.to_string())?
}

/// After a parallel run: keep one engine instance, release the rest (memory).
#[tauri::command]
fn ocr_trim() -> usize {
    let mut p = POOL.lock().unwrap(); let n = p.len();
    if n > 1 { let keep: Vec<_> = p.drain(1..).collect(); drop(p); drop(keep); }
    n
}

// External models: any *.traineddata dropped into <exe dir>/models appears in the model list.
#[tauri::command]
fn list_models() -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(exe_dir().join("models"))
        .map(|rd| rd.flatten().filter_map(|e| {
            let p = e.path();
            if p.extension().map_or(false, |x| x == "traineddata") { p.file_stem().map(|s| s.to_string_lossy().to_string()) } else { None }
        }).collect())
        .unwrap_or_default();
    v.sort();
    v
}

fn hide(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let _ = cmd;
}

/// Tesseract TSV -> {lines:[{text,conf,box,words}]}
fn tsv_to_json(tsv: &str) -> Value {
    use std::collections::BTreeMap;
    type Key = (i64, i64, i64);
    let mut order: Vec<Key> = vec![];
    let mut lines: BTreeMap<Key, Vec<Value>> = BTreeMap::new();
    for row in tsv.lines().skip(1) {
        let f: Vec<&str> = row.splitn(12, '\t').collect();
        if f.len() < 12 || f[0] != "5" { continue; }
        let p = |i: usize| f[i].trim().parse::<f64>().unwrap_or(0.0);
        let text = f[11].trim();
        if text.is_empty() { continue; }
        let key = (p(2) as i64, p(3) as i64, p(4) as i64);
        if !lines.contains_key(&key) { order.push(key); }
        lines.entry(key).or_default().push(json!({"t": text, "c": p(10).max(0.0).round(), "b": [p(6), p(7), p(6) + p(8), p(7) + p(9)]}));
    }
    let mut out = vec![];
    for k in order {
        let ws = &lines[&k];
        let (mut x0, mut y0, mut x1, mut y1, mut s) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN, 0.0);
        let mut text = vec![];
        for w in ws {
            let b = &w["b"];
            x0 = x0.min(b[0].as_f64().unwrap()); y0 = y0.min(b[1].as_f64().unwrap());
            x1 = x1.max(b[2].as_f64().unwrap()); y1 = y1.max(b[3].as_f64().unwrap());
            s += w["c"].as_f64().unwrap(); text.push(w["t"].as_str().unwrap().to_string());
        }
        out.push(json!({"text": text.join(" "), "conf": (s / ws.len() as f64).round(), "box": [x0, y0, x1, y1], "words": ws}));
    }
    json!({"lines": out, "engine": "tesseract"})
}

fn rgba_to_pgm(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let mut out = format!("P5\n{} {}\n255\n", w, h).into_bytes();
    out.reserve((w * h) as usize);
    for p in rgba.chunks_exact(4).take((w * h) as usize) {
        out.push(((p[0] as u32 * 299 + p[1] as u32 * 587 + p[2] as u32 * 114) / 1000) as u8);
    }
    out
}

fn run_tesseract(data: &[u8], lang: &str, psm: &str) -> Result<Value, String> {
    use std::io::Write;
    use std::process::Stdio;
    let exe = find_tesseract().ok_or("tesseract לא נמצא")?;
    let mut c = Command::new(exe);
    // tessedit_create_tsv works without a "tsv" config file (our models folder has no configs/ directory)
    c.args(["stdin", "stdout", "-l", lang, "--psm", psm, "-c", "tessedit_create_tsv=1"]);
    let td = exe_dir().join("models");
    if td.is_dir() { c.arg("--tessdata-dir").arg(td); }
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hide(&mut c);
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("stdin")?;
    let buf = data.to_vec();
    let w = std::thread::spawn(move || { let _ = stdin.write_all(&buf); });
    let o = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = w.join();
    let out = String::from_utf8_lossy(&o.stdout).to_string();
    if out.trim().is_empty() && !o.status.success() { return Err(format!("tesseract: {}", String::from_utf8_lossy(&o.stderr).trim())); }
    let v = tsv_to_json(&out);
    if v["lines"].as_array().map_or(true, |l| l.is_empty()) && !out.trim().is_empty() && !out.starts_with("level") {
        // plain text came back instead of TSV: keep the text (no boxes) rather than losing it
        let lines: Vec<Value> = out.lines().filter(|l| !l.trim().is_empty()).map(|l| json!({"text": l.trim(), "conf": 0, "box": [0, 0, 0, 0], "words": []})).collect();
        return Ok(json!({"lines": lines, "engine": "tesseract", "plain": true}));
    }
    if v["lines"].as_array().map_or(true, |l| l.is_empty()) && !o.status.success() { return Err(format!("tesseract: {}", String::from_utf8_lossy(&o.stderr).trim())); }
    Ok(v)
}

// Raw RGBA (headers fmt=rgba, w, h) or PNG in the body; engine/lang/psm in headers. Nothing is written to disk.
// Returns JSON text: {lines:[{text,conf,box:[x0,y0,x1,y1],words:[{t,c,b}]}], engine}
#[tauri::command]
async fn ocr_cli(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("no image".into()) };
    let hdr = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let (engine, lang, psm, fmt) = (hdr("engine"), hdr("lang"), hdr("psm"), hdr("fmt"));
    let (w, h) = (hdr("w").parse::<u32>().unwrap_or(0), hdr("h").parse::<u32>().unwrap_or(0));
    let lang = if !lang.is_empty() && lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '+') { lang } else { "heb4".into() };
    let psm = if psm.len() <= 2 && psm.chars().all(|c| c.is_ascii_digit()) && !psm.is_empty() { psm } else { "3".into() };
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let raw = fmt == "rgba";
        let v = match engine.as_str() {
            "oneocr" => with_oneocr(|o| if raw { o.recognize_rgba(w, h, &data) } else { o.recognize(&data) })?,
            "tesseract" => { let img = if raw { rgba_to_pgm(w, h, &data) } else { data }; run_tesseract(&img, &lang, &psm)? }
            _ => return Err("מנוע לא מוכר".into()),
        };
        Ok(v.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- portable storage: <exe dir>/data (WebView2 profile, session, caches). Never %LOCALAPPDATA%.
fn portable_dir() -> Option<PathBuf> {
    let d = exe_dir().join("data");
    std::fs::create_dir_all(&d).ok()?;
    let probe = d.join(".w");
    std::fs::write(&probe, b"1").ok()?;
    let _ = std::fs::remove_file(probe);
    Some(d)
}
fn store_path(key: &str) -> Option<PathBuf> {
    let k: String = key.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.' { c } else { '_' }).collect();
    let d = portable_dir()?.join("store");
    std::fs::create_dir_all(&d).ok()?;
    Some(d.join(format!("{}.json", k)))
}
#[tauri::command]
fn store_read(key: String) -> Option<String> { std::fs::read_to_string(store_path(&key)?).ok() }
#[tauri::command]
fn store_write(key: String, text: String) -> Result<(), String> {
    let p = store_path(&key).ok_or("אין תיקיית נתונים")?;
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}
#[tauri::command]
fn store_clear(prefix: String) -> usize {
    let Some(d) = portable_dir().map(|d| d.join("store")) else { return 0 }; let mut n = 0;
    if let Ok(rd) = std::fs::read_dir(d) { for e in rd.flatten() { if e.file_name().to_string_lossy().starts_with(&prefix) && std::fs::remove_file(e.path()).is_ok() { n += 1; } } }
    n
}
#[tauri::command]
fn store_delete(key: String) { if let Some(p) = store_path(&key) { let _ = std::fs::remove_file(p); } }

// ---- the window stays hidden until the page is themed and ready (no white / black flash, no visible resize while the
// previous size and position are restored); a timer shows it anyway if the page never answers.
static SHOWN: AtomicBool = AtomicBool::new(false);
fn show_main(win: &tauri::WebviewWindow) {
    if SHOWN.swap(true, Ordering::SeqCst) { return; }
    let st = sysx::WIN.lock().unwrap().clone();
    if st.set && !st.max { // re-assert the saved geometry once more: Windows may have adjusted it while the window moved between screens (DPI)
        let _ = win.set_position(tauri::PhysicalPosition::new(st.x, st.y));
        let _ = win.set_size(tauri::PhysicalSize::new(st.w, st.h));
    }
    let _ = win.show();
    let _ = win.set_focus();
    // only from now on do move / resize events describe what the user did, and not our own restoring
    std::thread::spawn(|| { std::thread::sleep(std::time::Duration::from_millis(700)); sysx::LIVE.store(true, Ordering::SeqCst); });
}
/// Remembers how the window looks right now: normal size and place, maximised, or full screen (the normal size is kept while
/// maximised / full screen, so leaving those states later returns to it).
fn snapshot(window: &tauri::Window) {
    let fs = window.is_fullscreen().unwrap_or(false);
    let max = window.is_maximized().unwrap_or(false);
    if window.is_minimized().unwrap_or(false) { return; }
    let mut w = sysx::WIN.lock().unwrap();
    w.fs = fs;
    if fs { return; }
    w.max = max;
    if !max {
        if let (Ok(p), Ok(s)) = (window.outer_position(), window.inner_size()) {
            // a minimised window reports (-32000, -32000) and an empty size: never store that
            if p.x > -30000 && p.y > -30000 && s.width >= 300 && s.height >= 200 { w.x = p.x; w.y = p.y; w.w = s.width; w.h = s.height; w.set = true; }
        }
    }
}
#[tauri::command]
fn app_ready(window: tauri::WebviewWindow) { show_main(&window); }

/// Files passed on the command line / "open with".
#[tauri::command]
fn launch_args() -> Vec<String> {
    std::env::args().skip(1).filter(|a| !a.starts_with("--") && std::path::Path::new(a).exists()).collect()
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    // CI self-test: kore-ocr.exe --selftest in.png out.txt  (writes the recognised lines, or ERROR: ...)
    if a.len() == 4 && a[1] == "--selftest" {
        let r = std::fs::read(&a[2]).map_err(|e| e.to_string()).and_then(|d| with_oneocr(|o| { let _ = std::fs::write(format!("{}.how", a[3]), &o.how); o.recognize(&d) }));
        let _ = std::fs::write(&a[3], match r {
            Ok(v) => v["lines"].as_array().map(|l| l.iter().map(|x| x["text"].as_str().unwrap_or("").to_string()).collect::<Vec<_>>().join("\n")).unwrap_or_default(),
            Err(e) => format!("ERROR: {}", e),
        });
        return;
    }
    // CI: kore-ocr.exe --selftest-par in.png out.txt N  — N pages at once through the pool; reports time and agreement
    if a.len() == 5 && a[1] == "--selftest-par" {
        let n: usize = a[4].parse().unwrap_or(2);
        let data = std::fs::read(&a[2]).unwrap_or_default();
        let t0 = std::time::Instant::now();
        let texts: Vec<String> = std::thread::scope(|s| {
            let hs: Vec<_> = (0..n).map(|_| s.spawn(|| with_oneocr(|o| o.recognize(&data)).map(|v| v["lines"].as_array().map(|l| l.iter().map(|x| x["text"].as_str().unwrap_or("").to_string()).collect::<Vec<_>>().join("\n")).unwrap_or_default()).unwrap_or_else(|e| format!("ERROR: {}", e)))).collect();
            hs.into_iter().map(|h| h.join().unwrap_or_default()).collect()
        });
        let same = texts.iter().all(|t| *t == texts[0]);
        let _ = std::fs::write(&a[3], format!("n={} pool={} ms={} all_equal={}\n{}", n, pool_max(), t0.elapsed().as_millis(), same, texts[0]));
        return;
    }
    let app = tauri::Builder::default()
        // models://  ->  <exe dir>/models  (lets the built-in WASM engine use external models)
        .register_uri_scheme_protocol("models", |_ctx, req| {
            let name = req.uri().path().trim_start_matches('/').to_string();
            let ok = !name.is_empty() && name.ends_with(".traineddata") && !name.contains(['/', '\\']) && !name.contains("..");
            let body = if ok { std::fs::read(exe_dir().join("models").join(&name)).ok() } else { None };
            let mut b = tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
            match body {
                Some(d) => b.status(200).header("Content-Type", "application/octet-stream").body(d).unwrap(),
                None => { b = b.status(404); b.body(Vec::new()).unwrap() }
            }
        })
        .register_uri_scheme_protocol("kfile", |_ctx, req| sysx::kfile(&req))
        .on_window_event(|window, event| {
            use tauri::WindowEvent as E;
            match event {
                E::Moved(_) | E::Resized(_) => {
                    if !sysx::LIVE.load(Ordering::SeqCst) { return; }
                    snapshot(window);
                    sysx::win_save_throttled();
                }
                E::CloseRequested { .. } => { if sysx::LIVE.load(Ordering::SeqCst) { snapshot(window); } sysx::win_save(); }
                E::Destroyed => sysx::win_save(),
                _ => {}
            }
        })
        .setup(|app| {
            let mut w = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                .title("Kore OCR")
                .inner_size(1240.0, 800.0)
                .min_inner_size(820.0, 520.0)
                .visible(false)
                .center()
                .decorations(false);
            if let Ok(i) = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png")) { w = w.icon(i)?; }
            if let Some(d) = portable_dir() { w = w.data_directory(d); }
            // test builds: expose the page over the DevTools protocol so CI can drive the real app
            {
                let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection");
                if let Ok(x) = std::env::var("KORE_WV_ARGS") { args.push(' '); args.push_str(&x); } // memory experiments
                if let Ok(port) = std::env::var("KORE_DEBUG_PORT") { args.push_str(&format!(" --remote-debugging-port={} --remote-allow-origins=*", port)); }
                w = w.additional_browser_args(&args);
            }
            let win = w.build()?;
            // restore the size / position / maximised state of the last session (if it is still on a connected screen)
            if let Some(st) = sysx::win_load() {
                let on_screen = win.available_monitors().map(|ms| ms.iter().any(|m| { let (p, s) = (m.position(), m.size()); st.x + 120 < p.x + s.width as i32 && st.x + st.w as i32 - 120 > p.x && st.y >= p.y - 20 && st.y + 60 < p.y + s.height as i32 })).unwrap_or(true);
                if on_screen { let _ = win.set_position(tauri::PhysicalPosition::new(st.x, st.y)); let _ = win.set_size(tauri::PhysicalSize::new(st.w, st.h)); *sysx::WIN.lock().unwrap() = st.clone(); }
                if st.max { let _ = win.maximize(); }
                if st.fs { let _ = win.set_fullscreen(true); }
            }
            // shown by app_ready (the page tells us when it is themed); this is only the safety net
            let w2 = win.clone();
            std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(4)); show_main(&w2); });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_engines, engine_check, ocr_trim, app_ready, list_models, ocr_cli, store_read, store_write, store_delete, store_clear, launch_args,
            fs::fs_roots, fs::fs_list, fs::fs_read, fs::fs_stat, fs::fs_reveal, fs::pick_files, fs::pick_folder, fs::pick_save, fs::fs_write, fs::fs_search, fs::fs_search_cancel, fs::open_url, sysx::list_fonts
        ])
        .build(tauri::generate_context!())
        .expect("failed to start");
    app.run(|_h, e| { if let tauri::RunEvent::Exit = e { oneocr::cleanup(); } });
}
