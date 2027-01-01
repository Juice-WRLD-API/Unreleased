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

/// What people see: the window, its tray icon, messages and Discord. The crate,
/// the exe and the data folder stay `r-released`.
#[cfg(windows)]
const NAME: &str = "Unreleased Lite";

#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16()
        .map(|ch| if ch == 0 { 0xfffd } else { ch })
        .chain(Some(0))
        .collect()
}

#[cfg(windows)]
fn main() {
    let launch = app::Launch::from_args(std::env::args_os().skip(1));
    let done = if launch.activate {
        app::activate()
    } else {
        app::run(launch)
    };
    std::process::exit(if done { 0 } else { 1 });
}

#[cfg(not(windows))]
fn main() {
    eprintln!("r-released requires Windows.");
}
