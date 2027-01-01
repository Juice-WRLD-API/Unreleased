use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=r-released.rc");
    println!("cargo:rerun-if-changed=assets/r-released.ico");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let out = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let res = out.join("r-released.res");
    // Each linker reads the format its own toolchain's resource compiler writes.
    let mut command = if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let rc = find_rc().expect("rc.exe not found: install the Windows SDK with the C++ tools");
        let mut command = Command::new(rc);
        command
            .args(["/nologo", "/fo"])
            .arg(&res)
            .arg("r-released.rc");
        command
    } else {
        let mut command =
            Command::new(on_path(&["windres.exe", "windres"]).unwrap_or("windres".into()));
        command
            .args([
                "--preprocessor=cmd",
                "--preprocessor-arg=/c",
                "--preprocessor-arg=type",
                "r-released.rc",
                "-O",
                "coff",
                "-o",
            ])
            .arg(&res);
        command
    };
    let status = command
        .status()
        .unwrap_or_else(|error| panic!("Could not run {:?}: {error}", command.get_program()));
    assert!(
        status.success(),
        "The resource compiler exited with {status}"
    );
    println!("cargo:rustc-link-arg-bins={}", res.display());
}

fn on_path(names: &[&str]) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .flat_map(|dir| names.iter().map(move |name| dir.join(name)))
        .find(|file| file.is_file())
}

/// rc.exe is on PATH only in a Visual Studio prompt, so look in the SDK too,
/// newest version first.
fn find_rc() -> Option<PathBuf> {
    on_path(&["rc.exe"]).or_else(|| {
        let kits = env::var_os("ProgramFiles(x86)")
            .map_or_else(|| PathBuf::from(r"C:\Program Files (x86)"), PathBuf::from)
            .join(r"Windows Kits\10\bin");
        let mut found: Vec<_> = fs::read_dir(kits)
            .ok()?
            .flatten()
            .map(|entry| entry.path())
            .filter(|dir| rc_in(dir).is_file())
            .collect();
        found.sort_by_key(|dir| version(dir));
        found.last().map(|dir| rc_in(dir))
    })
}

fn rc_in(dir: &Path) -> PathBuf {
    dir.join("x64").join("rc.exe")
}

fn version(dir: &Path) -> Vec<u32> {
    let name = dir.file_name().unwrap_or_default().to_string_lossy();
    name.split('.')
        .filter_map(|part| part.parse().ok())
        .collect()
}
