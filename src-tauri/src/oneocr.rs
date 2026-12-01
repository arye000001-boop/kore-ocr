//! Direct binding to the Windows OneOCR engine (oneocr.dll + oneocr.onemodel + onnxruntime.dll).
//! Returns lines, words, boxes and per-word confidence. Several load strategies are tried because the
//! engine fails (CreateOcrPipeline -> 5) when the model path is not plain ASCII or not readable in place.
use libloading::Library;
use serde_json::{json, Value};
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::{Path, PathBuf};

const KEY: &[u8] = b"kj)TGtrK>f]b[Piow.gU+nC@s\"\"\"\"\"\"4";
const FILES: [&str; 3] = ["oneocr.dll", "oneocr.onemodel", "onnxruntime.dll"];

#[repr(C)]
struct Img { t: i32, col: i32, row: i32, pad1: i32, step: i32, pad2: i32, data: *const u8, data_size: i64 }

type P = *mut c_void;
type FInit = unsafe extern "C" fn(*mut P) -> i32;
type FDelay = unsafe extern "C" fn(P, u8) -> i32;
type FPipe = unsafe extern "C" fn(*const c_char, *const c_char, P, *mut P) -> i32;
type FMax = unsafe extern "C" fn(P, i64) -> i32;
type FRun = unsafe extern "C" fn(P, *const Img, P, *mut P) -> i32;
type FCount = unsafe extern "C" fn(P, *mut i64) -> i32;
type FIdx = unsafe extern "C" fn(P, i64, *mut P) -> i32;
type FStr = unsafe extern "C" fn(P, *mut *const c_char) -> i32;
type FBox = unsafe extern "C" fn(P, *mut *const f32) -> i32;
type FConf = unsafe extern "C" fn(P, *mut f32) -> i32;
type FRel = unsafe extern "C" fn(P);

pub struct OneOcr {
    _ort: Library,
    lib: Library,
    pipeline: P,
    opts: P,
    pub how: String,
}
unsafe impl Send for OneOcr {}

pub fn find_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let mut c = vec![exe.join("engines/oneocr"), exe.join("engines/winocr/models/oneocr"), exe.join("oneocr")];
    if let Ok(p) = std::env::var("KORE_ONEOCR") { c.insert(0, PathBuf::from(p)); }
    if let Some(l) = std::env::var_os("LOCALAPPDATA") { c.push(PathBuf::from(l).join("HebrewBooks/OCR/models/oneocr")); }
    c.into_iter().find(|d| FILES.iter().all(|f| d.join(f).is_file()))
}

macro_rules! sym { ($lib:expr, $name:literal, $t:ty) => {
    *$lib.get::<$t>(concat!($name, "\0").as_bytes()).map_err(|e| format!("{}: {}", $name, e))?
}; }

unsafe fn load(p: &Path) -> Result<Library, String> {
    #[cfg(windows)]
    { libloading::os::windows::Library::load_with_flags(p, 0x8).map(Library::from).map_err(|e| format!("{}: {}", p.display(), e)) }
    #[cfg(not(windows))]
    { Library::new(p).map_err(|e| format!("{}: {}", p.display(), e)) }
}

fn is_ascii_path(p: &Path) -> bool { p.to_string_lossy().is_ascii() }

/// A plain-ASCII, writable folder for the fallback copy (never the user's profile if it has non-ASCII chars).
fn ascii_copy_dir() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = vec![];
    for v in ["PUBLIC", "ProgramData", "TEMP", "TMP"] { if let Some(p) = std::env::var_os(v) { c.push(PathBuf::from(p).join("kore_oneocr")); } }
    c.push(PathBuf::from(r"C:\kore_oneocr"));
    c.into_iter().find(|d| is_ascii_path(d) && std::fs::create_dir_all(d).is_ok())
}

