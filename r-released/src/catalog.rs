use crate::{
    http,
    model::{self, API, Lyrics, Track, encode},
    wide,
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    fs,
    io::{self, BufRead, Write},
    net::TcpListener,
    path::Path,
    ptr::null,
    sync::Arc,
    time::{Duration, Instant},
};

pub type Tracks = Vec<Arc<Track>>;
pub type Groups = Vec<(String, Tracks)>;

fn string(value: &Value, field: &str) -> String {
    value[field].as_str().unwrap_or_default().to_owned()
}

#[derive(Deserialize)]
struct Song {
    id: u64,
    public_id: Option<u64>,
    name: String,
    credited_artists: Option<String>,
    category: Option<String>,
    era: Option<Era>,
    path: Option<String>,
    length: Option<String>,
    date_leaked: Option<String>,
    image_url: Option<String>,
    track_titles: Option<Vec<String>>,
}
#[derive(Deserialize)]
struct Era {
    name: String,
    description: Option<String>,
}
impl From<Song> for Track {
    fn from(song: Song) -> Self {
        let (date_key, date) = leak_date(song.date_leaked.as_deref().unwrap_or_default());
        Self {
            id: song.id,
            public_id: song.public_id,
            title: song.name,
            artist: song
                .credited_artists
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Juice WRLD".into()),
            era: song
                .era
                .map(|era| {
                    era.description
                        .filter(|s| !s.is_empty())
                        .unwrap_or(era.name)
                })
                .unwrap_or_default(),
            category: match song.category.as_deref() {
                Some("recording_session") => "Session",
                Some("released") => "Released",
                Some("unreleased") => "Unreleased",
                Some("unsurfaced") => "Unsurfaced",
                _ => "",
            }
            .into(),
            length: song.length.unwrap_or_default(),
            date,
            date_key,
            artwork: song.image_url.unwrap_or_default(),
            path: song.path.unwrap_or_default(),
            aliases: song.track_titles.unwrap_or_default(),
            ..Track::default()
        }
    }
}

fn leak_date(raw: &str) -> (u32, String) {
    const MONTHS: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let tokens: Vec<&str> = raw
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    let mut dates = tokens.windows(3).filter_map(|parts| {
        let (year, month, day): (u32, u32, u32) = if let Ok(year) = parts[0].parse::<u32>() {
            (year, parts[1].parse().ok()?, parts[2].parse().ok()?)
        } else {
            let month = MONTHS.iter().position(|month| {
                month.eq_ignore_ascii_case(parts[0])
                    || month
                        .get(..3)
                        .is_some_and(|short| short.eq_ignore_ascii_case(parts[0]))
            })? as u32
                + 1;
            (
                parts[2].parse().ok()?,
                month,
                parts[1]
                    .trim_end_matches(|ch: char| ch.is_ascii_alphabetic())
                    .parse()
                    .ok()?,
            )
        };
        if !(2000..=2100).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day)
        {
            return None;
        }
        Some((year, month, day))
    });
    dates
        .next()
        .map_or((0, String::new()), |(year, month, day)| {
            (
                year * 10000 + month * 100 + day,
                format!("{} {day}, {year}", MONTHS[month as usize - 1]),
            )
        })
}

pub fn songs() -> io::Result<Tracks> {
    search_songs("")
}

pub fn search_songs(query: &str) -> io::Result<Tracks> {
    let url = format!(
        "{API}/songs/?all=true&omit=lyrics,synced_lyrics,groupbuy_info&searchall={}",
        encode(query)
    );
    let songs: Vec<Song> = http::json(&url, None, None)?;
    Ok(songs
        .into_iter()
        .map(|song| Arc::new(song.into()))
        .collect())
}

fn rows(value: &Value) -> io::Result<&[Value]> {
    value
        .as_array()
        .or_else(|| value["results"].as_array())
        .or_else(|| value["items"].as_array())
        .map(Vec::as_slice)
        .ok_or_else(|| io::Error::other("Unexpected API response"))
}

