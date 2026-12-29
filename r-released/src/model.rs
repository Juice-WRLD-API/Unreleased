use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    sync::Arc,
};

pub const API: &str = "https://juicewrldapi.com/juicewrld";

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Track {
    pub id: u64,
    pub public_id: Option<u64>,
    pub title: String,
    pub artist: String,
    pub category: String,
    pub era: String,
    pub length: String,
    pub date: String,
    pub date_key: u32,
    pub artwork: String,
    pub aliases: Vec<String>,
    pub path: String,
    pub channel: Option<String>,
    pub local: bool,
    pub url: String,
    pub folder: bool,
}

impl Track {
    /// Only public archive paths can be turned into remote artwork.
    pub fn archive_audio(&self) -> Option<(&str, &str)> {
        let path = self.path.as_str();
        let channel = self
            .channel
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("comp");
        if self.local
            || self.folder
            || !matches!(channel, "comp" | "community" | "redemptionz" | "legacy")
            || path.starts_with('/')
            || path.contains(['?', '#', '\\', ':'])
            || path.split('/').any(|p| matches!(p, "" | "." | ".."))
            || !path.contains('/')
            || !audio_file(Path::new(path))
        {
            return None;
        }
        Some((path, channel))
    }

    pub fn embedded_cover(&self) -> Option<String> {
        let (path, channel) = self.archive_audio()?;
        // Query encoding keeps spaces short enough for Discord's image field.
        let path = encode(path).replace("%20", "+");
        Some(format!(
            "{API}/files/cover-art/?path={path}&channel={channel}&size=512"
        ))
    }

    pub fn cover_key(&self) -> std::borrow::Cow<'_, str> {
        if !self.artwork.is_empty() && self.artwork != "null" {
            return self.artwork.as_str().into();
        }
        self.embedded_cover().map(Into::into).unwrap_or_default()
    }

    pub fn source(&self) -> Option<String> {
        let url = if self.local {
            self.path.clone()
        } else if !self.url.is_empty() {
            self.url.clone()
        } else if !self.path.is_empty() && !self.folder {
            let mut url = format!("{API}/files/download/?path={}", encode(&self.path));
            if let Some(channel) = &self.channel {
                url.push_str(&format!("&channel={}", encode(channel)));
            }
            url
        } else {
            return None;
        };
        if self.local || url.starts_with("https://") || url.starts_with("http://") {
            Some(url)
        } else {
            None
        }
    }

    pub fn identity(&self) -> String {
        if self.id != 0 {
            return format!("song:{}", self.id);
        }
        self.source().unwrap_or_else(|| self.title.clone())
    }

    pub fn local(path: &Path) -> Self {
        Self {
            title: path
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            category: "Local".into(),
            path: path.to_string_lossy().into_owned(),
            local: true,
            ..Self::default()
        }
    }
}

pub fn encode(text: &str) -> String {
    use std::fmt::Write;
    let mut escaped = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) {
            escaped.push(char::from(byte));
        } else {
            let _ = write!(escaped, "%{byte:02X}");
        }
    }
    escaped
}

pub fn audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            [
                "mp3", "flac", "wav", "m4a", "aac", "wma", "aiff", "ogg", "opus",
            ]
            .iter()
            .any(|known| ext.eq_ignore_ascii_case(known))
        })
}

