#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod oneocr;

use serde_json::{json, Value};
use std::path::PathBuf;
use std::process::Command;
use std::sync::Mutex;

fn exe_dir() -> PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default()
}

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

static ENGINE: Mutex<Option<oneocr::OneOcr>> = Mutex::new(None);

fn with_oneocr<T>(f: impl FnOnce(&oneocr::OneOcr) -> Result<T, String>) -> Result<T, String> {
    let mut g = ENGINE.lock().map_err(|_| "lock")?;
    if g.is_none() {
        let dir = oneocr::find_dir().ok_or("מנוע Windows OCR לא נמצא (engines/oneocr)")?;
        *g = Some(oneocr::OneOcr::new(&dir)?);
    }
    f(g.as_ref().unwrap())
}

#[tauri::command]
fn detect_engines() -> Value {
    json!({
        "tesseract": find_tesseract().map(|p| p.to_string_lossy().to_string()),
        "oneocr": oneocr::find_dir().map(|p| p.to_string_lossy().to_string()),
    })
}

/// Actually initialises Windows OCR so the UI can show a real status (and the reason when it fails).
#[tauri::command]
async fn engine_check() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| with_oneocr(|o| Ok(o.how.clone()))).await.map_err(|e| e.to_string())?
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

fn run_tesseract(data: &[u8], lang: &str, psm: &str) -> Result<Value, String> {
    use std::io::Write;
    use std::process::Stdio;
    let exe = find_tesseract().ok_or("tesseract לא נמצא")?;
    let mut c = Command::new(exe);
    c.args(["stdin", "stdout", "-l", lang, "--psm", psm]);
    let td = exe_dir().join("models");
    if td.is_dir() { c.arg("--tessdata-dir").arg(td); }
    c.arg("tsv");
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hide(&mut c);
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("stdin")?;
    let buf = data.to_vec();
    let w = std::thread::spawn(move || { let _ = stdin.write_all(&buf); });
    let o = child.wait_with_output().map_err(|e| e.to_string())?;
    let _ = w.join();
    Ok(tsv_to_json(&String::from_utf8_lossy(&o.stdout)))
}

// Raw PNG bytes in the body; engine/lang/psm in headers. Nothing is written to disk.
// Returns JSON text: {lines:[{text,conf,box:[x0,y0,x1,y1],words:[{t,c,b}]}], engine}
#[tauri::command]
async fn ocr_cli(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("no image".into()) };
    let hdr = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let (engine, lang, psm) = (hdr("engine"), hdr("lang"), hdr("psm"));
    let lang = if !lang.is_empty() && lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '+') { lang } else { "heb4".into() };
    let psm = if psm.len() <= 2 && psm.chars().all(|c| c.is_ascii_digit()) && !psm.is_empty() { psm } else { "3".into() };
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let v = match engine.as_str() {
            "oneocr" => with_oneocr(|o| o.recognize(&data))?,
            "tesseract" => run_tesseract(&data, &lang, &psm)?,
            _ => return Err("מנוע לא מוכר".into()),
        };
        Ok(v.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Portable mode: WebView2 profile (settings, caches) lives in <exe dir>/data, never in %LOCALAPPDATA%.
fn portable_dir() -> Option<PathBuf> {
    let d = exe_dir().join("data");
    std::fs::create_dir_all(&d).ok()?;
    let probe = d.join(".w");
    std::fs::write(&probe, b"1").ok()?;
    let _ = std::fs::remove_file(probe);
    Some(d)
}

fn main() {
    // CI self-test: kore-ocr.exe --selftest in.png out.txt  (writes the recognised lines, or ERROR: ...)
    let a: Vec<String> = std::env::args().collect();
    if a.len() == 4 && a[1] == "--selftest" {
        let r = std::fs::read(&a[2]).map_err(|e| e.to_string()).and_then(|d| with_oneocr(|o| { let _ = std::fs::write(format!("{}.how", a[3]), &o.how); o.recognize(&d) }));
        let _ = std::fs::write(&a[3], match r {
            Ok(v) => v["lines"].as_array().map(|l| l.iter().map(|x| x["text"].as_str().unwrap_or("").to_string()).collect::<Vec<_>>().join("\n")).unwrap_or_default(),
            Err(e) => format!("ERROR: {}", e),
        });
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
        .setup(|app| {
            let mut w = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
                .title("Kore OCR")
                .inner_size(1180.0, 760.0)
                .min_inner_size(760.0, 480.0)
                .decorations(false)
                .disable_drag_drop_handler();
            if let Ok(i) = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png")) { w = w.icon(i)?; }
            if let Some(d) = portable_dir() { w = w.data_directory(d); }
            w.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![detect_engines, engine_check, list_models, ocr_cli])
        .build(tauri::generate_context!())
        .expect("failed to start");
    app.run(|_h, e| { if let tauri::RunEvent::Exit = e { oneocr::cleanup(); } });
}