pub fn files(path: &str, channel: &str) -> io::Result<Tracks> {
    browse(path, channel, "")
}

pub fn search_files(path: &str, channel: &str, text: &str) -> io::Result<Tracks> {
    browse(path, channel, text)
}

fn browse(path: &str, channel: &str, text: &str) -> io::Result<Tracks> {
    let mut files = Vec::new();
    let mut url = format!(
        "{API}/files/browse/?path={}&channel={}&search={}&page_size=200&page=",
        encode(path),
        encode(channel),
        encode(text)
    );
    let suffix = url.len();
    for page in 1..=250 {
        url.truncate(suffix);
        url.push_str(&page.to_string());
        let value: Value = http::json(&url, None, None)?;
        let items = rows(&value)?;
        files.extend(items.iter().map(|item| {
            let folder = item["type"] == "directory";
            Arc::new(Track {
                title: string(item, "name"),
                path: string(item, "path"),
                category: if folder { "Folder" } else { "File" }.into(),
                length: string(item, "duration"),
                channel: Some(channel.to_owned()),
                folder,
                ..Track::default()
            })
        }));
        if items.is_empty() || value["has_more"] != true {
            return Ok(files);
        }
    }
    Err(io::Error::other("Archive page limit exceeded"))
}

pub fn session_edit(track: &Track) -> io::Result<Arc<Track>> {
    fn normalized(text: &str) -> String {
        let lower = text.trim().to_lowercase();
        let clean = ["[session edit]", "(sessions)", "(session)"]
            .into_iter()
            .find_map(|suffix| lower.strip_suffix(suffix))
            .unwrap_or(&lower);
        clean.chars().filter(|ch| ch.is_alphanumeric()).collect()
    }
    for name in std::iter::once(&track.title)
        .chain(track.aliases.iter())
        .take(6)
    {
        let term = normalized(name);
        if term.is_empty() {
            continue;
        }
        let candidates = browse("Session Edits", "comp", name)?;
        let mut matches = candidates.iter().filter(|entry| {
            !entry.folder
                && model::audio_file(Path::new(&entry.path))
                && entry
                    .path
                    .to_ascii_lowercase()
                    .starts_with("session edits/")
                && normalized(&Track::local(Path::new(&entry.path)).title) == term
        });
        if let Some(entry) = matches.next().filter(|_| matches.next().is_none()) {
            return Ok(Arc::new(Track {
                path: entry.path.clone(),
                length: entry.length.clone(),
                ..track.clone()
            }));
        }
    }
    Err(io::Error::other(
        "No unambiguous session edit was found in the archive",
    ))
}

pub fn community() -> io::Result<Tracks> {
    let mut tracks = Vec::new();
    loop {
        let value: Value = http::json(
            &format!(
                "{API}/accounts/community-edits/public/?limit=100&offset={}",
                tracks.len()
            ),
            None,
            None,
        )?;
        let items = rows(&value)?;
        tracks.extend(items.iter().map(|item| {
            Arc::new(Track {
                title: string(item, "title"),
                artist: string(item, "submitter_username"),
                category: string(item, "kind").replace('_', " "),
                length: item["duration"]
                    .as_f64()
                    .map_or_else(String::new, |seconds| clock((seconds * 1000.0) as u64)),
                path: string(item, "comp_path"),
                channel: item["comp_channel"].as_str().map(str::to_owned),
                url: format!("{API}/accounts/community-edits/{}/audio/", item["id"]),
                ..Track::default()
            })
        }));
        if items.is_empty()
            || tracks.len() >= value["count"].as_u64().unwrap_or(0) as usize
            || tracks.len() >= 20_000
        {
            return Ok(tracks);
        }
    }
}

