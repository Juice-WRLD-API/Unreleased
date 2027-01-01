mod overview;
mod playback;
use crate::{
    NAME, audio,
    catalog::{self, Groups, Tracks},
    discord::Presence,
    http,
    media::{self, Button, MediaSession, TaskbarPreview},
    model::{self, State, Track},
    scrollbar, session,
    theme::{self, Chrome, Font, Icon, px},
    wide,
};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeSet,
    fs,
    io::{self, Read, Write},
    mem::{size_of, zeroed},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    ptr::{null, null_mut},
    sync::{Arc, mpsc},
    thread,
    time::{Duration, Instant, SystemTime},
};
use windows::Media::MediaPlaybackStatus;
use windows_sys::Win32::{
    Foundation::*,
    Graphics::Gdi::*,
    System::{Com::*, LibraryLoader::GetModuleHandleW, SystemServices::*},
    UI::{
        Controls::Dialogs::*, Controls::*, Input::KeyboardAndMouse::*, Shell::*,
        WindowsAndMessaging::*,
    },
};

const PRESENT_PAGE: u32 = WM_APP + 48;
const READY: u32 = WM_APP + 1;
const LAYOUT: u32 = WM_APP + 4;
const NAV: u16 = 100;
const GROUP: u16 = 101;
const SEARCH: u16 = 102;
const LIST: u16 = 103;
const PLAY: u16 = 110;
const PREV: u16 = 111;
const NEXT: u16 = 112;
const SHUFFLE: u16 = 113;
const REPEAT: u16 = 114;
const SEEK: u16 = 115;
const VOLUME: u16 = 116;
const LYRICS: u16 = 117;
const UP: u16 = 118;
const QUEUE: u16 = 120;
const LIKE: u16 = 121;
const DOWNLOAD: u16 = 122;
const ADD: u16 = 123;
// Popup-only commands are returned directly by TrackPopupMenu, outside WM_COMMAND.
const PLAYLIST_FIRST: u32 = 1000;
const REFRESH: u16 = 124;
const RADIO: u16 = 125;
const SIGN_IN: u16 = 126;
const OPEN_FOLDER: u16 = 127;
const IMPORT: u16 = 128;
const EXPORT: u16 = 129;
const REMOVE: u16 = 130;
const MINI: u16 = 131;
const STOP: u16 = 132;
const ADD_FILES: u16 = 133;
const SYNC: u16 = 134;
const MOVE_UP: u16 = 135;
const MOVE_DOWN: u16 = 136;
const OPEN_SELECTED: u16 = 137;
const QUIT: u16 = 138;
const TRAY: u32 = WM_APP + 3;
/// Another copy was started: come forward in its place.
const ACTIVATE: u32 = WM_APP + 49;
const TRAY_COMMAND: u16 = 139;
const NEW_PLAYLIST: u16 = 140;
const DOWNLOAD_SET: u16 = 141;
const MENU_LIBRARY: u16 = 142;
const MENU_ACCOUNT: u16 = 143;
const TAB_SONGS: u16 = 145;
const TAB_ALBUMS: u16 = 146;
const TAB_FILES: u16 = 147;
const SORT: u16 = 148;
const FILTER: u16 = 149;
const TITLE: u16 = 150;
const BRAND: u16 = 151;
const SUMMARY: u16 = 152;
const ARTIST: u16 = 153;
const STATUS: u16 = 154;
const CLOCK: u16 = 155;
const LYRIC_LINE: u16 = 156;
const NOW_LABEL: u16 = 157;
const TABLE_HEADER: u16 = 158;
const TRACK_ACTIONS: u16 = 159;
const SORT_BY_DATE: u16 = 160;
const SORT_BY_TITLE: u16 = 161;
const TOTAL: u16 = 162;
const OPEN_QUEUE: u16 = 163;
const OFFLINE_REMOVE: u16 = 164;
const OPEN_WRLD: u16 = 165;
const SIGN_OUT: u16 = 166;
const QUEUE_LIST: u16 = 167;
const DISCORD: u16 = 168;
const QUEUE_PLAY: u16 = 230;
const QUEUE_MOVE_UP: u16 = 231;
const QUEUE_MOVE_DOWN: u16 = 232;
const QUEUE_REMOVE: u16 = 233;
const CATEGORY_FIRST: u16 = 170;
const THEME_FIRST: u16 = 180;
const FILE_BACK: u16 = 175;
const FILE_FORWARD: u16 = 176;
const FILE_HOME: u16 = 177;
const ARCHIVE_FIRST: u16 = 240;
const ARCHIVES: [(&str, &str, i32); 4] = [
    ("comp", "Compilation", 94),
    ("redemptionz", "alrdywrld", 77),
    ("legacy", "Legacy", 66),
    ("community", "Community", 96),
];
const SORT_BY_TITLE_DESC: u16 = 194;
const SET_MINI: u16 = 200;
const SET_QUEUE: u16 = 201;
const SET_LYRICS: u16 = 202;
const SET_DISCORD: u16 = 203;
const SET_SHUFFLE: u16 = 204;
const SET_REPEAT: u16 = 205;
const SETTINGS_DISPLAY: u16 = 206;
const SETTINGS_THEMES: u16 = 207;
const SETTINGS_PLAYBACK: u16 = 208;
const SETTINGS_ACCOUNT: u16 = 209;
const SETTINGS_STATUS: u16 = 210;
const SET_GRADIENT: u16 = 211;
const SET_GLASS: u16 = 212;
const SETTINGS_APPEARANCE: u16 = 213;
const SWITCH_FULL: u16 = 214;
const SET_GLASS_COVER: u16 = 215;
const RADIO_PROPOSE: u16 = 220;
const RADIO_YES: u16 = 221;
const RADIO_NO: u16 = 222;
const RADIO_HEAD: u16 = 223;
const RADIO_STATUS: u16 = 224;
const BREADCRUMB: u16 = 225;
const SS_OWNERDRAW: u32 = 0x000d;
const SS_NOTIFY: u32 = 0x0100;
const SAVE: usize = 2;
const PROGRESS: usize = 1;
const SEARCH_DELAY: usize = 3;
use theme::TBM_GETPOS;
const SS_LEFTNOWORDWRAP: u32 = 0x000c;
const SS_CENTER: u32 = 0x0001;
const SS_NOPREFIX: u32 = 0x0080;

#[derive(Clone, Copy, PartialEq, Eq)]
enum TableColumn {
    Title,
    Artist,
    Era,
    Category,
    Time,
    Date,
}

impl TableColumn {
    const ALL: [Self; 6] = [
        Self::Title,
        Self::Artist,
        Self::Era,
        Self::Category,
        Self::Time,
        Self::Date,
    ];

    fn text(self, track: &Track) -> &str {
        match self {
            Self::Title => &track.title,
            Self::Artist => &track.artist,
            Self::Era => &track.era,
            Self::Category => &track.category,
            Self::Time => &track.length,
            Self::Date => &track.date,
        }
    }

    fn value(self, track: &Track, page: Page) -> Option<(u64, String)> {
        let text = self.text(track).trim();
        if !has_metadata(text) {
            return None;
        }
        match self {
            Self::Time => text
                .split(':')
                .try_fold(0u64, |total, part| {
                    total.checked_mul(60)?.checked_add(part.parse().ok()?)
                })
                .map(|seconds| (seconds, String::new())),
            Self::Date => Some((u64::from(track.date_key), text.to_lowercase())),
            Self::Category if page == Page::Stats => {
                Some((text.split_whitespace().next()?.parse().ok()?, String::new()))
            }
            _ => Some((0, text.to_lowercase())),
        }
    }
}

fn has_metadata(value: &str) -> bool {
    let value = value.trim();
    !value.is_empty() && !value.eq_ignore_ascii_case("null") && value != "--:--"
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Serialize, serde::Deserialize)]
enum Page {
    Wrld,
    Catalog,
    Community,
    Albums,
    Files,
    Local,
    Playlists,
    Offline,
    Liked,
    Recent,
    Stats,
    Collection,
    Profile,
    Settings,
}
const PAGES: [(Page, &str); 10] = [
    (Page::Wrld, "WRLD"),
    (Page::Catalog, "Discography"),
    (Page::Community, "Community"),
    (Page::Albums, "Albums"),
    (Page::Files, "Files"),
    (Page::Local, "Library"),
    (Page::Collection, "Playlists"),
    (Page::Offline, "Offline"),
    (Page::Recent, "Recently played"),
    (Page::Stats, "Wrapped"),
];
const NAV_ICONS: [u16; 10] = [
    0xe0f8, 0xe4af, 0xe1a3, 0xe498, 0xe0f0, 0xe105, 0xe2df, 0xe0b6, 0xe1f4, 0xe2a2,
];
const LIBRARY_TOOLS: u16 = 260;
const BACK_TO_LISTS: u16 = 261;
const LIBRARY_MENU: &[(u16, &str)] = &[
    (ADD_FILES, "Add audio file…"),
    (OPEN_FOLDER, "Scan local folder…"),
    (NEW_PLAYLIST, "New playlist…"),
    (IMPORT, "Import playlist…"),
    (EXPORT, "Export playlist…"),
    (DOWNLOAD_SET, "Save current playlist offline"),
    (REFRESH, "Refresh"),
    (QUIT, "Exit"),
];

const CATEGORIES: [&str; 5] = [
    "All categories",
    "Released",
    "Unreleased",
    "Unsurfaced",
    "Session",
];

fn control_icon(id: u16, label: &str) -> Option<Icon> {
    use Icon::*;
    Some(match id {
        PLAY if label == "Pause" => Pause,
        OPEN_SELECTED if label == "Open / play" => Play,
        QUEUE_PLAY => Play,
        QUEUE_MOVE_UP => Up,
        QUEUE_MOVE_DOWN => Down,
        QUEUE_REMOVE => Remove,
        PLAY => Play,
        PREV => Previous,
        NEXT => Next,
        SHUFFLE => Shuffle,
        REPEAT => Repeat,
        LYRICS => Lyrics,
        OPEN_WRLD if label == "Back from WRLD" => ChevronDown,
        OPEN_WRLD => ChevronUp,
        RADIO => Radio,
        DISCORD => Globe,
        OPEN_SELECTED | OPEN_FOLDER => Open,
        QUEUE => Queue,
        LIKE => Heart,
        ADD | NEW_PLAYLIST => Playlist,
        DOWNLOAD | DOWNLOAD_SET | EXPORT => Download,
        TAB_SONGS => Music,
        TAB_FILES => Files,
        TAB_ALBUMS => Disc,
        REFRESH | SYNC => Refresh,
        FILTER => Filter,
        SORT => Sort,
        SORT_BY_DATE => Clock,
        SORT_BY_TITLE | SORT_BY_TITLE_DESC => Sort,
        TRACK_ACTIONS => More,
        UP => Parent,
        FILE_BACK => Back,
        FILE_FORWARD => Forward,
        FILE_HOME => Home,

        SET_MINI => Expand,
        SET_QUEUE => List,
        SET_LYRICS => Lyrics,
        SET_DISCORD => Globe,
        SET_SHUFFLE => Shuffle,
        SET_REPEAT => Repeat,
        SET_GRADIENT => Info,
        SET_GLASS => Info,
        SET_GLASS_COVER => Music,
        RADIO_PROPOSE => Radio,
        RADIO_YES => Check,
        RADIO_NO => Remove,
        ADD_FILES => Music,
        MENU_LIBRARY => Person,
        LIBRARY_TOOLS | IMPORT => Files,
        BACK_TO_LISTS => Playlist,
        SIGN_IN | SIGN_OUT => Person,
        MENU_ACCOUNT | TRAY_COMMAND => Settings,
        SWITCH_FULL => Exit,
        MINI => Expand,
        OPEN_QUEUE => List,
        REMOVE | OFFLINE_REMOVE => Remove,
        STOP => Stop,
        MOVE_UP => Up,
        MOVE_DOWN => Down,
        QUIT => Exit,
        _ => return None,
    })
}

enum PlaylistChoice {
    Local(String),
    Cloud(u64, String),
    New,
}

impl PlaylistChoice {
    fn list(state: &State, account: Option<&catalog::Account>, track: &Track) -> Vec<Self> {
        let mut choices: Vec<_> = state.playlists.keys().cloned().map(Self::Local).collect();
        if let Some(account) = account
            && catalog::cloud_entry(track).is_some()
        {
            choices.extend(
                account.playlists.iter().filter_map(|list| {
                    Some(Self::Cloud(list.id?, format!("Cloud · {}", list.name)))
                }),
            );
        }
        choices.push(Self::New);
        choices
    }

    fn visual(&self) -> theme::MenuVisual<'_> {
        let (label, icon) = match self {
            Self::Local(name) => (name.as_str(), Icon::List),
            Self::Cloud(_, label) => (label.as_str(), Icon::Globe),
            Self::New => ("New playlist…", Icon::Playlist),
        };
        theme::MenuVisual {
            label,
            icon: Some(icon),
            swatch: None,
            active: false,
            arrow: false,
        }
    }
}

#[cfg(test)]
mod playlist_tests {
    use super::*;

    #[test]
    fn choices_keep_exact_names_and_cloud_ids_and_always_offer_creation() {
        let mut state = State::default();
        let file = Track::local(Path::new("track.mp3"));
        assert!(matches!(
            PlaylistChoice::list(&state, None, &file).as_slice(),
            [PlaylistChoice::New]
        ));
        state.playlists.insert("A & B".into(), Vec::new());
        state.playlists.insert("夜".into(), Vec::new());
        let account = catalog::Account {
            avatar: String::new(),
            bio: String::new(),
            name: String::new(),
            playlists: vec![catalog::CloudPlaylist {
                id: Some(70),
                name: "A & B".into(),
                tracks: Vec::new(),
            }],
            likes: Vec::new(),
            token: String::new(),
        };
        let local = PlaylistChoice::list(&state, Some(&account), &file);
        assert_eq!(local.len(), 3);
        assert_eq!(local[0].visual().label, "A & B");
        assert_eq!(local[1].visual().label, "夜");
        let song = Track {
            id: 1,
            ..Track::default()
        };
        let choices = PlaylistChoice::list(&state, Some(&account), &song);
        assert!(matches!(choices[2], PlaylistChoice::Cloud(70, _)));
        assert_eq!(choices[2].visual().label, "Cloud · A & B");
        assert!(matches!(choices[3], PlaylistChoice::New));
    }
}

enum Update {
    Catalog(Tracks, bool),
    Search(String, Tracks),
    ArchiveSearch(String, String, String, Tracks),
    Tracks(Page, Tracks),
    Files(String, String, Tracks),
    Albums(Groups),
    Local(Vec<Track>),
    Radio(catalog::Radio),
    Lyrics(String, model::Lyrics),
    Saved(String, Arc<Track>),
    Fallback(u16, PathBuf),
    AudioOpenFailed(u16, String),
    AudioPosition(u16, u64, u64),
    Session(u16, Arc<Track>),
    Account(catalog::Account, Option<String>),
    PlaylistAdded {
        token: String,
        id: u64,
        track: Arc<Track>,
        added: bool,
    },
    Preview(String, String),
    Art(String, Option<theme::Cover>),
    Error(String),
}

struct View {
    window: HWND,
    nav: HWND,
    nav_scrollbar: HWND,
    group: HWND,
    search: HWND,
    list: HWND,
    list_scrollbar: HWND,
    detail: HWND,
    queue_list: HWND,
    queue_scrollbar: HWND,
    brand: HWND,
    title: HWND,
    summary: HWND,
    artist: HWND,
    status: HWND,
    now: HWND,
    lyric: HWND,
    seek: HWND,
    volume: HWND,
    clock: HWND,
    total: HWND,
    controls: Vec<(u16, HWND)>,
    tooltip: HWND,
    header: HWND,
    breadcrumb: HWND,
    settings_display: HWND,
    settings_themes: HWND,
    settings_playback: HWND,
    settings_account: HWND,
    settings_status: HWND,
    settings_appearance: HWND,
    radio_head: HWND,
    radio_status: HWND,
    layout_key: Cell<
        Option<(
            i32,
            i32,
            bool,
            bool,
            Page,
            bool,
            [bool; 5],
            bool,
            bool,
            bool,
            bool,
            bool,
        )>,
    >,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum FileSort {
    NameAsc,
    NameDesc,
}

impl FileSort {
    fn label(self) -> &'static str {
        match self {
            Self::NameAsc => "Name A-Z",
            Self::NameDesc => "Name Z-A",
        }
    }
}
enum AudioCommand {
    Open(u16, String, u32),
    Close(Option<PathBuf>),
    Toggle,
    SetPlaying(bool),
    Seek(u16, u64),
    Volume(u32),
    Sample(u16),
}
struct App {
    ui: View,
    data: PathBuf,
    state: State,
    page: Page,
    wrld_return: Page,
    groups: Vec<String>,
    catalog: Tracks,
    server_matches: Option<(String, Tracks)>,
    community: Tracks,
    archive: Tracks,
    albums: Groups,
    channel: String,
    folder: String,
    requested_files: Option<(String, String)>,
    group: usize,
    shown: Tracks,
    visible: Vec<usize>,
    catalog_loaded: bool,
    loaded: BTreeSet<&'static str>,
    query: String,
    sort_titles: bool,
    column_sort: Option<(TableColumn, bool)>,
    metadata_columns: [bool; 5],
    has_file_rows: bool,
    queue: Tracks,
    origin: playback::Origin,
    restoring_group: bool,
    resume_at: u64,
    cursor: Option<usize>,
    current: Option<Arc<Track>>,
    audio: mpsc::Sender<AudioCommand>,
    save_tx: mpsc::Sender<State>,
    player_active: bool,
    media: Option<MediaSession>,
    taskbar: Option<TaskbarPreview>,
    discord: Presence,
    playing: bool,
    position: u64,
    duration: u64,
    sampling: bool,
    seek_preview: Option<u64>,
    pending_seek: Option<Instant>,
    audible_volume: u32,
    moving: bool,
    layout_pending: bool,
    generation: u16,
    counted: bool,
    retry: bool,
    temp_audio: Option<PathBuf>,
    shuffle: bool,
    repeat: bool,
    lyrics_open: bool,
    queue_open: bool,
    volume_wheel: i32,
    file_preview: bool,
    plain: String,
    synced: Vec<(u64, String)>,
    lyric_line: usize,
    last_clock: u64,
    last_duration: u64,
    seek_value: u64,
    mini: bool,
    tray: bool,
    account: Option<catalog::Account>,
    login_busy: bool,
    /// The full app, when that is what started Lite.
    unreleased: Option<PathBuf>,
    radio: Option<catalog::RadioState>,
    radio_busy: bool,
    radio_refresh: Instant,
    file_back: Vec<(String, String)>,
    file_forward: Vec<(String, String)>,
    file_sort: FileSort,
    rng: u64,
    tx: mpsc::Sender<Update>,
    rx: mpsc::Receiver<Update>,
}

thread_local! {
    static APP: RefCell<Option<App>> = const { RefCell::new(None) };
    static DISPLAY_ROWS: RefCell<Tracks> = const { RefCell::new(Vec::new()) };
    static QUEUE_ROWS: RefCell<Tracks> = const { RefCell::new(Vec::new()) };
    static QUEUE_PLAYING: Cell<Option<usize>> = const { Cell::new(None) };
    static TABLE_COLUMNS: Cell<[i32; 6]> = const { Cell::new([330, 104, 136, 91, 57, 104]) };
    static TABLE_SORT: Cell<Option<(usize, bool)>> = const { Cell::new(None) };
    static ACTIVE_ARCHIVE: Cell<Option<usize>> = const { Cell::new(Some(0)) };
    static ACTIVE_TAB: Cell<u16> = const { Cell::new(TAB_SONGS) };
}

/// How Unreleased starts Lite (`electron/liteVersion.js`).
#[derive(Default)]
pub struct Launch {
    /// Only bring a running copy forward; exit code 1 when there is none.
    pub activate: bool,
    /// A sign-in code is waiting on stdin. Not an argument: every program of
    /// this user can read those.
    handoff: bool,
    unreleased: Option<PathBuf>,
}

impl Launch {
    pub fn from_args(args: impl Iterator<Item = std::ffi::OsString>) -> Self {
        let mut launch = Self::default();
        for arg in args {
            match arg.to_str() {
                Some("--activate") => launch.activate = true,
                Some("--handoff") => launch.handoff = true,
                Some(arg) => {
                    if let Some(path) = arg.strip_prefix("--unreleased=") {
                        launch.unreleased = Some(PathBuf::from(path)).filter(|path| path.is_file());
                    }
                }
                None => {}
            }
        }
        launch
    }
}

const WINDOW_CLASS: &str = "r-released.main";

/// Brings the running copy forward, out of the tray too. False when there is none.
pub fn activate() -> bool {
    unsafe {
        let window = FindWindowW(wide(WINDOW_CLASS).as_ptr(), null());
        if window.is_null() {
            return false;
        }
        let mut process = 0;
        GetWindowThreadProcessId(window, &mut process);
        AllowSetForegroundWindow(process);
        PostMessageW(window, ACTIVATE, 0, 0) != 0
    }
}

/// False when Lite could not run.
pub fn run(launch: Launch) -> bool {
    theme::initialize_dpi();
    let unreleased = launch.unreleased.clone();
    unsafe {
        if unreleased.is_some() {
            // The same taskbar button as the app that was pinned.
            SetCurrentProcessExplicitAppUserModelID(wide("Unreleased").as_ptr());
        }
        let com = CoInitializeEx(null(), COINIT_APARTMENTTHREADED as u32);
        let result = if com < 0 {
            Err(io::Error::other("Windows COM initialization failed"))
        } else {
            run_window(launch)
        };
        if let Err(error) = &result {
            let Some(unreleased) = unreleased else {
                alert(null_mut(), &error.to_string());
                return false;
            };
            // Unreleased opens Lite every time, so it must not end here.
            alert(
                null_mut(),
                &format!("{NAME} could not start: {error}.\n\nUnreleased opens instead."),
            );
            if let Err(error) = open_unreleased(&unreleased) {
                alert(null_mut(), &format!("Could not open Unreleased: {error}"));
            }
            return false;
        }
        CoUninitialize();
    }
    true
}

