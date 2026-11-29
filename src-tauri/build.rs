use std::{fs, path::Path};

fn main() {
    // Built-in models: everything in /models is embedded into the exe (served from ui/tessdata).
    let src = Path::new("../models");
    let dst = Path::new("../ui/tessdata");
    let _ = fs::create_dir_all(dst);
    if let Ok(rd) = fs::read_dir(src) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().map_or(false, |x| x == "traineddata") {
                let _ = fs::copy(&p, dst.join(p.file_name().unwrap()));
            }
        }
    }
    println!("cargo:rerun-if-changed=../models");
    tauri_build::build()
}