fn pages(route: &str, token: Option<&str>, mut consume: impl FnMut(&[Value])) -> io::Result<()> {
    let mut url = format!("{API}{route}");
    for _ in 0..200 {
        let value: Value = http::json(&url, None, token)?;
        consume(rows(&value)?);
        let Some(next) = value["next"].as_str() else {
            return Ok(());
        };
        url = if next.starts_with("https://juicewrldapi.com/juicewrld/") {
            next.to_owned()
        } else if let Some(path) = next.strip_prefix("http://juicewrldapi.com/juicewrld/") {
            format!("{API}/{path}")
        } else if next.starts_with("/juicewrld/") {
            format!("https://juicewrldapi.com{next}")
        } else {
            return Err(io::Error::other("Unexpected pagination host"));
        };
    }
    Err(io::Error::other("Page limit exceeded"))
}

pub fn albums() -> io::Result<Groups> {
    let mut albums = Vec::new();
    pages("/albums/", None, |rows| {
        for album in rows {
            let Some(entries) = album["songs"].as_array() else {
                continue;
            };
            let mut entries: Vec<_> = entries.iter().collect();
            entries.sort_by_key(|item| item["order"].as_u64());
            let tracks = entries
                .into_iter()
                .map(|item| {
                    let path = string(item, "path");
                    let mut title = string(&item["song"], "name");
                    if title.is_empty() {
                        title = Track::local(Path::new(&path)).title;
                    }
                    Arc::new(Track {
                        id: item["song"]["id"].as_u64().unwrap_or_default(),
                        public_id: item["song"]["public_id"].as_u64(),
                        artist: string(&album["artist"], "name"),
                        title,
                        path,
                        category: "Released".into(),
                        length: string(&item["song"], "length"),
                        artwork: [
                            album["cover_url"].as_str(),
                            item["song"]["image_url"].as_str(),
                        ]
                        .into_iter()
                        .flatten()
                        .find(|path| !path.is_empty() && *path != "null")
                        .unwrap_or_default()
                        .to_owned(),
                        ..Track::default()
                    })
                })
                .collect();
            albums.push((string(album, "title"), tracks));
        }
    })?;
    Ok(albums)
}

#[derive(Clone, Default)]
pub struct VoteState {
    pub active: bool,
    pub kind: String,
    pub track: String,
    pub yes: u32,
    pub no: u32,
    pub votes_needed: u32,
    pub seconds_left: u32,
    pub voted: bool,
}
#[derive(Clone, Default)]
pub struct RadioState {
    pub up_next: String,
    pub queue: Vec<String>,
    pub vote: VoteState,
    pub dj_line: String,
    pub listeners: u64,
}
pub struct Radio {
    pub track: Track,
    pub state: RadioState,
}
fn radio_from_value(value: &Value) -> io::Result<Radio> {
    if value["is_live"] != true {
        return Err(io::Error::other("999 FM is offline"));
    }
    let stream = string(value, "stream_url")
        .replace("http://juicewrldapi.com/", "https://juicewrldapi.com/");
    let stream = if stream.is_empty() {
        format!("{API}/radio/stream.mp3")
    } else {
        stream
    };
    let now = &value["now_playing"];
    let duration = now["duration_ms"].as_u64().unwrap_or(0);
    let track = Track {
        title: string(now, "title"),
        artist: string(now, "artist"),
        category: "999 FM".into(),
        length: if duration > 0 {
            clock(duration)
        } else {
            String::new()
        },
        url: stream,
        ..Track::default()
    };
    let mut queue: Vec<String> = value["queue_preview"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item.as_str())
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect();
    let up_next = value["up_next"]["display"]
        .as_str()
        .or_else(|| value["up_next"]["title"].as_str())
        .unwrap_or("")
        .trim()
        .to_owned();
    if queue.is_empty() && !up_next.is_empty() {
        queue.push(up_next.clone());
    }
    let vote = &value["vote"];
    let voted = vote["voted"].as_bool().unwrap_or_else(|| {
        vote["voted"]
            .as_str()
            .is_some_and(|value| !value.is_empty() && value != "null")
    });
    let state = RadioState {
        up_next,
        queue,
        vote: VoteState {
            active: vote["active"].as_bool().unwrap_or(false),
            kind: string(vote, "kind"),
            track: vote["track"]
                .as_str()
                .or_else(|| vote["title"].as_str())
                .unwrap_or("")
                .to_owned(),
            yes: vote["yes"].as_u64().unwrap_or(0) as u32,
            no: vote["no"].as_u64().unwrap_or(0) as u32,
            votes_needed: vote["votes_needed"].as_u64().unwrap_or(0) as u32,
            seconds_left: vote["seconds_left"].as_u64().unwrap_or(0) as u32,
            voted,
        },
        dj_line: string(value, "dj_line"),
        listeners: value["total_listeners"]
            .as_u64()
            .or_else(|| value["web_listeners"].as_u64())
            .unwrap_or(0),
    };
    Ok(Radio { track, state })
}
pub fn radio() -> io::Result<Radio> {
    let value: Value = http::json(&format!("{API}/radio/live/"), None, None)?;
    radio_from_value(&value)
}