impl OneOcr {
    /// Tries: (1) in place with a relative model name from inside the folder, (2) in place, absolute path,
    /// (3) a temporary ASCII-path copy. Returns the first that works, or all the reasons.
    pub fn new(dir: &Path) -> Result<Self, String> {
        let mut errs: Vec<String> = vec![];
        let prev = std::env::current_dir().ok();
        let abs_only = std::env::var("KORE_ONEOCR_MODE").map_or(false, |m| m == "abs"); // diagnostics: old behaviour only
        // (1) relative name, cwd = engine folder (works even when the folder name has Hebrew letters)
        if !abs_only && std::env::set_current_dir(dir).is_ok() {
            match unsafe { Self::init(dir, "oneocr.onemodel", "in place (relative)") } {
                Ok(o) => { if let Some(p) = &prev { let _ = std::env::set_current_dir(p); } return Ok(o); }
                Err(e) => errs.push(e),
            }
            if let Some(p) = &prev { let _ = std::env::set_current_dir(p); }
        } else { errs.push("set_current_dir failed".into()); }
        // (2) absolute
        let abs = dir.join("oneocr.onemodel").to_string_lossy().to_string();
        match unsafe { Self::init(dir, &abs, "in place (absolute)") } { Ok(o) => return Ok(o), Err(e) => errs.push(e) }
        if abs_only { return Err(errs.join(" | ")); }
        // (3) ASCII copy
        if let Some(t) = ascii_copy_dir() {
            let mut ok = true;
            for f in FILES {
                let (s, d) = (dir.join(f), t.join(f));
                let same = d.metadata().ok().zip(s.metadata().ok()).map_or(false, |(a, b)| a.len() == b.len());
                if !same && std::fs::copy(&s, &d).is_err() { ok = false; errs.push(format!("copy {} failed", f)); break; }
            }
            if ok {
                let model = t.join("oneocr.onemodel").to_string_lossy().to_string();
                match unsafe { Self::init(&t, &model, "ascii copy") } { Ok(o) => return Ok(o), Err(e) => errs.push(e) }
            }
        }
        Err(format!("Windows OCR לא הצליח להיטען ({}): {}", dir.display(), errs.join(" | ")))
    }

    unsafe fn init(base: &Path, model: &str, how: &str) -> Result<Self, String> {
        let ort = load(&base.join("onnxruntime.dll"))?;
        let lib = load(&base.join("oneocr.dll"))?;
        let (mut o, mut pl, mut po): (P, P, P) = (std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut());
        let init = sym!(lib, "CreateOcrInitOptions", FInit);
        let delay = sym!(lib, "OcrInitOptionsSetUseModelDelayLoad", FDelay);
        let pipe = sym!(lib, "CreateOcrPipeline", FPipe);
        let popt = sym!(lib, "CreateOcrProcessOptions", FInit);
        let maxl = sym!(lib, "OcrProcessOptionsSetMaxRecognitionLineCount", FMax);
        chk(init(&mut o), "CreateOcrInitOptions")?;
        chk(delay(o, 0), "SetUseModelDelayLoad")?;
        let m = CString::new(model.as_bytes()).map_err(|e| e.to_string())?;
        let key = CString::new(KEY).unwrap();
        let rc = pipe(m.as_ptr(), key.as_ptr(), o, &mut pl);
        if rc != 0 { return Err(format!("{}: CreateOcrPipeline returned {}", how, rc)); }
        chk(popt(&mut po), "CreateOcrProcessOptions")?;
        chk(maxl(po, 1000), "SetMaxRecognitionLineCount")?;
        Ok(OneOcr { _ort: ort, lib, pipeline: pl, opts: po, how: how.to_string() })
    }

