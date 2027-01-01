#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod app;
#[cfg(windows)]
mod audio;
#[cfg(windows)]
mod catalog;
#[cfg(windows)]
mod discord;
#[cfg(windows)]
mod http;
#[cfg(windows)]
mod media;
mod model;
#[cfg(windows)]
mod scrollbar;
#[cfg(windows)]
mod session;
#[cfg(windows)]
mod theme;

#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16()
        .map(|ch| if ch == 0 { 0xfffd } else { ch })
        .chain(Some(0))
        .collect()
}

#[cfg(windows)]
fn main() {
    app::run();
}

#[cfg(not(windows))]
fn main() {
    eprintln!("r-released requires Windows.");
}