/// Sends a single radio control frame over the station WebSocket and closes it.
/// Metadata/vote state is refreshed separately with `radio()`.
pub fn radio_send(payload: &str) -> io::Result<()> {
    use std::ffi::c_void;
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    WinHttpCloseHandle(self.0);
                }
            }
        }
    }
    let error = |what: &str| {
        let code = io::Error::last_os_error();
        io::Error::other(format!("{what} failed ({code})"))
    };
    let session = Handle(unsafe {
        WinHttpOpen(
            wide("r-released").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        )
    });
    if session.0.is_null() {
        return Err(error("999 FM connection"));
    }
    unsafe {
        WinHttpSetTimeouts(session.0, 5000, 5000, 5000, 4000);
    }
    let host = wide("juicewrldapi.com");
    let connect = Handle(unsafe { WinHttpConnect(session.0, host.as_ptr(), 443, 0) });
    if connect.0.is_null() {
        return Err(error("999 FM connect"));
    }
    let verb = wide("GET");
    let path = wide("/juicewrld/ws/radio/");
    let request = Handle(unsafe {
        WinHttpOpenRequest(
            connect.0,
            verb.as_ptr(),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            WINHTTP_FLAG_SECURE,
        )
    });
    if request.0.is_null() {
        return Err(error("999 FM request"));
    }
    let ok = unsafe {
        WinHttpSendRequest(request.0, std::ptr::null(), 0, std::ptr::null(), 0, 0, 0) != 0
            && WinHttpReceiveResponse(request.0, std::ptr::null_mut()) != 0
    };
    if !ok {
        return Err(error("999 FM handshake"));
    }
    let mut status = 0u32;
    let mut length = std::mem::size_of::<u32>() as u32;
    unsafe {
        WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            (&mut status as *mut u32).cast(),
            &mut length,
            std::ptr::null_mut(),
        );
    }
    if status != 101 {
        return Err(io::Error::other(format!(
            "999 FM WebSocket refused ({status})"
        )));
    }
    let socket = unsafe { WinHttpWebSocketCompleteUpgrade(request.0, 0) };
    let socket = Handle(socket);
    if socket.0.is_null() {
        return Err(error("999 FM WebSocket upgrade"));
    }
    drop(request);
    let send = |text: &str| -> io::Result<()> {
        let bytes = text.as_bytes();
        let result = unsafe {
            WinHttpWebSocketSend(
                socket.0,
                WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                bytes.as_ptr().cast(),
                bytes.len() as u32,
            )
        };
        if result == 0 {
            Ok(())
        } else {
            Err(io::Error::other(format!(
                "999 FM send failed (0x{result:08X})"
            )))
        }
    };
    // The station expects a listening frame before accepting votes.
    send(r#"{"type":"listening","value":true,"audio":"http"}"#)?;
    let mut buffer = vec![0u8; 8192];
    let receive_text = |buffer: &mut [u8]| -> io::Result<Option<String>> {
        for _ in 0..64 {
            let mut read = 0u32;
            let mut kind = 0i32;
            let result = unsafe {
                WinHttpWebSocketReceive(
                    socket.0,
                    buffer.as_mut_ptr().cast(),
                    buffer.len() as u32,
                    &mut read,
                    &mut kind,
                )
            };
            if result != 0 {
                return Err(io::Error::other(format!(
                    "999 FM receive failed (0x{result:08X})"
                )));
            }
            if kind == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE {
                return Ok(None);
            }
            if matches!(
                kind,
                WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE
                    | WINHTTP_WEB_SOCKET_UTF8_FRAGMENT_BUFFER_TYPE
            ) {
                let end = (read as usize).min(buffer.len());
                return Ok(Some(String::from_utf8_lossy(&buffer[..end]).into_owned()));
            }
        }
        Ok(None)
    };
    // Wait briefly for the initial metadata frame so the station registers us.
    let _ = receive_text(&mut buffer);
    send(payload)?;
    // Read whatever confirmation/update arrives; close even if the station is silent.
    let _ = receive_text(&mut buffer);
    unsafe {
        WinHttpWebSocketShutdown(socket.0, 1000, std::ptr::null(), 0);
    }
    Ok(())
}

