#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod oneocr;

use serde_json::{json, Value};
use std::sync::Mutex;
use std::path::{Path, PathBuf};
use std::process::Command;

fn exe_dir() -> PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default()
}

fn local_app() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
}

fn first_existing(c: Vec<PathBuf>) -> Option<PathBuf> {
    c.into_iter().find(|p| p.is_file())
}

fn find_tesseract() -> Option<PathBuf> {
    let d = exe_dir();
    let mut c = vec![
        d.join("engines/tesseract/tesseract.exe"),
        d.join("tesseract/tesseract.exe"),
        PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
    ];
    if let Some(l) = local_app() { c.push(l.join("HebrewBooks/OCR/tesseract/tesseract.exe")); }
    if let Some(p) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&p) { c.push(dir.join("tesseract.exe")); c.push(dir.join("tesseract")); }
    }
    first_existing(c)
}

static ENGINE: Mutex<Option<oneocr::OneOcr>> = Mutex::new(None);

fn run_oneocr(png: &[u8]) -> Result<String, String> {
    let mut g = ENGINE.lock().map_err(|_| "lock")?;
    if g.is_none() {
        let dir = oneocr::find_dir().ok_or("מנוע Windows OCR לא נמצא")?;
        *g = Some(oneocr::OneOcr::new(&dir)?);
    }
    Ok(g.as_ref().unwrap().recognize(png)?.join("\n"))
}

#[tauri::command]
fn detect_engines() -> Value {
    json!({
        "tesseract": find_tesseract().map(|p| p.to_string_lossy().to_string()),
        "oneocr": oneocr::find_dir().map(|p| p.to_string_lossy().to_string()),
    })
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

// Raw PNG bytes in the body, engine/lang in headers.
#[tauri::command]
async fn ocr_cli(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("no image".into()) };
    let hdr = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let (engine, lang) = (hdr("engine"), hdr("lang"));
    let lang = if lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '+') && !lang.is_empty() { lang } else { "heb".into() };

    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let base = std::env::temp_dir().join(format!("kore_{}_{}", std::process::id(), stamp));
    let img = base.with_extension("png");
    std::fs::write(&img, data).map_err(|e| e.to_string())?;

    let result = tauri::async_runtime::spawn_blocking({
        let img = img.clone();
        let base = base.clone();
        move || -> Result<String, String> {
            match engine.as_str() {
                "tesseract" => {
                    let exe = find_tesseract().ok_or("tesseract לא נמצא")?;
                    let mut c = Command::new(exe);
                    c.arg(&img).arg("stdout").args(["-l", &lang, "--psm", "3"]);
                    let td = exe_dir().join("models");
                    if td.is_dir() { c.arg("--tessdata-dir").arg(td); }
                    hide(&mut c);
                    let o = c.output().map_err(|e| e.to_string())?;
                    Ok(String::from_utf8_lossy(&o.stdout).to_string())
                }
                "oneocr" => {
                    let png = std::fs::read(&img).map_err(|e| e.to_string())?;
                    run_oneocr(&png)
                }
                _ => Err("מנוע לא מוכר".into()),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(Path::new(&img));
    result
}

fn main() {
    // CI self-test: kore-ocr.exe --selftest in.png out.txt
    let a: Vec<String> = std::env::args().collect();
    if a.len() == 4 && a[1] == "--selftest" {
        let r = std::fs::read(&a[2]).map_err(|e| e.to_string()).and_then(|d| run_oneocr(&d));
        let _ = std::fs::write(&a[3], match r { Ok(t) => t, Err(e) => format!("ERROR: {}", e) });
        return;
    }
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![detect_engines, list_models, ocr_cli])
        .run(tauri::generate_context!())
        .expect("failed to start");
}