    /// {lines:[{text,conf,box:[x0,y0,x1,y1],words:[{t,c,b:[x0,y0,x1,y1]}]}]}, conf 0..100
    pub fn recognize(&self, png: &[u8]) -> Result<Value, String> {
        let (w, h, bgra) = decode_bgra(png)?;
        let img = Img { t: 3, col: w as i32, row: h as i32, pad1: 0, step: (w * 4) as i32, pad2: 0, data: bgra.as_ptr(), data_size: bgra.len() as i64 };
        unsafe {
            let run = sym!(self.lib, "RunOcrPipeline", FRun);
            let cnt = sym!(self.lib, "GetOcrLineCount", FCount);
            let line = sym!(self.lib, "GetOcrLine", FIdx);
            let lcontent = sym!(self.lib, "GetOcrLineContent", FStr);
            let wcnt = sym!(self.lib, "GetOcrLineWordCount", FCount);
            let word = sym!(self.lib, "GetOcrWord", FIdx);
            let wcontent = sym!(self.lib, "GetOcrWordContent", FStr);
            let wbox = sym!(self.lib, "GetOcrWordBoundingBox", FBox);
            let wconf = sym!(self.lib, "GetOcrWordConfidence", FConf);
            let rel = *self.lib.get::<FRel>(b"ReleaseOcrResult\0").map_err(|e| e.to_string())?;
            let mut res: P = std::ptr::null_mut();
            chk(run(self.pipeline, &img, self.opts, &mut res), "RunOcrPipeline")?;
            let mut n: i64 = 0;
            chk(cnt(res, &mut n), "GetOcrLineCount")?;
            let mut lines = Vec::new();
            for i in 0..n {
                let mut l: P = std::ptr::null_mut();
                if line(res, i, &mut l) != 0 || l.is_null() { continue; }
                let mut s: *const c_char = std::ptr::null();
                let text = if lcontent(l, &mut s) == 0 && !s.is_null() { CStr::from_ptr(s).to_string_lossy().to_string() } else { String::new() };
                let mut wn: i64 = 0;
                let _ = wcnt(l, &mut wn);
                let mut words = Vec::new();
                let (mut x0, mut y0, mut x1, mut y1, mut sum) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN, 0f32);
                for k in 0..wn {
                    let mut wd: P = std::ptr::null_mut();
                    if word(l, k, &mut wd) != 0 || wd.is_null() { continue; }
                    let mut ws: *const c_char = std::ptr::null();
                    if wcontent(wd, &mut ws) != 0 || ws.is_null() { continue; }
                    let t = CStr::from_ptr(ws).to_string_lossy().to_string();
                    let mut bp: *const f32 = std::ptr::null();
                    let mut b = [0f32; 4];
                    if wbox(wd, &mut bp) == 0 && !bp.is_null() {
                        let q = std::slice::from_raw_parts(bp, 8);
                        b = [q[0].min(q[2]).min(q[4]).min(q[6]), q[1].min(q[3]).min(q[5]).min(q[7]), q[0].max(q[2]).max(q[4]).max(q[6]), q[1].max(q[3]).max(q[5]).max(q[7])];
                    }
                    let mut c: f32 = 0.0;
                    let _ = wconf(wd, &mut c);
                    let c = (c * 100.0).clamp(0.0, 100.0);
                    x0 = x0.min(b[0]); y0 = y0.min(b[1]); x1 = x1.max(b[2]); y1 = y1.max(b[3]); sum += c;
                    words.push(json!({"t": t, "c": c.round(), "b": b}));
                }
                let conf = if words.is_empty() { 0.0 } else { sum / words.len() as f32 };
                let bx = if words.is_empty() { [0f32; 4] } else { [x0, y0, x1, y1] };
                lines.push(json!({"text": text, "conf": conf.round(), "box": bx, "words": words}));
            }
            rel(res);
            Ok(json!({"lines": lines, "w": w, "h": h, "engine": "oneocr", "how": self.how}))
        }
    }
}

fn chk(rc: i32, what: &str) -> Result<(), String> {
    if rc == 0 { Ok(()) } else { Err(format!("{} returned {}", what, rc)) }
}

fn decode_bgra(data: &[u8]) -> Result<(u32, u32, Vec<u8>), String> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(data));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = dec.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; r.output_buffer_size()];
    let f = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let px = &buf[..f.buffer_size()];
    let n = (f.width * f.height) as usize;
    let mut out = Vec::with_capacity(n * 4);
    match f.color_type {
        png::ColorType::Rgba => for c in px.chunks_exact(4) { out.extend_from_slice(&[c[2], c[1], c[0], c[3]]) },
        png::ColorType::Rgb => for c in px.chunks_exact(3) { out.extend_from_slice(&[c[2], c[1], c[0], 255]) },
        png::ColorType::Grayscale => for &g in px { out.extend_from_slice(&[g, g, g, 255]) },
        png::ColorType::GrayscaleAlpha => for c in px.chunks_exact(2) { out.extend_from_slice(&[c[0], c[0], c[0], c[1]]) },
        _ => return Err("unsupported png".into()),
    }
    Ok((f.width, f.height, out))
}

/// Best-effort removal of the ASCII fallback copy on exit.
pub fn cleanup() {
    for v in ["PUBLIC", "ProgramData", "TEMP", "TMP"] {
        if let Some(p) = std::env::var_os(v) { let d = PathBuf::from(p).join("kore_oneocr"); if d.is_dir() { let _ = std::fs::remove_dir_all(d); } }
    }
    let _ = std::fs::remove_dir_all(r"C:\kore_oneocr");
}
