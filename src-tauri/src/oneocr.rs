//! Direct binding to the Windows OneOCR engine (oneocr.dll + oneocr.onemodel + onnxruntime.dll).
//! No Python, no OpenCV: the PNG is decoded here and handed to the DLL as a BGRA image.
use libloading::Library;
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::{Path, PathBuf};

const KEY: &[u8] = b"kj)TGtrK>f]b[Piow.gU+nC@s\"\"\"\"\"\"4";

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
type FRel = unsafe extern "C" fn(P);

pub struct OneOcr {
    _ort: Library,
    lib: Library,
    pipeline: P,
    opts: P,
}
unsafe impl Send for OneOcr {}

pub fn find_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let mut c = vec![exe.join("engines/oneocr"), exe.join("engines/winocr/models/oneocr"), exe.join("oneocr")];
    if let Ok(p) = std::env::var("KORE_ONEOCR") { c.insert(0, PathBuf::from(p)); }
    if let Some(l) = std::env::var_os("LOCALAPPDATA") { c.push(PathBuf::from(l).join("HebrewBooks/OCR/models/oneocr")); }
    c.into_iter().find(|d| d.join("oneocr.dll").is_file() && d.join("oneocr.onemodel").is_file() && d.join("onnxruntime.dll").is_file())
}

macro_rules! sym { ($lib:expr, $name:literal, $t:ty) => {
    *$lib.get::<$t>(concat!($name, "\0").as_bytes()).map_err(|e| format!("{}: {}", $name, e))?
}; }

impl OneOcr {
    pub fn new(dir: &Path) -> Result<Self, String> {
        unsafe {
            // 0x8 = LOAD_WITH_ALTERED_SEARCH_PATH: dependencies are resolved from the DLL's own folder.
            let ort = load(&dir.join("onnxruntime.dll"))?;
            let lib = load(&dir.join("oneocr.dll"))?;
            let (mut o, mut pl, mut po): (P, P, P) = (std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut());
            let init = sym!(lib, "CreateOcrInitOptions", FInit);
            let delay = sym!(lib, "OcrInitOptionsSetUseModelDelayLoad", FDelay);
            let pipe = sym!(lib, "CreateOcrPipeline", FPipe);
            let popt = sym!(lib, "CreateOcrProcessOptions", FInit);
            let maxl = sym!(lib, "OcrProcessOptionsSetMaxRecognitionLineCount", FMax);
            chk(init(&mut o), "CreateOcrInitOptions")?;
            chk(delay(o, 0), "SetUseModelDelayLoad")?;
            let model = CString::new(dir.join("oneocr.onemodel").to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
            let key = CString::new(KEY).unwrap();
            chk(pipe(model.as_ptr(), key.as_ptr(), o, &mut pl), "CreateOcrPipeline")?;
            chk(popt(&mut po), "CreateOcrProcessOptions")?;
            chk(maxl(po, 1000), "SetMaxRecognitionLineCount")?;
            Ok(OneOcr { _ort: ort, lib, pipeline: pl, opts: po })
        }
    }

    /// Returns one entry per recognized line.
    pub fn recognize(&self, png: &[u8]) -> Result<Vec<String>, String> {
        let (w, h, bgra) = decode_bgra(png)?;
        let img = Img { t: 3, col: w as i32, row: h as i32, pad1: 0, step: (w * 4) as i32, pad2: 0, data: bgra.as_ptr(), data_size: bgra.len() as i64 };
        unsafe {
            let run = sym!(self.lib, "RunOcrPipeline", FRun);
            let cnt = sym!(self.lib, "GetOcrLineCount", FCount);
            let line = sym!(self.lib, "GetOcrLine", FIdx);
            let content = sym!(self.lib, "GetOcrLineContent", FStr);
            let rel = *self.lib.get::<FRel>(b"ReleaseOcrResult\0").map_err(|e| e.to_string())?;
            let mut res: P = std::ptr::null_mut();
            chk(run(self.pipeline, &img, self.opts, &mut res), "RunOcrPipeline")?;
            let mut n: i64 = 0;
            chk(cnt(res, &mut n), "GetOcrLineCount")?;
            let mut out = Vec::new();
            for i in 0..n {
                let mut l: P = std::ptr::null_mut();
                if line(res, i, &mut l) != 0 || l.is_null() { continue; }
                let mut s: *const c_char = std::ptr::null();
                if content(l, &mut s) == 0 && !s.is_null() {
                    out.push(CStr::from_ptr(s).to_string_lossy().to_string());
                }
            }
            rel(res);
            Ok(out)
        }
    }
}

unsafe fn load(p: &Path) -> Result<Library, String> {
    #[cfg(windows)]
    {
        libloading::os::windows::Library::load_with_flags(p, 0x8).map(Library::from).map_err(|e| format!("{}: {}", p.display(), e))
    }
    #[cfg(not(windows))]
    { Library::new(p).map_err(|e| format!("{}: {}", p.display(), e)) }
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
