use std::{env, path::PathBuf, process::Command};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let rc_path = "r-released.rc";
    let res_path = out_dir.join("r-released.res");

    // Locate windres relative to the Cargo wrapper (same bin dir).
    // Fall back to searching PATH if the sibling isn't found.
    let windres = env::var("CARGO_HOME")
        .ok()
        .and_then(|_| {
            // Cargo puts its own bin first; windres lives next to it in the
            // MinGW bin dir that the user prepended to PATH before invoking cargo.
            which_windres()
        })
        .unwrap_or_else(|| "windres".into());

    let status = Command::new(&windres)
        .args([
            "--preprocessor=cmd",
            "--preprocessor-arg=/c",
            "--preprocessor-arg=type",
            rc_path,
            "-O",
            "coff",
            "-o",
            res_path.to_str().expect("non-UTF-8 OUT_DIR"),
        ])
        .status()
        .unwrap_or_else(|e| panic!("Failed to run windres ({windres}): {e}"));

    assert!(status.success(), "windres exited with {status}");

    // Tell the linker to include the compiled resource object.
    println!("cargo:rustc-link-arg={}", res_path.display());

    // Re-run if the .rc or the icon changes.
    println!("cargo:rerun-if-changed=r-released.rc");
    println!("cargo:rerun-if-changed=assets/r-released.ico");
}

/// Find windres.exe by walking the PATH entries — returns the first match.
fn which_windres() -> Option<String> {
    let path_var = env::var("PATH").ok()?;
    for dir in env::split_paths(&path_var) {
        let candidate = dir.join("windres.exe");
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().into_owned());
        }
        // Also try without the .exe extension (non-Windows hosts building for Windows).
        let candidate2 = dir.join("windres");
        if candidate2.is_file() {
            return Some(candidate2.to_string_lossy().into_owned());
        }
    }
    None
}
