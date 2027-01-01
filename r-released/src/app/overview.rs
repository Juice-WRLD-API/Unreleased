use super::*;
use theme::{accent, area, label, lucide, mix, muted, pixel_rect, rounded, text};
#[derive(Clone)]
enum Action {
    Page(Page),
    List(usize),
    Play(Arc<Track>),
    Command(u16),
}
thread_local! {
 static HITS:RefCell<Vec<(RECT,Action)>>=const{RefCell::new(Vec::new())};
 static HOT:Cell<Option<usize>>=const{Cell::new(None)};
 static OFFSET:Cell<i32>=const{Cell::new(0)};
 static LIMIT:Cell<i32>=const{Cell::new(0)};
 static BACK:Cell<Page>=const{Cell::new(Page::Catalog)};
}
pub(super) fn active(a: &App) -> bool {
    !a.mini && matches!(a.page, Page::Profile | Page::Collection)
}
pub(super) fn back() -> Page {
    BACK.with(Cell::get)
}
pub(super) fn reset(old: Page, new: Page) {
    if old != new && !matches!(old, Page::Profile | Page::Collection) {
        BACK.with(|b| b.set(old));
    }
    HITS.with(|v| v.borrow_mut().clear());
    HOT.with(|v| v.set(None));
    OFFSET.with(|v| v.set(0));
}
pub(super) fn refresh(a: &App) {
    unsafe {
        InvalidateRect(a.ui.window, null(), 0);
    }
}
fn hit(l: LPARAM) -> Option<usize> {
    let p = screen_point(l as u32);
    HITS.with(|v| {
        v.borrow()
            .iter()
            .position(|(r, _)| unsafe { PtInRect(r, p) != 0 })
    })
}
pub(super) fn hover(a: &App, l: LPARAM) {
    let next = hit(l);
    let old = HOT.with(|v| v.replace(next));
    if old != next {
        HITS.with(|v| {
            for i in [old, next].into_iter().flatten() {
                if let Some((r, _)) = v.borrow().get(i) {
                    unsafe {
                        InvalidateRect(a.ui.window, r, 0);
                    }
                }
            }
        });
    }
    if next.is_some() {
        unsafe {
            SetCursor(LoadCursorW(null_mut(), IDC_HAND));
        }
    }
}
pub(super) fn wheel(a: &App, w: WPARAM) {
    let next = (OFFSET.with(Cell::get) - (w >> 16) as i16 as i32 * 96 / 120)
        .clamp(0, LIMIT.with(Cell::get));
    if OFFSET.with(|v| v.replace(next)) != next {
        HOT.with(|v| v.set(None));
        refresh(a);
    }
}
pub(super) fn click(a: &mut App, l: LPARAM) {
    let Some(action) =
        hit(l).and_then(|i| HITS.with(|v| v.borrow().get(i).map(|(_, a)| a.clone())))
    else {
        return;
    };
    match action {
        Action::Page(p) => a.open_page(p),
        Action::Command(id) => a.command(id, 0),
        Action::List(i) => {
            a.open_page(Page::Playlists);
            if i < a.groups.len() {
                a.group = i;
                unsafe {
                    SendMessageW(a.ui.group, CB_SETCURSEL, i, 0);
                }
                a.show_rows();
            }
        }
        Action::Play(t) => {
            if playable(&t) {
                a.origin = playback::Origin::new(Page::Recent);
                a.queue = a
                    .state
                    .recent
                    .iter()
                    .filter(|t| playable(t))
                    .cloned()
                    .collect();
                let i = a
                    .queue
                    .iter()
                    .position(|x| Arc::ptr_eq(x, &t))
                    .unwrap_or_else(|| {
                        a.queue.insert(0, t.clone());
                        0
                    });
                a.cursor = Some(i);
                a.refresh_queue(Some(i));
                a.begin(t);
            }
        }
    }
}
fn rect(x: i32, y: i32, w: i32, h: i32) -> RECT {
    pixel_rect(area(x, y, x + w, y + h))
}
fn draw(dc: HDC, r: RECT, s: &str, f: Font, c: u32) {
    label(dc, r, s, f, c, DT_LEFT);
}
fn target(r: RECT, a: Action) -> bool {
    HITS.with(|v| {
        let mut list = v.borrow_mut();
        let i = list.len();
        list.push((r, a));
        HOT.with(Cell::get) == Some(i)
    })
}
pub(super) fn footer(item: &DRAWITEMSTRUCT, name: &str) {
    let dc = item.hDC;
    let mut r = item.rcItem;
    theme::backdrop_child(dc, item.hwndItem, r);
    if theme::hovered(item.hwndItem) {
        rounded(dc, r, theme::hover_row(), 7);
    }
    r.left += px(10);
    lucide(
        dc,
        area(r.left, r.top, r.left + px(20), r.bottom),
        if item.CtlID == MENU_LIBRARY as u32 {
            0xe19e
        } else {
            0xe157
        },
        muted(),
        18,
    );
    r.left += px(32);
    draw(dc, r, name, Font::Medium, text());
}
fn playlists(a: &App) -> impl Iterator<Item = (usize, &str, &Tracks)> {
    visible_playlists(&a.state, a.account.as_ref())
}