pub fn lyrics(track: &Track) -> io::Result<Lyrics> {
    if track.id != 0 {
        return http::json(&format!("{API}/songs/{}/", track.id), None, None);
    }
    if track.local {
        return Ok(Lyrics {
            lyrics: fs::read_to_string(Path::new(&track.path).with_extension("txt")).ok(),
            synced_lyrics: fs::read_to_string(Path::new(&track.path).with_extension("lrc")).ok(),
        });
    }
    Ok(Lyrics {
        lyrics: None,
        synced_lyrics: None,
    })
}

pub fn clock(millis: u64) -> String {
    format!("{}:{:02}", millis / 60_000, (millis / 1000) % 60)
}

pub struct Account {
    pub avatar: String,
    pub bio: String,
    pub name: String,
    pub playlists: Vec<CloudPlaylist>,
    pub likes: Tracks,
    pub token: String,
}

pub struct CloudPlaylist {
    pub id: Option<u64>,
    pub name: String,
    pub tracks: Tracks,
}

// The player has no cross-device IDs for local files. Never send a local path
// or an arbitrary stream URL to the playlist API.
pub fn cloud_entry(track: &Track) -> Option<Value> {
    if track.id != 0 {
        return Some(serde_json::json!({ "song_id": track.id }));
    }
    let (path, channel) = track.archive_audio()?;
    Some(serde_json::json!({ "source": "comp", "path": path, "channel": channel }))
}

pub fn add_cloud_track(id: u64, token: &str, track: &Track) -> io::Result<bool> {
    let entry =
        cloud_entry(track).ok_or_else(|| io::Error::other("This track needs a local playlist"))?;
    let body = serde_json::to_vec(&entry)?;
    let result: Value = http::json(
        &format!("{API}/library/playlists/{id}/items/"),
        Some(&body),
        Some(token),
    )?;
    // Existing entries can return a detail message or an empty items array.
    Ok(result["item"].is_object()
        || result["items"]
            .as_array()
            .is_some_and(|items| !items.is_empty()))
}

fn account_track(song: &Value) -> Option<Arc<Track>> {
    serde_json::from_value::<Song>(song.clone())
        .ok()
        .map(|song| Arc::new(song.into()))
}

