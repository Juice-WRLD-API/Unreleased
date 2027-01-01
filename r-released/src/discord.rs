//! Discord desktop IPC. Only the worker touches the pipe. Never use account credentials.
use crate::model::{self, Track};
use serde_json::{Value, json};
use std::{
    fs::{File, OpenOptions},
    io::{self, Read, Write},
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
    ptr::null_mut,
    sync::{
        Arc,
        atomic::{AtomicU8, Ordering::Relaxed},
        mpsc,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::System::Pipes::{PIPE_NOWAIT, PeekNamedPipe, SetNamedPipeHandleState};

// Public application ID from Unreleased's electron/discordRpc.js. Override at build time.
const CLIENT: &str = match option_env!("R_RELEASED_DISCORD_APP_ID") {
    Some(id) => id,
    None => "1521540582558924902",
};
const WAITING: u8 = 0;
const LIVE: u8 = 1;
const REJECTED: u8 = 2;
const RETRY: Duration = Duration::from_secs(15);
const CHECK: Duration = Duration::from_secs(3);
const DISPLAY_NAME: &str = "r-released";

#[derive(Default)]
pub struct Presence {
    worker: Option<Worker>,
    last: Option<Snapshot>,
}

#[derive(Clone)]
struct Snapshot {
    track: Arc<Track>,
    start: u64,
}

impl Snapshot {
    fn changed(&self, next: &Self) -> bool {
        !Arc::ptr_eq(&self.track, &next.track)
            || (self.track.category != "999 FM" && self.start.abs_diff(next.start) > 750)
    }

    fn activity(&self) -> Value {
        let t = &self.track;
        let radio = t.category == "999 FM";
        let label = if radio { "999 FM" } else { DISPLAY_NAME };
        // Only use parent folders for known public archives, never for local files.
        let archive = t.archive_audio().map(|(path, _)| path);
        let folder = archive
            .and_then(|p| p.rsplit_once('/'))
            .and_then(|(parent, _)| parent.rsplit_once('/'))
            .map_or(label, |(_, name)| name);
        let artist = if archive.is_some() {
            "Juice WRLD"
        } else {
            label
        };
        let title = if archive.is_some() && model::audio_file(std::path::Path::new(&t.title)) {
            t.title
                .rsplit_once('.')
                .map_or(t.title.as_str(), |(name, _)| name)
        } else {
            &t.title
        };
        let mut data = json!({
            "name": DISPLAY_NAME,
            "status_display_type": 0,
            "type": 2,
            "details": field(title, label),
            "state": field(&t.artist, artist),
            "assets": {"large_image": cover(t), "large_text": field(&t.era, folder)},
            "instance": false
        });
        if !radio {
            // Start alone gives the elapsed clock instead of a remaining-time bar.
            data["timestamps"] = json!({"start": self.start / 1000});
        }
        data
    }
}

fn field<'a>(value: &'a str, fallback: &'a str) -> &'a str {
    let text = value.trim();
    if text.is_empty()
        || text == "null"
        || text.contains(['\\', '/']) && (text.contains(":") || text.starts_with(['\\', '/']))
    {
        return fallback;
    }
    &text[..text.floor_char_boundary(128)]
}

// Only use public catalog art, never a local path, stream URL or signed query.
fn cover(track: &Track) -> String {
    let art = track
        .artwork
        .strip_prefix("https://juicewrldapi.com")
        .unwrap_or(&track.artwork);
    let url = if (art.starts_with("/assets/") || art.starts_with("/juicewrld/"))
        && !art.contains(['?', '#', '\\'])
    {
        format!("https://juicewrldapi.com{art}")
    } else if art.starts_with("Compilation/") || art.starts_with("Cover Arts/") {
        let channel = if art.starts_with("Cover Arts/") {
            "community"
        } else {
            "comp"
        };
        format!(
            "{}/files/image-thumbnail/?channel={channel}&size=128&path={}",
            model::API,
            model::encode(art)
        )
    } else {
        String::new()
    };
    if !url.is_empty() && url.len() <= 256 {
        return url;
    }
    track
        .embedded_cover()
        .filter(|s| s.len() <= 256)
        .unwrap_or_else(|| "logo".into())
}

impl Presence {
    pub fn label(&self) -> &'static str {
        match &self.worker {
            _ if self.last.is_none() => "Discord presence: on",
            Some(worker) => match worker.status.load(Relaxed) {
                LIVE => "Discord presence: live",
                REJECTED => "Discord presence: error",
                _ => "Discord presence: waiting",
            },
            None => "Discord presence: error",
        }
    }

    pub fn play(&mut self, track: &Arc<Track>, position: u64) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let next = Snapshot {
            track: track.clone(),
            start: now.saturating_sub(position),
        };
        if self.last.as_ref().is_some_and(|old| !old.changed(&next)) {
            return;
        }
        if self.worker.is_none() {
            self.worker = Worker::spawn().ok();
        }
        if let Some(worker) = &self.worker {
            let _ = worker.tx.send(Some(next.clone()));
        }
        self.last = Some(next);
    }

    pub fn clear(&mut self) {
        if self.last.take().is_some()
            && let Some(worker) = &self.worker
        {
            let _ = worker.tx.send(None);
        }
    }

    pub fn shutdown(&mut self) {
        self.last = None;
        if let Some(worker) = self.worker.take() {
            drop(worker.tx);
            let _ = worker.handle.join();
        }
    }
}