fn visible_playlists<'a>(
    state: &'a State,
    account: Option<&'a catalog::Account>,
) -> impl Iterator<Item = (usize, &'a str, &'a Tracks)> {
    let cloud = account.map_or(&[][..], |a| a.playlists.as_slice());
    // Keep the original group index even when an empty local duplicate is hidden.
    state
        .playlists
        .iter()
        .enumerate()
        .filter(move |(_, (name, tracks))| {
            !tracks.is_empty()
                || !cloud.iter().any(|p| {
                    !p.tracks.is_empty() && p.name.trim().eq_ignore_ascii_case(name.trim())
                })
        })
        .map(|(i, (name, tracks))| (i, name.as_str(), tracks))
        .chain(
            cloud
                .iter()
                .enumerate()
                .map(move |(i, p)| (state.playlists.len() + i, p.name.as_str(), &p.tracks)),
        )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cloud_playlist_keeps_its_group_when_local_copy_is_empty() {
        let mut state = State::default();
        state.playlists.insert("sessions".into(), vec![]);
        let account = catalog::Account {
            name: String::new(),
            avatar: String::new(),
            bio: String::new(),
            token: String::new(),
            likes: vec![],
            playlists: vec![catalog::CloudPlaylist {
                id: Some(1),
                name: "Sessions".into(),
                tracks: vec![Arc::new(Track::default()); 20],
            }],
        };
        let visible: Vec<_> = visible_playlists(&state, Some(&account))
            .map(|(i, _, t)| (i, t.len()))
            .collect();
        assert_eq!(visible, vec![(1, 20)]);
        assert_eq!(visible_playlists(&state, None).count(), 1);
        state
            .playlists
            .get_mut("sessions")
            .unwrap()
            .push(Arc::new(Track::default()));
        assert_eq!(visible_playlists(&state, Some(&account)).count(), 2);
    }
}