pub fn account(token: String) -> io::Result<Account> {
    let profile: Value = http::json(&format!("{API}/accounts/account/me/"), None, Some(&token))?;
    let mut playlists = Vec::new();
    pages(
        "/library/playlists/?omit_cover_image=true&include_items=true&collaborative=1&omit=lyrics,synced_lyrics",
        Some(&token),
        |rows| {
            for playlist in rows {
                let items = playlist["items"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|item| {
                        if item["source"] == "comp" {
                            return Some(Arc::new(Track {
                                title: string(item, "title"),
                                path: string(item, "filepath"),
                                channel: item["channel"].as_str().map(str::to_owned),
                                ..Track::default()
                            }));
                        }
                        account_track(&item["song"])
                    })
                    .collect();
                playlists.push(CloudPlaylist {
                    id: playlist["id"].as_u64().filter(|&id| id != 0),
                    name: string(playlist, "name"),
                    tracks: items,
                });
            }
        },
    )?;
    let mut likes = Vec::new();
    pages(
        "/library/favorites/?omit=lyrics,synced_lyrics",
        Some(&token),
        |rows| {
            likes.extend(rows.iter().filter_map(|row| account_track(&row["song"])));
        },
    )?;
    Ok(Account {
        name: string(&profile, "display_name"),
        bio: string(&profile, "bio"),
        avatar: {
            let avatar = string(&profile, "avatar");
            let discord = string(&profile, "discord_avatar");
            let id = string(&profile, "discord_id");
            if !avatar.is_empty() {
                avatar
            } else if discord.starts_with("https://cdn.discordapp.com/avatars/") {
                discord
            } else if !discord.is_empty()
                && !id.is_empty()
                && id.bytes().all(|b| b.is_ascii_digit())
                && discord
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_')
            {
                format!("https://cdn.discordapp.com/avatars/{id}/{discord}.png?size=128")
            } else {
                String::new()
            }
        },
        playlists,
        likes,
        token,
    })
}

fn random<const N: usize>() -> io::Result<[u8; N]> {
    use windows_sys::Win32::Security::Cryptography::{
        BCRYPT_USE_SYSTEM_PREFERRED_RNG, BCryptGenRandom,
    };

    let mut bytes = [0u8; N];
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            bytes.as_mut_ptr(),
            bytes.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status < 0 {
        return Err(io::Error::other("Could not start a secure sign-in session"));
    }
    Ok(bytes)
}

fn login_nonce() -> io::Result<String> {
    Ok(format!("{:032x}", u128::from_be_bytes(random()?)))
}

fn base64url(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut text = String::new();
    for chunk in bytes.chunks(3) {
        let bits = chunk
            .iter()
            .fold(0u32, |bits, &byte| bits << 8 | u32::from(byte))
            << (8 * (3 - chunk.len()));
        for index in 0..=chunk.len() {
            text.push(DIGITS[(bits >> (18 - 6 * index) & 63) as usize] as char);
        }
    }
    text
}

/// What ties a sign-in code to this app: the SHA-256 of `verifier`, which never leaves it.
fn challenge_of(verifier: &str) -> io::Result<String> {
    use windows_sys::Win32::Security::Cryptography::{BCRYPT_SHA256_ALG_HANDLE, BCryptHash};

    let mut digest = [0u8; 32];
    let status = unsafe {
        BCryptHash(
            BCRYPT_SHA256_ALG_HANDLE,
            null(),
            0,
            verifier.as_ptr(),
            verifier.len() as u32,
            digest.as_mut_ptr(),
            digest.len() as u32,
        )
    };
    if status < 0 {
        return Err(io::Error::other("Could not start a secure sign-in session"));
    }
    Ok(base64url(&digest))
}

/// A one-time sign-in code with the verifier it was made for. Unreleased hands
/// one over when it starts Lite; the website sends the code alone.
#[derive(Deserialize)]
pub struct LoginCode {
    code: String,
    verifier: String,
}

/// Trades the code for a session of this app's own.
pub fn exchange(login: &LoginCode) -> io::Result<String> {
    let body = serde_json::to_vec(&serde_json::json!({
        "code": login.code, "verifier": login.verifier,
    }))?;
    let value: Value = http::json(
        &format!("{API}/accounts/auth/app-login/"),
        Some(&body),
        None,
    )?;
    Some(string(&value, "token"))
        .filter(|token| !token.is_empty())
        .ok_or_else(|| io::Error::other("The server sent no session"))
}

/// Ends a session on the server, so a token that's thrown away stops working.
pub fn logout(token: &str) -> io::Result<()> {
    http::transfer(
        &format!("{API}/accounts/logout/"),
        Some(b"{}"),
        Some(token),
        io::sink(),
        64 * 1024,
    )
}

