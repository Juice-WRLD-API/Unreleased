use crate::wide;
use std::{
    ffi::c_void,
    io,
    ptr::{NonNull, null_mut},
    sync::atomic::{AtomicU32, Ordering},
};
use windows_sys::{
    Win32::{Foundation::HWND, UI::WindowsAndMessaging::PostMessageW},
    core::GUID,
};

pub const EVENT: u32 = 0x8002;
pub const POSITION_SET: usize = 3;
pub const ENDED: usize = 11;
const POSITION_TYPE: GUID = GUID::from_u128(0);

#[repr(C)]
struct Position {
    kind: u16,
    reserved: [u16; 3],
    ticks: i64,
    extra: u64,
}
impl Position {
    fn new(kind: u16, ticks: i64) -> Self {
        Self {
            kind,
            reserved: [0; 3],
            ticks,
            extra: 0,
        }
    }
}

#[repr(C)]
struct RawPlayer {
    vtable: *const PlayerTable,
}
type Command = unsafe extern "system" fn(*mut RawPlayer) -> i32;
type ReadPosition = unsafe extern "system" fn(*mut RawPlayer, *const GUID, *mut Position) -> i32;

#[repr(C)]
struct PlayerTable {
    query_interface: usize,
    add_ref: usize,
    release: unsafe extern "system" fn(*mut RawPlayer) -> u32,
    play: Command,
    pause: Command,
    stop: usize,
    frame_step: usize,
    set_position: unsafe extern "system" fn(*mut RawPlayer, *const GUID, *const Position) -> i32,
    get_position: ReadPosition,
    get_duration: ReadPosition,
    rates: [usize; 3],
    get_state: unsafe extern "system" fn(*mut RawPlayer, *mut u32) -> i32,
    media_items: [usize; 5],
    get_volume: unsafe extern "system" fn(*mut RawPlayer, *mut f32) -> i32,
    set_volume: unsafe extern "system" fn(*mut RawPlayer, f32) -> i32,
    remaining: [usize; 17],
    shutdown: Command,
}

#[repr(C)]
struct EventHeader {
    kind: u32,
    error: i32,
    player: *mut RawPlayer,
    state: u32,
}

#[repr(C)]
struct Callback {
    vtable: &'static CallbackTable,
    refs: AtomicU32,
    hwnd: HWND,
    generation: u16,
}

#[repr(C)]
struct CallbackTable {
    query: unsafe extern "system" fn(*mut Callback, *const GUID, *mut *mut c_void) -> i32,
    add: unsafe extern "system" fn(*mut Callback) -> u32,
    release: unsafe extern "system" fn(*mut Callback) -> u32,
    event: unsafe extern "system" fn(*mut Callback, *const EventHeader),
}

unsafe extern "system" fn query(
    this: *mut Callback,
    id: *const GUID,
    out: *mut *mut c_void,
) -> i32 {
    const UNKNOWN: GUID = GUID::from_u128(0x00000000_0000_0000_c000_000000000046);
    const CALLBACK: GUID = GUID::from_u128(0x766c8ffb_5fdb_4fea_a28d_b912996f51bd);
    unsafe {
        if out.is_null() || id.is_null() {
            return 0x80004003_u32 as i32;
        }
        *out = null_mut();
        let id = &*id;
        let same = |other: GUID| {
            id.data1 == other.data1
                && id.data2 == other.data2
                && id.data3 == other.data3
                && id.data4 == other.data4
        };
        if !same(UNKNOWN) && !same(CALLBACK) {
            return 0x80004002_u32 as i32;
        }
        *out = this.cast();
        add(this);
        0
    }
}
unsafe extern "system" fn add(this: *mut Callback) -> u32 {
    unsafe { (*this).refs.fetch_add(1, Ordering::Relaxed) + 1 }
}
unsafe extern "system" fn release(this: *mut Callback) -> u32 {
    let left = unsafe { (*this).refs.fetch_sub(1, Ordering::AcqRel) - 1 };
    if left == 0 {
        unsafe {
            drop(Box::from_raw(this));
        }
    }
    left
}
unsafe extern "system" fn event(this: *mut Callback, header: *const EventHeader) {
    if header.is_null() {
        return;
    }
    unsafe {
        let event = &*header;
        if event.error < 0 || matches!(event.kind as usize, 0 | 1 | POSITION_SET | 6 | 10 | 11) {
            let message = usize::from((*this).generation) << 16 | event.kind as usize;
            PostMessageW((*this).hwnd, EVENT, message, event.error as isize);
        }
    }
}
static CALLBACK_VTABLE: CallbackTable = CallbackTable {
    query,
    add,
    release,
    event,
};

#[link(name = "mfplay", kind = "raw-dylib")]
unsafe extern "system" {
    fn MFPCreateMediaPlayer(
        url: *const u16,
        auto_play: i32,
        options: u32,
        cb: *mut Callback,
        video_window: HWND,
        player: *mut *mut RawPlayer,
    ) -> i32;
}