fn cover(dc: HDC, r: RECT, tracks: &[Arc<Track>], radius: i32, liked: bool) {
    unsafe {
        let save = SaveDC(dc);
        if save == 0 {
            return;
        }
        let clip = theme::rgn_round(r, radius);
        if !clip.is_null() {
            ExtSelectClipRgn(dc, clip, RGN_AND);
            DeleteObject(clip);
        }
        theme::gradient_fill(
            dc,
            r,
            mix(theme::panel(), accent(), 42),
            mix(theme::panel(), accent(), 7),
        );
        if liked {
            label(dc, r, "♥", Font::Title, accent(), DT_CENTER);
        } else if tracks.is_empty() {
            lucide(dc, r, 0xe125, accent(), 22);
        } else {
            // Pick up to four distinct covers without decoding or copying artwork.
            let mut art = Vec::with_capacity(4);
            for track in tracks {
                let key = track.cover_key();
                if !key.is_empty() && !art.iter().any(|(k, _)| k == &key) {
                    art.push((key, track));
                    if art.len() == 4 {
                        break;
                    }
                }
            }
            let grid = art.len() == 4;
            if art.is_empty() {
                lucide(dc, r, 0xe125, accent(), 22);
            }
            for (i, (key, t)) in art.iter().take(if grid { 4 } else { 1 }).enumerate() {
                let mut cell = r;
                if grid {
                    let x = (r.left + r.right) / 2;
                    let y = (r.top + r.bottom) / 2;
                    if i % 2 == 0 {
                        cell.right = x
                    } else {
                        cell.left = x
                    }
                    if i < 2 { cell.bottom = y } else { cell.top = y }
                }
                theme::cover(dc, cell, key, &t.title);
            }
        }
        RestoreDC(dc, save);
    }
}
fn scroll(height: i32, view: i32) -> i32 {
    let max = (height - view).max(0);
    LIMIT.with(|l| l.set(max));
    OFFSET.with(|o| {
        o.set(o.get().min(max));
        o.get()
    })
}
pub(super) fn paint(a: &App, dc: HDC, client: RECT) {
    if !active(a) {
        return;
    }
    HITS.with(|v| v.borrow_mut().clear());
    let width = theme::logical(client.right);
    let left = (width / 8).clamp(164, 240) + 30;
    let right = width
        - 22
        - if a.queue_open || a.lyrics_open || a.radio_mode() {
            ((width - left - 20) / 3).clamp(215, 350)
        } else {
            0
        };
    let bottom = theme::logical(client.bottom) - 118;
    if a.page == Page::Collection {
        collection(a, dc, left, right, bottom)
    } else {
        profile(a, dc, left, right, bottom)
    }
}
fn collection(a: &App, dc: HDC, left: i32, right: i32, bottom: i32) {
    lucide(dc, rect(left, 22, 23, 38), 0xe2df, accent(), 20);
    draw(
        dc,
        rect(left + 30, 20, right - left - 245, 40),
        "Playlists",
        Font::Brand,
        text(),
    );
    draw(
        dc,
        rect(left, 62, right - left, 22),
        "Your playlists and liked songs.",
        Font::Body,
        muted(),
    );
    for (x, w, id, name, icon) in [
        (right - 200, 104, IMPORT, "Import", 0xe32a),
        (right - 86, 86, NEW_PLAYLIST, "New", 0xe140),
    ] {
        let r = rect(x, 20, w, 38);
        let hot = target(r, Action::Command(id));
        let primary = id == NEW_PLAYLIST;
        let fg = if primary { theme::bg() } else { text() };
        rounded(
            dc,
            r,
            if primary {
                if hot { theme::accent_hover() } else { accent() }
            } else {
                theme::border()
            },
            19,
        );
        if !primary {
            rounded(
                dc,
                theme::inset(r, 1, 1),
                if hot {
                    theme::hover_row()
                } else {
                    theme::panel()
                },
                18,
            );
        }
        lucide(dc, rect(x + 13, 20, 20, 38), icon, fg, 17);
        draw(dc, rect(x + 38, 20, w - 40, 38), name, Font::Medium, fg);
    }
    let cols = ((right - left + 16) / 181).max(1);
    let size = 165;
    let count = 1 + playlists(a).count() as i32;
    let top = 100;
    let step = size + 68;
    let offset = scroll(((count + cols - 1) / cols) * step, bottom - top);
    let mut liked = a.state.liked.len();
    if let Some(ac) = &a.account {
        let ids: BTreeSet<_> = a.state.liked.iter().map(|t| t.identity()).collect();
        liked += ac
            .likes
            .iter()
            .filter(|t| !ids.contains(&t.identity()))
            .count();
    }
    let saved = unsafe {
        let s = SaveDC(dc);
        IntersectClipRect(dc, px(left - 4), px(top - 4), px(right + 4), px(bottom));
        s
    };
    for (i, (group, name, tracks)) in std::iter::once((usize::MAX, "Liked Songs", &a.state.liked))
        .chain(playlists(a))
        .enumerate()
    {
        let x = left + (i as i32 % cols) * 181;
        let y = top + (i as i32 / cols) * step - offset;
        if y >= bottom || y + step <= top {
            continue;
        }
        let mut boxr = rect(x, y, size, size + 52);
        boxr.top = boxr.top.max(px(top - 4));
        boxr.bottom = boxr.bottom.min(px(bottom));
        let hot = target(
            theme::inset(boxr, -px(3), -px(3)),
            if i == 0 {
                Action::Page(Page::Liked)
            } else {
                Action::List(group)
            },
        );
        if hot {
            rounded(
                dc,
                rect(x - 2, y - 2, size + 4, size + 4),
                mix(theme::panel(), accent(), 72),
                18,
            );
        }
        cover(dc, rect(x, y, size, size), tracks, 16, i == 0);
        draw(
            dc,
            rect(x, y + size + 7, size, 22),
            name,
            Font::Medium,
            if hot { accent() } else { text() },
        );
        let n = if i == 0 { liked } else { tracks.len() };
        draw(
            dc,
            rect(x, y + size + 29, size, 18),
            &format!("{n} track{}", if n == 1 { "" } else { "s" }),
            Font::Small,
            muted(),
        );
    }
    unsafe {
        RestoreDC(dc, saved);
    }
}
fn profile(a: &App, dc: HDC, left: i32, right: i32, bottom: i32) {
    let hot = target(rect(left, 3, 120, 34), Action::Page(back()));
    lucide(dc, rect(left, 3, 15, 34), 0xe072, muted(), 14);
    draw(
        dc,
        rect(left + 20, 3, 110, 34),
        "Back to app",
        Font::Body,
        if hot { text() } else { muted() },
    );
    let name = a
        .account
        .as_ref()
        .map_or("Local profile", |a| a.name.as_str());
    rounded(
        dc,
        rect(left, 46, 60, 60),
        mix(theme::panel(), accent(), 22),
        30,
    );
    if let Some(user) = a
        .account
        .as_ref()
        .filter(|a| theme::artwork_url(&a.avatar).is_some())
    {
        unsafe {
            let r = rect(left, 46, 60, 60);
            let saved = SaveDC(dc);
            let region = theme::rgn_round(r, 30);
            ExtSelectClipRgn(dc, region, RGN_AND);
            DeleteObject(region);
            theme::cover(dc, r, &user.avatar, name);
            RestoreDC(dc, saved);
        }
    } else {
        lucide(dc, rect(left, 46, 60, 60), 0xe19e, accent(), 30);
    }
    if let Some(user) = &a.account {
        draw(
            dc,
            rect(left, 107, right - left, 22),
            &user.bio,
            Font::Body,
            muted(),
        );
    }
    draw(
        dc,
        rect(left + 76, 48, right - left - 80, 28),
        name,
        Font::Brand,
        text(),
    );
    let account = rect(left + 76, 76, 200, 28);
    let hot = target(
        account,
        if a.account.is_some() {
            Action::Page(Page::Settings)
        } else {
            Action::Command(SIGN_IN)
        },
    );
    draw(
        dc,
        account,
        if a.account.is_some() {
            "Account settings"
        } else {
            "Sign in with Discord"
        },
        Font::Body,
        if hot { accent() } else { muted() },
    );
    let stacked = right - left < 700;
    let w = if stacked {
        right - left
    } else {
        (right - left - 32) / 3
    };
    let h = (bottom - 134).clamp(295, 490);
    let offset = scroll(if stacked { 3 * (h + 14) } else { h }, bottom - 134);
    let mut top: Vec<_> = a.state.plays.iter().collect();
    let rank_count = top.len();
    if rank_count > 10 {
        top.select_nth_unstable_by(10, |a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
        top.truncate(10);
    }
    top.sort_unstable_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    let saved = unsafe {
        let saved = SaveDC(dc);
        IntersectClipRect(dc, px(left), px(134), px(right), px(bottom));
        saved
    };
    for (col, (name, icon, page)) in [
        ("RECENTLY PLAYED", 0xe1f4, Page::Recent),
        ("WRAPPED", 0xe2a2, Page::Stats),
        ("PLAYLISTS", 0xe2df, Page::Collection),
    ]
    .into_iter()
    .enumerate()
    {
        let x = left + if stacked { 0 } else { col as i32 * (w + 16) };
        let y = 134 - offset + if stacked { col as i32 * (h + 14) } else { 0 };
        if y >= bottom || y + h <= 134 {
            continue;
        }
        let panel = rect(x, y, w, h);
        rounded(dc, panel, mix(theme::panel(), text(), 17), 16);
        rounded(
            dc,
            theme::inset(panel, 1, 1),
            mix(theme::panel(), theme::bg(), 28),
            15,
        );
        let mut head = rect(x, y, w, 48);
        head.top = head.top.max(px(134));
        head.bottom = head.bottom.min(px(bottom));
        let hot = target(head, Action::Page(page));
        lucide(dc, rect(x + 14, y, 20, 48), icon, text(), 16);
        draw(
            dc,
            rect(x + 40, y, w - 74, 48),
            name,
            Font::Medium,
            if hot { accent() } else { text() },
        );
        draw(dc, rect(x + w - 30, y, 24, 48), "→", Font::Medium, accent());
        let mut row = y + 50;
        if col == 1 {
            let cell = (w - 42) / 2;
            for (i, (title, n)) in [
                ("TOTAL PLAYS", a.state.plays.values().sum::<u64>()),
                ("TRACKS", rank_count as u64),
            ]
            .into_iter()
            .enumerate()
            {
                let xx = x + 15 + i as i32 * (cell + 12);
                rounded(
                    dc,
                    rect(xx, row, cell, 62),
                    mix(theme::panel(), text(), 7),
                    10,
                );
                draw(
                    dc,
                    rect(xx + 9, row + 5, cell - 12, 19),
                    title,
                    Font::Small,
                    muted(),
                );
                draw(
                    dc,
                    rect(xx + 9, row + 24, cell - 12, 32),
                    &count_text(n as usize),
                    Font::Brand,
                    text(),
                );
            }
            row += 70;
        }
        let mut lists = playlists(a);
        for i in 0..((y + h - row - 8) / 49) as usize {
            let entry = match col {
                0 => a.state.recent.get(i).map(|t| {
                    (
                        t.title.as_str(),
                        String::new(),
                        Some(t),
                        Action::Play(t.clone()),
                    )
                }),
                1 => top.get(i).map(|(n, v)| {
                    let t = a
                        .state
                        .recent
                        .iter()
                        .chain(&a.catalog)
                        .find(|t| t.title == n.as_str());
                    (
                        n.as_str(),
                        format!("{v} plays"),
                        t,
                        t.map_or(Action::Page(page), |t| Action::Play(t.clone())),
                    )
                }),
                _ => lists.next().map(|(group, n, t)| {
                    (
                        n,
                        format!("{} tracks", t.len()),
                        t.first(),
                        Action::List(group),
                    )
                }),
            };
            let Some((title, extra, art, action)) = entry else {
                if i == 0 {
                    draw(
                        dc,
                        rect(x + 16, row, w - 32, 40),
                        if col == 2 {
                            "No playlists yet"
                        } else {
                            "No plays yet"
                        },
                        Font::Body,
                        muted(),
                    );
                }
                break;
            };
            let mut bounds = rect(x + 8, row, w - 16, 47);
            bounds.top = bounds.top.max(px(134));
            bounds.bottom = bounds.bottom.min(px(bottom));
            if target(bounds, action) {
                rounded(dc, bounds, theme::hover_row(), 8);
            }
            cover(
                dc,
                rect(x + 16, row + 6, 35, 35),
                art.map_or(&[][..], std::slice::from_ref),
                7,
                false,
            );
            draw(
                dc,
                rect(x + 62, row, w - 76, if extra.is_empty() { 47 } else { 27 }),
                title,
                Font::Medium,
                text(),
            );
            draw(
                dc,
                rect(x + 62, row + 23, w - 76, 20),
                &extra,
                Font::Small,
                muted(),
            );
            row += 49;
        }
    }
    unsafe {
        RestoreDC(dc, saved);
    }
}