pub fn scan(root: &Path) -> io::Result<Vec<Track>> {
    let mut folders = vec![fs::read_dir(root)?];
    let mut tracks = Vec::new();
    while let Some(folder) = folders.pop() {
        for item in folder.flatten() {
            let Ok(kind) = item.file_type() else { continue };
            let path = item.path();
            // Avoid following Windows junctions or other reparse points.
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if item
                    .metadata()
                    .is_ok_and(|meta| meta.file_attributes() & 0x400 != 0)
                {
                    continue;
                }
            }
            if kind.is_dir() {
                if let Ok(children) = fs::read_dir(path) {
                    folders.push(children);
                }
            } else if kind.is_file() && audio_file(&path) {
                tracks.push(Track::local(&path));
            }
        }
    }
    tracks.sort_by_cached_key(|track| track.title.to_lowercase());
    Ok(tracks)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub library: Vec<Arc<Track>>,
    pub liked: Vec<Arc<Track>>,
    pub recent: Vec<Arc<Track>>,
    pub offline: BTreeMap<String, Arc<Track>>,
    pub playlists: BTreeMap<String, Vec<Arc<Track>>>,
    pub plays: BTreeMap<String, u64>,
    pub volume: u32,
    pub theme: usize,
    pub discord_presence: bool,
    pub gradient: bool,
    pub glass: bool,
    pub glass_cover: bool,
}

impl Default for State {
    fn default() -> Self {
        Self {
            library: Vec::new(),
            liked: Vec::new(),
            recent: Vec::new(),
            offline: BTreeMap::new(),
            playlists: BTreeMap::new(),
            plays: BTreeMap::new(),
            volume: 65,
            theme: 0,
            discord_presence: false,
            gradient: false,
            glass: false,
            glass_cover: false,
        }
    }
}

pub fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> io::Result<T> {
    Ok(serde_json::from_reader(std::io::BufReader::new(
        fs::File::open(path)?,
    ))?)
}

pub fn write_json<T: Serialize + ?Sized>(path: &Path, value: &T) -> io::Result<()> {
    use io::Write;
    let next = path.with_extension("new");
    let mut file = io::BufWriter::new(fs::File::create(&next)?);
    serde_json::to_writer(&mut file, value)?;
    file.flush()?;
    file.get_ref().sync_all()?;
    drop(file);
    fs::rename(next, path)
}

pub fn data_dir() -> io::Result<PathBuf> {
    let root = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("LOCALAPPDATA is unavailable"))?;
    let path = root.join("r-released");
    fs::create_dir_all(&path)?;
    Ok(path)
}

#[derive(Deserialize)]
pub struct Lyrics {
    pub lyrics: Option<String>,
    pub synced_lyrics: Option<String>,
}

pub fn lrc(text: &str) -> Vec<(u64, String)> {
    let mut lines = Vec::new();
    for line in text.lines() {
        let mut rest = line.trim();
        let mut stamps = Vec::new();
        while let Some(prefix) = rest.strip_prefix('[') {
            let Some((stamp, tail)) = prefix.split_once(']') else {
                break;
            };
            let Some((minutes, seconds)) = stamp.split_once(':') else {
                break;
            };
            let (Ok(minutes), Ok(seconds)) = (minutes.parse::<u64>(), seconds.parse::<f64>())
            else {
                break;
            };
            if !seconds.is_finite() || !(0.0..60.0).contains(&seconds) {
                break;
            }
            stamps.push(
                minutes
                    .saturating_mul(60_000)
                    .saturating_add((seconds * 1000.0).round() as u64),
            );
            rest = tail;
        }
        lines.extend(stamps.into_iter().map(|time| (time, rest.to_owned())));
    }
    lines.sort_by_key(|line| line.0);
    lines
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_multiple_lyric_timestamps_and_sorts_the_lines() {
        assert_eq!(
            lrc("[00:03.2][01:02.125]Hook\n[artist:test]\n[00:01.05]Intro\n[00:99]Invalid"),
            vec![
                (1050, "Intro".into()),
                (3200, "Hook".into()),
                (62125, "Hook".into())
            ],
        );
    }

    #[test]
    fn encodes_archive_paths_without_losing_unicode_or_query_characters() {
        let track = Track {
            path: "a & b/añ.mp3".into(),
            channel: Some("community".into()),
            ..Track::default()
        };
        assert_eq!(
            track.source().unwrap(),
            format!("{API}/files/download/?path=a%20%26%20b%2Fa%C3%B1.mp3&channel=community")
        );
    }
}