pub struct Player(NonNull<RawPlayer>);
impl Player {
    pub fn open(window: HWND, generation: u16, source: &str) -> io::Result<Self> {
        let url = wide(source);
        let callback = Box::into_raw(Box::new(Callback {
            vtable: &CALLBACK_VTABLE,
            refs: AtomicU32::new(1),
            hwnd: window,
            generation,
        }));
        let mut raw = null_mut();
        unsafe {
            let result = MFPCreateMediaPlayer(url.as_ptr(), 1, 1, callback, null_mut(), &mut raw);
            release(callback);
            if result < 0 {
                return Err(io::Error::other(format!(
                    "Playback error 0x{:08X}",
                    result as u32
                )));
            }
        }
        NonNull::new(raw)
            .map(Self)
            .ok_or_else(|| io::Error::other("Windows audio initialization failed"))
    }
    fn table(&self) -> &PlayerTable {
        unsafe { &*(*self.0.as_ptr()).vtable }
    }
    pub fn playing(&self) -> bool {
        let mut state = 0;
        unsafe { (self.table().get_state)(self.0.as_ptr(), &mut state) >= 0 && state == 2 }
    }
    pub fn toggle(&self) {
        unsafe {
            if self.playing() {
                (self.table().pause)(self.0.as_ptr());
            } else {
                (self.table().play)(self.0.as_ptr());
            }
        }
    }
    pub fn volume(&self, volume: u32) {
        unsafe {
            (self.table().set_volume)(self.0.as_ptr(), volume.min(100) as f32 / 100.0);
        }
    }
    pub fn seek(&self, millis: u64) -> bool {
        let value = Position::new(20, millis.min(i64::MAX as u64 / 10_000) as i64 * 10_000);
        unsafe { (self.table().set_position)(self.0.as_ptr(), &POSITION_TYPE, &value) >= 0 }
    }
    fn time(&self, method: ReadPosition) -> u64 {
        let mut value = Position::new(0, 0);
        let result = unsafe { method(self.0.as_ptr(), &POSITION_TYPE, &mut value) };
        match (result >= 0, value.kind) {
            (true, 20) => value.ticks.max(0) as u64 / 10_000,
            (true, 21) => value.ticks as u64 / 10_000,
            _ => 0,
        }
    }
    pub fn position(&self) -> u64 {
        self.time(self.table().get_position)
    }
    pub fn duration(&self) -> u64 {
        self.time(self.table().get_duration)
    }
}
impl Drop for Player {
    fn drop(&mut self) {
        unsafe {
            (self.table().shutdown)(self.0.as_ptr());
            (self.table().release)(self.0.as_ptr());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Player;
    use std::{
        fs,
        ptr::{null, null_mut},
        thread,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::System::Com::*;

    #[test]
    fn windows_audio_opens_seeks_and_pauses_a_wave_file() {
        unsafe {
            assert!(CoInitializeEx(null(), COINIT_MULTITHREADED as u32) >= 0);
        }
        let path =
            std::env::temp_dir().join(format!("r-released-audio-{}.wav", std::process::id()));
        let samples = 8_000 * 12;
        let mut wave = Vec::new();
        wave.extend(b"RIFF");
        wave.extend((36u32 + samples * 2).to_le_bytes());
        wave.extend(b"WAVEfmt ");
        wave.extend(16u32.to_le_bytes());
        wave.extend(1u16.to_le_bytes());
        wave.extend(1u16.to_le_bytes());
        wave.extend(8000u32.to_le_bytes());
        wave.extend(16000u32.to_le_bytes());
        wave.extend(2u16.to_le_bytes());
        wave.extend(16u16.to_le_bytes());
        wave.extend(b"data");
        wave.extend((samples * 2).to_le_bytes());
        wave.resize(44 + samples as usize * 2, 0);
        fs::write(&path, wave).unwrap();
        let player = Player::open(null_mut(), 0, &path.to_string_lossy()).unwrap();
        player.volume(0);
        let wait = |predicate: &dyn Fn() -> bool| {
            let end = Instant::now() + Duration::from_secs(5);
            while !predicate() && Instant::now() < end {
                thread::sleep(Duration::from_millis(25));
            }
            predicate()
        };
        assert!(wait(&|| player.playing() && player.position() > 10));
        let duration = player.duration();
        assert!(
            (11_950..=12_050).contains(&duration),
            "duration: {duration} ms"
        );
        for level in [35, 75, 0] {
            player.volume(level);
            let mut actual = 0.0;
            assert!(unsafe { (player.table().get_volume)(player.0.as_ptr(), &mut actual) } >= 0);
            assert!((actual - level as f32 / 100.0).abs() < 0.01);
        }
        assert!(player.seek(6000));
        assert!(wait(&|| player.position() > 5800));
        player.toggle();
        assert!(wait(&|| !player.playing()));
        assert!(player.seek(2200));
        assert!(wait(&|| player.position().abs_diff(2200) < 250));
        assert!(!player.playing());
        drop(player);
        fs::remove_file(path).unwrap();
        unsafe {
            CoUninitialize();
        }
    }

    #[test]
    #[ignore = "plays from the public music and radio endpoints with app volume muted"]
    fn windows_audio_opens_public_streams() {
        unsafe {
            assert!(CoInitializeEx(null(), COINIT_MULTITHREADED as u32) >= 0);
        }
        let songs = crate::catalog::songs().unwrap();
        let song = songs
            .iter()
            .find(|song| song.path.ends_with(".mp3"))
            .unwrap();
        let mut streams = vec![song.source().unwrap()];
        if let Ok(radio) = crate::catalog::radio() {
            streams.push(radio.track.source().unwrap());
        }
        for url in streams {
            let player = Player::open(null_mut(), 0, &url).unwrap();
            player.volume(0);
            let start = Instant::now();
            while !player.playing() && start.elapsed() < Duration::from_secs(15) {
                thread::sleep(Duration::from_millis(75));
            }
            assert!(player.playing(), "Windows could not play {url}");
        }
        unsafe {
            CoUninitialize();
        }
    }
}
