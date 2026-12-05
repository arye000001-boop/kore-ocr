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
    init: P,
    pub how: String,
}
impl Drop for OneOcr {
    // give the model memory back (used when extra parallel instances are trimmed)
    fn drop(&mut self) {
        unsafe {
            let rel = |name: &[u8], h: P| { if !h.is_null() { if let Ok(f) = self.lib.get::<FRel>(name) { (*f)(h); } } };
            rel(b"ReleaseOcrProcessOptions\0", self.opts);
            rel(b"ReleaseOcrPipeline\0", self.pipeline);
            rel(b"ReleaseOcrInitOptions\0", self.init);
        }
    }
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
    /// oneocr.dll opens the model with CreateFileA, i.e. the path must be in the system ANSI code page.
    /// Strategies (first that works wins): ANSI path -> 8.3 short path -> ASCII junction -> ASCII copy.
    /// KORE_ONEOCR_MODE=utf8|ansi|short|junction|copy forces one strategy (diagnostics).
    pub fn new(dir: &Path) -> Result<Self, String> {
        let mode = std::env::var("KORE_ONEOCR_MODE").unwrap_or_default();
        let want = |m: &str| mode.is_empty() || mode == m;
        let mut errs: Vec<String> = vec![];
        let model = dir.join("oneocr.onemodel");
        let model_s = model.to_string_lossy().to_string();
        let try_init = |base: &Path, bytes: Vec<u8>, how: &str, errs: &mut Vec<String>| -> Option<Self> {
            match unsafe { Self::init(base, bytes, how) } { Ok(o) => Some(o), Err(e) => { errs.push(e); None } }
        };
        if mode == "utf8" { return try_init(dir, model_s.clone().into_bytes(), "utf8 (diagnostic)", &mut errs).ok_or_else(|| errs.join(" | ")); }
        if want("ansi") {
            if model_s.is_ascii() { if let Some(o) = try_init(dir, model_s.clone().into_bytes(), "path (ascii)", &mut errs) { return Ok(o); } }
            else if let Some(b) = sys::ansi_bytes(&model_s) { if let Some(o) = try_init(dir, b, "path (ansi)", &mut errs) { return Ok(o); } }
            else { errs.push("path not representable in the ANSI code page".into()); }
        }
        if want("short") {
            if let Some(sp) = sys::short_path(&model_s) { if sp.is_ascii() { if let Some(o) = try_init(dir, sp.clone().into_bytes(), "short path (8.3)", &mut errs) { return Ok(o); } } else { errs.push("short path is not ASCII".into()); } }
            else { errs.push("no 8.3 short path on this volume".into()); }
        }
        if want("junction") {
            if let Some(link) = sys::make_junction(dir) {
                let m = link.join("oneocr.onemodel").to_string_lossy().to_string();
                if let Some(o) = try_init(&link, m.into_bytes(), "junction", &mut errs) { return Ok(o); }
            } else { errs.push("junction could not be created".into()); }
        }
        if want("copy") {
            if let Some(t) = ascii_copy_dir() {
                let mut ok = true;
                for f in FILES {
                    let (s, d) = (dir.join(f), t.join(f));
                    let same = d.metadata().ok().zip(s.metadata().ok()).map_or(false, |(a, b)| a.len() == b.len());
                    if !same && std::fs::copy(&s, &d).is_err() { ok = false; errs.push(format!("copy {} failed", f)); break; }
                }
                if ok { let m = t.join("oneocr.onemodel").to_string_lossy().to_string(); if let Some(o) = try_init(&t, m.into_bytes(), "ascii copy", &mut errs) { return Ok(o); } }
            }
        }
        Err(format!("Windows OCR לא הצליח להיטען ({}): {}", dir.display(), errs.join(" | ")))
    }

    unsafe fn init(base: &Path, model: Vec<u8>, how: &str) -> Result<Self, String> {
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
        let m = CString::new(model).map_err(|e| e.to_string())?;
        let key = CString::new(KEY).unwrap();
        let rc = pipe(m.as_ptr(), key.as_ptr(), o, &mut pl);
        if rc != 0 { return Err(format!("{}: CreateOcrPipeline returned {}", how, rc)); }
        chk(popt(&mut po), "CreateOcrProcessOptions")?;
        chk(maxl(po, 1000), "SetMaxRecognitionLineCount")?;
        Ok(OneOcr { _ort: ort, lib, pipeline: pl, opts: po, init: o, how: how.to_string() })
    }

    /// {lines:[{text,conf,box:[x0,y0,x1,y1],words:[{t,c,b:[x0,y0,x1,y1]}]}]}, conf 0..100
    pub fn recognize(&self, png: &[u8]) -> Result<Value, String> {
        let (w, h, bgra) = decode_bgra(png)?;
        self.recognize_bgra(w, h, &bgra)
    }