/// Opens the full app, which stops opening Lite from then on.
fn open_unreleased(path: &Path) -> io::Result<()> {
    Command::new(path)
        .arg("--full-version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
}

/// The lock that keeps Lite to one copy. False when a running copy came forward.
fn lock_instance(lock: &fs::File) -> io::Result<bool> {
    // The other copy may be on its way out, or not have its window yet.
    for _ in 0..50 {
        if lock.try_lock().is_ok() {
            return Ok(true);
        }
        if activate() {
            return Ok(false);
        }
        thread::sleep(Duration::from_millis(100));
    }
    Err(io::Error::other(format!("{NAME} is already running")))
}

unsafe fn run_window(launch: Launch) -> io::Result<()> {
    unsafe {
        let dir = model::data_dir()?;
        let instance_lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join("instance.lock"))?;
        if !lock_instance(&instance_lock)? {
            return Ok(());
        }
        // Left behind by a copy that never got to close. If that keeps
        // happening, this is the way back to the full app.
        let running = dir.join("running");
        if running.exists()
            && let Some(unreleased) = &launch.unreleased
            && MessageBoxW(
                null_mut(),
                wide("Unreleased Lite did not close properly last time.\n\nOpen the full version instead?").as_ptr(),
                wide(NAME).as_ptr(),
                MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND,
            ) == IDYES
        {
            let _ = fs::remove_file(&running);
            return open_unreleased(unreleased);
        }
        let _ = fs::write(&running, []);
        let state_path = dir.join("state.json");
        let (mut state, warning) = match model::read_json(&state_path) {
            Ok(state) => (state, None),
            Err(err) if err.kind() == io::ErrorKind::NotFound => (State::default(), None),
            Err(_) => {
                let backup = dir.join(format!("state-recovery-{}.json", stamp()));
                fs::rename(&state_path, &backup)?;
                (
                    State::default(),
                    Some(format!(
                        "Recovered unreadable settings to {}",
                        backup.display()
                    )),
                )
            }
        };
        state.theme = theme::set_theme(state.theme);
        InitCommonControlsEx(&INITCOMMONCONTROLSEX {
            dwSize: size_of::<INITCOMMONCONTROLSEX>() as u32,
            dwICC: ICC_LISTVIEW_CLASSES | ICC_BAR_CLASSES,
        });
        TaskbarPreview::register_message();
        let instance = GetModuleHandleW(null());
        let name = wide(WINDOW_CLASS);
        let window_class = WNDCLASSW {
            style: CS_DBLCLKS | CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            lpszClassName: name.as_ptr(),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hIcon: theme::app_icon(1),
            hbrBackground: null_mut(),
            ..zeroed()
        };
        if RegisterClassW(&window_class) == 0 {
            return Err(io::Error::last_os_error());
        }
        let window = CreateWindowExW(
            WS_EX_COMPOSITED,
            name.as_ptr(),
            wide(NAME).as_ptr(),
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            px(1260),
            px(800),
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        if window.is_null() {
            return Err(io::Error::last_os_error());
        }
        theme::update_window_dpi(window);
        theme::set_gradient(state.gradient);
        theme::dark_caption(window);
        if state.glass {
            theme::set_glass(true, window);
        }
        theme::set_cover_tint(state.glass_cover);
        SendMessageW(
            window,
            WM_SETICON,
            ICON_SMALL as usize,
            theme::app_icon(0) as isize,
        );
        SendMessageW(
            window,
            WM_SETICON,
            ICON_BIG as usize,
            theme::app_icon(1) as isize,
        );
        let ui = View::new(window);
        let (tx, rx) = mpsc::channel();
        let (art_send, art_receive) = theme::art_requests();
        let art_updates = tx.clone();
        let art_window = window as usize;
        if thread::Builder::new()
            .name("r-released-art".into())
            .spawn(move || {
                while let Some(path) = art_receive.next() {
                    let image = theme::load_cover(&path).ok();
                    if art_updates.send(Update::Art(path, image)).is_err() {
                        break;
                    }
                    PostMessageW(art_window as HWND, READY, 0, 0);
                }
            })
            .is_ok()
        {
            theme::init_art(art_send);
        }
        let audio = audio_thread(window, tx.clone())?;
        let (save_tx, save_rx) = mpsc::channel();
        let save_updates = tx.clone();
        let address = window as usize;
        let saver = thread::Builder::new()
            .name("r-released-save".into())
            .spawn(move || {
                while let Ok(state) = save_rx.recv() {
                    let latest = save_rx.try_iter().last().unwrap_or(state);
                    if let Err(error) = model::write_json(&state_path, &latest) {
                        let message = format!("Settings could not be saved · {error}");
                        if save_updates.send(Update::Error(message)).is_ok() {
                            PostMessageW(address as HWND, READY, 0, 0);
                        }
                    }
                }
            })?;
        let mut app = App {
            ui,
            data: dir,
            state,
            page: Page::Catalog,
            wrld_return: Page::Catalog,
            groups: Vec::new(),
            catalog: Vec::new(),
            server_matches: None,
            community: Vec::new(),
            archive: Vec::new(),
            albums: Vec::new(),
            channel: "comp".into(),
            folder: String::new(),
            requested_files: None,
            group: 0,
            shown: Vec::new(),
            visible: Vec::new(),
            catalog_loaded: false,
            loaded: BTreeSet::new(),
            query: String::new(),
            sort_titles: false,
            column_sort: None,
            metadata_columns: [false; 5],
            has_file_rows: false,
            queue: Vec::new(),
            origin: playback::Origin::new(Page::Catalog),
            restoring_group: false,
            resume_at: 0,
            cursor: None,
            current: None,
            audio,
            save_tx,
            player_active: false,
            media: None,
            taskbar: None,
            discord: Presence::default(),
            playing: false,
            position: 0,
            duration: 0,
            sampling: false,
            seek_preview: None,
            pending_seek: None,
            audible_volume: 65,
            moving: false,
            layout_pending: false,
            generation: 0,
            counted: false,
            retry: false,
            temp_audio: None,
            shuffle: false,
            repeat: false,
            lyrics_open: false,
            queue_open: false,
            volume_wheel: 0,
            file_preview: false,
            plain: String::new(),
            synced: Vec::new(),
            lyric_line: usize::MAX,
            last_clock: u64::MAX,
            last_duration: u64::MAX,
            seek_value: u64::MAX,
            mini: false,
            tray: false,
            account: None,
            login_busy: false,
            unreleased: launch.unreleased,
            radio: None,
            radio_busy: false,
            radio_refresh: Instant::now(),
            file_back: Vec::new(),
            file_forward: Vec::new(),
            file_sort: FileSort::NameAsc,
            rng: stamp() as u64 | 1,
            tx,
            rx,
        };
        SendMessageW(
            app.ui.volume,
            TBM_SETPOS,
            1,
            app.state.volume.min(100) as isize,
        );
        app.restore_playback();
        if launch.handoff {
            app.accept_handoff();
        } else {
            app.restore_account();
        }
        if let Some(warning) = warning {
            app.status(&warning);
        }
        app.layout();
        APP.with(|slot| slot.replace(Some(app)));
        DragAcceptFiles(window, 1);
        ShowWindow(window, SW_SHOWMAXIMIZED);
        if IsZoomed(window) == 0 {
            ShowWindow(window, SW_SHOWMAXIMIZED);
        }
        let mut msg: MSG = zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            let handled = if matches!(msg.message, WM_KEYDOWN | WM_MOUSEWHEEL) {
                APP.with(|slot| {
                    let Ok(mut app) = slot.try_borrow_mut() else {
                        return false;
                    };
                    app.as_mut().is_some_and(|app| match msg.message {
                        WM_KEYDOWN => app.key(msg.wParam as u16),
                        WM_MOUSEWHEEL => app.volume_wheel(msg.wParam, msg.lParam),
                        _ => false,
                    })
                })
            } else {
                false
            };
            let dialog_key = (WM_KEYFIRST..=WM_KEYLAST).contains(&msg.message);
            if !handled && (!dialog_key || IsDialogMessageW(window, &msg) == 0) {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        APP.with(|slot| slot.replace(None));
        let _ = saver.join();
        let _ = fs::remove_file(&running);
        Ok(())
    }
}

unsafe extern "system" fn window_proc(window: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if msg == WM_DESTROY {
        unsafe {
            PostQuitMessage(0);
        }
        return 0;
    }
    if msg == PRESENT_PAGE {
        // Re-enable outside the mutable App borrow. Windows can synchronously
        // paint here, and the overview needs read access to the updated state.
        unsafe {
            SendMessageW(window, WM_SETREDRAW, 1, 0);
            RedrawWindow(
                window,
                null(),
                null_mut(),
                RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
            );
        }
        return 0;
    }
    if msg == WM_PAINT {
        theme::paint(window, |dc, rect| {
            APP.with(|slot| {
                if let Ok(app) = slot.try_borrow() {
                    if let Some(app) = app.as_ref() {
                        overview::paint(app, dc, rect);
                    }
                }
            })
        });
        return 0;
    }
    if msg == WM_ERASEBKGND {
        return 1;
    }
    if msg == WM_MEASUREITEM && l != 0 {
        let measure = unsafe { &mut *(l as *mut MEASUREITEMSTRUCT) };
        if measure.CtlType == ODT_MENU && measure.itemData != 0 {
            let visual = unsafe { &*(measure.itemData as *const theme::MenuVisual<'_>) };
            measure.itemWidth =
                px((visual.label.chars().count() as i32 * 7 + 50).clamp(144, 360)) as u32;
            measure.itemHeight = px(31) as u32;
            return 1;
        }
    }
    if msg == WM_DRAWITEM && l != 0 {
        let item = unsafe { &*(l as *const DRAWITEMSTRUCT) };
        if item.CtlType == ODT_MENU && item.itemData != 0 {
            let visual = unsafe { &*(item.itemData as *const theme::MenuVisual<'_>) };
            theme::paint_menu(item, visual);
            return 1;
        }
        match item.CtlID as u16 {
            LIST => draw_track_row(item),
            QUEUE_LIST => draw_queue_row(item),
            TABLE_HEADER => {
                let files = ACTIVE_TAB.with(Cell::get) == TAB_FILES;
                theme::table_header(
                    item,
                    TABLE_COLUMNS.with(Cell::get),
                    TABLE_SORT.with(Cell::get),
                    !files,
                )
            }
            BREADCRUMB => theme::paint_breadcrumbs(item, &get(item.hwndItem)),
            id if (ARCHIVE_FIRST..ARCHIVE_FIRST + ARCHIVES.len() as u16).contains(&id) => {
                let index = (id - ARCHIVE_FIRST) as usize;
                theme::paint_archive_tab(
                    item,
                    ARCHIVES[index].1,
                    ACTIVE_ARCHIVE.with(Cell::get) == Some(index),
                );
            }
            SET_GLASS_COVER => theme::paint_theme_button(
                item,
                "Cover Tint",
                theme::cover_theme_swatch(),
                theme::cover_theme_selected(),
            ),
            id if (THEME_FIRST..THEME_FIRST + theme::THEMES.len() as u16).contains(&id) => {
                let index = (id - THEME_FIRST) as usize;
                theme::paint_theme_button(
                    item,
                    theme::THEMES[index].0,
                    theme::theme_color(index),
                    theme::fixed_theme_selected(index),
                );
            }
            NAV => {
                if let Some((_, name)) = PAGES.get(item.itemID as usize) {
                    theme::paint_nav(
                        item,
                        name,
                        NAV_ICONS[item.itemID as usize],
                        scrollbar::row_hovered(item.hwndItem, item.itemID as usize),
                    );
                } else {
                    theme::fill(item.hDC, item.rcItem, theme::side());
                }
            }
            GROUP => {
                let mut text = [0u16; 256];
                if item.itemID != u32::MAX {
                    let length = unsafe {
                        SendMessageW(item.hwndItem, CB_GETLBTEXTLEN, item.itemID as usize, 0)
                    };
                    if (0..text.len() as isize).contains(&length) {
                        unsafe {
                            SendMessageW(
                                item.hwndItem,
                                CB_GETLBTEXT,
                                item.itemID as usize,
                                text.as_mut_ptr() as isize,
                            );
                        }
                    }
                }
                let end = text
                    .iter()
                    .position(|&value| value == 0)
                    .unwrap_or(text.len());
                theme::paint_combo(item, &String::from_utf16_lossy(&text[..end]));
            }
            MENU_LIBRARY | MENU_ACCOUNT => overview::footer(item, get(item.hwndItem).as_str()),
            id if item.CtlType == ODT_BUTTON => {
                let primary = id == PLAY || ACTIVE_TAB.with(Cell::get) == id;
                let value = get(item.hwndItem);
                let transport = matches!(id, PREV | PLAY | NEXT | SHUFFLE | REPEAT);
                let utility = matches!(id, RADIO | OPEN_QUEUE | MINI | OPEN_WRLD);
                let file_nav = matches!(id, FILE_BACK | FILE_FORWARD | FILE_HOME | UP);
                let icon = control_icon(id, &value);
                theme::paint_button(
                    item,
                    &value,
                    theme::ButtonStyle {
                        primary,
                        icon,
                        icon_only: matches!(
                            id,
                            PREV | PLAY
                                | NEXT
                                | SHUFFLE
                                | REPEAT
                                | OPEN_WRLD
                                | RADIO
                                | OPEN_QUEUE
                                | MINI
                                | TRACK_ACTIONS
                        ),
                        toggled: matches!(
                            (id, value.as_str()),
                            (SHUFFLE, "Shuffle: on")
                                | (REPEAT, "Repeat: one")
                                | (OPEN_QUEUE, "Hide queue")
                        ) || (id == FILTER && value != "Filter" && value != "All types")
                            || (matches!(
                                id,
                                SET_MINI
                                    | SET_QUEUE
                                    | SET_LYRICS
                                    | SET_DISCORD
                                    | SET_SHUFFLE
                                    | SET_REPEAT
                                    | SET_GRADIENT
                                    | SET_GLASS
                                    | SET_GLASS_COVER
                            ) && value.ends_with(": on")),
                        bare: transport || utility || file_nav,
                    },
                );
            }
            _ => return unsafe { DefWindowProcW(window, msg, w, l) },
        }
        return 1;
    }
    if matches!(
        msg,
        WM_CTLCOLORSTATIC | WM_CTLCOLOREDIT | WM_CTLCOLORLISTBOX
    ) {
        unsafe {
            let id = GetDlgCtrlID(l as HWND) as u16;
            let dc = w as HDC;
            if msg == WM_CTLCOLOREDIT && (id == SEARCH || id == 0) {
                // Search and lyrics/detail edits are transparent so the composited
                // backdrop and glass field remain visible behind their text.
                SetBkMode(dc, TRANSPARENT as i32);
                SetTextColor(dc, theme::text());
                return GetStockObject(NULL_BRUSH) as isize;
            }
            if msg == WM_CTLCOLORLISTBOX
                && matches!(id, NAV | LIST | QUEUE_LIST)
                && (theme::glass_enabled() || theme::gradient_enabled())
            {
                // Owner-drawn lists paint every row (and the empty area via their
                // backdrop hook), so a hollow brush keeps the composited scene and
                // glass panels visible through them. Without this an empty list
                // falls back to a flat opaque rectangle.
                SetBkMode(dc, TRANSPARENT as i32);
                SetTextColor(dc, theme::text());
                return GetStockObject(NULL_BRUSH) as isize;
            }
            let color = if msg == WM_CTLCOLOREDIT || id == 0 || matches!(id, GROUP | QUEUE_LIST) {
                theme::field()
            } else if id == BRAND || id == NAV {
                theme::side()
            } else if matches!(
                id,
                ARTIST | CLOCK | LYRIC_LINE | NOW_LABEL | RADIO_HEAD | RADIO_STATUS | TOTAL
            ) {
                theme::panel()
            } else {
                theme::bg()
            };
            SetBkColor(dc, color);
            SetTextColor(
                dc,
                if matches!(
                    id,
                    SUMMARY
                        | ARTIST
                        | CLOCK
                        | STATUS
                        | LYRIC_LINE
                        | TOTAL
                        | SETTINGS_STATUS
                        | RADIO_STATUS
                ) {
                    theme::muted()
                } else if matches!(
                    id,
                    SETTINGS_DISPLAY
                        | SETTINGS_THEMES
                        | SETTINGS_PLAYBACK
                        | SETTINGS_ACCOUNT
                        | SETTINGS_APPEARANCE
                        | RADIO_HEAD
                ) {
                    theme::accent()
                } else {
                    theme::text()
                },
            );
            return theme::brush(color) as isize;
        }
    }
    if msg == WM_NOTIFY && l != 0 {
        let header = unsafe { &*(l as *const NMHDR) };
        if header.code == TTN_GETDISPINFOW {
            let info = unsafe { &mut *(l as *mut NMTTDISPINFOW) };
            let text = get(info.hdr.idFrom as HWND);
            info.szText.fill(0);
            for (slot, ch) in info.szText.iter_mut().take(79).zip(text.encode_utf16()) {
                *slot = ch;
            }
            info.lpszText = info.szText.as_mut_ptr();
            return 0;
        }
    }
    let handled = APP.with(|slot| {
        let Ok(mut app) = slot.try_borrow_mut() else {
            return None;
        };
        let app = app.as_mut()?;
        unsafe {
            match msg {
                WM_SIZE => {
                    if !app.layout_pending {
                        app.layout_pending = PostMessageW(window, LAYOUT, 0, 0) != 0;
                    }
                }
                LAYOUT => {
                    app.layout_pending = false;
                    app.layout();
                }
                WM_ENTERSIZEMOVE => app.moving = true,
                WM_EXITSIZEMOVE => {
                    app.moving = false;
                    app.ui.layout_key.set(None);
                    app.layout();
                    if app.player_active {
                        app.render_progress();
                    }
                }
                WM_GETMINMAXINFO => {
                    let info = &mut *(l as *mut MINMAXINFO);
                    info.ptMinTrackSize = POINT {
                        x: px(if app.mini { 670 } else { 820 }),
                        y: px(if app.mini { 205 } else { 505 }),
                    };
                }
                WM_DPICHANGED if l != 0 => {
                    theme::set_dpi(w as u16 as u32);
                    let rect = &*(l as *const RECT);
                    app.ui.apply_dpi();
                    app.ui.layout_key.set(None);
                    SetWindowPos(
                        window,
                        null_mut(),
                        rect.left,
                        rect.top,
                        rect.right - rect.left,
                        rect.bottom - rect.top,
                        SWP_NOZORDER | SWP_NOACTIVATE,
                    );
                    app.layout();
                }
                msg if TaskbarPreview::is_created_message(msg) => {
                    if app.taskbar.is_none() {
                        app.taskbar = TaskbarPreview::new(window).ok();
                    }
                    if let Some(taskbar) = &app.taskbar {
                        taskbar.reset();
                    }
                    app.media_navigation();
                }
                WM_COMMAND => {
                    let id = w as u16;
                    let code = (w >> 16) as u16;
                    if u32::from(code) == THBN_CLICKED {
                        match id {
                            TaskbarPreview::PREVIOUS => app.skip(-1),
                            TaskbarPreview::PLAY_PAUSE => app.play_pause(),
                            TaskbarPreview::NEXT => app.skip(1),
                            _ => return None,
                        }
                    } else {
                        app.command(id, code);
                    }
                    app.media_navigation();
                }
                media::COMMAND => {
                    match w {
                        w if w == Button::Play as usize => app.set_playing(true),
                        w if w == Button::Pause as usize => app.set_playing(false),
                        w if w == Button::Stop as usize => app.stop(),
                        w if w == Button::Next as usize => app.skip(1),
                        w if w == Button::Previous as usize => app.skip(-1),
                        _ => return None,
                    }
                    app.media_navigation();
                }
                WM_LBUTTONUP if theme::over_volume_icon(screen_point(l as u32)) => {
                    app.apply_volume(if app.state.volume == 0 {
                        app.audible_volume
                    } else {
                        0
                    });
                }
                WM_LBUTTONUP if overview::active(app) => overview::click(app, l),
                WM_MOUSEMOVE if overview::active(app) => overview::hover(app, l),
                WM_MOUSEWHEEL if overview::active(app) => overview::wheel(app, w),
                WM_CONTEXTMENU if w == app.ui.list as usize => app.table_context(l),
                WM_CONTEXTMENU if w == app.ui.queue_list as usize => app.queue_context(l),
                WM_HSCROLL => app.scroll(w as u16, l as HWND),
                WM_APPCOMMAND => {
                    match ((l >> 16) & 0xfff) as u32 {
                        APPCOMMAND_MEDIA_NEXTTRACK => app.skip(1),
                        APPCOMMAND_MEDIA_PREVIOUSTRACK => app.skip(-1),
                        APPCOMMAND_MEDIA_STOP => app.stop(),
                        APPCOMMAND_MEDIA_PLAY_PAUSE => app.play_pause(),
                        APPCOMMAND_MEDIA_PLAY => app.set_playing(true),
                        APPCOMMAND_MEDIA_PAUSE => app.set_playing(false),
                        _ => return None,
                    }
                    return Some(1);
                }
                WM_DROPFILES => app.dropped(w as HDROP),
                WM_TIMER => match w {
                    SAVE => {
                        KillTimer(window, SAVE);
                        app.save();
                    }
                    SEARCH_DELAY => {
                        KillTimer(window, SEARCH_DELAY);
                        app.filter();
                    }
                    PROGRESS => app.progress(),
                    _ => {}
                },
                READY => {
                    for _ in 0..24 {
                        let Ok(update) = app.rx.try_recv() else {
                            return Some(0);
                        };
                        app.update(update);
                    }
                    PostMessageW(window, READY, 0, 0);
                }
                audio::EVENT => app.audio_event(w, l),
                TRAY => {
                    if l as u32 == WM_LBUTTONUP {
                        app.toggle_tray();
                    }
                    if l as u32 == WM_RBUTTONUP {
                        app.tray_menu();
                    }
                }
                WM_CLOSE => app.quit(),
                ACTIVATE => {
                    if app.tray {
                        app.toggle_tray();
                    } else {
                        if IsIconic(window) != 0 {
                            ShowWindow(window, SW_RESTORE);
                        }
                        SetForegroundWindow(window);
                    }
                }
                // Windows is shutting down, and no WM_CLOSE comes.
                WM_ENDSESSION if w != 0 => {
                    let _ = app.save_playback();
                    app.save();
                    let _ = fs::remove_file(app.data.join("running"));
                }
                _ => return None,
            }
        }
        Some(0)
    });
    handled.unwrap_or_else(|| unsafe { DefWindowProcW(window, msg, w, l) })
}

fn screen_point(packed: u32) -> POINT {
    POINT {
        x: packed as i16 as i32,
        y: (packed >> 16) as i16 as i32,
    }
}

fn draw_queue_row(item: &DRAWITEMSTRUCT) {
    let index = item.itemID as usize;
    let active = QUEUE_PLAYING.with(Cell::get) == Some(index);
    let selected = item.itemState & ODS_SELECTED as u32 != 0;
    let hovered = scrollbar::row_hovered(item.hwndItem, index);
    let dc = item.hDC;
    let bounds = item.rcItem;
    theme::backdrop_child(dc, item.hwndItem, bounds);
    theme::paint_row(dc, bounds, selected, hovered, index % 2 == 1);
    QUEUE_ROWS.with(|rows| {
        if let Some(track) = rows.borrow().get(index) {
            theme::label(
                dc,
                theme::area(
                    bounds.left + px(9),
                    bounds.top,
                    bounds.right - px(7),
                    bounds.bottom,
                ),
                &track.title,
                if active { Font::Medium } else { Font::Body },
                if active {
                    theme::accent()
                } else {
                    theme::text()
                },
                DT_LEFT,
            );
        }
    });
}

fn draw_track_row(item: &DRAWITEMSTRUCT) {
    let index = item.itemID as usize;
    let row = item.rcItem;
    let dc = item.hDC;
    theme::backdrop_child(dc, item.hwndItem, row);
    DISPLAY_ROWS.with(|rows| {
        let rows = rows.borrow();
        let Some(track) = rows.get(index) else {
            return;
        };
        let widths = TABLE_COLUMNS.with(Cell::get);
        let selected = item.itemState & ODS_SELECTED as u32 != 0;
        let hovered = scrollbar::row_hovered(item.hwndItem, index);
        theme::paint_row(dc, row, selected, hovered, index % 2 == 1);
        let y = (row.top + row.bottom) / 2 - px(16);
        let art = theme::area(row.left + px(8), y, row.left + px(40), y + px(32));
        if track.folder {
            theme::rounded(dc, art, theme::field(), 7);
            theme::draw_icon(dc, art, theme::Icon::Files, theme::accent(), 15);
        } else {
            theme::cover(dc, art, &track.cover_key(), &track.era);
        }
        let side = row.left + widths[0];
        let mut aliases = track
            .aliases
            .iter()
            .filter(|alias| !alias.eq_ignore_ascii_case(&track.title));
        if let Some(alias) = aliases.next() {
            let description = if let Some(second) = aliases.next() {
                format!("{alias} · {second}")
            } else {
                alias.clone()
            };
            theme::label(
                dc,
                theme::area(
                    row.left + px(51),
                    row.top + px(4),
                    side - px(8),
                    row.top + px(23),
                ),
                &track.title,
                Font::Medium,
                theme::text(),
                DT_LEFT,
            );
            theme::label(
                dc,
                theme::area(
                    row.left + px(51),
                    row.top + px(22),
                    side - px(8),
                    row.bottom - px(3),
                ),
                &description,
                Font::Small,
                theme::muted(),
                DT_LEFT,
            );
        } else {
            theme::label(
                dc,
                theme::area(row.left + px(51), row.top, side - px(8), row.bottom),
                &track.title,
                Font::Medium,
                theme::text(),
                DT_LEFT,
            );
        }
        if track.folder {
            return;
        }
        let mut x = side;
        for (index, (width, value)) in widths
            .into_iter()
            .skip(1)
            .zip([
                &track.artist,
                &track.era,
                &track.category,
                &track.length,
                &track.date,
            ])
            .enumerate()
        {
            if width > 0 && has_metadata(value) {
                let rect = theme::area(x + px(7), row.top, x + width - 6, row.bottom);
                if index == 2 {
                    theme::badge(dc, rect, value);
                } else {
                    theme::label(dc, rect, value, Font::Small, theme::muted(), DT_LEFT);
                }
            }
            x += width;
        }
    })
}

impl View {
    unsafe fn new(window: HWND) -> Self {
        unsafe {
            let nav = child(
                window,
                "LISTBOX",
                "",
                NAV,
                (LBS_OWNERDRAWFIXED | LBS_HASSTRINGS | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT) as u32
                    | WS_TABSTOP,
                0,
            );
            for (_, label) in PAGES {
                SendMessageW(nav, LB_ADDSTRING, 0, wide(label).as_ptr() as isize);
            }
            SendMessageW(nav, LB_SETITEMHEIGHT, 0, px(34) as isize);
            SendMessageW(nav, LB_SETCURSEL, 0, 0);
            let nav_scrollbar = scrollbar::attach(window, nav);
            theme::hook_backdrop(nav);
            let group = child(
                window,
                "COMBOBOX",
                "",
                GROUP,
                (CBS_DROPDOWNLIST | CBS_HASSTRINGS | CBS_OWNERDRAWFIXED) as u32
                    | WS_TABSTOP
                    | WS_VSCROLL,
                0,
            );
            SendMessageW(group, CB_SETITEMHEIGHT, usize::MAX, px(25) as isize);
            SendMessageW(group, CB_SETITEMHEIGHT, 0, px(27) as isize);
            let search = child(
                window,
                "EDIT",
                "",
                SEARCH,
                ES_AUTOHSCROLL as u32 | WS_TABSTOP,
                0,
            );
            theme::hook_search(search);
            theme::hook_combo(group);
            theme::hook_hover(group);
            let header = child(
                window,
                "STATIC",
                "",
                TABLE_HEADER,
                SS_OWNERDRAW | SS_NOTIFY,
                0,
            );
            let breadcrumb = child(
                window,
                "STATIC",
                "Root",
                BREADCRUMB,
                SS_OWNERDRAW | SS_NOTIFY | SS_NOPREFIX,
                0,
            );
            theme::apply_font(breadcrumb, Font::Small);
            theme::hook_backdrop(header);
            theme::hook_backdrop(breadcrumb);
            let list = child(
                window,
                "LISTBOX",
                "",
                LIST,
                (LBS_OWNERDRAWFIXED | LBS_HASSTRINGS | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT) as u32
                    | WS_TABSTOP,
                0,
            );
            SendMessageW(list, LB_SETITEMHEIGHT, 0, px(43) as isize);
            theme::hook_backdrop(list);
            let list_scrollbar = scrollbar::attach(window, list);
            let detail = child(
                window,
                "EDIT",
                "",
                0,
                (ES_READONLY | ES_MULTILINE | ES_AUTOVSCROLL) as u32 | WS_VSCROLL | WS_TABSTOP,
                0,
            );
            theme::hook_scene_edit(detail);
            let queue_list = child(
                window,
                "LISTBOX",
                "",
                QUEUE_LIST,
                (LBS_OWNERDRAWFIXED | LBS_HASSTRINGS | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT) as u32
                    | WS_TABSTOP,
                0,
            );
            SendMessageW(queue_list, LB_SETITEMHEIGHT, 0, px(32) as isize);
            theme::hook_backdrop(queue_list);
            let queue_scrollbar = scrollbar::attach(window, queue_list);
            let text = |id, value, role, flags: u32| {
                let hwnd = child(window, "STATIC", value, id, flags | SS_NOPREFIX, 0);
                theme::apply_font(hwnd, role);
                theme::hook_text(hwnd);
                hwnd
            };
            let brand = child(window, "STATIC", NAME, BRAND, SS_CENTER | SS_NOPREFIX, 0);
            theme::apply_font(brand, Font::Brand);
            theme::hook_text(brand);
            let title = text(TITLE, "Discography", Font::Title, SS_LEFTNOWORDWRAP);
            let summary = text(SUMMARY, "", Font::Small, SS_LEFTNOWORDWRAP);
            let status = text(STATUS, "", Font::Small, SS_LEFTNOWORDWRAP);
            let now = text(NOW_LABEL, "Not playing", Font::Medium, SS_LEFTNOWORDWRAP);
            let artist = text(
                ARTIST,
                "Select a track to play",
                Font::Small,
                SS_LEFTNOWORDWRAP,
            );
            let lyric = text(LYRIC_LINE, "", Font::Small, SS_LEFTNOWORDWRAP);
            let clock = text(CLOCK, "0:00", Font::Small, 0x0002);
            let total = text(TOTAL, "0:00", Font::Small, SS_LEFTNOWORDWRAP);
            let settings_display =
                text(SETTINGS_DISPLAY, "Display", Font::Medium, SS_LEFTNOWORDWRAP);
            let settings_themes = text(SETTINGS_THEMES, "Theme", Font::Medium, SS_LEFTNOWORDWRAP);
            let settings_playback = text(
                SETTINGS_PLAYBACK,
                "Playback",
                Font::Medium,
                SS_LEFTNOWORDWRAP,
            );
            let settings_account =
                text(SETTINGS_ACCOUNT, "Account", Font::Medium, SS_LEFTNOWORDWRAP);
            let settings_status = text(SETTINGS_STATUS, "", Font::Small, SS_LEFTNOWORDWRAP);
            let settings_appearance = text(
                SETTINGS_APPEARANCE,
                "Appearance",
                Font::Medium,
                SS_LEFTNOWORDWRAP,
            );
            let radio_head = text(RADIO_HEAD, "999 FM", Font::Medium, SS_LEFTNOWORDWRAP);
            let radio_status = text(RADIO_STATUS, "", Font::Small, SS_LEFTNOWORDWRAP);
            let slider = |id, max| {
                let hwnd = child(
                    window,
                    "msctls_trackbar32",
                    "",
                    id,
                    TBS_NOTICKS | WS_TABSTOP | WS_CLIPSIBLINGS,
                    0,
                );
                SendMessageW(hwnd, TBM_SETRANGEMAX, 1, max);
                if matches!(id, SEEK | VOLUME) {
                    theme::hook_slider(hwnd);
                }
                theme::hook_hover(hwnd);
                hwnd
            };
            let seek = slider(SEEK, 1000);
            let volume = slider(VOLUME, 100);
            let mut controls: Vec<_> = [
                (TAB_SONGS, "Songs"),
                (TAB_ALBUMS, "Albums"),
                (TAB_FILES, "Files"),
                (FILE_BACK, "Back"),
                (FILE_FORWARD, "Forward"),
                (FILE_HOME, "Home"),
                (UP, "Up"),
                (FILTER, "Filter"),
                (SORT, "Latest first"),
                (TRACK_ACTIONS, "Track actions"),
                (PREV, "Previous"),
                (PLAY, "Play"),
                (NEXT, "Next"),
                (SHUFFLE, "Shuffle: off"),
                (REPEAT, "Repeat: off"),
                (LYRICS, "Lyrics"),
                (OPEN_WRLD, "Open WRLD"),
                (RADIO, "999 FM"),
                (OPEN_QUEUE, "Queue"),
                (MINI, "Mini player"),
                (MENU_LIBRARY, "Profile"),
                (LIBRARY_TOOLS, "Library tools"),
                (BACK_TO_LISTS, "Playlists"),
                (MENU_ACCOUNT, "Settings"),
                (SET_MINI, "Mini player: off"),
                (SET_QUEUE, "Queue panel: off"),
                (SET_LYRICS, "Lyrics panel: off"),
                (SET_DISCORD, "Discord presence: off"),
                (SET_SHUFFLE, "Shuffle: off"),
                (SET_REPEAT, "Repeat one: off"),
                (SET_GRADIENT, "Gradient: off"),
                (SET_GLASS, "Glass: off"),
                (SET_GLASS_COVER, "Cover Tint"),
                (SIGN_IN, "Sign in"),
                (SYNC, "Sync now"),
                (SIGN_OUT, "Sign out"),
                (SWITCH_FULL, "Switch to full version"),
                (RADIO_PROPOSE, "Propose skip"),
                (RADIO_YES, "Vote yes"),
                (RADIO_NO, "Vote no"),
            ]
            .into_iter()
            .map(|(id, name)| {
                let hwnd = child(
                    window,
                    "BUTTON",
                    name,
                    id,
                    WS_TABSTOP | BS_OWNERDRAW as u32,
                    0,
                );
                theme::hook_hover(hwnd);
                (id, hwnd)
            })
            .collect();
            for (index, (name, _)) in theme::THEMES.iter().enumerate() {
                let id = THEME_FIRST + index as u16;
                let hwnd = child(
                    window,
                    "BUTTON",
                    name,
                    id,
                    WS_TABSTOP | BS_OWNERDRAW as u32,
                    0,
                );
                theme::hook_hover(hwnd);
                controls.push((id, hwnd));
            }
            for (index, &(_, label, _)) in ARCHIVES.iter().enumerate() {
                let id = ARCHIVE_FIRST + index as u16;
                let hwnd = child(
                    window,
                    "BUTTON",
                    label,
                    id,
                    WS_TABSTOP | BS_OWNERDRAW as u32,
                    0,
                );
                theme::hook_hover(hwnd);
                controls.push((id, hwnd));
            }
            let tooltip = add_control_tooltips(window, &controls);
            Self {
                window,
                nav,
                nav_scrollbar,
                group,
                search,
                list,
                list_scrollbar,
                detail,
                queue_list,
                queue_scrollbar,
                brand,
                title,
                summary,
                artist,
                status,
                now,
                lyric,
                seek,
                volume,
                clock,
                total,
                controls,
                tooltip,
                header,
                breadcrumb,
                settings_display,
                settings_themes,
                settings_playback,
                settings_account,
                settings_status,
                settings_appearance,
                radio_head,
                radio_status,
                layout_key: Cell::new(None),
            }
        }
    }
    fn apply_dpi(&self) {
        for hwnd in [self.nav, self.search, self.list, self.detail, self.group] {
            theme::apply_font(hwnd, Font::Body);
        }
        theme::apply_font(self.breadcrumb, Font::Small);
        for &(_, hwnd) in &self.controls {
            theme::apply_font(hwnd, Font::Body);
        }
        for (hwnd, role) in [
            (self.brand, Font::Brand),
            (self.title, Font::Title),
            (self.summary, Font::Small),
            (self.status, Font::Small),
            (self.now, Font::Medium),
            (self.artist, Font::Small),
            (self.lyric, Font::Small),
            (self.clock, Font::Small),
            (self.total, Font::Small),
            (self.settings_display, Font::Medium),
            (self.settings_themes, Font::Medium),
            (self.settings_playback, Font::Medium),
            (self.settings_account, Font::Medium),
            (self.settings_status, Font::Small),
            (self.radio_head, Font::Medium),
            (self.radio_status, Font::Small),
        ] {
            theme::apply_font(hwnd, role);
        }
        unsafe {
            SendMessageW(self.nav, LB_SETITEMHEIGHT, 0, px(34) as isize);
            SendMessageW(self.list, LB_SETITEMHEIGHT, 0, px(43) as isize);
            SendMessageW(self.queue_list, LB_SETITEMHEIGHT, 0, px(32) as isize);
            SendMessageW(self.group, CB_SETITEMHEIGHT, usize::MAX, px(25) as isize);
            SendMessageW(self.group, CB_SETITEMHEIGHT, 0, px(27) as isize);
            InvalidateRect(self.window, null(), 0);
            InvalidateRect(self.list, null(), 0);
            InvalidateRect(self.header, null(), 0);
        }
    }

    fn control(&self, id: u16) -> Option<HWND> {
        self.controls
            .iter()
            .find(|(key, _)| *key == id)
            .map(|(_, hwnd)| *hwnd)
    }
    fn button(&self, id: u16, text: &str) {
        if let Some(hwnd) = self.control(id) {
            set(hwnd, text);
            // Owner-draw buttons repaint through WM_DRAWITEM; make sure a caption
            // change always queues a fresh paint even while the button is hidden.
            unsafe {
                InvalidateRect(hwnd, null(), 0);
            }
        }
    }
}

unsafe fn child(parent: HWND, class: &str, text: &str, id: u16, style: u32, ex: u32) -> HWND {
    unsafe {
        let hwnd = CreateWindowExW(
            ex,
            wide(class).as_ptr(),
            wide(text).as_ptr(),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | style,
            0,
            0,
            0,
            0,
            parent,
            id as usize as HMENU,
            GetModuleHandleW(null()),
            null(),
        );
        SendMessageW(hwnd, WM_SETFONT, theme::font(Font::Body) as usize, 0);
        hwnd
    }
}

fn add_control_tooltips(owner: HWND, controls: &[(u16, HWND)]) -> HWND {
    unsafe {
        let tooltip = CreateWindowExW(
            WS_EX_TOPMOST,
            wide("tooltips_class32").as_ptr(),
            null(),
            WS_POPUP | TTS_ALWAYSTIP | TTS_NOPREFIX,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            CW_USEDEFAULT,
            owner,
            null_mut(),
            GetModuleHandleW(null()),
            null(),
        );
        if tooltip.is_null() {
            return tooltip;
        }
        SendMessageW(tooltip, TTM_SETTIPBKCOLOR, theme::panel() as usize, 0);
        SendMessageW(tooltip, TTM_SETTIPTEXTCOLOR, theme::text() as usize, 0);
        for &(id, control) in controls {
            if control_icon(id, "").is_none() {
                continue;
            }
            let info = TTTOOLINFOW {
                cbSize: size_of::<TTTOOLINFOW>() as u32,
                uFlags: TTF_IDISHWND | TTF_SUBCLASS,
                hwnd: owner,
                uId: control as usize,
                lpszText: usize::MAX as *mut u16,
                ..Default::default()
            };
            SendMessageW(
                tooltip,
                TTM_ADDTOOLW,
                0,
                (&info as *const TTTOOLINFOW) as isize,
            );
        }
        tooltip
    }
}

fn set(window: HWND, value: &str) {
    unsafe {
        SetWindowTextW(window, wide(value).as_ptr());
    }
}
fn get(window: HWND) -> String {
    unsafe {
        let len = GetWindowTextLengthW(window);
        let mut text = vec![0; (len + 1).max(1) as usize];
        let copied = GetWindowTextW(window, text.as_mut_ptr(), text.len() as i32);
        String::from_utf16_lossy(&text[..copied.max(0) as usize])
    }
}
fn combo_put(window: HWND, label: &str) {
    unsafe {
        SendMessageW(window, CB_ADDSTRING, 0, wide(label).as_ptr() as isize);
    }
}
fn combo_at(window: HWND) -> usize {
    unsafe { SendMessageW(window, CB_GETCURSEL, 0, 0).max(0) as usize }
}
fn alert(window: HWND, message: &str) {
    unsafe {
        MessageBoxW(
            window,
            wide(message).as_ptr(),
            wide(NAME).as_ptr(),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}
fn stamp() -> u128 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}

fn count_text(count: usize) -> String {
    if count < 1000 {
        count.to_string()
    } else {
        format!("{},{:03}", count_text(count / 1000), count % 1000)
    }
}

fn audio_thread(
    window: HWND,
    updates: mpsc::Sender<Update>,
) -> io::Result<mpsc::Sender<AudioCommand>> {
    let (send, receive) = mpsc::channel();
    let address = window as usize;
    thread::Builder::new()
        .name("r-released-audio".into())
        .spawn(move || {
            let window = address as HWND;
            let notify = |update| {
                if updates.send(update).is_ok() {
                    unsafe {
                        PostMessageW(window, READY, 0, 0);
                    }
                }
            };
            let com = unsafe { CoInitializeEx(null(), COINIT_MULTITHREADED as u32) };
            let mut player = None;
            while let Ok(command) = receive.recv() {
                match command {
                    AudioCommand::Open(generation, source, volume) => {
                        player = None;
                        if com < 0 {
                            notify(Update::AudioOpenFailed(
                                generation,
                                "Windows audio initialization failed".into(),
                            ));
                            continue;
                        }
                        match audio::Player::open(window, generation, &source) {
                            Ok(opened) => {
                                opened.volume(volume);
                                player = Some(opened);
                            }
                            Err(error) => {
                                notify(Update::AudioOpenFailed(generation, error.to_string()))
                            }
                        }
                    }
                    AudioCommand::Close(temp) => {
                        player = None;
                        if let Some(path) = temp {
                            let _ = fs::remove_file(path);
                        }
                    }
                    AudioCommand::Toggle => {
                        if let Some(player) = &player {
                            player.toggle();
                        }
                    }
                    AudioCommand::SetPlaying(playing) => {
                        if let Some(player) = &player
                            && player.playing() != playing
                        {
                            player.toggle();
                        }
                    }
                    AudioCommand::Seek(generation, time) => {
                        if let Some(player) = &player
                            && !player.seek(time)
                        {
                            unsafe {
                                PostMessageW(
                                    window,
                                    audio::EVENT,
                                    (usize::from(generation) << 16) | audio::POSITION_SET,
                                    -1,
                                );
                            }
                        }
                    }
                    AudioCommand::Volume(volume) => {
                        if let Some(player) = &player {
                            player.volume(volume);
                        }
                    }
                    AudioCommand::Sample(generation) => {
                        let (position, duration) = player
                            .as_ref()
                            .map_or((0, 0), |player| (player.position(), player.duration()));
                        notify(Update::AudioPosition(generation, position, duration));
                    }
                }
            }
            drop(player);
            if com >= 0 {
                unsafe {
                    CoUninitialize();
                }
            }
        })?;
    Ok(send)
}

impl App {
    fn layout(&self) {
        unsafe {
            let mut client = RECT::default();
            GetClientRect(self.ui.window, &mut client);
            let (width, height) = (theme::logical(client.right), theme::logical(client.bottom));
            if width == 0 || height == 0 {
                return;
            }
            let has_groups = !self.groups.is_empty();
            let radio = self.radio_mode();
            let radio_queue = radio
                && self
                    .radio
                    .as_ref()
                    .is_some_and(|state| !state.queue.is_empty());
            let key = (
                width,
                height,
                self.mini,
                self.lyrics_open,
                self.page,
                has_groups,
                self.metadata_columns,
                self.has_file_rows,
                self.queue_open,
                radio,
                radio_queue,
                self.state.glass,
            );
            if self.ui.layout_key.replace(Some(key)) == Some(key) {
                return;
            }
            let positions = RefCell::new(Vec::with_capacity(36));
            let visibility = RefCell::new(Vec::with_capacity(26));
            let pos = |hwnd, x, y, w: i32, h: i32| {
                positions.borrow_mut().push((
                    hwnd,
                    px(x),
                    px(y),
                    px(x + w.max(1)) - px(x),
                    px(y + h.max(1)) - px(y),
                ))
            };
            let show = |hwnd, shown| {
                let visible = GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_VISIBLE != 0;
                if visible != shown {
                    visibility.borrow_mut().push((hwnd, shown));
                }
            };
            let side = if self.mini {
                0
            } else {
                (width / 8).clamp(164, 240)
            };
            let left = if self.mini { 12 } else { side + 30 };
            let right = width - 20;
            let content = right - left;
            let catalog = self.page == Page::Catalog;
            let wrld = self.page == Page::Wrld && !self.mini;
            let overview = overview::active(self);
            let settings = self.page == Page::Settings && !self.mini;
            let files = self.page == Page::Files && !self.mini && !wrld;
            let player_width = if self.mini {
                width - 24
            } else {
                content.min(1080)
            };
            let player_x = left + (content - player_width) / 2;
            let player_top = height - 94;
            let mut player =
                theme::area(player_x, player_top, player_x + player_width, height - 10);
            let mut art = theme::area(
                player.left + 14,
                player.top + 18,
                player.left + 62,
                player.top + 66,
            );
            let sidebar = if self.mini {
                RECT::default()
            } else {
                theme::area(8, 6, side + 8, height - 9)
            };
            let panel_width =
                if !self.mini && !settings && (self.queue_open || self.lyrics_open || radio) {
                    (content / 3).clamp(215, 350)
                } else {
                    0
                };
            let list_right = right - panel_width;
            let wrld_art_size = (height - 276).min(300).min(list_right - left - 76);
            if wrld {
                let card_width = (wrld_art_size + 48).max(286);
                let card_height = wrld_art_size + 179;
                let card_left = left + (list_right - left - card_width) / 2;
                let card_top = 58 + (height - 92 - card_height) / 2;
                player = theme::area(
                    card_left,
                    card_top,
                    card_left + card_width,
                    card_top + card_height,
                );
                let art_left = card_left + (card_width - wrld_art_size) / 2;
                art = theme::area(
                    art_left,
                    card_top + 20,
                    art_left + wrld_art_size,
                    card_top + 20 + wrld_art_size,
                );
            }
            show(self.ui.title, !self.mini && !overview);
            for hwnd in [self.ui.nav, self.ui.brand] {
                show(hwnd, !self.mini);
            }
            show(self.ui.summary, !self.mini && !wrld && !overview);
            for hwnd in [self.ui.search, self.ui.list] {
                show(hwnd, !self.mini && !wrld && !overview && !settings);
            }
            let show_header = self.page != Page::Files || self.has_file_rows;
            show(
                self.ui.header,
                !self.mini && !wrld && !overview && !settings && show_header,
            );
            show(
                self.ui.group,
                !self.mini && has_groups && !catalog && !settings,
            );
            show(
                self.ui.detail,
                panel_width > 0 && !self.queue_open && !radio,
            );
            let show_queue = !self.mini
                && !settings
                && ((self.queue_open && !self.queue.is_empty()) || radio_queue);
            show(self.ui.queue_list, show_queue);
            show(self.ui.breadcrumb, files);
            pos(self.ui.brand, 14, 86, side - 12, 25);
            pos(self.ui.nav, 14, 121, side - 20, height - 220);
            pos(self.ui.nav_scrollbar, side - 6, 121, 10, height - 220);
            scrollbar::sync(self.ui.nav_scrollbar);
            // Leave room for the Lyrics button that sits at the right of the WRLD header.
            pos(
                self.ui.title,
                left,
                12,
                (if self.page == Page::Playlists {
                    content - 290
                } else if wrld || matches!(self.page, Page::Local | Page::Albums | Page::Liked) {
                    content - 160
                } else {
                    content - 70
                })
                .max(120),
                34,
            );
            let archive_width = ARCHIVES.iter().map(|&(_, _, width)| width).sum::<i32>() + 6;
            let stacked_archives = files && content < 272 + archive_width + 12;
            let toolbar_offset = if stacked_archives { 37 } else { 0 };
            let archive_left = if stacked_archives {
                left
            } else {
                right - archive_width
            };
            let archive_top = if stacked_archives { 88 } else { 52 };
            let archive_rect = if files {
                theme::area(
                    archive_left,
                    archive_top,
                    archive_left + archive_width,
                    archive_top + 32,
                )
            } else {
                RECT::default()
            };
            if files {
                pos(self.ui.summary, right - 84, 96 + toolbar_offset, 84, 22);
            } else {
                pos(self.ui.summary, left + 2, 92, content, 22);
            }
            let group_width = if has_groups && !catalog && !files {
                156
            } else {
                0
            };
            let tools = [
                (GROUP, group_width),
                (FILTER, if catalog { 119 } else { 0 }),
                (
                    SORT,
                    if catalog {
                        117
                    } else if files {
                        110
                    } else {
                        0
                    },
                ),
                (TRACK_ACTIONS, 37),
            ];
            let tool_width = tools
                .iter()
                .filter(|(_, width)| *width > 0)
                .map(|(_, width)| width + 8)
                .sum::<i32>();
            let search_right = right - tool_width;
            let search_width = (search_right - left).max(20);
            let search_left = search_right - search_width;
            let search_rect = if self.mini || wrld || overview || settings {
                RECT::default()
            } else {
                theme::area(
                    search_left,
                    120 + toolbar_offset,
                    search_right,
                    157 + toolbar_offset,
                )
            };
            pos(
                self.ui.search,
                search_left + 33,
                129 + toolbar_offset,
                (search_width - 49).max(20),
                22,
            );
            let mut tool_x = search_right;
            for (id, width) in tools {
                if width == 0 {
                    continue;
                }
                tool_x += 8;
                if id == GROUP {
                    pos(self.ui.group, tool_x, 123, width, 290);
                } else if let Some(hwnd) = self.ui.control(id) {
                    pos(hwnd, tool_x, 123 + toolbar_offset, width, 31);
                }
                tool_x += width;
            }
            if files {
                let mut nav_x = left;
                for id in [FILE_BACK, FILE_FORWARD, FILE_HOME, UP] {
                    if let Some(hwnd) = self.ui.control(id) {
                        pos(hwnd, nav_x, 86 + toolbar_offset, 31, 31);
                    }
                    nav_x += 35;
                }
                let crumb_left = nav_x + 4;
                let crumb_right = right - 94;
                pos(
                    self.ui.breadcrumb,
                    crumb_left,
                    86 + toolbar_offset,
                    (crumb_right - crumb_left).max(20),
                    31,
                );
            }
            let table_top = 170 + toolbar_offset;
            let rows_top = table_top + if show_header { 31 } else { 0 };
            pos(self.ui.header, left, table_top, list_right - left - 2, 31);
            pos(
                self.ui.list,
                left,
                rows_top,
                list_right - left - 12,
                player_top - rows_top - 19,
            );
            pos(
                self.ui.list_scrollbar,
                list_right - 11,
                rows_top,
                10,
                player_top - rows_top - 19,
            );
            scrollbar::sync(self.ui.list_scrollbar);
            let panel = if panel_width > 0 {
                theme::area(
                    list_right + 10,
                    if wrld { 62 } else { table_top },
                    right,
                    if wrld { height - 32 } else { player_top - 13 },
                )
            } else {
                RECT::default()
            };
            pos(
                self.ui.detail,
                list_right + 23,
                panel.top + 14,
                panel_width - 36,
                panel.bottom - panel.top - 28,
            );
            pos(
                self.ui.queue_list,
                panel.left + 9,
                panel.top + 39,
                panel_width - 39,
                panel.bottom - panel.top - 48,
            );
            pos(
                self.ui.queue_scrollbar,
                panel.right - 18,
                panel.top + 39,
                9,
                panel.bottom - panel.top - 48,
            );
            scrollbar::sync(self.ui.queue_scrollbar);
            let mut tab_x = left;
            let mut archive_x = archive_left + 3;
            let compact = player_width < 760;
            let center_x = player.left + (player.right - player.left) / 2;
            let top_y = if wrld {
                art.bottom + 103
            } else {
                player.top + 29
            };

            // Right-hand utility cluster, laid out from the right edge inwards.
            let icon_size = if compact { 26 } else { 30 };
            let edge = if compact { 3 } else { 8 };
            let mut cursor = player.right - if compact { 8 } else { 14 };

            let wrld_btn_x = cursor - icon_size;
            cursor = wrld_btn_x - edge;
            let divider_lyrics_x = cursor - 1;
            cursor = divider_lyrics_x - edge;

            let volume_width = if compact { 46 } else { 68 };
            let volume_x = cursor - volume_width;
            cursor = volume_x - if compact { 3 } else { 5 };
            let speaker_x = cursor - 16;
            cursor = speaker_x - edge;
            let divider_volume_x = cursor - 1;
            cursor = divider_volume_x - edge;

            let mini_x = cursor - icon_size;
            cursor = mini_x - edge;
            let divider_queue_x = cursor - 1;
            cursor = divider_queue_x - edge;

            let queue_x = cursor - icon_size;
            let radio_x = queue_x - icon_size - 2;
            for &(id, hwnd) in &self.ui.controls {
                match id {
                    TAB_SONGS | TAB_ALBUMS | TAB_FILES => {
                        show(hwnd, !self.mini && !wrld && !overview && !settings);
                        let size = match id {
                            TAB_SONGS => 90,
                            TAB_ALBUMS => 92,
                            _ => 74,
                        };
                        pos(hwnd, tab_x, 53, size, 30);
                        tab_x += size + 5;
                    }
                    id if (ARCHIVE_FIRST..ARCHIVE_FIRST + ARCHIVES.len() as u16).contains(&id) => {
                        show(hwnd, files);
                        if files {
                            let size = ARCHIVES[(id - ARCHIVE_FIRST) as usize].2;
                            pos(hwnd, archive_x, archive_top + 3, size, 26);
                            archive_x += size;
                        }
                    }
                    LIBRARY_TOOLS | BACK_TO_LISTS => {
                        show(
                            hwnd,
                            !self.mini
                                && if id == LIBRARY_TOOLS {
                                    matches!(
                                        self.page,
                                        Page::Local | Page::Albums | Page::Playlists
                                    )
                                } else {
                                    matches!(self.page, Page::Playlists | Page::Liked)
                                },
                        );
                        let shift = if id == BACK_TO_LISTS && self.page == Page::Playlists {
                            142
                        } else {
                            0
                        };
                        pos(hwnd, right - 134 - shift, 14, 134, 30);
                    }
                    MENU_LIBRARY | MENU_ACCOUNT => {
                        show(hwnd, !self.mini);
                        pos(
                            hwnd,
                            18,
                            height - if id == MENU_LIBRARY { 84 } else { 48 },
                            side - 23,
                            29,
                        );
                    }
                    FILTER => {
                        show(hwnd, !self.mini && catalog);
                    }
                    SORT => {
                        show(hwnd, !self.mini && (catalog || files));
                    }
                    FILE_BACK | FILE_FORWARD | FILE_HOME => {
                        show(hwnd, files);
                    }
                    UP => {
                        show(hwnd, files);
                    }
                    TRACK_ACTIONS => {
                        show(hwnd, !self.mini && !wrld && !overview && !settings);
                    }
                    RADIO => {
                        show(hwnd, wrld || !radio);
                        if wrld {
                            pos(
                                hwnd,
                                player.left + 14,
                                art.bottom + 123,
                                icon_size,
                                icon_size,
                            );
                        } else {
                            pos(hwnd, radio_x, top_y - icon_size / 2, icon_size, icon_size);
                        }
                    }
                    OPEN_QUEUE => {
                        show(hwnd, !radio && !settings);
                        if wrld {
                            pos(
                                hwnd,
                                player.right - 40,
                                art.bottom + 7,
                                icon_size,
                                icon_size,
                            );
                        } else {
                            pos(hwnd, queue_x, top_y - icon_size / 2, icon_size, icon_size);
                        }
                    }
                    MINI => {
                        show(hwnd, !wrld);
                        pos(hwnd, mini_x, top_y - icon_size / 2, icon_size, icon_size);
                    }
                    LYRICS => {
                        show(hwnd, wrld);
                        pos(hwnd, right - 150, 15, 82, 28);
                    }
                    OPEN_WRLD => {
                        show(hwnd, true);
                        pos(
                            hwnd,
                            wrld_btn_x,
                            if wrld {
                                art.bottom + 123
                            } else {
                                top_y - icon_size / 2
                            },
                            icon_size,
                            icon_size,
                        );
                    }
                    SET_MINI | SET_QUEUE | SET_LYRICS | SET_DISCORD | SET_SHUFFLE | SET_REPEAT
                    | SIGN_IN | SYNC | SIGN_OUT | SET_GRADIENT | SET_GLASS | SET_GLASS_COVER => {
                        show(hwnd, settings);
                    }
                    SWITCH_FULL => show(hwnd, settings && self.unreleased.is_some()),
                    id if (THEME_FIRST..THEME_FIRST + theme::THEMES.len() as u16).contains(&id) => {
                        show(hwnd, settings);
                    }
                    RADIO_PROPOSE | RADIO_YES | RADIO_NO => {
                        show(hwnd, radio && !self.mini);
                    }
                    _ => {}
                }
            }

            // Transport controls, centered in the player panel.
            let gap = if wrld {
                14
            } else if compact {
                4
            } else {
                5
            };
            let transport = [
                (SHUFFLE, if compact { 26 } else { 30 }),
                (PREV, if compact { 26 } else { 28 }),
                (
                    PLAY,
                    if wrld {
                        44
                    } else if compact {
                        34
                    } else {
                        36
                    },
                ),
                (NEXT, if compact { 26 } else { 28 }),
                (REPEAT, if compact { 26 } else { 30 }),
            ];
            let transport_width = transport.iter().map(|(_, size)| *size).sum::<i32>()
                + gap * (transport.len() as i32 - 1);
            let transport_left = center_x - transport_width / 2;
            let mut button_x = transport_left;
            for (id, size) in transport {
                if let Some(hwnd) = self.ui.control(id) {
                    show(hwnd, !radio);
                    pos(hwnd, button_x, top_y - size / 2, size, size);
                }
                button_x += size + gap;
            }

            // Track info beside the artwork.
            let info_x = art.right + 12;
            let info_width = (transport_left - info_x - 10).max(40);
            show(self.ui.artist, wrld && !radio);
            show(self.ui.lyric, false);
            show(self.ui.now, true);
            show(self.ui.volume, true);
            for hwnd in [self.ui.seek, self.ui.clock, self.ui.total] {
                show(hwnd, !radio);
            }

            // Progress row: elapsed time, seek bar, total time.
            let progress_width = if compact {
                (player_width - 140).min(296)
            } else {
                320
            };
            let progress_left = center_x - progress_width / 2;
            let time_width = 36;
            let progress_gap = 6;
            let bar_x = progress_left + time_width + progress_gap;
            let bar_width = progress_width - time_width * 2 - progress_gap * 2;
            if wrld {
                let track_left = player.left + 22;
                let track_width = player.right - track_left - 22;
                pos(
                    self.ui.now,
                    track_left,
                    art.bottom + 7,
                    track_width - 34,
                    26,
                );
                pos(self.ui.artist, track_left, art.bottom + 33, track_width, 18);
                pos(self.ui.seek, track_left, art.bottom + 50, track_width, 18);
                pos(self.ui.clock, track_left, art.bottom + 68, 36, 16);
                pos(self.ui.total, player.right - 63, art.bottom + 68, 54, 16);
                pos(
                    self.ui.volume,
                    track_left + 54,
                    art.bottom + 129,
                    (track_width - 48).min(112),
                    18,
                );
            } else {
                if !radio {
                    pos(self.ui.now, info_x, art.top, info_width, 30);
                }
                pos(
                    self.ui.clock,
                    progress_left,
                    player.top + 56,
                    time_width,
                    16,
                );
                pos(self.ui.seek, bar_x, player.top + 55, bar_width, 18);
                pos(
                    self.ui.total,
                    bar_x + bar_width + progress_gap,
                    player.top + 56,
                    time_width,
                    16,
                );
                pos(self.ui.volume, volume_x, top_y - 9, volume_width, 18);
            }
            // Settings page: section headings, option toggles, theme grid and account.
            for hwnd in [
                self.ui.settings_display,
                self.ui.settings_themes,
                self.ui.settings_playback,
                self.ui.settings_account,
                self.ui.settings_status,
                self.ui.settings_appearance,
            ] {
                show(hwnd, settings);
            }
            if settings {
                let sx = left;
                let sw = (right - left).min(780);
                let btn_gap = 8;
                let toggle_w = ((sw - btn_gap * 2) / 3).max(140);
                let display_y = 124;
                let toggle_y = display_y + 28;
                let themes_y = toggle_y + 32 + 20;
                let grid_y = themes_y + 28;
                let theme_gap = 10;
                let theme_w = ((sw - theme_gap * 3) / 4).max(130);
                let theme_h = 46;
                let rows = (theme::THEMES.len() + 1).div_ceil(4);
                let appearance_y = grid_y + rows as i32 * (theme_h + 10) + 16;
                let appear_toggle_y = appearance_y + 28;
                let playback_y = appear_toggle_y + 32 + 20;
                let play_y = playback_y + 28;
                let account_y = play_y + 32 + 20;
                let account_buttons_y = account_y + 50;
                // Keep the whole settings stack above the status/player row. When
                // the window is too short, compress
                // vertical spacing and control heights proportionally instead of
                // letting the account buttons slide underneath the player bar.
                let bottom = account_buttons_y + 32;
                let limit = player_top - 20;
                let scale = if bottom > limit && bottom > display_y {
                    ((limit - display_y) as f32 / (bottom - display_y) as f32).clamp(0.6, 1.0)
                } else {
                    1.0
                };
                let sy = |y: i32| display_y + (((y - display_y) as f32) * scale).round() as i32;
                let place = |hwnd: HWND, x: i32, y: i32, w: i32, h: i32| {
                    let top = sy(y);
                    let height = (sy(y + h) - top).max(1);
                    pos(hwnd, x, top, w, height);
                };
                place(self.ui.settings_display, sx, display_y, 260, 20);
                for (index, id) in [SET_MINI, SET_QUEUE, SET_LYRICS].into_iter().enumerate() {
                    if let Some(hwnd) = self.ui.control(id) {
                        place(
                            hwnd,
                            sx + index as i32 * (toggle_w + btn_gap),
                            toggle_y,
                            toggle_w,
                            32,
                        );
                    }
                }
                place(self.ui.settings_themes, sx, themes_y, 260, 20);
                for (index, id) in (0..theme::THEMES.len() as u16)
                    .map(|index| THEME_FIRST + index)
                    .chain([SET_GLASS_COVER])
                    .enumerate()
                {
                    if let Some(hwnd) = self.ui.control(id) {
                        place(
                            hwnd,
                            sx + (index % 4) as i32 * (theme_w + theme_gap),
                            grid_y + (index / 4) as i32 * (theme_h + 10),
                            theme_w,
                            theme_h,
                        );
                    }
                }
                place(self.ui.settings_appearance, sx, appearance_y, 260, 20);
                for (index, id) in [SET_GRADIENT, SET_GLASS].into_iter().enumerate() {
                    if let Some(hwnd) = self.ui.control(id) {
                        place(
                            hwnd,
                            sx + index as i32 * (toggle_w + btn_gap),
                            appear_toggle_y,
                            toggle_w,
                            32,
                        );
                    }
                }
                place(self.ui.settings_playback, sx, playback_y, 260, 20);
                for (index, id) in [SET_SHUFFLE, SET_REPEAT, SET_DISCORD]
                    .into_iter()
                    .enumerate()
                {
                    if let Some(hwnd) = self.ui.control(id) {
                        place(
                            hwnd,
                            sx + index as i32 * (toggle_w + btn_gap),
                            play_y,
                            toggle_w,
                            32,
                        );
                    }
                }
                place(self.ui.settings_account, sx, account_y, 260, 20);
                place(self.ui.settings_status, sx + 2, account_y + 24, sw, 20);
                let mut button_x = sx;
                let buttons = [
                    (SIGN_IN, 160),
                    (SYNC, 160),
                    (SIGN_OUT, 120),
                    (SWITCH_FULL, 190),
                ];
                let wanted = buttons
                    .iter()
                    .map(|(_, width)| width + btn_gap)
                    .sum::<i32>()
                    - btn_gap;
                for (id, width) in buttons {
                    let width = width * sw.min(wanted) / wanted;
                    if let Some(hwnd) = self.ui.control(id) {
                        place(hwnd, button_x, account_buttons_y, width, 32);
                    }
                    button_x += width + btn_gap;
                }
            }

            // 999 FM: stream-only controls, live vote actions and station status.
            show(self.ui.radio_head, radio);
            show(self.ui.radio_status, radio && !self.mini);
            if radio && self.mini {
                let info_left = art.right + 12;
                let info_width = (mini_x - 12 - info_left).max(70);
                pos(self.ui.now, info_left, player.top + 15, info_width, 28);
                pos(
                    self.ui.radio_head,
                    info_left,
                    player.top + 46,
                    info_width,
                    20,
                );
            } else if radio {
                if wrld {
                    let track_left = player.left + 22;
                    let track_width = player.right - track_left - 22;
                    pos(
                        self.ui.radio_head,
                        track_left,
                        art.bottom + 36,
                        track_width,
                        20,
                    );
                    pos(
                        self.ui.radio_status,
                        track_left,
                        art.bottom + 58,
                        track_width,
                        18,
                    );
                    let mut button_x = track_left;
                    for (id, width) in [(RADIO_PROPOSE, 118), (RADIO_YES, 84), (RADIO_NO, 76)] {
                        if let Some(hwnd) = self.ui.control(id) {
                            pos(hwnd, button_x, art.bottom + 84, width, 30);
                        }
                        button_x += width + 6;
                    }
                } else {
                    let button_widths = [(RADIO_PROPOSE, 112), (RADIO_YES, 80), (RADIO_NO, 72)];
                    let buttons_width: i32 =
                        button_widths.iter().map(|(_, width)| *width).sum::<i32>() + 12;
                    let buttons_left = mini_x - 10 - buttons_width;
                    let info_left = art.right + 12;
                    let info_right = buttons_left - 12;
                    let info_width = (info_right - info_left).max(70);
                    pos(self.ui.now, info_left, player.top + 5, info_width, 26);
                    let head_width = 176.min(info_width);
                    pos(
                        self.ui.radio_head,
                        info_left,
                        player.top + 34,
                        head_width,
                        22,
                    );
                    let status_left = info_left + head_width + 8;
                    pos(
                        self.ui.radio_status,
                        status_left,
                        player.top + 34,
                        (info_right - status_left).max(0),
                        22,
                    );
                    let mut button_x = buttons_left;
                    for (id, width) in button_widths {
                        if let Some(hwnd) = self.ui.control(id) {
                            pos(hwnd, button_x, player.top + 25, width, 30);
                        }
                        button_x += width + 6;
                    }
                }
            }
            theme::apply_font(self.ui.now, if wrld { Font::Brand } else { Font::Medium });

            show(self.ui.status, !self.mini && !wrld);
            pos(self.ui.status, left, player_top - 17, content, 15);
            let positions = positions.into_inner();
            let visibility = visibility.into_inner();
            let changed: Vec<_> = positions
                .into_iter()
                .filter(|&(hwnd, x, y, w, h)| {
                    let mut rect = RECT::default();
                    if GetWindowRect(hwnd, &mut rect) == 0 {
                        return true;
                    }
                    let mut origin = POINT { x: 0, y: 0 };
                    MapWindowPoints(hwnd, self.ui.window, &mut origin, 1);
                    rect.right - rect.left != w
                        || rect.bottom - rect.top != h
                        || origin.x != x
                        || origin.y != y
                })
                .collect();
            // Publish the new scene before moving or showing any child so a child
            // that repaints during the transition already measures its backdrop
            // against the new chrome instead of the previous page.
            theme::set_chrome(
                self.ui.window,
                Chrome {
                    client: theme::area(0, 0, client.right, client.bottom),
                    sidebar: theme::pixel_rect(sidebar),
                    player: theme::pixel_rect(player),
                    search: theme::pixel_rect(search_rect),
                    archive_tabs: theme::pixel_rect(archive_rect),
                    player_art: theme::pixel_rect(art),
                    wrld,
                    side_panel: theme::pixel_rect(panel),
                    queue: self.queue_open || (radio && !settings && !self.mini),
                    queue_empty: if radio {
                        !radio_queue
                    } else {
                        self.queue.is_empty()
                    },
                    volume_icon: theme::pixel_rect(if wrld {
                        theme::area(
                            player.left + 54,
                            art.bottom + 130,
                            player.left + 70,
                            art.bottom + 146,
                        )
                    } else {
                        theme::area(speaker_x, top_y - 8, speaker_x + 16, top_y + 8)
                    }),
                    dividers: if wrld || radio {
                        [RECT::default(); 3]
                    } else {
                        [
                            theme::pixel_rect(theme::area(
                                divider_queue_x,
                                top_y - 10,
                                divider_queue_x + 1,
                                top_y + 10,
                            )),
                            theme::pixel_rect(theme::area(
                                divider_volume_x,
                                top_y - 10,
                                divider_volume_x + 1,
                                top_y + 10,
                            )),
                            theme::pixel_rect(theme::area(
                                divider_lyrics_x,
                                top_y - 10,
                                divider_lyrics_x + 1,
                                top_y + 10,
                            )),
                        ]
                    },
                    search_control: self.ui.search,
                    volume_slider: self.ui.volume,
                },
            );
            let flags =
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOCOPYBITS | SWP_NOREDRAW;
            if !changed.is_empty() {
                let mut batch = BeginDeferWindowPos(changed.len() as i32);
                for &(hwnd, x, y, w, h) in &changed {
                    if batch.is_null() {
                        break;
                    }
                    batch = DeferWindowPos(batch, hwnd, null_mut(), x, y, w, h, flags);
                }
                if batch.is_null() || EndDeferWindowPos(batch) == 0 {
                    for &(hwnd, x, y, w, h) in &changed {
                        SetWindowPos(hwnd, null_mut(), x, y, w, h, flags);
                    }
                }
            }
            for (hwnd, shown) in visibility {
                // Show/hide without invalidating: the single RedrawWindow below
                // paints the new state after every child is in place.
                let mut flags = SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER
                    | SWP_NOACTIVATE
                    | SWP_NOOWNERZORDER
                    | SWP_NOREDRAW;
                flags |= if shown {
                    SWP_SHOWWINDOW
                } else {
                    SWP_HIDEWINDOW
                };
                SetWindowPos(hwnd, null_mut(), 0, 0, 0, 0, flags);
            }
            if !self.mini && !self.moving && !wrld {
                let usable = (list_right - left - 20).max(145);
                let mut metadata = [
                    (usable / 9).clamp(78, 155),
                    (usable / 10).clamp(88, 155),
                    103,
                    57,
                    (usable / 9).clamp(117, 158),
                ];
                for (width, present) in metadata.iter_mut().zip(self.metadata_columns) {
                    if !present {
                        *width = 0;
                    }
                }
                let total = metadata.iter().sum::<i32>();
                let budget = usable - (usable / 3).max(145);
                if total > budget {
                    for width in &mut metadata {
                        *width = *width * budget / total;
                        if *width < 44 {
                            *width = 0;
                        }
                    }
                }
                let [artist, era, category, duration, date] = metadata;
                let columns = [
                    usable - metadata.iter().sum::<i32>(),
                    artist,
                    era,
                    category,
                    duration,
                    date,
                ];
                let mut boundary = 0;
                let columns = columns.map(|width| {
                    let start = px(boundary);
                    boundary += width;
                    px(boundary) - start
                });
                if TABLE_COLUMNS.with(|slot| slot.replace(columns)) != columns {
                    InvalidateRect(self.ui.header, null(), 0);
                    InvalidateRect(self.ui.list, null(), 0);
                }
            }
            // Let Windows composite the parent and all children after the current
            // navigation message releases the app borrow. Empty lists need erase too.
            let redraw = RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN;
            RedrawWindow(self.ui.window, null(), null_mut(), redraw);
        }
    }

    fn start(&self, task: impl FnOnce() -> io::Result<Update> + Send + 'static) {
        let tx = self.tx.clone();
        let hwnd = self.ui.window as usize;
        let _ = thread::Builder::new()
            .name("r-released-worker".into())
            .spawn(move || {
                let result = task().unwrap_or_else(|error| Update::Error(error.to_string()));
                if tx.send(result).is_ok() {
                    unsafe {
                        PostMessageW(hwnd as HWND, READY, 0, 0);
                    }
                }
            });
    }
    fn status(&self, message: &str) {
        set(self.ui.status, message);
    }

    fn open_page(&mut self, page: Page) {
        self.restoring_group = false;
        // Native static controls repaint immediately on WM_SETTEXT. Freeze the
        // whole tree until its labels, rows, visibility and bounds agree.
        let window = self.ui.window;
        let visible = unsafe { IsWindowVisible(window) != 0 };
        if visible {
            unsafe {
                SendMessageW(window, WM_SETREDRAW, 0, 0);
            }
        }
        if self.page != page {
            self.column_sort = None;
        }
        if page == Page::Wrld && self.page != Page::Wrld {
            self.wrld_return = self.page;
            if self.file_preview {
                self.toggle_lyrics();
            }
        }
        overview::reset(self.page, page);
        self.page = page;
        if matches!(page, Page::Settings | Page::Collection | Page::Profile) {
            self.queue_open = false;
            self.lyrics_open = false;
            self.file_preview = false;
            self.ui.button(OPEN_QUEUE, "Queue");
        }
        self.ui.button(
            OPEN_WRLD,
            if page == Page::Wrld {
                "Back from WRLD"
            } else {
                "Open WRLD"
            },
        );
        self.group = 0;
        self.server_matches = None;
        self.query.clear();
        set(self.ui.search, "");
        let nav_page = match page {
            Page::Playlists | Page::Liked => Page::Collection,
            other => other,
        };
        let index = PAGES
            .iter()
            .position(|(p, _)| *p == nav_page)
            .unwrap_or(usize::MAX);
        unsafe {
            SendMessageW(self.ui.nav, LB_SETCURSEL, index, 0);
        }
        let title = match page {
            Page::Liked => "Liked Songs",
            Page::Profile => "Profile",
            Page::Settings => "Settings",
            _ => PAGES[index].1,
        };
        set(self.ui.title, title);
        let tab = match page {
            Page::Catalog => TAB_SONGS,
            Page::Albums => TAB_ALBUMS,
            Page::Files => TAB_FILES,
            _ => 0,
        };
        let previous = ACTIVE_TAB.with(|slot| slot.replace(tab));
        for id in [previous, tab] {
            if let Some(hwnd) = self.ui.control(id) {
                unsafe {
                    InvalidateRect(hwnd, null(), 0);
                }
            }
        }
        self.set_groups();
        if page == Page::Files {
            self.refresh_files_nav();
        }
        if page == Page::Settings {
            self.refresh_settings();
        }
        // Populate rows before re-enabling native painting.
        self.show_rows();
        self.layout();
        self.load(false);
        if visible {
            unsafe {
                if PostMessageW(window, PRESENT_PAGE, 0, 0) == 0 {
                    SendMessageW(window, WM_SETREDRAW, 1, 0);
                    RedrawWindow(
                        window,
                        null(),
                        null_mut(),
                        RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_ERASE,
                    );
                }
            }
        }
    }

    fn set_groups(&mut self) {
        let values: Vec<_> = match self.page {
            Page::Catalog => CATEGORIES.into_iter().map(String::from).collect(),
            Page::Albums => self.albums.iter().map(|(name, _)| name.clone()).collect(),
            Page::Playlists => self
                .state
                .playlists
                .keys()
                .cloned()
                .chain(self.account.iter().flat_map(|account| {
                    account
                        .playlists
                        .iter()
                        .map(|list| format!("Cloud · {}", list.name))
                }))
                .collect(),
            _ => Vec::new(),
        };
        self.groups = values;
        self.group = self.group.min(self.groups.len().saturating_sub(1));
        if self.page == Page::Catalog {
            self.ui.button(
                FILTER,
                if self.group == 0 {
                    "Filter"
                } else {
                    CATEGORIES[self.group]
                },
            );
        } else if self.page == Page::Files {
            self.ui.button(SORT, self.file_sort.label());
        }
        if self.page == Page::Catalog {
            self.ui.button(
                SORT,
                if self.sort_titles {
                    "Title A–Z"
                } else {
                    "Latest first"
                },
            );
        }
        unsafe {
            SendMessageW(self.ui.group, CB_RESETCONTENT, 0, 0);
            if self.groups.is_empty() {
                combo_put(self.ui.group, "All");
            }
            for item in &self.groups {
                combo_put(self.ui.group, item);
            }
            SendMessageW(self.ui.group, CB_SETCURSEL, self.group, 0);
            EnableWindow(self.ui.group, (!self.groups.is_empty()) as i32);
        }
    }

    fn load(&mut self, force: bool) {
        match self.page {
            Page::Catalog if !self.catalog_loaded || force => {
                if self.loaded.contains("catalog-loading") {
                    return;
                }
                self.loaded.insert("catalog-loading");
                self.status("Loading the discography…");
                let cache = self.data.join("catalog.json");
                let tx = self.tx.clone();
                let hwnd = self.ui.window as usize;
                self.start(move || {
                    if let Ok(cached) = model::read_json(&cache) {
                        if tx.send(Update::Catalog(cached, false)).is_ok() {
                            unsafe {
                                PostMessageW(hwnd as HWND, READY, 0, 0);
                            }
                        }
                    }
                    let tracks = catalog::songs()
                        .map_err(|err| io::Error::other(format!("Discography refresh: {err}")))?;
                    let _ = model::write_json(&cache, &tracks);
                    Ok(Update::Catalog(tracks, true))
                });
            }
            Page::Community if force || !self.loaded.contains("community") => {
                self.loaded.insert("community");
                self.status("Loading community edits…");
                self.start(move || {
                    catalog::community()
                        .map(|tracks| Update::Tracks(Page::Community, tracks))
                        .map_err(|error| io::Error::other(format!("Community: {error}")))
                });
            }
            Page::Albums if force || !self.loaded.contains("albums") => {
                self.loaded.insert("albums");
                self.status("Loading albums…");
                self.start(move || {
                    catalog::albums()
                        .map(Update::Albums)
                        .map_err(|error| io::Error::other(format!("Albums: {error}")))
                });
            }
            Page::Files => {
                let next = (self.folder.clone(), self.channel.clone());
                if !force && self.requested_files.as_ref() == Some(&next) {
                    return;
                }
                self.requested_files = Some(next.clone());
                self.status("Opening the archive…");
                self.start(move || {
                    catalog::files(&next.0, &next.1)
                        .map(|tracks| Update::Files(next.0, next.1, tracks))
                        .map_err(|error| io::Error::other(format!("Archive: {error}")))
                });
            }
            _ => {}
        }
    }

    fn show_rows(&mut self) {
        self.shown = match self.page {
            Page::Wrld | Page::Settings | Page::Collection | Page::Profile => Vec::new(),
            Page::Catalog => self
                .server_matches
                .as_ref()
                .map_or_else(|| self.catalog.clone(), |(_, tracks)| tracks.clone()),
            Page::Community => self.community.clone(),
            Page::Files => self
                .server_matches
                .as_ref()
                .map_or_else(|| self.archive.clone(), |(_, tracks)| tracks.clone()),
            Page::Albums => self
                .albums
                .get(self.group)
                .map_or_else(Vec::new, |(_, entries)| entries.clone()),
            Page::Local => self.state.library.clone(),
            Page::Playlists => self
                .groups
                .get(self.group)
                .and_then(|name| self.state.playlists.get(name))
                .cloned()
                .or_else(|| {
                    self.account
                        .as_ref()?
                        .playlists
                        .get(self.group.checked_sub(self.state.playlists.len())?)
                        .map(|list| list.tracks.clone())
                })
                .unwrap_or_default(),
            Page::Offline => self.state.offline.values().cloned().collect(),
            Page::Liked => {
                let mut likes = self.state.liked.clone();
                if let Some(account) = &self.account {
                    let existing: BTreeSet<_> =
                        likes.iter().map(|track| track.identity()).collect();
                    likes.extend(
                        account
                            .likes
                            .iter()
                            .filter(|track| !existing.contains(&track.identity()))
                            .cloned(),
                    );
                }
                likes
            }
            Page::Recent => self.state.recent.clone(),
            Page::Stats => {
                let mut stats: Vec<_> = self.state.plays.iter().collect();
                stats.sort_by(|(a_name, a), (b_name, b)| b.cmp(a).then_with(|| a_name.cmp(b_name)));
                stats
                    .into_iter()
                    .map(|(title, plays)| {
                        Arc::new(Track {
                            title: title.clone(),
                            category: format!("{plays} plays"),
                            ..Track::default()
                        })
                    })
                    .collect()
            }
        };
        self.filter();
    }

    fn filter(&mut self) {
        let raw = get(self.ui.search);
        self.query = raw.to_lowercase();
        let from_server = self
            .server_matches
            .as_ref()
            .is_some_and(|(query, _)| query == raw.trim());
        let words: Vec<_> = if from_server {
            Vec::new()
        } else {
            self.query.split_whitespace().collect()
        };
        let category = (self.page == Page::Catalog && self.group > 0)
            .then(|| self.groups.get(self.group))
            .flatten();
        self.visible.clear();
        self.visible.extend(
            self.shown
                .iter()
                .enumerate()
                .filter(|(_, track)| {
                    category.is_none_or(|category| &track.category == category)
                        && (words.is_empty() || {
                            let line = format!(
                                "{} {} {} {} {}",
                                track.title,
                                track.artist,
                                track.era,
                                track.category,
                                track.aliases.join(" ")
                            )
                            .to_lowercase();
                            words.iter().all(|word| line.contains(word))
                        })
                })
                .map(|(index, _)| index),
        );
        if self.page == Page::Files {
            match self.file_sort {
                FileSort::NameAsc => self.visible.sort_by_cached_key(|&index| {
                    let track = &self.shown[index];
                    (!track.folder, track.title.to_lowercase())
                }),
                FileSort::NameDesc => self.visible.sort_by_cached_key(|&index| {
                    let track = &self.shown[index];
                    (!track.folder, std::cmp::Reverse(track.title.to_lowercase()))
                }),
            }
        }
        if self.page == Page::Catalog {
            if self.sort_titles {
                self.visible
                    .sort_by_cached_key(|index| self.shown[*index].title.to_lowercase());
            } else {
                self.visible
                    .sort_by_key(|index| std::cmp::Reverse(self.shown[*index].date_key));
            }
            let mut totals = [0; 4];
            for song in &self.catalog {
                match song.category.as_str() {
                    "Released" => totals[0] += 1,
                    "Unreleased" => totals[1] += 1,
                    "Unsurfaced" => totals[2] += 1,
                    "Session" => totals[3] += 1,
                    _ => {}
                }
            }
            set(
                self.ui.summary,
                &format!(
                    "{} songs    ·    Released {}    ·    Unreleased {}    ·    Unsurfaced {}    ·    Sessions {}",
                    count_text(self.visible.len()),
                    count_text(totals[0]),
                    count_text(totals[1]),
                    count_text(totals[2]),
                    count_text(totals[3])
                ),
            );
        } else if self.page == Page::Settings {
            set(
                self.ui.summary,
                "Appearance, display and playback options for this PC.",
            );
        } else {
            set(
                self.ui.summary,
                &format!("{} items", count_text(self.visible.len())),
            );
        }
        let mut columns = [false; 5];
        self.has_file_rows =
            self.page == Page::Files && self.visible.iter().any(|&index| !self.shown[index].folder);
        for &index in &self.visible {
            if self.shown[index].folder {
                continue;
            }
            for (present, column) in columns.iter_mut().zip(TableColumn::ALL.into_iter().skip(1)) {
                *present |= has_metadata(column.text(&self.shown[index]));
            }
            if columns.iter().all(|&present| present) {
                break;
            }
        }
        if self.page == Page::Files {
            // Files keeps only meaningful metadata columns: Duration is hidden
            // (the header's title label is dropped separately in table_header).
            columns[3] = false;
        }
        self.metadata_columns = columns;
        if let Some((column, descending)) = self.column_sort {
            let index = TableColumn::ALL
                .iter()
                .position(|item| *item == column)
                .unwrap_or(0);
            if index == 0 || columns[index - 1] {
                if descending {
                    self.visible.sort_by_cached_key(|&index| {
                        let value = column.value(&self.shown[index], self.page);
                        (value.is_none(), value.map(std::cmp::Reverse))
                    });
                } else {
                    self.visible.sort_by_cached_key(|&index| {
                        let value = column.value(&self.shown[index], self.page);
                        (value.is_none(), value)
                    });
                }
            } else {
                self.column_sort = None;
            }
        }
        TABLE_SORT.with(|slot| {
            slot.set(self.column_sort.and_then(|(column, descending)| {
                TableColumn::ALL
                    .iter()
                    .position(|item| *item == column)
                    .map(|index| (index, descending))
            }));
        });
        DISPLAY_ROWS.with(|rows| {
            let mut rows = rows.borrow_mut();
            rows.clear();
            rows.extend(self.visible.iter().map(|&index| self.shown[index].clone()));
        });
        unsafe {
            let shown = GetWindowLongW(self.ui.list, GWL_STYLE) as u32 & WS_VISIBLE != 0;
            if shown {
                SendMessageW(self.ui.list, WM_SETREDRAW, 0, 0);
            }
            SendMessageW(self.ui.list, LB_RESETCONTENT, 0, 0);
            SendMessageW(
                self.ui.list,
                LB_INITSTORAGE,
                self.visible.len(),
                (self.visible.len() * 58) as isize,
            );
            for &index in &self.visible {
                let label = wide(&self.shown[index].title);
                SendMessageW(self.ui.list, LB_ADDSTRING, 0, label.as_ptr() as isize);
            }
            if shown {
                SendMessageW(self.ui.list, WM_SETREDRAW, 1, 0);
            }
            InvalidateRect(self.ui.list, null(), 1);
            InvalidateRect(self.ui.header, null(), 0);
            InvalidateRect(self.ui.list_scrollbar, null(), 0);
        }
        if self.page == Page::Stats {
            let total: u64 = self.state.plays.values().sum();
            self.status(&format!(
                "{total} plays across {} tracks on this PC",
                self.state.plays.len()
            ));
        } else if self.page == Page::Files {
            self.status(&format!(
                "{} items · {}",
                self.visible.len(),
                if self.folder.is_empty() {
                    "Root"
                } else {
                    &self.folder
                }
            ));
        } else {
            self.status("");
        }
        // Refresh layout after the new rows are in the list and the summary/status
        // labels are updated so the synchronous page repaint shows a coherent frame.
        self.layout();
        if overview::active(self) {
            overview::refresh(self);
        }
    }

    fn selected(&self) -> Option<(usize, Arc<Track>)> {
        let index = unsafe { SendMessageW(self.ui.list, LB_GETCURSEL, 0, 0) };
        let &shown = self.visible.get(index as usize)?;
        Some((shown, self.shown.get(shown)?.clone()))
    }

    fn select_context_row(list: HWND, coordinates: LPARAM) -> bool {
        if coordinates != -1 {
            unsafe {
                let mut point = screen_point(coordinates as u32);
                ScreenToClient(list, &mut point);
                let packed = u32::from(point.x as u16) | (u32::from(point.y as u16) << 16);
                let hit = SendMessageW(list, LB_ITEMFROMPOINT, 0, packed as isize) as u32;
                if hit >> 16 != 0 {
                    return false;
                }
                let mut row = RECT::default();
                if SendMessageW(
                    list,
                    LB_GETITEMRECT,
                    (hit & 0xffff) as usize,
                    (&mut row as *mut RECT) as isize,
                ) < 0
                    || PtInRect(&row, point) == 0
                {
                    return false;
                }
                SendMessageW(list, LB_SETCURSEL, (hit & 0xffff) as usize, 0);
            }
        }
        true
    }

    fn table_context(&mut self, coordinates: LPARAM) {
        if Self::select_context_row(self.ui.list, coordinates) {
            self.track_menu(None);
        }
    }

    fn selected_queue_row(&self) -> Option<usize> {
        let index = unsafe { SendMessageW(self.ui.queue_list, LB_GETCURSEL, 0, 0) } as usize;
        (index < self.queue.len()).then_some(index)
    }

    fn queue_context(&mut self, coordinates: LPARAM) {
        if !Self::select_context_row(self.ui.queue_list, coordinates) {
            return;
        }
        let Some(index) = self.selected_queue_row() else {
            return;
        };
        let mut actions = Vec::with_capacity(4);
        actions.push((QUEUE_PLAY, "Play"));
        if index > 0 {
            actions.push((QUEUE_MOVE_UP, "Move up"));
        }
        if index + 1 < self.queue.len() {
            actions.push((QUEUE_MOVE_DOWN, "Move down"));
        }
        actions.push((QUEUE_REMOVE, "Remove from queue"));
        self.popup_at(&actions, None);
    }

    fn queue_action(&mut self, action: u16) {
        if self.radio_mode() {
            return;
        }
        let Some(index) = self.selected_queue_row() else {
            return;
        };
        let selected = match action {
            QUEUE_PLAY => {
                self.cursor = Some(index);
                self.begin(self.queue[index].clone());
                return;
            }
            QUEUE_REMOVE => {
                self.queue.remove(index);
                self.cursor = self.cursor.and_then(|cursor| {
                    if index <= cursor {
                        cursor.checked_sub(1)
                    } else {
                        Some(cursor)
                    }
                });
                index.min(self.queue.len().saturating_sub(1))
            }
            QUEUE_MOVE_UP | QUEUE_MOVE_DOWN => {
                let next = if action == QUEUE_MOVE_UP {
                    index.checked_sub(1)
                } else {
                    Some(index + 1).filter(|&next| next < self.queue.len())
                };
                let Some(next) = next else {
                    return;
                };
                self.queue.swap(index, next);
                self.cursor = self.cursor.map(|cursor| {
                    if cursor == index {
                        next
                    } else if cursor == next {
                        index
                    } else {
                        cursor
                    }
                });
                next
            }
            _ => return,
        };
        self.refresh_queue(Some(selected));
        self.media_navigation();
    }

    fn set_queue_open(&mut self, open: bool) {
        if self.queue_open == open {
            return;
        }
        if open && self.mini {
            self.toggle_mini();
        }
        let had_focus = unsafe { GetFocus() == self.ui.queue_list };
        self.queue_open = open;
        self.ui
            .button(OPEN_QUEUE, if open { "Hide queue" } else { "Queue" });
        if open {
            self.lyrics_open = false;
            self.file_preview = false;
        }
        self.layout();
        if open {
            self.refresh_queue(self.cursor);
        } else {
            QUEUE_ROWS.with(|rows| *rows.borrow_mut() = Vec::new());
            unsafe {
                SendMessageW(self.ui.queue_list, LB_RESETCONTENT, 0, 0);
                if had_focus && let Some(button) = self.ui.control(OPEN_QUEUE) {
                    SetFocus(button);
                }
            }
        }
    }

    fn refresh_queue(&self, selected: Option<usize>) {
        if !self.queue_open || self.radio_mode() {
            return;
        }
        let list = self.ui.queue_list;
        let selected = selected.or_else(|| self.selected_queue_row());
        QUEUE_ROWS.with(|rows| rows.borrow_mut().clone_from(&self.queue));
        unsafe {
            let top = SendMessageW(list, LB_GETTOPINDEX, 0, 0).max(0) as usize;
            let was_visible = IsWindowVisible(list) != 0;
            if was_visible {
                SendMessageW(list, WM_SETREDRAW, 0, 0);
            }
            SendMessageW(list, LB_RESETCONTENT, 0, 0);
            for track in &self.queue {
                SendMessageW(list, LB_ADDSTRING, 0, wide(&track.title).as_ptr() as isize);
            }
            if !self.queue.is_empty() {
                SendMessageW(list, LB_SETTOPINDEX, top.min(self.queue.len() - 1), 0);
                if let Some(index) = selected.filter(|&index| index < self.queue.len()) {
                    SendMessageW(list, LB_SETCURSEL, index, 0);
                }
            }
            if was_visible {
                SendMessageW(list, WM_SETREDRAW, 1, 0);
            }
            let show = if self.queue.is_empty() {
                SW_HIDE
            } else {
                SW_SHOWNA
            };
            ShowWindow(list, show);
            scrollbar::sync(self.ui.queue_scrollbar);
        }
        self.highlight_queue_track();
        theme::set_queue_empty(self.ui.window, self.queue.is_empty());
    }

    fn highlight_queue_track(&self) {
        if !self.queue_open {
            return;
        }
        let playing = self.cursor.filter(|&index| {
            self.current
                .as_ref()
                .zip(self.queue.get(index))
                .is_some_and(|(current, queued)| Arc::ptr_eq(current, queued))
        });
        QUEUE_PLAYING.with(|slot| slot.set(playing));
        unsafe {
            InvalidateRect(self.ui.queue_list, null(), 0);
        }
    }

    fn update(&mut self, update: Update) {
        match update {
            Update::Catalog(tracks, fetched) => {
                if fetched {
                    self.catalog_loaded = true;
                    self.loaded.remove("catalog-loading");
                }
                self.catalog = tracks;
                if self.page == Page::Catalog {
                    self.show_rows();
                }
            }
            Update::Search(query, matches) => {
                if self.page == Page::Catalog && query == get(self.ui.search).trim() {
                    self.server_matches = Some((query, matches));
                    self.show_rows();
                }
            }
            Update::ArchiveSearch(path, channel, query, matches) => {
                if self.page == Page::Files
                    && self.folder == path
                    && self.channel == channel
                    && query == get(self.ui.search).trim()
                {
                    self.server_matches = Some((query, matches));
                    self.show_rows();
                }
            }
            Update::Tracks(page, tracks) => {
                if page == Page::Community {
                    self.community = tracks;
                    if page == self.page {
                        self.show_rows();
                    }
                }
            }
            Update::Files(folder, channel, tracks)
                if folder == self.folder && channel == self.channel =>
            {
                self.archive = tracks;
                if self.page == Page::Files {
                    self.show_rows();
                }
            }
            Update::Files(..) => {}
            Update::Albums(albums) => {
                self.albums = albums;
                if self.page == Page::Albums {
                    self.set_groups();
                    self.show_rows();
                    self.restore_group();
                }
            }
            Update::Local(tracks) => {
                let mut paths: BTreeSet<_> = self
                    .state
                    .library
                    .iter()
                    .map(|track| track.path.to_lowercase())
                    .collect();
                let count = self.state.library.len();
                self.state.library.extend(
                    tracks
                        .into_iter()
                        .filter(|track| paths.insert(track.path.to_lowercase()))
                        .map(Arc::new),
                );
                self.state
                    .library
                    .sort_by_cached_key(|track| track.title.to_lowercase());
                if self.page == Page::Local {
                    self.show_rows();
                }
                self.status(&format!(
                    "Added {} local tracks",
                    self.state.library.len() - count
                ));
                self.changed();
            }
            Update::Radio(radio) => {
                self.radio_busy = false;
                self.radio = Some(radio.state);
                let start = self.loaded.remove("radio-start");
                let mut current = radio.track;
                if current.artwork.is_empty() {
                    let title = current.title.to_lowercase();
                    if let Some(found) =
                        self.catalog
                            .iter()
                            .chain(self.archive.iter())
                            .find(|track| {
                                !track.artwork.is_empty() && track.title.to_lowercase() == title
                            })
                    {
                        current.artwork = found.artwork.clone();
                        current.id = found.id;
                        current.path = found.path.clone();
                        current.channel = found.channel.clone();
                    }
                }
                let track = Arc::new(current);
                if self.player_active
                    && self
                        .current
                        .as_ref()
                        .is_some_and(|current| current.category == "999 FM")
                {
                    let changed = self.current.as_ref().is_some_and(|old| {
                        old.title != track.title
                            || old.artist != track.artist
                            || old.url != track.url
                    });
                    if changed {
                        self.current = Some(track);
                        self.now();
                        self.sync_discord();
                    }
                } else if start {
                    self.begin(track);
                }
                self.layout();
                self.refresh_radio();
            }
            Update::Lyrics(id, text) => {
                if self
                    .current
                    .as_ref()
                    .is_some_and(|track| track.identity() == id)
                {
                    self.plain = text.lyrics.unwrap_or_default();
                    self.synced = model::lrc(&text.synced_lyrics.unwrap_or_default());
                    self.lyric_line = usize::MAX;
                    self.paint_lyrics(0);
                }
            }
            Update::Saved(key, track) => {
                if self
                    .state
                    .offline
                    .get(&key)
                    .is_some_and(|local| Path::new(&local.path).is_file())
                {
                    let _ = fs::remove_file(&track.path);
                    return;
                }
                self.status(&format!("Saved offline · {}", track.title));
                self.state.offline.insert(key, track);
                self.changed();
                if self.page == Page::Offline {
                    self.show_rows();
                }
            }
            Update::Fallback(generation, file) => {
                if generation == self.generation && self.current.is_some() {
                    self.temp_audio = Some(file.clone());
                    self.open_player(&file.to_string_lossy());
                } else {
                    let _ = fs::remove_file(file);
                }
            }
            Update::AudioOpenFailed(generation, error) if generation == self.generation => {
                self.recover(&error)
            }
            Update::AudioPosition(generation, position, duration)
                if generation == self.generation =>
            {
                self.sampling = false;
                if self
                    .pending_seek
                    .is_some_and(|t| t.elapsed() < Duration::from_secs(2))
                {
                    return;
                }
                if self.pending_seek.take().is_some() {
                    let _ = self.audio.send(AudioCommand::Volume(self.state.volume));
                }
                self.position = position;
                if duration > 0 {
                    self.duration = duration;
                }
                self.sync_discord();
                if !self.moving {
                    self.render_progress();
                }
            }
            Update::AudioOpenFailed(..) | Update::AudioPosition(..) => {}
            Update::Session(generation, track) if generation == self.generation => {
                self.begin(track)
            }
            Update::Session(..) => {}
            Update::Account(account, warning) => {
                self.login_busy = false;
                let label = format!(
                    "Signed in as {} · cloud playlists and likes loaded",
                    account.name
                );
                // If a local placeholder was opened while sign-in was restoring,
                // follow its populated cloud counterpart once the sync completes.
                if self.page == Page::Playlists
                    && let Some(name) = self.groups.get(self.group)
                    && self.state.playlists.get(name).is_some_and(Vec::is_empty)
                    && let Some(i) = account.playlists.iter().position(|p| {
                        !p.tracks.is_empty() && p.name.trim().eq_ignore_ascii_case(name.trim())
                    })
                {
                    self.group = self.state.playlists.len() + i;
                }
                self.account = Some(account);
                if matches!(
                    self.page,
                    Page::Playlists | Page::Liked | Page::Collection | Page::Profile
                ) {
                    self.set_groups();
                    self.show_rows();
                    self.restore_group();
                }
                self.refresh_settings();
                self.status(warning.as_deref().unwrap_or(&label));
            }
            Update::PlaylistAdded {
                token,
                id,
                track,
                added,
            } => {
                let Some(account) = self.account.as_mut().filter(|a| a.token == token) else {
                    return;
                };
                let Some((index, list)) = account
                    .playlists
                    .iter_mut()
                    .enumerate()
                    .find(|(_, list)| list.id == Some(id))
                else {
                    return;
                };
                let status = if added { "Added to" } else { "Already in" };
                let message = format!("{status} Cloud · {}", list.name);
                // A concurrent account refresh may already include the new entry.
                if !list.tracks.iter().any(|old| {
                    if track.id != 0 {
                        old.id == track.id
                    } else {
                        old.id == 0 && old.archive_audio() == track.archive_audio()
                    }
                }) {
                    list.tracks.push(track);
                    if overview::active(self) {
                        overview::refresh(self);
                    }
                    if self.page == Page::Playlists
                        && self.group == self.state.playlists.len() + index
                    {
                        self.show_rows();
                    }
                }
                self.status(&message);
            }
            Update::Preview(title, text) => {
                self.set_queue_open(false);
                self.lyrics_open = true;
                self.file_preview = true;
                self.layout();
                set(self.ui.detail, &format!("{title}\r\n\r\n{}", crlf(&text)));
            }
            Update::Art(path, image) => {
                let refresh_player = theme::complete_art(path, image);
                if refresh_player {
                    self.refresh_cover_palette();
                    theme::refresh_now_art(self.ui.window);
                    self.publish_media_track();
                }
                if overview::active(self) {
                    overview::refresh(self);
                }
                unsafe {
                    InvalidateRect(self.ui.list, null(), 0);
                }
            }
            Update::Error(message) => {
                if message.starts_with("Discography refresh:") {
                    self.loaded.remove("catalog-loading");
                }
                // Forgotten, so opening the page again asks again.
                if message.starts_with("Community:") {
                    self.loaded.remove("community");
                }
                if message.starts_with("Albums:") {
                    self.loaded.remove("albums");
                }
                if message.starts_with("Archive:") {
                    self.requested_files = None;
                }
                if message.starts_with("Sign-in:") {
                    self.login_busy = false;
                }
                if message.starts_with("Radio:") {
                    self.loaded.remove("radio-start");
                    self.radio_busy = false;
                    self.refresh_radio();
                }
                self.refresh_settings();
                self.status(&message);
            }
        }
    }
}

fn crlf(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\n', "\r\n")
}

fn parse_clock_ms(value: &str) -> u64 {
    let value = value.trim();
    if value.is_empty() || value == "--:--" {
        return 0;
    }
    let mut total = 0u64;
    let mut parts = 0u32;
    for part in value.split(':') {
        let Ok(number) = part.trim().parse::<u64>() else {
            return 0;
        };
        total = total.saturating_mul(60).saturating_add(number);
        parts += 1;
    }
    if parts == 0 {
        0
    } else {
        total.saturating_mul(1000)
    }
}

impl App {
    fn key(&mut self, key: u16) -> bool {
        unsafe {
            let control = GetKeyState(VK_CONTROL as i32) < 0;
            let shift = GetKeyState(VK_SHIFT as i32) < 0;
            let focus = GetFocus();
            match (key, control, shift) {
                (VK_ESCAPE, false, false) if self.queue_open => self.set_queue_open(false),
                (VK_ESCAPE, false, false) if overview::active(self) => {
                    self.open_page(overview::back())
                }
                (VK_ESCAPE, false, false) if self.page == Page::Wrld && !self.mini => {
                    self.open_page(self.wrld_return)
                }
                (VK_RETURN, false, false)
                    if focus == self.ui.search && self.page == Page::Catalog =>
                {
                    self.search_catalog()
                }
                (VK_RETURN, false, false)
                    if focus == self.ui.search && self.page == Page::Files =>
                {
                    self.search_archive()
                }
                (VK_RETURN, false, false) if focus == self.ui.list => self.activate(),
                (VK_RETURN, false, false) if focus == self.ui.queue_list => {
                    self.queue_action(QUEUE_PLAY)
                }
                (VK_SPACE, false, false) if focus == self.ui.list => self.play_pause(),
                (0x46, true, false) if self.page != Page::Wrld && !overview::active(self) => {
                    SetFocus(self.ui.search);
                }
                (0x4C, false, true) if focus != self.ui.search && focus != self.ui.detail => {
                    self.toggle_lyrics()
                }
                (VK_RIGHT, true, false) => self.skip(1),
                (VK_LEFT, true, false) => self.skip(-1),
                (VK_DELETE, false, false) if focus == self.ui.list => self.remove(),
                (VK_DELETE, false, false) if focus == self.ui.queue_list => {
                    self.queue_action(QUEUE_REMOVE)
                }
                (VK_F5, false, false) => self.load(true),
                _ => return false,
            }
        }
        true
    }

    fn command(&mut self, id: u16, code: u16) {
        if matches!(id, NAV | GROUP | SEARCH | LIST | QUEUE_LIST) {
            match (id, code as u32) {
                (LIST, LBN_DBLCLK) => self.activate(),
                (QUEUE_LIST, LBN_DBLCLK) => self.queue_action(QUEUE_PLAY),
                (NAV, LBN_SELCHANGE) => {
                    let index = unsafe { SendMessageW(self.ui.nav, LB_GETCURSEL, 0, 0) };
                    if let Some((page, _)) = PAGES.get(index as usize) {
                        self.open_page(*page);
                    }
                }
                (GROUP, CBN_SELCHANGE) => {
                    self.restoring_group = false;
                    self.group = combo_at(self.ui.group);
                    self.show_rows();
                }
                (SEARCH, EN_CHANGE) => self.search_changed(),
                _ => {}
            }
            return;
        }
        match id {
            TABLE_HEADER => {
                let mut point = unsafe { screen_point(GetMessagePos()) };
                if unsafe { ScreenToClient(self.ui.header, &mut point) } == 0 || point.x < 0 {
                    return;
                }
                let mut edge = 0;
                let column = TABLE_COLUMNS
                    .with(Cell::get)
                    .into_iter()
                    .zip(TableColumn::ALL)
                    .find_map(|(width, column)| {
                        edge += width;
                        (width > 0 && point.x < edge).then_some(column)
                    });
                if let Some(column) = column {
                    let mut values = self
                        .visible
                        .iter()
                        .filter_map(|&index| column.value(&self.shown[index], self.page));
                    let Some(first) = values.next() else {
                        return;
                    };
                    if !values.any(|value| value != first) {
                        return;
                    }
                    let selected = self.selected().map(|(index, _)| index);
                    self.column_sort = match self.column_sort {
                        Some((current, false)) if current == column => Some((column, true)),
                        Some((current, true)) if current == column => None,
                        _ => Some((column, false)),
                    };
                    self.filter();
                    if let Some(row) = self
                        .visible
                        .iter()
                        .position(|&index| Some(index) == selected)
                    {
                        unsafe {
                            SendMessageW(self.ui.list, LB_SETCURSEL, row, 0);
                        }
                    }
                }
            }
            TAB_SONGS => self.open_page(Page::Catalog),
            TAB_ALBUMS => self.open_page(Page::Albums),
            TAB_FILES => self.open_page(Page::Files),
            id if self.page == Page::Files
                && (ARCHIVE_FIRST..ARCHIVE_FIRST + ARCHIVES.len() as u16).contains(&id) =>
            {
                let (channel, _, _) = ARCHIVES[(id - ARCHIVE_FIRST) as usize];
                if self.channel != channel {
                    self.go_files(String::new(), channel.to_owned());
                }
            }
            MENU_LIBRARY => self.open_page(Page::Profile),
            LIBRARY_TOOLS => self.popup_at(LIBRARY_MENU, self.ui.control(id)),
            BACK_TO_LISTS => self.open_page(Page::Collection),
            MENU_ACCOUNT => self.open_page(Page::Settings),
            BREADCRUMB => self.breadcrumb_click(),
            OPEN_QUEUE => self.set_queue_open(!self.queue_open),
            QUEUE_PLAY | QUEUE_MOVE_UP | QUEUE_MOVE_DOWN | QUEUE_REMOVE => self.queue_action(id),
            id if (THEME_FIRST..THEME_FIRST + theme::THEMES.len() as u16).contains(&id) => {
                self.apply_theme((id - THEME_FIRST) as usize);
            }
            TRACK_ACTIONS => self.track_menu(self.ui.control(id)),
            FILTER => {
                let entries: [(u16, &str); CATEGORIES.len()] =
                    std::array::from_fn(|index| (CATEGORY_FIRST + index as u16, CATEGORIES[index]));
                self.popup_at(&entries, self.ui.control(id));
            }
            FILE_BACK => self.files_back(),
            FILE_FORWARD => self.files_forward(),
            FILE_HOME => {
                let channel = self.channel.clone();
                self.go_files(String::new(), channel);
            }
            SORT => {
                if self.page == Page::Files {
                    self.popup_at(
                        &[
                            (SORT_BY_TITLE, "Name A-Z"),
                            (SORT_BY_TITLE_DESC, "Name Z-A"),
                        ],
                        self.ui.control(id),
                    );
                } else {
                    self.popup_at(
                        &[
                            (SORT_BY_DATE, "Latest leak date"),
                            (SORT_BY_TITLE, "Title A–Z"),
                        ],
                        self.ui.control(id),
                    );
                }
            }
            SORT_BY_DATE | SORT_BY_TITLE | SORT_BY_TITLE_DESC => {
                self.column_sort = None;
                if self.page == Page::Files {
                    self.file_sort = if id == SORT_BY_TITLE_DESC {
                        FileSort::NameDesc
                    } else {
                        FileSort::NameAsc
                    };
                    self.ui.button(SORT, self.file_sort.label());
                } else {
                    self.sort_titles = id == SORT_BY_TITLE;
                    self.ui.button(
                        SORT,
                        if self.sort_titles {
                            "Title A–Z"
                        } else {
                            "Latest first"
                        },
                    );
                }
                self.filter();
            }
            id if self.page == Page::Catalog
                && (CATEGORY_FIRST..CATEGORY_FIRST + CATEGORIES.len() as u16).contains(&id) =>
            {
                self.group = (id - CATEGORY_FIRST) as usize;
                self.ui.button(
                    FILTER,
                    if self.group == 0 {
                        "Filter"
                    } else {
                        CATEGORIES[self.group]
                    },
                );
                self.filter();
            }
            OPEN_SELECTED => self.activate(),
            PLAY => self.play_pause(),
            PREV => self.skip(-1),
            NEXT => self.skip(1),
            STOP => self.stop(),
            DISCORD => {
                self.state.discord_presence = !self.state.discord_presence;
                // Queue this preference immediately, independent of delayed playback saves.
                self.save();
                if self.state.discord_presence {
                    self.sync_discord();
                } else {
                    self.discord.shutdown();
                }
                self.status(if self.state.discord_presence {
                    "Discord presence on · Song titles are shared while playing"
                } else {
                    "Discord presence off"
                });
            }
            SHUFFLE => {
                self.shuffle = !self.shuffle;
                self.ui.button(
                    SHUFFLE,
                    if self.shuffle {
                        "Shuffle: on"
                    } else {
                        "Shuffle: off"
                    },
                );
            }
            REPEAT => {
                self.repeat = !self.repeat;
                self.ui.button(
                    REPEAT,
                    if self.repeat {
                        "Repeat: one"
                    } else {
                        "Repeat: off"
                    },
                );
            }
            REFRESH => self.load(true),
            UP => {
                if self.page == Page::Files {
                    let parent = self
                        .folder
                        .rsplit_once('/')
                        .map_or_else(String::new, |(parent, _)| parent.to_owned());
                    let channel = self.channel.clone();
                    self.go_files(parent, channel);
                }
            }
            QUEUE => {
                if let Some((_, track)) = self.selected().filter(|(_, t)| playable(t)) {
                    let next = self
                        .cursor
                        .map_or(0, |index| index + 1)
                        .min(self.queue.len());
                    if self.queue.is_empty() && self.current.is_none() {
                        self.remember_origin();
                    }
                    self.queue.insert(next, track.clone());
                    self.refresh_queue(None);
                    self.status(&format!("Queued next · {}", track.title));
                }
            }
            LIKE => self.like(),
            DOWNLOAD => self.download(),
            DOWNLOAD_SET => self.download_playlist(),
            OFFLINE_REMOVE => self.remove_offline(),
            LYRICS => self.toggle_lyrics(),
            OPEN_WRLD => {
                if self.mini {
                    self.toggle_mini();
                    self.open_page(Page::Wrld);
                } else if self.page == Page::Wrld {
                    self.open_page(self.wrld_return);
                } else {
                    self.open_page(Page::Wrld);
                }
            }
            RADIO => {
                if self.loaded.insert("radio-start") {
                    self.status("Connecting to 999 FM…");
                    self.start(move || {
                        catalog::radio()
                            .map(Update::Radio)
                            .map_err(|e| io::Error::other(format!("Radio: {e}")))
                    });
                }
            }
            ADD_FILES => {
                if let Some(path) = picker(
                    self.ui.window,
                    false,
                    "Audio files\0*.mp3;*.m4a;*.aac;*.wma;*.wav;*.flac;*.aiff;*.ogg;*.opus\0All files\0*.*\0\0",
                    "",
                ) {
                    self.update(Update::Local(vec![Track::local(&path)]));
                    self.open_page(Page::Local);
                }
            }
            OPEN_FOLDER => {
                if let Some(path) = pick_folder(self.ui.window) {
                    self.scan_folder(path);
                }
            }
            NEW_PLAYLIST => self.create_playlist(),
            IMPORT => self.import(),
            EXPORT => self.export(),
            REMOVE => self.remove(),
            MOVE_UP => self.reorder(-1),
            MOVE_DOWN => self.reorder(1),
            MINI => self.toggle_mini(),
            TRAY_COMMAND => self.toggle_tray(),
            SWITCH_FULL => self.switch_to_full(),
            SIGN_IN => {
                self.sign_in();
                self.refresh_settings();
            }
            SIGN_OUT => {
                self.sign_out();
                self.refresh_settings();
            }
            SYNC => {
                self.sync_account();
                self.refresh_settings();
            }
            SET_MINI => {
                self.toggle_mini();
                self.refresh_settings();
            }
            SET_QUEUE => {
                let open = !self.queue_open;
                self.set_queue_open(open);
                self.refresh_settings();
            }
            SET_LYRICS => {
                self.toggle_lyrics();
                self.refresh_settings();
            }
            SET_DISCORD => {
                self.command(DISCORD, 0);
                self.refresh_settings();
            }
            SET_SHUFFLE => {
                self.command(SHUFFLE, 0);
                self.refresh_settings();
            }
            SET_REPEAT => {
                self.command(REPEAT, 0);
                self.refresh_settings();
            }
            SET_GRADIENT => {
                self.state.gradient = !self.state.gradient;
                theme::set_gradient(self.state.gradient);
                theme::dark_caption(self.ui.window);
                self.changed();
                self.refresh_settings();
                unsafe {
                    RedrawWindow(
                        self.ui.window,
                        null(),
                        null_mut(),
                        RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_UPDATENOW,
                    );
                }
            }
            SET_GLASS => {
                self.state.glass = !self.state.glass;
                theme::set_glass(self.state.glass, self.ui.window);
                self.changed();
                self.refresh_settings();
                self.layout();
                unsafe {
                    RedrawWindow(
                        self.ui.window,
                        null(),
                        null_mut(),
                        RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_UPDATENOW | RDW_FRAME,
                    );
                }
            }
            SET_GLASS_COVER => {
                if !self.state.glass_cover {
                    self.state.glass_cover = true;
                    theme::set_cover_tint(true);
                    self.refresh_palette_surfaces();
                    self.changed();
                }
            }
            RADIO_PROPOSE => self.radio_action(r#"{"type":"propose_skip"}"#),
            RADIO_YES => self.radio_action(r#"{"type":"vote","value":true}"#),
            RADIO_NO => self.radio_action(r#"{"type":"vote","value":false}"#),
            QUIT => self.quit(),
            _ => {}
        }
    }

    fn selected_or_current(&self) -> Option<Arc<Track>> {
        self.selected()
            .map(|(_, track)| track)
            .or_else(|| self.current.clone())
    }

    fn search_changed(&mut self) {
        if self.server_matches.take().is_some() {
            self.shown = if self.page == Page::Catalog {
                self.catalog.clone()
            } else {
                self.archive.clone()
            };
        }
        unsafe {
            SetTimer(self.ui.window, SEARCH_DELAY, 75, None);
        }
    }

    fn search_catalog(&self) {
        let query = get(self.ui.search).trim().to_owned();
        if query.is_empty() {
            return;
        }
        self.status("Searching the catalogue and lyrics…");
        self.start(move || {
            catalog::search_songs(&query).map(|tracks| Update::Search(query, tracks))
        });
    }

    fn search_archive(&self) {
        let query = get(self.ui.search).trim().to_owned();
        if query.is_empty() {
            return;
        }
        let (path, channel) = (self.folder.clone(), self.channel.clone());
        self.status("Searching the archive…");
        self.start(move || {
            catalog::search_files(&path, &channel, &query)
                .map(|tracks| Update::ArchiveSearch(path, channel, query, tracks))
        });
    }

    fn activate(&mut self) {
        let Some((_, track)) = self.selected() else {
            return;
        };
        if track.folder {
            self.go_files(track.path.clone(), self.channel.clone());
        } else if playable(&track) {
            self.remember_origin();
            self.queue = self
                .visible
                .iter()
                .filter_map(|&index| {
                    let candidate = &self.shown[index];
                    playable(candidate).then_some(candidate.clone())
                })
                .collect();
            self.cursor = self
                .queue
                .iter()
                .position(|candidate| Arc::ptr_eq(candidate, &track));
            self.refresh_queue(self.cursor);
            self.begin(track);
        } else if self.page == Page::Files && !track.path.is_empty() {
            self.preview(track);
        } else if self.page != Page::Stats {
            self.status("This catalogue entry has no attached audio. Search the archive or community edits for a recording.");
        }
    }

    fn preview(&self, track: Arc<Track>) {
        let Some(url) = track.source() else {
            return;
        };
        let extension = Path::new(&track.path)
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if matches!(extension.as_str(), "txt" | "lrc" | "md" | "log" | "json") {
            self.start(move || {
                let mut bytes = Vec::new();
                http::transfer(&url, None, None, &mut bytes, 512 * 1024)?;
                Ok(Update::Preview(
                    track.title.clone(),
                    String::from_utf8_lossy(&bytes).into_owned(),
                ))
            });
        } else if let Err(error) = open_url(&url) {
            self.status(&error.to_string());
        }
    }

    fn play_pause(&mut self) {
        if self.player_active {
            let _ = self.audio.send(AudioCommand::Toggle);
        } else if let Some(track) = self.current.clone() {
            self.begin_at(track, self.position, self.counted);
        } else if self.selected().is_some() {
            self.activate();
        } else if let Some(track) = self.queue.first().cloned() {
            self.cursor = Some(0);
            self.begin(track);
        }
    }

    fn set_playing(&mut self, playing: bool) {
        if self.player_active {
            let _ = self.audio.send(AudioCommand::SetPlaying(playing));
        } else if playing {
            self.play_pause();
        }
    }

    fn media_navigation(&self) {
        let previous = self.cursor.is_some_and(|index| index > 0)
            || (!self.queue.is_empty() && self.player_active && self.position / 1000 >= 4);
        let next = self.cursor.map_or(!self.queue.is_empty(), |index| {
            index + 1 < self.queue.len() || (self.shuffle && self.queue.len() > 1)
        });
        if let Some(media) = &self.media {
            media.navigation(previous, next);
        }
        if let Some(taskbar) = &self.taskbar {
            let playable =
                self.current.is_some() || !self.queue.is_empty() || self.selected().is_some();
            taskbar.update(previous, self.playing, playable, next);
        }
    }

    fn skip(&mut self, direction: i32) {
        if self.queue.is_empty() {
            return;
        }
        let index = if direction > 0 && self.shuffle && self.queue.len() > 1 {
            self.rng ^= self.rng << 13;
            self.rng ^= self.rng >> 7;
            self.rng ^= self.rng << 17;
            let current = self.cursor.unwrap_or(0);
            (current + 1 + self.rng as usize % (self.queue.len() - 1)) % self.queue.len()
        } else if let Some(current) = self.cursor {
            if direction < 0 && self.player_active && self.position > 3500 {
                let _ = self.audio.send(AudioCommand::Seek(self.generation, 0));
                return;
            }
            let next = current as i32 + direction;
            if !(0..self.queue.len() as i32).contains(&next) {
                if direction > 0 {
                    self.stop();
                }
                return;
            }
            next as usize
        } else {
            0
        };
        self.cursor = Some(index);
        self.begin(self.queue[index].clone());
    }

    fn begin(&mut self, track: Arc<Track>) {
        self.begin_at(track, 0, false);
    }
    fn begin_at(&mut self, track: Arc<Track>, offset: u64, counted: bool) {
        let was_radio = self.radio_mode();
        self.loaded.remove("radio-start");
        let duration = self.duration;
        self.clear_audio();
        self.counted = counted;
        if offset > 0 {
            self.duration = duration;
            self.position = offset;
            self.resume_at = offset;
        }
        self.retry = false;
        self.last_clock = u64::MAX;
        self.plain.clear();
        self.synced.clear();
        self.file_preview = false;
        self.lyric_line = usize::MAX;
        let key = track.identity();
        let source = self
            .state
            .offline
            .get(&key)
            .filter(|local| Path::new(&local.path).is_file())
            .and_then(|track| track.source())
            .or_else(|| track.source());
        self.current = Some(track);
        self.highlight_queue_track();
        self.radio_refresh = Instant::now();
        self.now();
        self.render_progress();
        self.paint_lyrics(0);
        if let Some(source) = source {
            self.open_player(&source);
            if self.lyrics_open {
                self.request_lyrics();
            }
        } else if let Some(track) = self
            .current
            .clone()
            .filter(|track| track.category == "Session")
        {
            let generation = self.generation;
            self.status("Looking for a playable session edit…");
            self.start(move || {
                catalog::session_edit(&track).map(|edit| Update::Session(generation, edit))
            });
        }
        if (was_radio || self.radio_mode()) && self.queue_open {
            self.refresh_queue(self.cursor);
        }
        self.layout();
    }

    fn open_player(&mut self, source: &str) {
        self.status("Opening audio…");
        self.player_active = self
            .audio
            .send(AudioCommand::Open(
                self.generation,
                source.to_owned(),
                if self.resume_at > 0 {
                    0
                } else {
                    self.state.volume
                },
            ))
            .is_ok();
        if !self.player_active {
            self.status("Windows audio worker is unavailable");
        }
    }

    fn recover(&mut self, message: &str) {
        let (position, duration) = (self.position, self.duration);
        self.clear_audio();
        self.position = position;
        self.duration = duration;
        self.resume_at = position;
        self.render_progress();
        let Some(track) = self
            .current
            .as_ref()
            .filter(|track| !track.local && track.category != "999 FM")
        else {
            self.status(message);
            return;
        };
        if self.retry {
            self.status(message);
            return;
        }
        let Some(source) = track.source() else {
            self.status(message);
            return;
        };
        self.retry = true;
        let generation = self.generation;
        let file = self
            .data
            .join(format!("stream-{}.{}", stamp(), extension(track)));
        self.status("Stream interrupted. Buffering the audio to disk…");
        self.start(move || {
            stream_file(&source, &file)?;
            Ok(Update::Fallback(generation, file))
        });
    }

    fn sync_discord(&mut self) {
        if self.state.discord_presence
            && self.playing
            && let Some(track) = &self.current
        {
            self.discord.play(track, self.position);
        } else {
            self.discord.clear();
        }
    }

    fn clear_audio(&mut self) {
        self.playing = false;
        self.discord.clear();
        self.generation = self.generation.wrapping_add(1);
        if self.player_active || self.temp_audio.is_some() {
            let _ = self.audio.send(AudioCommand::Close(self.temp_audio.take()));
        }
        self.player_active = false;
        if let Some(media) = &self.media {
            media.status(MediaPlaybackStatus::Stopped);
        }
        self.sampling = false;
        self.resume_at = 0;
        self.seek_preview = None;
        self.pending_seek = None;
        unsafe {
            if GetCapture() == self.ui.seek {
                ReleaseCapture();
            }
        }
        self.position = 0;
        self.duration = 0;
        self.last_clock = u64::MAX;
        self.last_duration = u64::MAX;
        self.seek_value = u64::MAX;
        self.ui.button(PLAY, "Play");
        self.media_navigation();
        unsafe {
            KillTimer(self.ui.window, PROGRESS);
            theme::set_slider_position(self.ui.seek, 0);
        }
        set(self.ui.clock, "0:00");
        set(self.ui.total, "0:00");
    }

    fn stop(&mut self) {
        self.clear_audio();
        self.status("Playback stopped");
    }

    fn audio_event(&mut self, event: WPARAM, error: LPARAM) {
        if (event >> 16) as u16 != self.generation {
            return;
        }
        let kind = event & 0xffff;
        if kind == audio::POSITION_SET {
            self.pending_seek = None;
            let _ = self.audio.send(AudioCommand::Volume(self.state.volume));
            if error < 0 {
                self.status("This source could not seek to that time.");
            }
            self.progress();
        } else if kind == 10 || (error < 0 && matches!(kind, 0 | 5 | 6)) {
            self.recover(&format!("Windows audio error 0x{:08X}", error as u32));
        } else if kind == audio::ENDED {
            if self
                .current
                .as_ref()
                .is_some_and(|track| track.category == "999 FM")
            {
                self.stop();
            } else if self.repeat {
                if let Some(track) = self.current.clone() {
                    self.begin(track);
                }
            } else {
                self.skip(1);
            }
        } else if kind == 0 {
            self.playing = true;
            if self.media.is_none() {
                self.media = MediaSession::new(self.ui.window).ok();
                self.publish_media_track();
            }
            if let Some(media) = &self.media {
                media.status(MediaPlaybackStatus::Playing);
            }
            self.media_navigation();
            self.ui.button(PLAY, "Pause");
            let offset = std::mem::take(&mut self.resume_at);
            if offset > 0 {
                self.pending_seek = Some(Instant::now());
                let _ = self.audio.send(AudioCommand::Seek(self.generation, offset));
            } else {
                let _ = self.audio.send(AudioCommand::Volume(self.state.volume));
            }
            unsafe {
                SetTimer(self.ui.window, PROGRESS, 450, None);
            }
            self.count_play();
            self.status("Playing");
            self.progress();
        } else if kind == 1 {
            self.playing = false;
            self.discord.clear();
            if let Some(media) = &self.media {
                media.status(MediaPlaybackStatus::Paused);
            }
            self.ui.button(PLAY, "Resume");
            self.media_navigation();
            unsafe {
                KillTimer(self.ui.window, PROGRESS);
            }
            self.progress();
            self.status("Paused");
        }
    }

    fn count_play(&mut self) {
        let Some(track) = self
            .current
            .as_ref()
            .filter(|track| !self.counted && track.category != "999 FM")
        else {
            return;
        };
        self.counted = true;
        let id = track.identity();
        if self.state.plays.contains_key(&track.title) || self.state.plays.len() < 30_000 {
            *self.state.plays.entry(track.title.clone()).or_default() += 1;
        }
        self.state.recent.retain(|old| old.identity() != id);
        self.state.recent.insert(0, track.clone());
        self.state.recent.truncate(160);
        self.changed();
        if matches!(self.page, Page::Stats | Page::Recent | Page::Profile) {
            self.show_rows();
        }
    }

    fn progress(&mut self) {
        if self.moving || !self.player_active {
            return;
        }
        if !self.sampling {
            self.sampling = self
                .audio
                .send(AudioCommand::Sample(self.generation))
                .is_ok();
        }
        if self
            .current
            .as_ref()
            .is_some_and(|track| track.category == "999 FM")
            && self.radio_refresh.elapsed() > Duration::from_secs(25)
        {
            self.radio_refresh = Instant::now();
            self.start(move || catalog::radio().map(Update::Radio));
        }
    }

    fn render_progress(&mut self) {
        if self.seek_preview.is_some() {
            return;
        }
        let millis = self.position;
        let duration = self.total_ms();
        if self.last_duration != duration / 1000 {
            self.last_duration = duration / 1000;
            set(self.ui.total, &catalog::clock(duration));
        }
        if duration > 0 {
            let value = millis.min(duration).saturating_mul(1000) / duration;
            let value = value.min(1000);
            if self.seek_value != value {
                self.seek_value = value;
                theme::set_slider_position(self.ui.seek, value as i32);
            }
        }
        if self.last_clock != millis / 1000 {
            if (self.last_clock >= 4) != (millis / 1000 >= 4) {
                self.media_navigation();
            }
            self.last_clock = millis / 1000;
            set(self.ui.clock, &catalog::clock(millis));
        }
        if self.lyrics_open {
            self.paint_lyrics(millis);
        }
    }

    fn scroll(&mut self, code: u16, hwnd: HWND) {
        let value = unsafe { SendMessageW(hwnd, TBM_GETPOS, 0, 0).max(0) as u32 };
        if hwnd == self.ui.seek {
            let duration = self.total_ms();
            if code as u32 == TB_ENDTRACK {
                // ReleaseCapture follows the commit. A lost capture instead
                // cancels the preview without seeking or changing playback.
                if self.seek_preview.take().is_some() {
                    self.last_clock = u64::MAX;
                    self.seek_value = u64::MAX;
                    self.render_progress();
                }
                return;
            }
            if self.current.is_none() || duration == 0 || self.radio_mode() {
                theme::set_slider_position(hwnd, 0);
                return;
            }
            let target = duration.saturating_mul(u64::from(value.min(1000))) / 1000;
            if code as u32 == TB_THUMBTRACK {
                if self.seek_preview.map(|v| v / 1000) != Some(target / 1000) {
                    set(self.ui.clock, &catalog::clock(target));
                }
                self.seek_preview = Some(target);
                return;
            }
            self.seek_preview = None;
            if !self.player_active {
                self.position = target;
            } else if self
                .audio
                .send(AudioCommand::Seek(self.generation, target))
                .is_ok()
            {
                self.pending_seek = Some(Instant::now());
                self.position = target;
            }
            self.last_clock = u64::MAX;
            self.seek_value = u64::MAX;
            self.render_progress();
        }
        if hwnd == self.ui.volume {
            self.apply_volume(value.min(100));
        }
    }

    fn volume_wheel(&mut self, keys: WPARAM, coordinates: LPARAM) -> bool {
        let screen = screen_point(coordinates as u32);
        let mut point = screen;
        unsafe {
            let mut slider = RECT::default();
            GetWindowRect(self.ui.volume, &mut slider);
            ScreenToClient(self.ui.window, &mut point);
            if PtInRect(&slider, screen) == 0 && !theme::over_volume_icon(point) {
                return false;
            }
        }
        self.volume_wheel += ((keys >> 16) as i16) as i32;
        let ticks = self.volume_wheel / 120;
        self.volume_wheel %= 120;
        if ticks != 0 {
            let volume = (self.state.volume as i32 + ticks * 5).clamp(0, 100) as u32;
            self.apply_volume(volume);
        }
        true
    }

    fn apply_volume(&mut self, volume: u32) {
        let volume = volume.min(100);
        theme::set_slider_position(self.ui.volume, volume as i32);
        if self.state.volume != volume {
            if volume == 0 {
                self.audible_volume = self.state.volume.min(100);
            }
            if volume == 0 || self.state.volume == 0 {
                theme::refresh_volume_icon(self.ui.window);
            }
            self.state.volume = volume;
            if self.player_active {
                let _ = self.audio.send(AudioCommand::Volume(volume));
            }
            self.changed();
        }
    }

    fn now(&self) {
        if let Some(track) = &self.current {
            set(self.ui.now, &track.title);
            set(self.ui.artist, &track.artist);
            let artwork = track.cover_key();
            theme::set_now(self.ui.window, &artwork, &track.title);
            self.refresh_cover_palette();
            set(self.ui.window, &format!("r-released — {}", track.title));
        }
        self.publish_media_track();
    }

    fn total_ms(&self) -> u64 {
        if self.duration > 0 {
            return self.duration;
        }
        self.current
            .as_ref()
            .map_or(0, |track| parse_clock_ms(&track.length))
    }

    fn radio_mode(&self) -> bool {
        self.current
            .as_ref()
            .is_some_and(|track| track.category == "999 FM")
    }

    fn refresh_settings(&self) {
        let on = |value: bool| if value { "on" } else { "off" };
        self.ui
            .button(SET_MINI, &format!("Mini player: {}", on(self.mini)));
        self.ui
            .button(SET_QUEUE, &format!("Queue panel: {}", on(self.queue_open)));
        self.ui.button(
            SET_LYRICS,
            &format!("Lyrics panel: {}", on(self.lyrics_open)),
        );
        self.ui.button(
            SET_DISCORD,
            &format!("Discord presence: {}", on(self.state.discord_presence)),
        );
        self.ui
            .button(SET_SHUFFLE, &format!("Shuffle: {}", on(self.shuffle)));
        self.ui
            .button(SET_REPEAT, &format!("Repeat one: {}", on(self.repeat)));
        self.ui.button(
            SET_GRADIENT,
            &format!("Gradient: {}", on(self.state.gradient)),
        );
        self.ui
            .button(SET_GLASS, &format!("Glass: {}", on(self.state.glass)));
        // A session that couldn't be loaded (no connection) can still be tried
        // again, or removed.
        let saved = self.account.is_none() && self.data.join("account-session.json").is_file();
        let signed_in = self.account.is_some() || saved;
        let status = if self.login_busy {
            "Contacting the account service...".to_owned()
        } else if let Some(account) = &self.account {
            format!("Signed in as {}", account.name)
        } else if saved {
            "Your account could not be loaded. Sync now tries again.".to_owned()
        } else {
            "Not signed in - cloud playlists and likes are unavailable.".to_owned()
        };
        set(self.ui.settings_status, &status);
        unsafe {
            if let Some(hwnd) = self.ui.control(SIGN_IN) {
                EnableWindow(hwnd, (!signed_in && !self.login_busy) as i32);
            }
            if let Some(hwnd) = self.ui.control(SYNC) {
                EnableWindow(hwnd, (signed_in && !self.login_busy) as i32);
            }
            if let Some(hwnd) = self.ui.control(SIGN_OUT) {
                EnableWindow(hwnd, (signed_in && !self.login_busy) as i32);
            }
            for id in [
                SET_MINI,
                SET_QUEUE,
                SET_LYRICS,
                SET_DISCORD,
                SET_SHUFFLE,
                SET_REPEAT,
                SET_GRADIENT,
                SET_GLASS,
                SET_GLASS_COVER,
                SIGN_IN,
                SYNC,
                SIGN_OUT,
                SWITCH_FULL,
            ] {
                if let Some(hwnd) = self.ui.control(id) {
                    InvalidateRect(hwnd, null(), 1);
                }
            }
        }
    }

    fn refresh_radio(&self) {
        let state = self.radio.as_ref();
        let mut head = "999 FM - Live".to_owned();
        if let Some(state) = state {
            if state.listeners > 0 {
                head = format!("999 FM  |  {} listening", state.listeners);
            }
        }
        set(self.ui.radio_head, &head);
        let vote = state.map(|state| &state.vote);
        let active = vote.is_some_and(|vote| vote.active);
        let voted = vote.is_some_and(|vote| vote.voted);
        let status = if self.radio_busy {
            "Sending request to 999 FM...".to_owned()
        } else if let Some(vote) = vote.filter(|vote| vote.active) {
            let label = if vote.track.is_empty() {
                "current track"
            } else {
                &vote.track
            };
            let mut line = format!("Skip vote: {label}  |  Yes {} / No {}", vote.yes, vote.no);
            if vote.votes_needed > 0 {
                line.push_str(&format!(" / {}", vote.votes_needed));
            }
            if vote.seconds_left > 0 {
                line.push_str(&format!("  |  {}s left", vote.seconds_left));
            }
            if vote.voted {
                line.push_str("  |  Voted");
            }
            line
        } else if let Some(state) = state.filter(|state| !state.up_next.is_empty()) {
            format!("No skip vote  |  Up next: {}", state.up_next)
        } else {
            "No skip vote active".to_owned()
        };
        set(self.ui.radio_status, &status);
        let propose = format!("Propose skip");
        let yes = format!("Yes ({})", vote.map_or(0, |vote| vote.yes));
        let no = format!("No ({})", vote.map_or(0, |vote| vote.no));
        self.ui.button(RADIO_PROPOSE, &propose);
        self.ui.button(RADIO_YES, &yes);
        self.ui.button(RADIO_NO, &no);
        let enabled = !self.radio_busy;
        unsafe {
            if let Some(hwnd) = self.ui.control(RADIO_PROPOSE) {
                EnableWindow(hwnd, (enabled && !active) as i32);
            }
            if let Some(hwnd) = self.ui.control(RADIO_YES) {
                EnableWindow(hwnd, (enabled && active && !voted) as i32);
            }
            if let Some(hwnd) = self.ui.control(RADIO_NO) {
                EnableWindow(hwnd, (enabled && active && !voted) as i32);
            }
            for id in [RADIO_PROPOSE, RADIO_YES, RADIO_NO] {
                if let Some(hwnd) = self.ui.control(id) {
                    InvalidateRect(hwnd, null(), 1);
                }
            }
        }
        if !self.radio_mode() {
            return;
        }
        let rows: Vec<Arc<Track>> = state
            .map(|state| {
                state
                    .queue
                    .iter()
                    .map(|title| {
                        Arc::new(Track {
                            title: title.clone(),
                            category: "999 FM".into(),
                            ..Track::default()
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        QUEUE_ROWS.with(|queue| queue.borrow_mut().clone_from(&rows));
        QUEUE_PLAYING.with(|slot| slot.set(None));
        unsafe {
            let list = self.ui.queue_list;
            let was_visible = IsWindowVisible(list) != 0;
            if was_visible {
                SendMessageW(list, WM_SETREDRAW, 0, 0);
            }
            SendMessageW(list, LB_RESETCONTENT, 0, 0);
            for row in &rows {
                SendMessageW(list, LB_ADDSTRING, 0, wide(&row.title).as_ptr() as isize);
            }
            if was_visible {
                SendMessageW(list, WM_SETREDRAW, 1, 0);
            }
            InvalidateRect(list, null(), 1);
            InvalidateRect(self.ui.queue_scrollbar, null(), 0);
        }
    }

    fn radio_action(&mut self, payload: &'static str) {
        if self.radio_busy || !self.radio_mode() {
            return;
        }
        self.radio_busy = true;
        self.start(move || {
            catalog::radio_send(payload)
                .map_err(|error| io::Error::other(format!("Radio: {error}")))?;
            std::thread::sleep(Duration::from_millis(450));
            catalog::radio()
                .map(Update::Radio)
                .map_err(|error| io::Error::other(format!("Radio: {error}")))
        });
        self.refresh_radio();
    }

    fn files_display(&self) -> String {
        let parts: Vec<_> = self
            .folder
            .split('/')
            .filter(|part| !part.is_empty())
            .collect();
        if parts.is_empty() {
            "Root".to_owned()
        } else {
            format!("Root > {}", parts.join(" > "))
        }
    }

    fn refresh_files_nav(&self) {
        set(self.ui.breadcrumb, &self.files_display());
        ACTIVE_ARCHIVE.with(|active| {
            active.set(
                ARCHIVES
                    .iter()
                    .position(|&(channel, _, _)| channel == self.channel),
            );
        });
        unsafe {
            for index in 0..ARCHIVES.len() {
                if let Some(hwnd) = self.ui.control(ARCHIVE_FIRST + index as u16) {
                    InvalidateRect(hwnd, null(), 0);
                }
            }
            if let Some(hwnd) = self.ui.control(FILE_BACK) {
                EnableWindow(hwnd, (!self.file_back.is_empty()) as i32);
            }
            if let Some(hwnd) = self.ui.control(FILE_FORWARD) {
                EnableWindow(hwnd, (!self.file_forward.is_empty()) as i32);
            }
            if let Some(hwnd) = self.ui.control(UP) {
                EnableWindow(hwnd, (!self.folder.is_empty()) as i32);
            }
            if let Some(hwnd) = self.ui.control(FILE_HOME) {
                EnableWindow(hwnd, !self.folder.is_empty() as i32);
            }
            for id in [FILE_BACK, FILE_FORWARD, FILE_HOME, UP] {
                if let Some(hwnd) = self.ui.control(id) {
                    InvalidateRect(hwnd, null(), 0);
                }
            }
            InvalidateRect(self.ui.breadcrumb, null(), 0);
        }
    }

    fn set_files_location(&mut self, folder: String, channel: String) {
        self.folder = folder;
        self.channel = channel;
        self.archive.clear();
        self.server_matches = None;

        self.refresh_files_nav();
        self.show_rows();
        self.load(false);
    }

    fn go_files(&mut self, folder: String, channel: String) {
        if self.folder == folder && self.channel == channel {
            return;
        }
        self.file_back
            .push((self.folder.clone(), self.channel.clone()));
        self.file_forward.clear();
        self.set_files_location(folder, channel);
    }

    fn files_back(&mut self) {
        if let Some(previous) = self.file_back.pop() {
            self.file_forward
                .push((self.folder.clone(), self.channel.clone()));
            self.set_files_location(previous.0, previous.1);
        }
    }

    fn files_forward(&mut self) {
        if let Some(next) = self.file_forward.pop() {
            self.file_back
                .push((self.folder.clone(), self.channel.clone()));
            self.set_files_location(next.0, next.1);
        }
    }

    fn breadcrumb_click(&mut self) {
        let text = get(self.ui.breadcrumb);
        let parts: Vec<&str> = text.split(" > ").collect();
        let mut point = screen_point(unsafe { GetMessagePos() });
        let mut client = RECT::default();
        let index = unsafe {
            ScreenToClient(self.ui.breadcrumb, &mut point);
            GetClientRect(self.ui.breadcrumb, &mut client);
            let dc = GetDC(self.ui.breadcrumb);
            let hit = theme::breadcrumb_hit(dc, client, &text, point.x);
            ReleaseDC(self.ui.breadcrumb, dc);
            hit
        };
        let Some(index) = index else {
            return;
        };
        let folder = if index == 0 || parts.len() <= 1 {
            String::new()
        } else {
            parts[1..=index.min(parts.len() - 1)].join("/")
        };
        let channel = self.channel.clone();
        self.go_files(folder, channel);
    }

    fn publish_media_track(&self) {
        if let (Some(media), Some(track)) = (&self.media, &self.current) {
            let artwork = theme::media_artwork(&track.cover_key());
            let _ = media.track(&track.title, &track.artist, artwork.as_deref());
        }
    }

    fn request_lyrics(&self) {
        let Some(track) = self.current.clone() else {
            return;
        };
        self.start(move || {
            catalog::lyrics(&track).map(|text| Update::Lyrics(track.identity(), text))
        });
    }

    fn toggle_lyrics(&mut self) {
        self.set_queue_open(false);
        self.lyrics_open = !self.lyrics_open;
        self.file_preview = false;
        self.lyric_line = usize::MAX;
        self.layout();
        self.paint_lyrics(self.position);
        if self.lyrics_open && self.plain.is_empty() && self.synced.is_empty() {
            self.request_lyrics();
        }
    }

    fn paint_lyrics(&mut self, millis: u64) {
        if !self.lyrics_open {
            set(self.ui.lyric, "");
            return;
        }
        if self.file_preview {
            return;
        }
        if self.synced.is_empty() {
            if self.lyric_line == usize::MAX - 1 {
                return;
            }
            self.lyric_line = usize::MAX - 1;
            if self.plain.is_empty() {
                set(self.ui.detail, "Lyrics will appear here when available.");
            } else {
                set(self.ui.detail, &crlf(&self.plain));
            }
            set(self.ui.lyric, "");
            return;
        }
        let index = self
            .synced
            .partition_point(|(time, _)| *time <= millis)
            .saturating_sub(1);
        if index == self.lyric_line {
            return;
        }
        self.lyric_line = index;
        let line = &self.synced[index].1;
        set(self.ui.lyric, line);
        let first = index.saturating_sub(5);
        let end = (index + 18).min(self.synced.len());
        let mut nearby = String::new();
        for (offset, (_, text)) in self.synced[first..end].iter().enumerate() {
            nearby.push_str(if first + offset == index {
                "▶  "
            } else {
                "     "
            });
            nearby.push_str(text);
            nearby.push_str("\r\n");
        }
        set(self.ui.detail, &nearby);
    }

    fn changed(&self) {
        unsafe {
            SetTimer(self.ui.window, SAVE, 750, None);
        }
    }
    fn save(&self) {
        let _ = self.save_tx.send(self.state.clone());
    }

    fn like(&mut self) {
        let Some(track) = self
            .selected_or_current()
            .filter(|track| !track.folder && self.page != Page::Stats)
        else {
            return;
        };
        let id = track.identity();
        if let Some(index) = self.state.liked.iter().position(|old| old.identity() == id) {
            self.state.liked.remove(index);
            self.status("Removed from local likes");
        } else {
            self.state.liked.insert(0, track);
            self.status("Added to local likes");
        }
        if self.page == Page::Liked {
            self.show_rows();
        }
        self.changed();
    }

    fn download(&mut self) {
        let Some(track) = self
            .selected_or_current()
            .filter(|track| playable(track) && !track.local && track.category != "999 FM")
        else {
            self.status("Select a stream to save offline");
            return;
        };
        let key = track.identity();
        if self
            .state
            .offline
            .get(&key)
            .is_some_and(|old| Path::new(&old.path).is_file())
        {
            self.status("This track is already available offline");
            return;
        }
        let folder = self.data.join("offline");
        let target = folder.join(format!("{}.{}", stamp(), extension(&track)));
        self.status(&format!("Saving {}…", track.title));
        self.start(move || {
            let track = resolve_source(track)?;
            let url = track
                .source()
                .ok_or_else(|| io::Error::other("This entry has no audio"))?;
            fs::create_dir_all(folder)?;
            let target = target.with_extension(extension(&track));
            stream_file(&url, &target)?;
            let local = Track {
                local: true,
                path: target.to_string_lossy().into_owned(),
                ..(*track).clone()
            };
            Ok(Update::Saved(key, Arc::new(local)))
        });
    }

    fn remove_offline(&mut self) {
        let Some((_, track)) = self.selected() else {
            return;
        };
        let Some((key, local)) = self
            .state
            .offline
            .iter()
            .find(|(key, local)| {
                local.path == track.path || (!track.local && **key == track.identity())
            })
            .map(|(key, local)| (key.clone(), local.clone()))
        else {
            self.status("This track is not saved offline");
            return;
        };
        self.state.offline.remove(&key);
        let _ = fs::remove_file(&local.path);
        self.status(&format!("Removed download · {}", track.title));
        if self.page == Page::Offline {
            self.show_rows();
        }
        self.changed();
    }

    fn download_playlist(&self) {
        if !matches!(self.page, Page::Albums | Page::Playlists) {
            self.status("Open an album or playlist first");
            return;
        }
        let tracks: Vec<_> = self
            .shown
            .iter()
            .filter(|track| playable(track) && !track.local)
            .filter(|track| {
                !self
                    .state
                    .offline
                    .get(&track.identity())
                    .is_some_and(|local| Path::new(&local.path).is_file())
            })
            .cloned()
            .collect();
        if tracks.is_empty() {
            self.status("No new stream tracks to save");
            return;
        }
        let folder = self.data.join("offline");
        let tx = self.tx.clone();
        let hwnd = self.ui.window as usize;
        self.status(&format!("Saving {} tracks offline…", tracks.len()));
        self.start(move || {
            fs::create_dir_all(&folder)?;
            let mut failed = 0;
            for track in tracks {
                let Ok(track) = resolve_source(track) else {
                    failed += 1;
                    continue;
                };
                let Some(url) = track.source() else {
                    failed += 1;
                    continue;
                };
                let file = folder.join(format!("{}.{}", stamp(), extension(&track)));
                if stream_file(&url, &file).is_err() {
                    failed += 1;
                    continue;
                }
                let local = Arc::new(Track {
                    local: true,
                    path: file.to_string_lossy().into_owned(),
                    ..(*track).clone()
                });
                if tx.send(Update::Saved(track.identity(), local)).is_err() {
                    break;
                }
                unsafe {
                    PostMessageW(hwnd as HWND, READY, 0, 0);
                }
            }
            Ok(Update::Error(if failed == 0 {
                "Offline playlist saved".into()
            } else {
                format!("{failed} tracks could not be saved")
            }))
        });
    }

    fn create_playlist(&mut self) {
        let Some(name) = prompt(self.ui.window, "New playlist", "Playlist name", "") else {
            return;
        };
        self.state.playlists.entry(name.clone()).or_default();
        self.changed();
        self.open_page(Page::Playlists);
        self.select_group(&name);
    }

    fn select_group(&mut self, name: &str) {
        if let Some(index) = self.groups.iter().position(|item| item == name) {
            self.group = index;
            unsafe {
                SendMessageW(self.ui.group, CB_SETCURSEL, index, 0);
            }
            self.show_rows();
        }
    }

    fn add_to_playlist(&mut self, track: Arc<Track>, choice: PlaylistChoice) {
        let name = match choice {
            PlaylistChoice::Local(name) => name,
            PlaylistChoice::New => {
                let Some(name) = prompt(self.ui.window, "New playlist", "Playlist name", "") else {
                    return;
                };
                name
            }
            PlaylistChoice::Cloud(id, label) => {
                let Some(account) = &self.account else { return };
                let token = account.token.clone();
                self.status(&format!("Adding to {label}…"));
                self.start(move || {
                    let added = catalog::add_cloud_track(id, &token, &track).map_err(|err| {
                        io::Error::other(format!("Could not add to {label}: {err}"))
                    })?;
                    Ok(Update::PlaylistAdded {
                        token,
                        id,
                        track,
                        added,
                    })
                });
                return;
            }
        };
        self.state
            .playlists
            .entry(name.clone())
            .or_default()
            .push(track);
        self.changed();
        if self.page == Page::Playlists {
            self.set_groups();
            self.select_group(&name);
        }
        self.status(&format!("Added to {name}"));
    }

    fn reorder(&mut self, direction: i32) {
        let Some((index, _)) = self.selected() else {
            return;
        };
        let next = index as i32 + direction;
        if next < 0 {
            return;
        }
        let next = next as usize;
        if self.page == Page::Playlists {
            let Some(tracks) = self
                .groups
                .get(self.group)
                .and_then(|name| self.state.playlists.get_mut(name))
            else {
                return;
            };
            if next >= tracks.len() {
                return;
            }
            tracks.swap(index, next);
            self.changed();
        } else {
            return;
        }
        self.show_rows();
        if let Some(row) = self.visible.iter().position(|index| *index == next) {
            unsafe {
                SendMessageW(self.ui.list, LB_SETCURSEL, row, 0);
            }
        }
    }

    fn remove(&mut self) {
        let Some((index, track)) = self.selected() else {
            return;
        };
        match self.page {
            Page::Local => {
                self.state.library.remove(index);
            }
            Page::Playlists => {
                if let Some(tracks) = self
                    .groups
                    .get(self.group)
                    .and_then(|name| self.state.playlists.get_mut(name))
                {
                    tracks.remove(index);
                }
            }
            Page::Liked => {
                let identity = track.identity();
                self.state.liked.retain(|old| old.identity() != identity);
            }
            _ => {
                self.status("Remove is available for local library entries, likes, the queue, and local playlists");
                return;
            }
        }
        self.show_rows();
        self.changed();
    }

    fn import(&mut self) {
        let Some(path) = picker(
            self.ui.window,
            false,
            "Playlists\0*.json;*.m3u;*.m3u8\0All files\0*.*\0\0",
            "",
        ) else {
            return;
        };
        match import_playlist(&path) {
            Ok((name, tracks)) => {
                let base = name;
                let mut name = base.clone();
                let mut suffix = 2;
                while self.state.playlists.contains_key(&name) {
                    name = format!("{base} ({suffix})");
                    suffix += 1;
                }
                let count = tracks.len();
                self.state.playlists.insert(name.clone(), tracks);
                self.changed();
                self.open_page(Page::Playlists);
                self.select_group(&name);
                self.status(&format!("Imported {count} playable items into {name}"));
            }
            Err(error) => self.status(&format!("Playlist import · {error}")),
        }
    }

    fn export(&mut self) {
        if !matches!(self.page, Page::Playlists | Page::Albums) || self.shown.is_empty() {
            self.status("Open a playlist or album to export");
            return;
        }
        let Some(path) = picker(
            self.ui.window,
            true,
            "JSON playlist\0*.json\0M3U playlist\0*.m3u8\0\0",
            "json",
        ) else {
            return;
        };
        let name = self
            .groups
            .get(self.group)
            .map_or("Playlist", String::as_str);
        let result = if path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        {
            model::write_json(
                &path,
                &serde_json::json!({ "name": name, "tracks": self.shown }),
            )
        } else {
            let mut text = String::from("#EXTM3U\n");
            for track in &self.shown {
                if let Some(source) = track
                    .source()
                    .filter(|source| !source.contains(['\n', '\r']))
                {
                    text.push_str(&format!(
                        "#EXTINF:-1,{}\n{source}\n",
                        track.title.replace(['\n', '\r'], " ")
                    ));
                }
            }
            fs::write(&path, text)
        };
        match result {
            Ok(()) => self.status(&format!("Exported {}", path.display())),
            Err(error) => self.status(&format!("Playlist export · {error}")),
        }
    }

    fn scan_folder(&mut self, path: PathBuf) {
        self.open_page(Page::Local);
        self.status("Scanning the local music folder…");
        self.start(move || model::scan(&path).map(Update::Local));
    }

    fn dropped(&mut self, drop: HDROP) {
        let mut paths = Vec::new();
        unsafe {
            let count = DragQueryFileW(drop, u32::MAX, null_mut(), 0);
            for index in 0..count {
                let size = DragQueryFileW(drop, index, null_mut(), 0);
                let mut buf = vec![0u16; size as usize + 1];
                DragQueryFileW(drop, index, buf.as_mut_ptr(), size + 1);
                paths.push(PathBuf::from(String::from_utf16_lossy(
                    &buf[..size as usize],
                )));
            }
            DragFinish(drop);
        }
        self.open_page(Page::Local);
        self.status("Adding dropped audio…");
        self.start(move || {
            let mut tracks = Vec::new();
            for path in paths {
                if path.is_dir() {
                    tracks.extend(model::scan(&path)?);
                } else if model::audio_file(&path) {
                    tracks.push(Track::local(&path));
                }
            }
            Ok(Update::Local(tracks))
        });
    }

    fn sign_in(&mut self) {
        if self.login_busy {
            self.status("Discord sign-in is already in progress");
            return;
        }
        if let Some(account) = &self.account {
            self.status(&format!("Already signed in as {}", account.name));
            return;
        }
        self.login_busy = true;
        self.status("Complete sign-in on the Unreleased player website");
        self.refresh_settings();
        let path = self.data.join("account-session.json");
        self.start(move || {
            catalog::login(open_url)
                .and_then(|token| open_session(&path, token))
                .map_err(|error| io::Error::other(format!("Sign-in: {error}")))
        });
    }

    /// Signs in with the code Unreleased passed on when it started Lite. If that
    /// doesn't work, with whatever session Lite still had.
    fn accept_handoff(&mut self) {
        self.login_busy = true;
        self.status("Signing in…");
        let path = self.data.join("account-session.json");
        self.start(move || {
            let code = io::read_to_string(io::stdin().take(4096))
                .and_then(|text| serde_json::from_str(&text).map_err(io::Error::other));
            code.and_then(|code| catalog::exchange(&code))
                .and_then(|token| open_session(&path, token))
                .or_else(|error| {
                    let token = session::load(&path).map_err(|_| error)?;
                    catalog::account(token).map(|account| Update::Account(account, None))
                })
                .map_err(|error| io::Error::other(format!("Sign-in: {error}")))
        });
    }

    fn switch_to_full(&mut self) {
        let Some(unreleased) = &self.unreleased else {
            return;
        };
        match open_unreleased(unreleased) {
            Ok(()) => self.quit(),
            Err(error) => self.status(&format!("Could not open Unreleased ({error})")),
        }
    }

    fn sign_out(&mut self) {
        if self.login_busy {
            self.status("Wait for the current account request to finish");
            return;
        }
        let path = self.data.join("account-session.json");
        let token = session::load(&path).ok();
        if let Err(error) = session::clear(&path) {
            self.status(&format!("Could not remove the saved session ({error})"));
            return;
        }
        end_session(self.account.take().map(|account| account.token).or(token));
        if matches!(self.page, Page::Liked | Page::Playlists) {
            self.set_groups();
            self.show_rows();
        }
        self.status("Signed out");
        self.refresh_settings();
    }

    fn restore_account(&mut self) -> bool {
        let path = self.data.join("account-session.json");
        match path.try_exists() {
            Ok(true) => {}
            Ok(false) => return false,
            Err(error) => {
                self.status(&format!("Could not find the saved session ({error})"));
                return true;
            }
        }
        self.login_busy = true;
        self.start(move || {
            session::load(&path)
                .and_then(|token| {
                    catalog::account(token).inspect_err(|error| {
                        // Signed out from somewhere else: the saved session is no use.
                        if error.kind() == io::ErrorKind::PermissionDenied {
                            let _ = session::clear(&path);
                        }
                    })
                })
                .map(|account| Update::Account(account, None))
                .map_err(|error| {
                    io::Error::other(format!(
                        "Sign-in: Could not restore the saved session ({error})"
                    ))
                })
        });
        true
    }

    fn sync_account(&mut self) {
        if self.login_busy {
            return;
        }
        let Some(account) = &self.account else {
            if !self.restore_account() {
                self.status("Sign in with Discord first");
            }
            return;
        };
        let token = account.token.clone();
        self.login_busy = true;
        self.status("Loading cloud playlists and likes…");
        self.start(move || {
            catalog::account(token)
                .map(|account| Update::Account(account, None))
                .map_err(|error| io::Error::other(format!("Sign-in: {error}")))
        });
    }

    fn toggle_mini(&mut self) {
        if !self.mini {
            self.set_queue_open(false);
        }
        self.mini = !self.mini;
        unsafe {
            ShowWindow(self.ui.window, SW_RESTORE);
            SetWindowPos(
                self.ui.window,
                null_mut(),
                0,
                0,
                px(if self.mini { 750 } else { 1260 }),
                px(if self.mini { 250 } else { 800 }),
                SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        self.layout();
    }

    fn track_menu(&mut self, anchor: Option<HWND>) {
        let Some((_, track)) = self.selected() else {
            if anchor.is_some() {
                self.popup_at(&[(REFRESH, "Refresh")], anchor);
            }
            return;
        };
        let saved = self.state.offline.iter().any(|(key, local)| {
            local.path == track.path || (!track.local && *key == track.identity())
        });
        let mut actions = Vec::with_capacity(9);
        if playable(&track) {
            actions.extend([
                (OPEN_SELECTED, "Open / play"),
                (QUEUE, "Queue next"),
                (ADD, "Add to playlist"),
            ]);
            actions.push(if saved {
                (OFFLINE_REMOVE, "Remove download")
            } else {
                (DOWNLOAD, "Save offline")
            });
        } else if self.page == Page::Files {
            actions.push((
                OPEN_SELECTED,
                if track.folder {
                    "Open folder"
                } else {
                    "Open file"
                },
            ));
        }
        if !track.folder && self.page != Page::Stats {
            actions.push((LIKE, "Toggle like"));
        }
        if self.page == Page::Playlists {
            actions.extend([(MOVE_UP, "Move up"), (MOVE_DOWN, "Move down")]);
        }
        if matches!(self.page, Page::Playlists | Page::Local | Page::Liked) {
            actions.push((REMOVE, "Remove"));
        }
        if anchor.is_some() {
            actions.push((REFRESH, "Refresh"));
        }
        if !actions.is_empty() {
            let mut choices = if playable(&track) {
                PlaylistChoice::list(&self.state, self.account.as_ref(), &track)
            } else {
                Vec::new()
            };
            let id = self.action_menu(&actions, anchor, &choices);
            if let Some(index) = id.checked_sub(PLAYLIST_FIRST) {
                if (index as usize) < choices.len() {
                    self.add_to_playlist(track, choices.swap_remove(index as usize));
                }
            } else if id != 0 {
                self.command(id as u16, 0);
            }
        }
    }
    fn tray_menu(&mut self) {
        self.popup(&[
            (TRAY_COMMAND, "Show window"),
            (PLAY, "Play / pause"),
            (NEXT, "Next"),
            (PREV, "Previous"),
            (QUIT, "Exit"),
        ]);
    }
    fn popup(&mut self, items: &[(u16, &str)]) {
        self.popup_at(items, None);
    }
    fn apply_theme(&mut self, index: usize) {
        let was_cover_theme = std::mem::replace(&mut self.state.glass_cover, false);
        theme::set_cover_tint(false);
        let applied = theme::set_theme(index);
        if was_cover_theme || self.state.theme != applied {
            self.state.theme = applied;
            self.changed();
        }
        self.refresh_palette_surfaces();
    }

    fn refresh_cover_palette(&self) {
        if theme::update_cover_tint() {
            self.refresh_palette_surfaces();
        }
    }

    fn refresh_palette_surfaces(&self) {
        theme::dark_caption(self.ui.window);
        unsafe {
            if !self.ui.tooltip.is_null() {
                SendMessageW(
                    self.ui.tooltip,
                    TTM_SETTIPBKCOLOR,
                    theme::panel() as usize,
                    0,
                );
                SendMessageW(
                    self.ui.tooltip,
                    TTM_SETTIPTEXTCOLOR,
                    theme::text() as usize,
                    0,
                );
            }
            RedrawWindow(
                self.ui.window,
                null(),
                null_mut(),
                RDW_INVALIDATE | RDW_ALLCHILDREN | RDW_FRAME,
            );
        }
    }
    fn popup_at(&mut self, items: &[(u16, &str)], anchor: Option<HWND>) {
        let id = self.action_menu(items, anchor, &[]);
        if id != 0 {
            self.command(id as u16, 0);
        }
    }

    fn action_menu(
        &self,
        items: &[(u16, &str)],
        anchor: Option<HWND>,
        choices: &[PlaylistChoice],
    ) -> u32 {
        unsafe {
            let menu = CreatePopupMenu();
            if menu.is_null() {
                return 0;
            }
            // Owner-drawn menu entries borrow their styles until DestroyMenu.
            let destinations: Vec<_> = choices.iter().map(PlaylistChoice::visual).collect();
            let styles: Vec<_> = items
                .iter()
                .map(|&(id, label)| theme::MenuVisual {
                    label,
                    icon: control_icon(id, label),
                    swatch: None,
                    active: false,
                    arrow: id == ADD,
                })
                .collect();
            let menu_info = MENUINFO {
                cbSize: size_of::<MENUINFO>() as u32,
                fMask: MIM_BACKGROUND | MIM_STYLE,
                dwStyle: MNS_NOCHECK,
                hbrBack: theme::brush(theme::panel()),
                ..Default::default()
            };
            SetMenuInfo(menu, &menu_info);
            let insert = |parent, index, id, style: &theme::MenuVisual<'_>, child: HMENU| {
                let mut text = wide(style.label);
                let mut entry = MENUITEMINFOW {
                    cbSize: size_of::<MENUITEMINFOW>() as u32,
                    fMask: MIIM_STRING | MIIM_ID | MIIM_FTYPE | MIIM_DATA,
                    fType: MFT_OWNERDRAW,
                    wID: id,
                    dwItemData: (style as *const theme::MenuVisual<'_>) as usize,
                    dwTypeData: text.as_mut_ptr(),
                    cch: (text.len() - 1) as u32,
                    ..Default::default()
                };
                if !child.is_null() {
                    entry.fMask |= MIIM_SUBMENU;
                    entry.hSubMenu = child;
                }
                InsertMenuItemW(parent, index, 1, &entry) != 0
            };
            for (index, (&(id, _), style)) in items.iter().zip(&styles).enumerate() {
                let mut child = null_mut();
                if id == ADD {
                    child = CreatePopupMenu();
                    if child.is_null() {
                        DestroyMenu(menu);
                        return 0;
                    }
                    SetMenuInfo(child, &menu_info);
                    for (i, destination) in destinations.iter().enumerate() {
                        if !insert(
                            child,
                            i as u32,
                            PLAYLIST_FIRST + i as u32,
                            destination,
                            null_mut(),
                        ) {
                            DestroyMenu(child);
                            DestroyMenu(menu);
                            return 0;
                        }
                    }
                }
                if !insert(menu, index as u32, id as u32, style, child) {
                    if !child.is_null() {
                        DestroyMenu(child);
                    }
                    DestroyMenu(menu);
                    return 0;
                }
            }
            let mut cursor = POINT::default();
            GetCursorPos(&mut cursor);
            if let Some(anchor) = anchor {
                let mut bounds = RECT::default();
                if GetWindowRect(anchor, &mut bounds) != 0 {
                    cursor.x = bounds.left;
                    cursor.y = bounds.bottom;
                }
            }
            SetForegroundWindow(self.ui.window);
            let id = TrackPopupMenu(
                menu,
                TPM_RETURNCMD | TPM_RIGHTBUTTON,
                cursor.x,
                cursor.y,
                0,
                self.ui.window,
                null(),
            );
            DestroyMenu(menu);
            PostMessageW(self.ui.window, READY, 0, 0);
            id as u32
        }
    }

    fn toggle_tray(&mut self) {
        unsafe {
            let mut icon: NOTIFYICONDATAW = zeroed();
            icon.cbSize = size_of::<NOTIFYICONDATAW>() as u32;
            icon.hWnd = self.ui.window;
            icon.uID = 1;
            if self.tray {
                Shell_NotifyIconW(NIM_DELETE, &icon);
                self.tray = false;
                ShowWindow(self.ui.window, SW_RESTORE);
                SetForegroundWindow(self.ui.window);
            } else {
                icon.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
                icon.uCallbackMessage = TRAY;
                icon.hIcon = theme::app_icon(0);
                let tip = wide(NAME);
                icon.szTip[..tip.len()].copy_from_slice(&tip);
                if Shell_NotifyIconW(NIM_ADD, &icon) != 0 {
                    self.tray = true;
                    ShowWindow(self.ui.window, SW_HIDE);
                }
            }
        }
    }

    fn quit(&mut self) {
        if self.tray {
            self.toggle_tray();
        }
        if let Err(err) = self.save_playback() {
            alert(self.ui.window, &format!("Could not save playback: {err}"));
        }
        self.clear_audio();
        self.media.take();
        self.taskbar.take();
        self.save();
        unsafe {
            DestroyWindow(self.ui.window);
        }
    }
}

/// Keeps a new session and loads its account. The session it takes the place of ends.
fn open_session(path: &Path, token: String) -> io::Result<Update> {
    let replaced = session::load(path).ok().filter(|old| *old != token);
    let unsaved = session::save(path, &token).err();
    end_session(replaced);
    let account = catalog::account(token)?;
    let warning = unsaved.map(|error| {
        format!(
            "Signed in as {} · Could not save the session ({error})",
            account.name
        )
    });
    Ok(Update::Account(account, warning))
}

/// Ends a session on the server, in the background: signing out works offline too.
fn end_session(token: Option<String>) {
    if let Some(token) = token {
        thread::spawn(move || catalog::logout(&token));
    }
}

fn open_url(url: &str) -> io::Result<()> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err(io::Error::other("Invalid browser link"));
    }
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            wide("open").as_ptr(),
            wide(url).as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err(io::Error::other("Could not open the default browser"));
    }
    Ok(())
}

fn picker(window: HWND, save: bool, filters: &str, extension: &str) -> Option<PathBuf> {
    unsafe {
        let mut file = vec![0u16; 32768];
        let filter: Vec<_> = filters.encode_utf16().collect();
        let extension = wide(extension);
        let mut dialog = OPENFILENAMEW {
            lStructSize: size_of::<OPENFILENAMEW>() as u32,
            hwndOwner: window,
            lpstrFile: file.as_mut_ptr(),
            nMaxFile: file.len() as u32,
            lpstrFilter: filter.as_ptr(),
            nFilterIndex: 1,
            lpstrDefExt: extension.as_ptr(),
            Flags: OFN_EXPLORER
                | OFN_NOCHANGEDIR
                | OFN_PATHMUSTEXIST
                | if save {
                    OFN_OVERWRITEPROMPT
                } else {
                    OFN_FILEMUSTEXIST
                },
            ..zeroed()
        };
        let success = if save {
            GetSaveFileNameW(&mut dialog)
        } else {
            GetOpenFileNameW(&mut dialog)
        };
        PostMessageW(window, READY, 0, 0);
        (success != 0).then(|| {
            PathBuf::from(String::from_utf16_lossy(
                &file[..file.iter().position(|&ch| ch == 0).unwrap_or(file.len())],
            ))
        })
    }
}

fn pick_folder(window: HWND) -> Option<PathBuf> {
    unsafe {
        let title = wide("Choose the folder that contains your audio files");
        let browse = BROWSEINFOW {
            hwndOwner: window,
            lpszTitle: title.as_ptr(),
            ulFlags: BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE,
            ..zeroed()
        };
        let id = SHBrowseForFolderW(&browse);
        PostMessageW(window, READY, 0, 0);
        if id.is_null() {
            return None;
        }
        let mut buffer = [0u16; 260];
        let success = SHGetPathFromIDListW(id, buffer.as_mut_ptr());
        CoTaskMemFree(id.cast());
        (success != 0).then(|| {
            PathBuf::from(String::from_utf16_lossy(
                &buffer[..buffer
                    .iter()
                    .position(|&ch| ch == 0)
                    .unwrap_or(buffer.len())],
            ))
        })
    }
}

fn prompt(owner: HWND, title: &str, label: &str, initial: &str) -> Option<String> {
    unsafe {
        let instance = GetModuleHandleW(null());
        let class = wide("r-released.prompt");
        let kind = WNDCLASSW {
            lpfnWndProc: Some(DefWindowProcW),
            hInstance: instance,
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: (COLOR_WINDOW + 1) as _,
            lpszClassName: class.as_ptr(),
            ..zeroed()
        };
        RegisterClassW(&kind);
        let mut rect = RECT::default();
        GetWindowRect(owner, &mut rect);
        let dialog = CreateWindowExW(
            WS_EX_DLGMODALFRAME,
            class.as_ptr(),
            wide(title).as_ptr(),
            WS_POPUP | WS_CAPTION,
            (rect.left + rect.right - 420) / 2,
            (rect.top + rect.bottom - 155) / 2,
            420,
            155,
            owner,
            null_mut(),
            instance,
            null(),
        );
        if dialog.is_null() {
            return None;
        }
        let caption = child(dialog, "STATIC", label, 0, 0, 0);
        let edit = child(
            dialog,
            "EDIT",
            initial,
            3,
            WS_TABSTOP | ES_AUTOHSCROLL as u32,
            WS_EX_CLIENTEDGE,
        );
        let ok = child(
            dialog,
            "BUTTON",
            "OK",
            1,
            WS_TABSTOP | BS_DEFPUSHBUTTON as u32,
            0,
        );
        let cancel = child(dialog, "BUTTON", "Cancel", 2, WS_TABSTOP, 0);
        for (hwnd, x, y, w, h) in [
            (caption, 14, 13, 365, 20),
            (edit, 14, 40, 375, 24),
            (ok, 224, 79, 75, 25),
            (cancel, 313, 79, 75, 25),
        ] {
            MoveWindow(hwnd, x, y, w, h, 1);
        }
        SendMessageW(edit, EM_SETLIMITTEXT, 120, 0);
        SendMessageW(edit, EM_SETSEL, 0, -1);
        EnableWindow(owner, 0);
        ShowWindow(dialog, SW_SHOW);
        SetFocus(edit);
        // A short-lived subclass records button commands without borrowing the main app.
        let mut result = 0usize;
        SetWindowLongPtrW(dialog, GWLP_USERDATA, (&mut result as *mut usize) as isize);
        SetWindowLongPtrW(dialog, GWLP_WNDPROC, prompt_proc as *const () as isize);
        let mut msg: MSG = zeroed();
        while result == 0 {
            if GetMessageW(&mut msg, null_mut(), 0, 0) <= 0 {
                result = 2;
                break;
            }
            if msg.message == WM_KEYDOWN && msg.wParam as u16 == VK_ESCAPE {
                result = 2;
                break;
            }
            if msg.message == WM_KEYDOWN && msg.wParam as u16 == VK_RETURN {
                result = 1;
                break;
            }
            if IsDialogMessageW(dialog, &msg) == 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            result = std::ptr::read_volatile(&result);
        }
        let value = (result == 1)
            .then(|| get(edit).trim().to_owned())
            .filter(|value| !value.is_empty());
        EnableWindow(owner, 1);
        DestroyWindow(dialog);
        SetForegroundWindow(owner);
        PostMessageW(owner, READY, 0, 0);
        value
    }
}

unsafe extern "system" fn prompt_proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        if msg == WM_CLOSE || (msg == WM_COMMAND && matches!(w as u16, 1 | 2)) {
            let flag = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut usize;
            if !flag.is_null() {
                flag.write_volatile(if msg == WM_CLOSE { 2 } else { w & 0xffff });
            }
            return 0;
        }
        DefWindowProcW(hwnd, msg, w, l)
    }
}

fn import_playlist(path: &Path) -> io::Result<(String, Tracks)> {
    if fs::metadata(path)?.len() > 16 * 1024 * 1024 {
        return Err(io::Error::other("Playlist file is too large"));
    }
    let text = fs::read_to_string(path)?;
    let name = Track::local(path).title;
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        let playlist: serde_json::Value =
            serde_json::from_str(text.trim_start_matches('\u{feff}'))?;
        let name = playlist["name"].as_str().unwrap_or(&name).to_owned();
        let entries = playlist["tracks"]
            .as_array()
            .ok_or_else(|| io::Error::other("Missing tracks array"))?;
        let tracks = entries
            .iter()
            .filter_map(|entry| {
                let track: Track =
                    serde_json::from_value(entry.clone())
                        .ok()
                        .unwrap_or_else(|| Track {
                            title: entry["title"].as_str().unwrap_or_default().into(),
                            artist: entry["artist"].as_str().unwrap_or_default().into(),
                            path: entry["path"].as_str().unwrap_or_default().into(),
                            channel: entry["channel"].as_str().map(str::to_owned),
                            id: entry["id"].as_u64().unwrap_or_default(),
                            ..Track::default()
                        });
                (playable(&track) && track.source().is_some()).then(|| Arc::new(track))
            })
            .collect();
        return Ok((name, tracks));
    }
    let mut title = None;
    let mut tracks = Vec::new();
    for line in text
        .trim_start_matches('\u{feff}')
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
    {
        if let Some(meta) = line.strip_prefix("#EXTINF:") {
            title = meta.split_once(',').map(|(_, name)| name.to_owned());
        } else if !line.starts_with('#') {
            let mut track = if line.starts_with("https://") || line.starts_with("http://") {
                Track {
                    url: line.to_owned(),
                    title: line.rsplit('/').next().unwrap_or(line).to_owned(),
                    ..Track::default()
                }
            } else if line.contains("://") {
                continue;
            } else {
                Track::local(&path.parent().unwrap_or(Path::new(".")).join(line))
            };
            if let Some(name) = title.take() {
                track.title = name;
            }
            tracks.push(Arc::new(track));
        }
    }
    Ok((name, tracks))
}

fn playable(track: &Track) -> bool {
    !track.folder
        && (track.local
            || !track.url.is_empty()
            || (!track.path.is_empty() && model::audio_file(Path::new(&track.path)))
            || (track.id != 0 && track.category == "Session"))
}
fn resolve_source(track: Arc<Track>) -> io::Result<Arc<Track>> {
    if track.source().is_none() && track.category == "Session" {
        catalog::session_edit(&track)
    } else {
        Ok(track)
    }
}
fn extension(track: &Track) -> String {
    Path::new(&track.path)
        .extension()
        .and_then(|ext| ext.to_str())
        .filter(|ext| ext.len() <= 6 && ext.bytes().all(|b| b.is_ascii_alphanumeric()))
        .unwrap_or("mp3")
        .to_ascii_lowercase()
}
fn stream_file(url: &str, target: &Path) -> io::Result<()> {
    let partial = target.with_extension("part");
    let result = (|| {
        let mut file = std::io::BufWriter::new(fs::File::create(&partial)?);
        http::transfer(url, None, None, &mut file, 768 * 1024 * 1024)?;
        file.flush()?;
        if file.get_ref().metadata()?.len() == 0 {
            return Err(io::Error::other("The audio response was empty"));
        }
        drop(file);
        fs::rename(&partial, target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(partial);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_how_unreleased_starts_it() {
        let exe = std::env::current_exe().unwrap();
        let launch = |args: &[String]| Launch::from_args(args.iter().map(Into::into));
        let started = launch(&[
            format!("--unreleased={}", exe.display()),
            "--handoff".into(),
            "--something-newer".into(),
        ]);
        assert_eq!(started.unreleased.as_deref(), Some(exe.as_path()));
        assert!(started.handoff && !started.activate);
        assert!(launch(&["--activate".into()]).activate);
        // No button for going back to an app that isn't there.
        assert!(
            launch(&["--unreleased=C:\\nowhere\\Unreleased.exe".into()])
                .unreleased
                .is_none()
        );
    }
}