/// Signs in on the website. The browser comes back with a code, never a token:
/// an address stays in its history.
pub fn login(open: impl FnOnce(&str) -> io::Result<()>) -> io::Result<String> {
    let verifier = base64url(&random::<32>()?);
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let nonce = login_nonce()?;
    open(&format!(
        "https://player.juicewrldapi.com/?app_port={port}&app_nonce={nonce}&app_challenge={}",
        challenge_of(&verifier)?
    ))?;
    let code = receive_login_code(listener, &nonce)?;
    exchange(&LoginCode { code, verifier })
}

fn receive_login_code(listener: TcpListener, nonce: &str) -> io::Result<String> {
    let start = Instant::now();
    loop {
        if start.elapsed() > Duration::from_secs(600) {
            return Err(io::Error::other("Sign-in timed out"));
        }
        let mut connection = match listener.accept() {
            Ok((connection, _)) => connection,
            Err(err) if err.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(250));
                continue;
            }
            Err(err) => return Err(err),
        };
        connection.set_read_timeout(Some(Duration::from_secs(2)))?;
        connection.set_write_timeout(Some(Duration::from_secs(2)))?;
        let mut request = String::new();
        {
            use std::io::Read;
            let mut bounded = std::io::BufReader::new((&mut connection).take(8192));
            if bounded.read_line(&mut request).is_err() {
                continue;
            }
            let mut header = Vec::new();
            loop {
                header.clear();
                match bounded.read_until(b'\n', &mut header) {
                    Ok(0) | Err(_) => {
                        request.clear();
                        break;
                    }
                    Ok(_) if header == b"\r\n" => break,
                    Ok(_) => {}
                }
            }
        }
        let callback = login_callback(&request, nonce);
        let (status, message) = match &callback {
            Some(Ok(_)) => (
                "200 OK",
                "Go back to Unreleased Lite. You can close this tab.",
            ),
            Some(Err(_)) => ("200 OK", "Sign-in was cancelled. You can close this tab."),
            None => (
                "400 Bad Request",
                "This sign-in link is invalid or has expired.",
            ),
        };
        let _ = write!(
            connection,
            "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{message}",
            message.len()
        );
        if let Some(result) = callback {
            return result;
        }
    }
}

fn login_callback(request: &str, nonce: &str) -> Option<io::Result<String>> {
    let target = request
        .strip_prefix("GET ")?
        .split_ascii_whitespace()
        .next()?;
    let ("/auth/token", query) = target.split_once('?')? else {
        return None;
    };
    let param = |key| {
        query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .find(|(name, _)| *name == key)
            .map(|(_, value)| decode(value))
    };
    if param("nonce").as_deref() != Some(nonce) {
        return None;
    }
    if ["error", "cancelled"]
        .iter()
        .any(|key| param(key).is_some_and(|value| !value.is_empty()))
    {
        return Some(Err(io::Error::other("Discord sign-in cancelled")));
    }
    param("code")
        .filter(|code| !code.is_empty() && code.bytes().all(|byte| byte.is_ascii_graphic()))
        .map(Ok)
}

