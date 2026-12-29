//! A separate shutdown snapshot keeps large queues out of routine state saves.
use super::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Origin {
    page: Page,
    group: Option<String>,
    cloud_id: Option<u64>,
    folder: String,
    channel: String,
}
impl Origin {
    pub(super) fn new(page: Page) -> Self {
        Self {
            page,
            group: None,
            cloud_id: None,
            folder: String::new(),
            channel: "comp".into(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Snapshot {
    origin: Origin,
    queue: Tracks,
    cursor: Option<usize>,
    // A removed item or resolved session edit can differ from the queue entry.
    detached: Option<Arc<Track>>,
    position: u64,
    duration: u64,
    counted: bool,
    shuffle: bool,
    repeat: bool,
    queue_open: bool,
    audible_volume: u32,
}

impl App {
    pub(super) fn remember_origin(&mut self) {
        let mut origin = Origin::new(self.page);
        if self.page == Page::Files {
            origin.folder = self.folder.clone();
            origin.channel = self.channel.clone();
        }
        if matches!(self.page, Page::Playlists | Page::Albums | Page::Catalog) {
            origin.group = self.groups.get(self.group).cloned();
            if self.page == Page::Playlists {
                origin.cloud_id = self
                    .group
                    .checked_sub(self.state.playlists.len())
                    .and_then(|i| self.account.as_ref()?.playlists.get(i)?.id);
            }
        }
        self.origin = origin;
    }
    pub(super) fn save_playback(&self) -> io::Result<()> {
        let radio = self.radio_mode();
        let cursor = self.cursor.filter(|i| *i < self.queue.len());
        let detached = self
            .current
            .as_ref()
            .filter(|track| {
                !radio
                    && !cursor
                        .and_then(|i| self.queue.get(i))
                        .is_some_and(|queued| Arc::ptr_eq(queued, track))
            })
            .cloned();
        let snapshot = Snapshot {
            origin: self.origin.clone(),
            queue: self.queue.clone(),
            cursor,
            detached,
            position: if radio { 0 } else { self.position },
            duration: if radio { 0 } else { self.total_ms() },
            counted: !radio && self.counted,
            shuffle: self.shuffle,
            repeat: self.repeat,
            queue_open: self.queue_open,
            audible_volume: self.audible_volume,
        };
        model::write_json(&self.data.join("playback.json"), &snapshot)
    }
    pub(super) fn restore_playback(&mut self) {
        let Ok(saved) = model::read_json::<Snapshot>(&self.data.join("playback.json")) else {
            self.open_page(Page::Catalog);
            return;
        };
        self.origin = saved.origin;
        self.queue = saved.queue;
        self.cursor = saved.cursor.filter(|i| *i < self.queue.len());
        self.current = saved
            .detached
            .or_else(|| self.cursor.map(|i| self.queue[i].clone()));
        self.audible_volume = saved.audible_volume.clamp(1, 100);
        if saved.shuffle {
            self.command(SHUFFLE, 0);
        }
        if saved.repeat {
            self.command(REPEAT, 0);
        }
        let page = if self.current.is_some() || !self.queue.is_empty() {
            self.origin.page
        } else {
            Page::Catalog
        };
        if page == Page::Files {
            self.folder = self.origin.folder.clone();
            self.channel = self.origin.channel.clone();
        }
        self.open_page(page);
        self.restoring_group = self.origin.group.is_some() && page == self.origin.page;
        self.restore_group();
        if self.current.is_some() {
            self.position = saved.position;
            self.duration = saved.duration;
            self.counted = saved.counted;
            self.now();
            self.render_progress();
            self.ui.button(PLAY, "Resume");
        }
        if saved.queue_open {
            self.set_queue_open(true);
        }
    }

    // Cloud playlists and albums may arrive after the player is already visible.
    pub(super) fn restore_group(&mut self) {
        if !self.restoring_group || self.page != self.origin.page {
            return;
        }
        let index = if let Some(id) = self.origin.cloud_id {
            self.account
                .as_ref()
                .and_then(|a| a.playlists.iter().position(|p| p.id == Some(id)))
                .map(|i| i + self.state.playlists.len())
        } else {
            self.groups
                .iter()
                .position(|name| Some(name) == self.origin.group.as_ref())
        };
        if let Some(i) = index.filter(|i| *i < self.groups.len()) {
            self.restoring_group = false;
            self.group = i;
            unsafe {
                SendMessageW(self.ui.group, CB_SETCURSEL, i, 0);
            }
            if self.page == Page::Catalog {
                self.set_groups();
            }
            self.show_rows();
        }
    }
}
