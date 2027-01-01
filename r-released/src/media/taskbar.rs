use std::{
    cell::Cell,
    sync::atomic::{AtomicU32, Ordering},
};
use windows::{
    Win32::{
        Foundation::HWND,
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize,
        },
        UI::{
            Shell::{
                ITaskbarList3, THB_FLAGS, THB_ICON, THB_TOOLTIP, THBF_DISABLED, THBF_ENABLED,
                THUMBBUTTON, TaskbarList,
            },
            WindowsAndMessaging::HICON,
        },
    },
    core::{Error, Result},
};
use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, RegisterWindowMessageW};

static CREATED_MESSAGE: AtomicU32 = AtomicU32::new(0);

pub struct TaskbarPreview {
    shell: ITaskbarList3,
    window: HWND,
    icons: [PreviewIcon; 4],
    last: Cell<Option<[bool; 4]>>,
    _apartment: Apartment,
}

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}

struct PreviewIcon(HICON);
impl Drop for PreviewIcon {
    fn drop(&mut self) {
        unsafe { DestroyIcon(self.0.0) };
    }
}

impl TaskbarPreview {
    pub const PREVIOUS: u16 = 300;
    pub const PLAY_PAUSE: u16 = 301;
    pub const NEXT: u16 = 302;

    pub fn register_message() {
        let message =
            unsafe { RegisterWindowMessageW(windows::core::w!("TaskbarButtonCreated").as_ptr()) };
        CREATED_MESSAGE.store(message, Ordering::Relaxed);
    }

    pub fn is_created_message(message: u32) -> bool {
        message != 0 && message == CREATED_MESSAGE.load(Ordering::Relaxed)
    }

    pub fn new(window: windows_sys::Win32::Foundation::HWND) -> Result<Self> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
        let apartment = Apartment;
        let shell: ITaskbarList3 =
            unsafe { CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)? };
        unsafe { shell.HrInit()? };
        Ok(Self {
            shell,
            window: HWND(window),
            icons: [
                PreviewIcon::new(Glyph::Previous)?,
                PreviewIcon::new(Glyph::Play)?,
                PreviewIcon::new(Glyph::Pause)?,
                PreviewIcon::new(Glyph::Next)?,
            ],
            last: Cell::new(None),
            _apartment: apartment,
        })
    }

    pub fn reset(&self) {
        self.last.set(None);
    }

    pub fn update(&self, previous: bool, playing: bool, playable: bool, next: bool) {
        let state = [previous, playing, playable, next];
        let last = self.last.get();
        if last == Some(state) {
            return;
        }
        let (icon, label) = if playing { (2, "Pause") } else { (1, "Play") };
        let buttons = [
            self.button(Self::PREVIOUS, 0, "Previous track", previous),
            self.button(Self::PLAY_PAUSE, icon, label, playable),
            self.button(Self::NEXT, 3, "Next track", next),
        ];
        let result = unsafe {
            if last.is_none() {
                self.shell.ThumbBarAddButtons(self.window, &buttons)
            } else {
                self.shell.ThumbBarUpdateButtons(self.window, &buttons)
            }
        };
        if result.is_ok() {
            self.last.set(Some(state));
        }
    }

    fn button(&self, id: u16, icon: usize, label: &str, enabled: bool) -> THUMBBUTTON {
        let mut tip = [0; 260];
        for (slot, code) in tip.iter_mut().zip(label.encode_utf16()) {
            *slot = code;
        }
        THUMBBUTTON {
            dwMask: THB_FLAGS | THB_ICON | THB_TOOLTIP,
            iId: u32::from(id),
            iBitmap: 0,
            hIcon: self.icons[icon].0,
            szTip: tip,
            dwFlags: if enabled { THBF_ENABLED } else { THBF_DISABLED },
        }
    }
}

#[derive(Clone, Copy)]
enum Glyph {
    Previous,
    Play,
    Pause,
    Next,
}

impl Glyph {
    fn contains(self, x: f32, y: f32) -> bool {
        let triangle = |left: f32, right: f32, x: f32| {
            x >= left && x <= right && (y - 8.0).abs() <= (right - x) * 5.5 / (right - left)
        };
        let bar = |left: f32, x: f32| (left..=left + 2.0).contains(&x) && (3.0..=13.0).contains(&y);
        let next = |x| triangle(2.0, 11.0, x) || bar(12.0, x);
        match self {
            Self::Previous => next(16.0 - x),
            Self::Play => triangle(4.0, 13.0, x),
            Self::Pause => bar(4.0, x) || bar(10.0, x),
            Self::Next => next(x),
        }
    }
}

impl PreviewIcon {
    fn new(glyph: Glyph) -> Result<Self> {
        use image::{ImageEncoder, codecs::png::PngEncoder};
        use windows_sys::Win32::UI::WindowsAndMessaging::CreateIconFromResourceEx;
        // A dark one-pixel edge keeps the white glyphs legible in either taskbar theme.
        let mut pixels = Vec::with_capacity(16 * 16 * 4);
        for y in 0..16 {
            for x in 0..16 {
                let (x, y) = (x as f32 + 0.5, y as f32 + 0.5);
                let color = if glyph.contains(x, y) {
                    [245, 245, 245, 255]
                } else if [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)]
                    .iter()
                    .any(|(dx, dy)| glyph.contains(x + dx, y + dy))
                {
                    [27, 27, 27, 210]
                } else {
                    [0, 0, 0, 0]
                };
                pixels.extend_from_slice(&color);
            }
        }
        let mut png = Vec::new();
        PngEncoder::new(&mut png)
            .write_image(&pixels, 16, 16, image::ExtendedColorType::Rgba8)
            .map_err(|err| {
                Error::new(
                    windows::core::HRESULT(0x80004005u32 as i32),
                    err.to_string(),
                )
            })?;
        let icon = unsafe {
            CreateIconFromResourceEx(png.as_ptr(), png.len() as u32, 1, 0x00030000, 16, 16, 0)
        };
        if icon.is_null() {
            return Err(Error::from_thread());
        }
        Ok(Self(HICON(icon)))
    }
}
