use windows::{
    Foundation::TypedEventHandler,
    Media::{
        MediaPlaybackStatus, MediaPlaybackType, SystemMediaTransportControls,
        SystemMediaTransportControlsButton, SystemMediaTransportControlsButtonPressedEventArgs,
    },
    Storage::Streams::{IRandomAccessStream, RandomAccessStreamReference},
    Win32::{
        Foundation::HWND,
        System::WinRT::{
            BSOS_DEFAULT, CreateRandomAccessStreamOverStream, ISystemMediaTransportControlsInterop,
            RO_INIT_SINGLETHREADED, RoInitialize, RoUninitialize,
        },
        UI::Shell::SHCreateMemStream,
    },
    core::{Error, HSTRING, Result, factory},
};
use windows_sys::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

mod taskbar;
pub use taskbar::TaskbarPreview;

pub const COMMAND: u32 = WM_APP + 5;

#[derive(Clone, Copy)]
#[repr(usize)]
pub enum Button {
    Play,
    Pause,
    Stop,
    Next,
    Previous,
}

pub struct MediaSession {
    controls: SystemMediaTransportControls,
    subscription: i64,
    _apartment: WinRtApartment,
}

struct WinRtApartment;

impl Drop for WinRtApartment {
    fn drop(&mut self) {
        unsafe { RoUninitialize() };
    }
}

impl MediaSession {
    pub fn new(window: windows_sys::Win32::Foundation::HWND) -> Result<Self> {
        unsafe { RoInitialize(RO_INIT_SINGLETHREADED)? };
        let apartment = WinRtApartment;
        let interop =
            factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
        let controls: SystemMediaTransportControls = unsafe { interop.GetForWindow(HWND(window))? };
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsStopEnabled(true)?;

        let target = window as usize;
        let handler = TypedEventHandler::<
            SystemMediaTransportControls,
            SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_, args| {
            let button = match args.ok()?.Button()? {
                SystemMediaTransportControlsButton::Play => Button::Play,
                SystemMediaTransportControlsButton::Pause => Button::Pause,
                SystemMediaTransportControlsButton::Stop => Button::Stop,
                SystemMediaTransportControlsButton::Next => Button::Next,
                SystemMediaTransportControlsButton::Previous => Button::Previous,
                _ => return Ok(()),
            };
            unsafe { PostMessageW(target as _, COMMAND, button as usize, 0) };
            Ok(())
        });
        let subscription = controls.ButtonPressed(&handler)?;
        let session = Self {
            controls,
            subscription,
            _apartment: apartment,
        };
        session.controls.SetIsEnabled(true)?;
        Ok(session)
    }

    pub fn track(&self, title: &str, artist: &str, artwork: Option<&[u8]>) -> Result<()> {
        let display = self.controls.DisplayUpdater()?;
        display.ClearAll()?;
        display.SetType(MediaPlaybackType::Music)?;
        let music = display.MusicProperties()?;
        music.SetTitle(&HSTRING::from(title))?;
        music.SetArtist(&HSTRING::from(artist))?;
        let artwork_result = artwork.map_or(Ok(()), |bytes| {
            let thumbnail = artwork_stream(bytes)?;
            display.SetThumbnail(&thumbnail)
        });
        display.Update()?;
        artwork_result
    }

    pub fn status(&self, status: MediaPlaybackStatus) {
        let _ = self.controls.SetPlaybackStatus(status);
    }

    pub fn navigation(&self, previous: bool, next: bool) {
        let _ = self.controls.SetIsPreviousEnabled(previous);
        let _ = self.controls.SetIsNextEnabled(next);
    }
}

impl Drop for MediaSession {
    fn drop(&mut self) {
        let _ = self.controls.RemoveButtonPressed(self.subscription);
        let _ = self.controls.SetIsEnabled(false);
    }
}

/// Keep the thumbnail usable by the system UI after the artwork cache changes.
fn artwork_stream(bytes: &[u8]) -> Result<RandomAccessStreamReference> {
    unsafe {
        let stream = SHCreateMemStream(Some(bytes)).ok_or_else(Error::from_thread)?;
        let stream: IRandomAccessStream =
            CreateRandomAccessStreamOverStream(&stream, BSOS_DEFAULT)?;
        RandomAccessStreamReference::CreateFromStream(&stream)
    }
}
