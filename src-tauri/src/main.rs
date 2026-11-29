#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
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

// Windows built-in OCR (OneOCR) through an external backend. Never bundled: the user points to it.
fn find_winocr() -> Option<PathBuf> {
    let d = exe_dir();
    let mut c = vec![d.join("engines/winocr/backend/ocr_backend.exe"), d.join("backend/ocr_backend.exe")];
    if let Some(l) = local_app() { c.push(l.join("HebrewBooks/OCR/backend/ocr_backend.exe")); }
    if let Ok(p) = std::env::var("KORE_WINOCR") { c.insert(0, PathBuf::from(p)); }
    first_existing(c)
}

#[tauri::command]
fn detect_engines() -> Value {
    json!({
        "tesseract": find_tesseract().map(|p| p.to_string_lossy().to_string()),
        "winocr": find_winocr().map(|p| p.to_string_lossy().to_string()),
    })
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
                    let td = exe_dir().join("tessdata");
                    if td.is_dir() { c.arg("--tessdata-dir").arg(td); }
                    hide(&mut c);
                    let o = c.output().map_err(|e| e.to_string())?;
                    Ok(String::from_utf8_lossy(&o.stdout).to_string())
                }
                "winocr" => {
                    let exe = find_winocr().ok_or("מנוע Windows OCR לא נמצא")?;
                    let out = base.with_extension("txt");
                    let mut c = Command::new(exe);
                    c.arg("--input").arg(&img).arg("--text-output").arg(&out).args(["--engine", "windows"]);
                    hide(&mut c);
                    let o = c.output().map_err(|e| e.to_string())?;
                    let t = std::fs::read_to_string(&out).map_err(|_| String::from_utf8_lossy(&o.stderr).to_string())?;
                    let _ = std::fs::remove_file(&out);
                    Ok(t)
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
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![detect_engines, ocr_cli])
        .run(tauri::generate_context!())
        .expect("failed to start");
}