fn decode(text: &str) -> String {
    let mut result = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        let digit = |b: u8| (b as char).to_digit(16).map(|v| v as u8);
        match byte {
            b'%' => match (bytes.next().and_then(digit), bytes.next().and_then(digit)) {
                (Some(a), Some(b)) => result.push(a * 16 + b),
                _ => return String::new(),
            },
            b'+' => result.push(b' '),
            _ => result.push(byte),
        }
    }
    String::from_utf8(result).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_playlist_entries_use_only_catalog_ids_or_archive_paths() {
        let mut track = Track::local(Path::new(r"C:\private\track.mp3"));
        assert!(cloud_entry(&track).is_none());
        track.id = 72;
        assert_eq!(
            cloud_entry(&track),
            Some(serde_json::json!({"song_id": 72}))
        );
        let mut archive = Track {
            path: "Mixes/A & B.mp3".into(),
            channel: Some("community".into()),
            ..Track::default()
        };
        assert_eq!(
            cloud_entry(&archive),
            Some(serde_json::json!({
                "source": "comp", "path": "Mixes/A & B.mp3", "channel": "community"
            }))
        );
        archive.path = "../private/track.mp3".into();
        assert!(cloud_entry(&archive).is_none());
    }

    #[test]
    fn website_login_callback_checks_route_nonce_and_code() {
        for invalid in [
            "GET /auth/token?nonce=old&code=example HTTP/1.1",
            "GET /auth/token?code=example HTTP/1.1",
            "GET /auth/token?nonce=current&code= HTTP/1.1",
            "GET /auth/token?nonce=current&code=bad%0D%0Aheader HTTP/1.1",
            "GET /auth/token?nonce=current&token=example HTTP/1.1",
            "GET /auth/discord/callback?nonce=current&code=example HTTP/1.1",
        ] {
            assert!(login_callback(invalid, "current").is_none());
        }
        let code = login_callback(
            "GET /auth/token?code=abc%2B123&nonce=current HTTP/1.1",
            "current",
        );
        assert_eq!(code.unwrap().unwrap(), "abc+123");
        assert!(
            login_callback(
                "GET /auth/token?nonce=current&cancelled=1 HTTP/1.1",
                "current"
            )
            .unwrap()
            .is_err()
        );
    }

    #[test]
    fn challenge_is_the_unpadded_digest_the_server_checks() {
        // The example in RFC 7636, appendix B.
        assert_eq!(
            challenge_of("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk").unwrap(),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        assert_eq!(base64url(&random::<32>().unwrap()).len(), 43);
        assert_eq!(base64url(b"ab"), "YWI");
        assert_eq!(base64url(b"a"), "YQ");
    }

    #[test]
    fn website_login_receives_code_over_loopback() {
        use std::{io::Read, net::TcpStream};

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let address = listener.local_addr().unwrap();
        let nonce = login_nonce().unwrap();
        let expected_nonce = nonce.clone();
        let receiver = std::thread::spawn(move || receive_login_code(listener, &expected_nonce));
        let browser_request = |nonce: &str| {
            let mut browser = TcpStream::connect_timeout(&address, Duration::from_secs(2)).unwrap();
            browser
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            write!(
                browser,
                "GET /auth/token?nonce={nonce}&code=example HTTP/1.1\r\nHost: {address}\r\n\r\n"
            )
            .unwrap();
            let mut response = String::new();
            browser.read_to_string(&mut response).unwrap();
            response
        };
        assert!(browser_request("expired").starts_with("HTTP/1.1 400"));
        let response = browser_request(&nonce);
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(!response.contains("example"));
        assert_eq!(receiver.join().unwrap().unwrap(), "example");
    }

    #[test]
    fn leaked_date_is_displayable_and_sorts_chronologically() {
        assert_eq!(
            leak_date("Surfaced\nJanuary 15, 2019."),
            (20190115, "January 15, 2019".into())
        );
        assert_eq!(
            leak_date("2026-12-09"),
            (20261209, "December 9, 2026".into())
        );
        assert_eq!(leak_date("Unsurfaced"), (0, String::new()));
    }

    #[test]
    #[ignore = "contacts the public API"]
    fn public_catalog_archive_community_albums_and_radio() {
        let catalog = songs().unwrap();
        assert!(catalog.len() > 1_000);
        assert!(
            catalog
                .iter()
                .any(|song| !song.path.is_empty() && song.source().is_some())
        );
        assert!(!albums().unwrap().is_empty());
        assert!(files("", "comp").unwrap().iter().any(|file| file.folder));
        assert!(
            community()
                .unwrap()
                .iter()
                .all(|edit| edit.source().is_some())
        );
        match radio() {
            Ok(station) => {
                assert!(station.track.source().unwrap().starts_with("https://"));
                assert!(station.track.category == "999 FM");
            }
            Err(error) => assert_eq!(error.to_string(), "999 FM is offline"),
        }
    }
}