    /// Raw RGBA from the canvas (no PNG round trip).
    pub fn recognize_rgba(&self, w: u32, h: u32, rgba: &[u8]) -> Result<Value, String> {
        if rgba.len() < (w as usize) * (h as usize) * 4 { return Err("bad image size".into()); }
        let mut bgra = rgba.to_vec();
        for p in bgra.chunks_exact_mut(4) { p.swap(0, 2); }
        self.recognize_bgra(w, h, &bgra)
    }

    fn recognize_bgra(&self, w: u32, h: u32, bgra: &[u8]) -> Result<Value, String> {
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
    sys::remove_junctions();
    for v in ["PUBLIC", "ProgramData", "TEMP", "TMP"] {
        if let Some(p) = std::env::var_os(v) { let d = PathBuf::from(p).join("kore_oneocr"); if d.is_dir() { let _ = std::fs::remove_dir_all(d); } }
    }
    let _ = std::fs::remove_dir_all(r"C:\kore_oneocr");
}


mod sys {
    use std::path::{Path, PathBuf};
    #[cfg(windows)]
    mod w {
        #[link(name = "kernel32")]
        extern "system" {
            pub fn WideCharToMultiByte(cp: u32, flags: u32, wide: *const u16, wlen: i32, out: *mut u8, outlen: i32, def: *const u8, used: *mut i32) -> i32;
            pub fn GetShortPathNameW(src: *const u16, dst: *mut u16, len: u32) -> u32;
        }
    }
    /// The path in the system ANSI code page (what narrow Win32 APIs expect), or None if a character does not fit.
    pub fn ansi_bytes(s: &str) -> Option<Vec<u8>> {
        #[cfg(windows)]
        unsafe {
            let wide: Vec<u16> = s.encode_utf16().collect();
            let mut used: i32 = 0;
            let n = w::WideCharToMultiByte(0, 0, wide.as_ptr(), wide.len() as i32, std::ptr::null_mut(), 0, std::ptr::null(), &mut used);
            if n <= 0 { return None; }
            let mut out = vec![0u8; n as usize];
            let mut used: i32 = 0;
            let n2 = w::WideCharToMultiByte(0, 0, wide.as_ptr(), wide.len() as i32, out.as_mut_ptr(), n, std::ptr::null(), &mut used);
            if n2 <= 0 || used != 0 { return None; }
            Some(out)
        }
        #[cfg(not(windows))]
        { Some(s.as_bytes().to_vec()) }
    }
    pub fn short_path(s: &str) -> Option<String> {
        #[cfg(windows)]
        unsafe {
            let wide: Vec<u16> = s.encode_utf16().chain(std::iter::once(0)).collect();
            let n = w::GetShortPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0);
            if n == 0 { return None; }
            let mut buf = vec![0u16; n as usize + 1];
            let m = w::GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32);
            if m == 0 { return None; }
            Some(String::from_utf16_lossy(&buf[..m as usize]))
        }
        #[cfg(not(windows))]
        { Some(s.to_string()) }
    }
    /// A directory junction with a plain ASCII name pointing at `target` (no admin rights, no copying).
    pub fn make_junction(target: &Path) -> Option<PathBuf> {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let mut base: Vec<PathBuf> = vec![];
            for v in ["PUBLIC", "ProgramData", "TEMP", "TMP"] { if let Some(p) = std::env::var_os(v) { base.push(PathBuf::from(p)); } }
            base.push(PathBuf::from(r"C:\"));
            for b in base {
                if !b.to_string_lossy().is_ascii() || !b.is_dir() { continue; }
                let link = b.join(format!("kore_oneocr_{}", std::process::id()));
                let _ = std::fs::remove_dir(&link);
                let tgt = target.to_string_lossy().replace('/', "\\"); // mklink rejects forward slashes
                let ok = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&tgt).creation_flags(0x0800_0000).output().map(|o| o.status.success()).unwrap_or(false);
                if ok && link.join("oneocr.dll").is_file() { return Some(link); }
            }
            None
        }
        #[cfg(not(windows))]
        { let _ = target; None }
    }
    pub fn remove_junctions() {
        #[cfg(windows)]
        for v in ["PUBLIC", "ProgramData", "TEMP", "TMP"] {
            if let Some(p) = std::env::var_os(v) { let link = PathBuf::from(p).join(format!("kore_oneocr_{}", std::process::id())); let _ = std::fs::remove_dir(&link); }
        }
        let _ = std::fs::remove_dir(format!(r"C:\kore_oneocr_{}", std::process::id()));
    }
}