impl Drop for Presence {
    fn drop(&mut self) {
        self.shutdown();
    }
}

struct Worker {
    tx: mpsc::Sender<Option<Snapshot>>,
    status: Arc<AtomicU8>,
    handle: thread::JoinHandle<()>,
}

impl Worker {
    fn spawn() -> io::Result<Self> {
        let (tx, rx) = mpsc::channel();
        let status = Arc::new(AtomicU8::new(WAITING));
        let output = status.clone();
        let handle = thread::Builder::new()
            .name("Discord IPC".into())
            .stack_size(512 * 1024)
            .spawn(move || run(rx, &output))?;
        Ok(Self { tx, status, handle })
    }
}

// Wait on playback changes, with a slow liveness check while streaming.
fn run(rx: mpsc::Receiver<Option<Snapshot>>, status: &AtomicU8) {
    let mut client: Option<Client> = None;
    let mut latest = None;
    let mut dirty = false;
    let mut next_send = Instant::now();
    let mut next_open = Instant::now();
    let mut wait = Duration::MAX;
    loop {
        match rx.recv_timeout(wait) {
            Ok(value) => {
                latest = rx.try_iter().last().unwrap_or(value);
                dirty = true;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        let now = Instant::now();
        let Some(song) = &latest else {
            status.store(WAITING, Relaxed);
            // Clear immediately, but reuse the handshake on a skip or short pause.
            // After one idle timeout, drop the pipe and sleep until playback resumes.
            if dirty
                && let Some(c) = &mut client
                && c.ready
            {
                c.clear();
                dirty = false;
                wait = Duration::from_secs(10);
                continue;
            }
            client = None;
            wait = Duration::MAX;
            continue;
        };
        if client.is_none() {
            if now < next_open {
                wait = next_open - now;
                continue;
            }
            match Client::open() {
                Ok(c) => {
                    client = Some(c);
                    dirty = true;
                }
                Err(_) => {
                    next_open = now + RETRY;
                    wait = RETRY;
                    continue;
                }
            }
        }
        let c = client.as_mut().unwrap();
        let result = c.poll(status).and_then(|()| {
            if c.ready && dirty && now >= next_send {
                status.store(WAITING, Relaxed);
                c.set(song.activity())?;
                next_send = now + Duration::from_millis(1000);
                dirty = false;
            }
            Ok(())
        });
        if result.is_err() {
            client = None;
            status.store(WAITING, Relaxed);
            next_open = now + RETRY;
            wait = RETRY;
        } else if !c.ready || c.sent.is_some() {
            wait = Duration::from_millis(200);
        } else if dirty {
            wait = next_send.saturating_duration_since(now);
        } else {
            wait = CHECK;
        }
    }
    if let Some(mut c) = client {
        c.clear();
    }
}

struct Client {
    pipe: File,
    ready: bool,
    sequence: u64,
    sent: Option<Instant>,
}

impl Client {
    fn open() -> io::Result<Self> {
        // A private receiver for end-to-end tests, never fallback to a real profile in this mode.
        if std::env::var_os("R_RELEASED_DISCORD_TEST").is_some() {
            return Self::connect(r"\\.\pipe\r-released-discord-test");
        }
        for i in 0..10 {
            if let Ok(client) = Self::connect(&format!(r"\\.\pipe\discord-ipc-{i}")) {
                return Ok(client);
            }
        }
        Err(io::ErrorKind::NotConnected.into())
    }

    fn connect(path: &str) -> io::Result<Self> {
        let pipe = OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(0)
            .open(path)?;
        if unsafe {
            SetNamedPipeHandleState(pipe.as_raw_handle(), &PIPE_NOWAIT, null_mut(), null_mut())
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        let mut c = Self {
            pipe,
            ready: false,
            sequence: 0,
            sent: Some(Instant::now()),
        };
        c.frame(0, json!({"v":1,"client_id":CLIENT}).to_string().as_bytes())?;
        Ok(c)
    }

    fn frame(&mut self, op: u32, body: &[u8]) -> io::Result<()> {
        let mut buf = Vec::with_capacity(8 + body.len());
        buf.extend(op.to_le_bytes());
        buf.extend((body.len() as u32).to_le_bytes());
        buf.extend(body);
        self.pipe.write_all(&buf)
    }

    fn set(&mut self, activity: Value) -> io::Result<()> {
        self.sequence += 1;
        let body = json!({"cmd":"SET_ACTIVITY","nonce":self.sequence.to_string(),
                         "args":{"pid":std::process::id(),"activity":activity}});
        self.sent = Some(Instant::now());
        self.frame(1, body.to_string().as_bytes())
    }

    fn clear(&mut self) {
        if self.sequence > 0 {
            let _ = self.set(Value::Null);
            self.sent = None;
        }
    }

    fn poll(&mut self, status: &AtomicU8) -> io::Result<()> {
        for _ in 0..8 {
            let mut header = [0u8; 8];
            let mut available = 0;
            let mut copied = 0;
            if unsafe {
                PeekNamedPipe(
                    self.pipe.as_raw_handle(),
                    header.as_mut_ptr().cast(),
                    8,
                    &mut copied,
                    &mut available,
                    null_mut(),
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
            if copied < 8 {
                break;
            }
            let op = u32::from_le_bytes(header[..4].try_into().unwrap());
            let size = u32::from_le_bytes(header[4..].try_into().unwrap());
            #[cfg(test)]
            eprintln!("Discord IPC: op={op}, length={size}, available={available}");
            if size > 65536 {
                return Err(io::ErrorKind::InvalidData.into());
            }
            if available < 8 + size {
                break;
            }
            let mut packet = vec![0; 8 + size as usize];
            self.pipe.read_exact(&mut packet)?;
            let body = &packet[8..];
            match op {
                1 => {
                    let response: Value = serde_json::from_slice(body)?;
                    if response["evt"] == "READY" {
                        self.ready = true;
                        self.sent = None;
                    } else if response["evt"] == "ERROR" {
                        status.store(REJECTED, Relaxed);
                        self.sent = None;
                        if !self.ready {
                            return Err(io::ErrorKind::PermissionDenied.into());
                        }
                    } else if self.sent.is_some()
                        && response["cmd"] == "SET_ACTIVITY"
                        && response["nonce"] == self.sequence.to_string()
                    {
                        self.sent = None;
                        status.store(LIVE, Relaxed);
                    }
                }
                2 => return Err(io::ErrorKind::ConnectionAborted.into()),
                3 => self.frame(4, body)?,
                _ => {}
            }
        }
        // The desktop client can take time to resolve an application on first use.
        if self
            .sent
            .is_some_and(|t| t.elapsed() > Duration::from_secs(25))
        {
            return Err(io::ErrorKind::TimedOut.into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song() -> Snapshot {
        Snapshot {
            track: Arc::new(Track {
                title: "Sample song".into(),
                artist: "Sample artist".into(),
                id: 23,
                artwork: "/assets/test.webp".into(),
                era: "Test era".into(),
                ..Track::default()
            }),
            start: 1700000000000,
        }
    }

    #[test]
    fn listening_card_uses_custom_header_and_elapsed_time() {
        let a = song().activity();
        assert_eq!(a["name"], "r-released");
        assert_eq!(a["status_display_type"], 0);
        assert_eq!(a["type"], 2);
        assert_eq!(a["details"], "Sample song");
        assert_eq!(a["state"], "Sample artist");
        assert_eq!(a["timestamps"]["start"], 1700000000);
        assert!(a["timestamps"].get("end").is_none());
        assert_eq!(
            a["assets"]["large_image"],
            "https://juicewrldapi.com/assets/test.webp"
        );
        assert_eq!(a["assets"]["large_text"], "Test era");
        assert!(a.get("buttons").is_none());
    }

    #[test]
    fn updates_only_when_anchor_or_metadata_changes() {
        let first = song();
        let mut next = first.clone();
        next.start += 100;
        assert!(!first.changed(&next));
        next.start += 30000;
        assert!(first.changed(&next));
        assert!(first.changed(&song()));
    }

    #[test]
    fn session_card_uses_public_folder_and_embedded_art() {
        let mut s = song();
        s.track = Arc::new(Track {
            title: "Plight [Session Edit] (v2).mp3".into(),
            path: "Session Edits/04. WRLD ON DRUGS SESSIONS EDITS/Plight.mp3".into(),
            ..Track::default()
        });
        let a = s.activity();
        assert_eq!(a["details"], "Plight [Session Edit] (v2)");
        assert_eq!(a["state"], "Juice WRLD");
        assert_eq!(
            a["assets"]["large_text"],
            "04. WRLD ON DRUGS SESSIONS EDITS"
        );
        assert!(
            a["assets"]["large_image"]
                .as_str()
                .unwrap()
                .contains("cover-art/")
        );
        Arc::make_mut(&mut s.track).local = true;
        assert!(!s.activity().to_string().contains("WRLD ON DRUGS"));
    }

    #[test]
    fn numbered_archive_uses_original_channel_and_safe_compact_url() {
        let mut s = song();
        s.track = Arc::new(Track {
            channel: Some("redemptionz".into()),
            path: "03. Session Edits/03. GOODBYE & GOOD RIDDANCE SESSION EDITS/Motions + 247 (365) [Stuck] [Session Edit] [Prod. Jer].mp3".into(),
            ..Track::default()
        });
        let a = s.activity();
        let url = a["assets"]["large_image"].as_str().unwrap();
        assert_eq!(url, s.track.cover_key());
        assert!(
            url.len() <= 256
                && url.contains("/files/cover-art/?path=")
                && url.contains("&channel=redemptionz&size=512")
        );
        assert!(url.contains("Motions+%2B+247"));
        assert_eq!(
            a["assets"]["large_text"],
            "03. GOODBYE & GOOD RIDDANCE SESSION EDITS"
        );
        assert_eq!(a["state"], "Juice WRLD");
        let t = Arc::make_mut(&mut s.track);
        t.channel = Some("community".into());
        t.path = "Remixes & Edits/Test.mp3".into();
        assert!(cover(t).contains("&channel=community&"));
        for path in [
            "C:/Music/private.mp3",
            "folder/../private.mp3",
            "/private/music.mp3",
            "folder/song?token=secret.mp3",
        ] {
            t.path = path.to_owned();
            assert_eq!(cover(t), "logo");
            assert!(t.cover_key().is_empty());
        }
    }

    #[test]
    #[ignore = "loads one public archive JPEG from the cover-art endpoint"]
    fn public_session_cover_decodes() {
        let t = Track {
            channel: Some("redemptionz".into()),
            path: "03. Session Edits/02. NOTHINGS DIFFERENT SESSION EDITS/Hate Me Later (Thank Me Later) [Session Edit].mp3".into(),
            ..Track::default()
        };
        let url = cover(&t);
        assert_eq!(url, t.cover_key());
        crate::theme::load_cover(&url).unwrap();
    }

    #[test]
    fn local_paths_and_private_urls_are_not_published() {
        let mut event = song();
        let item = Arc::make_mut(&mut event.track);
        item.local = true;
        item.path = r"C:\private\music\demo.wav".into();
        item.url = "https://example.com/private?key=secret".into();
        item.artwork = "/assets/private?token=secret".into();
        item.id = 0;
        item.title = "🎧".repeat(60);
        let payload = event.activity();
        assert!(!payload.to_string().contains("private"));
        assert_eq!(payload["assets"]["large_image"], "logo");
        assert!(payload.get("buttons").is_none());
        assert_eq!(payload["details"].as_str().unwrap().len(), 128);
        assert_eq!(field(r"C:\private\demo.mp3", "fallback"), "fallback");
    }

    #[test]
    fn radio_does_not_count_from_the_beginning_of_the_stream() {
        let mut radio = song();
        Arc::make_mut(&mut radio.track).category = "999 FM".into();
        let a = radio.activity();
        assert!(a.get("timestamps").is_none() && a.get("buttons").is_none());
    }

    #[test]
    fn off_by_default_for_old_and_new_profiles() {
        assert!(!model::State::default().discord_presence);
        assert!(
            !serde_json::from_str::<model::State>("{}")
                .unwrap()
                .discord_presence
        );
    }

    #[test]
    #[ignore = "requires Discord desktop, handshake only, no activity sent"]
    fn desktop_handshake() {
        let started = Instant::now();
        let mut c = Client::open().unwrap();
        let status = AtomicU8::new(WAITING);
        while !c.ready {
            c.poll(&status).unwrap();
            thread::sleep(Duration::from_millis(50));
        }
        assert_eq!(c.sequence, 0);
        eprintln!("Discord READY after {:?}", started.elapsed());
    }
}
