use crate::{
    http,
    model::{API, encode},
    wide,
};
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    ffi::c_void,
    io::{self, Cursor},
    mem::size_of,
    ptr::null_mut,
    sync::{Arc, Mutex, mpsc},
};
use windows_sys::Win32::{
    Foundation::*,
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::{Controls::*, Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
};

pub const TBM_GETPOS: u32 = WM_USER;
pub const fn rgb(r: u8, g: u8, b: u8) -> COLORREF {
    r as u32 | ((g as u32) << 8) | ((b as u32) << 16)
}
pub const fn mix(a: COLORREF, b: COLORREF, percent: u32) -> COLORREF {
    let r = ((a & 0xff) * (100 - percent) + (b & 0xff) * percent) / 100;
    let g = (((a >> 8) & 0xff) * (100 - percent) + ((b >> 8) & 0xff) * percent) / 100;
    let bl = (((a >> 16) & 0xff) * (100 - percent) + ((b >> 16) & 0xff) * percent) / 100;
    rgb(r as u8, g as u8, bl as u8)
}
const fn scale(color: COLORREF, percent: u32) -> COLORREF {
    let r = (color & 0xff) * percent / 100;
    let g = ((color >> 8) & 0xff) * percent / 100;
    let b = ((color >> 16) & 0xff) * percent / 100;
    rgb(r as u8, g as u8, b as u8)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Palette {
    bg: COLORREF,
    side: COLORREF,
    panel: COLORREF,
    field: COLORREF,
    row_alt: COLORREF,
    text: COLORREF,
    muted: COLORREF,
    dim: COLORREF,
    border: COLORREF,
    selected: COLORREF,
    hover_row: COLORREF,
    hover_selected: COLORREF,
    accent: COLORREF,
    hover: COLORREF,
    border_hover: COLORREF,
    accent_hover: COLORREF,
    accent_active: COLORREF,
}
impl Palette {
    const fn from_accent(accent: COLORREF) -> Self {
        // Each theme gets its own rich, accent-tinted surface stack instead of a shared
        // neutral base. The deepest surfaces keep only ~10% of the accent so contrast
        // stays high, while panels, fields and selections carry progressively more hue.
        let bg = mix(rgb(5, 5, 8), scale(accent, 10), 88);
        let side = mix(rgb(10, 10, 14), scale(accent, 14), 90);
        let panel = mix(rgb(16, 16, 21), scale(accent, 18), 90);
        let field = mix(rgb(24, 24, 31), scale(accent, 23), 90);
        let border = mix(rgb(48, 48, 60), accent, 28);
        let selected = mix(scale(accent, 26), accent, 21);
        let hover_row = mix(field, accent, 16);
        let hover_selected = mix(selected, accent, 20);
        Self {
            bg,
            side,
            panel,
            field,
            row_alt: mix(bg, panel, 52),
            text: mix(rgb(248, 247, 252), accent, 4),
            muted: mix(rgb(176, 174, 192), accent, 18),
            dim: mix(rgb(124, 122, 140), accent, 14),
            border,
            selected,
            hover_row,
            hover_selected,
            accent,
            hover: mix(field, accent, 18),
            border_hover: mix(border, accent, 38),
            accent_hover: mix(accent, rgb(255, 255, 255), 24),
            accent_active: mix(accent, rgb(0, 0, 0), 18),
        }
    }
}
pub const THEMES: [(&str, COLORREF); 12] = [
    ("Purple", rgb(192, 158, 255)),
    ("Blue", rgb(120, 168, 255)),
    ("Cyan", rgb(92, 212, 230)),
    ("Green", rgb(104, 220, 156)),
    ("Amber", rgb(244, 198, 104)),
    ("Orange", rgb(255, 152, 96)),
    ("Pink", rgb(255, 124, 196)),
    ("Mono", rgb(222, 222, 230)),
    ("Rose", rgb(255, 100, 130)),
    ("Teal", rgb(56, 220, 200)),
    ("Crimson", rgb(220, 60, 90)),
    ("Slate", rgb(140, 158, 200)),
];
const DEFAULT_ACCENT: COLORREF = THEMES[0].1;
thread_local! {
    static PALETTE: Cell<Palette> = const { Cell::new(Palette::from_accent(DEFAULT_ACCENT)) };
    static INDEX: Cell<usize> = const { Cell::new(0) };
}
fn palette() -> Palette {
    PALETTE.with(Cell::get)
}
pub fn bg() -> COLORREF {
    palette().bg
}
/// Opaque palette colours used by native surfaces (menus, tooltips, dropdown
/// lists, edit brushes). Glass and gradient surfaces are painted by the
/// compositing helpers below so the backdrop stays visible through them.
pub fn side() -> COLORREF {
    palette().side
}
pub fn panel() -> COLORREF {
    palette().panel
}
pub fn field() -> COLORREF {
    palette().field
}
pub fn text() -> COLORREF {
    palette().text
}
pub fn muted() -> COLORREF {
    palette().muted
}
pub fn dim() -> COLORREF {
    palette().dim
}
pub fn border() -> COLORREF {
    palette().border
}
pub fn selected() -> COLORREF {
    palette().selected
}
pub fn hover_row() -> COLORREF {
    palette().hover_row
}
pub fn hover_selected() -> COLORREF {
    palette().hover_selected
}
pub fn accent() -> COLORREF {
    palette().accent
}
pub fn accent_hover() -> COLORREF {
    palette().accent_hover
}
pub fn border_hover() -> COLORREF {
    palette().border_hover
}
pub fn theme_color(index: usize) -> COLORREF {
    THEMES.get(index).copied().unwrap_or(THEMES[0]).1
}
pub fn theme_index() -> usize {
    INDEX.with(Cell::get)
}
pub fn set_theme(index: usize) -> usize {
    let index = if index < THEMES.len() { index } else { 0 };
    INDEX.with(|slot| slot.set(index));
    refresh_palette();
    index
}

#[derive(Clone, Copy)]
pub enum Font {
    Small,
    Body,
    Medium,
    Title,
    Brand,
}
#[derive(Clone, Copy)]
pub enum Icon {
    Play,
    Pause,
    Previous,
    Next,
    Shuffle,
    Repeat,
    Lyrics,
    Radio,
    Open,
    Queue,
    Heart,
    Playlist,
    Download,
    Refresh,
    Parent,
    Music,
    Disc,
    Files,
    Person,
    Settings,
    Remove,
    Stop,
    Up,
    Down,
    Exit,
    Filter,
    Clock,
    More,
    Volume,
    Expand,
    ChevronUp,
    ChevronDown,
    List,
    Globe,
    Search,
    Check,
    Sort,
    ChevronRight,
    Back,
    Forward,
    Home,
    Info,
}

fn glyph(icon: Icon) -> u16 {
    use Icon::*;
    match icon {
        Play => 0xE768,
        Pause => 0xE769,
        Previous => 0xE892,
        Next => 0xE893,
        Shuffle => 0xE8B1,
        Repeat => 0xE8EE,
        Lyrics => 0xE8BD,
        Radio => 0xE93E,
        Open => 0xE838,
        Queue | List => 0xE8FD,
        Heart => 0xEB51,
        Playlist => 0xE90B,
        Download => 0xE896,
        Refresh => 0xE72C,
        Parent | Up => 0xE74A,
        Down => 0xE74B,
        Music => 0xE8D6,
        Disc => 0xE958,
        Files => 0xE8B7,
        Person => 0xE77B,
        Settings => 0xE713,
        Remove => 0xE74D,
        Stop => 0xE73B,
        Exit => 0xE7E8,
        Filter => 0xE71C,
        Clock => 0xE823,
        More => 0xE712,
        Volume => 0xE767,
        Expand => 0xE740,
        ChevronUp => 0xE70E,
        ChevronDown => 0xE70D,
        Globe => 0xE909,
        Search => 0xE721,
        Check => 0xE73E,
        Sort => 0xE8CB,
        ChevronRight => 0xE76C,
        Back => 0xE72B,
        Forward => 0xE72A,
        Home => 0xE80F,
        Info => 0xE946,
    }
}

/// Draws a monochrome glyph from the Windows icon font, optically centered in `bounds`.
/// Falls back to the original vector primitives if neither icon font is installed.
// Private 18-glyph subset of the same Lucide release used by Unreleased.
pub fn lucide(dc: HDC, mut rect: RECT, glyph: u16, color: COLORREF, size: i32) {
    static FONT: std::sync::Once = std::sync::Once::new();
    FONT.call_once(|| unsafe {
        let data = include_bytes!("../assets/lucide.ttf");
        AddFontMemResourceEx(data.as_ptr().cast(), data.len() as _, null_mut(), &mut 0);
    });
    RESOURCES.with(|res| unsafe {
        let size = px(size);
        let font = *res.icon_fonts.borrow_mut().entry(-size).or_insert_with(|| {
            CreateFontW(
                -size,
                0,
                0,
                0,
                400,
                0,
                0,
                0,
                1,
                0,
                0,
                4,
                0,
                wide("lucide").as_ptr(),
            )
        });
        let old = SelectObject(dc, font);
        SetTextColor(dc, color);
        SetBkMode(dc, TRANSPARENT as i32);
        DrawTextW(
            dc,
            [glyph].as_mut_ptr(),
            1,
            &mut rect,
            DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX,
        );
        SelectObject(dc, old);
    });
}
pub fn draw_icon(dc: HDC, bounds: RECT, icon: Icon, color: COLORREF, size: i32) {
    unsafe {
        let handle = icon_font(px(size));
        if !handle.is_null() {
            let previous = SelectObject(dc, handle);
            let mut cell = [glyph(icon), 0u16];
            let mut rect = bounds;
            SetTextColor(dc, color);
            SetBkMode(dc, TRANSPARENT as i32);
            DrawTextW(
                dc,
                cell.as_mut_ptr(),
                1,
                &mut rect,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX,
            );
            SelectObject(dc, previous);
            return;
        }
        draw_icon_vector(dc, logical(bounds.left), logical(bounds.top), icon, color);
    }
}

fn draw_icon_vector(dc: HDC, x: i32, y: i32, icon: Icon, color: COLORREF) {
    use Icon::*;
    unsafe {
        let pen = CreatePen(PS_SOLID, px(1).max(1), color);
        if pen.is_null() {
            return;
        }
        let previous = SelectObject(dc, pen);
        let line = |points: &[(i32, i32)]| {
            if let Some((&(a, b), rest)) = points.split_first() {
                MoveToEx(dc, x + px(a), y + px(b), null_mut());
                for &(a, b) in rest {
                    LineTo(dc, x + px(a), y + px(b));
                }
            }
        };
        let filled = |points: [(i32, i32); 3]| {
            let points = points.map(|(a, b)| POINT {
                x: x + px(a),
                y: y + px(b),
            });
            let old = SelectObject(dc, GetStockObject(DC_BRUSH));
            SetDCBrushColor(dc, color);
            Polygon(dc, points.as_ptr(), 3);
            SelectObject(dc, old);
        };
        match icon {
            Filter => {
                line(&[(2, 4), (15, 4)]);
                line(&[(4, 8), (13, 8)]);
                line(&[(6, 12), (11, 12)]);
            }
            Clock => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(2), y + px(2), x + px(15), y + px(15));
                SelectObject(dc, old);
                line(&[(8, 5), (8, 9), (11, 10)]);
            }
            More => {
                for point in [3, 7, 11] {
                    rounded(
                        dc,
                        area(x + px(point), y + px(7), x + px(point + 2), y + px(9)),
                        color,
                        1,
                    );
                }
            }
            Play => filled([(5, 3), (13, 8), (5, 13)]),
            Pause => {
                fill(dc, area(x + px(4), y + px(3), x + px(7), y + px(13)), color);
                fill(
                    dc,
                    area(x + px(10), y + px(3), x + px(13), y + px(13)),
                    color,
                );
            }
            Previous => {
                filled([(12, 3), (5, 8), (12, 13)]);
                line(&[(3, 3), (3, 14)]);
            }
            Next => {
                filled([(4, 3), (11, 8), (4, 13)]);
                line(&[(13, 3), (13, 14)]);
            }
            Shuffle => {
                line(&[(1, 4), (4, 4), (12, 12), (15, 12)]);
                line(&[(1, 12), (4, 12), (12, 4), (15, 4)]);
                line(&[(12, 1), (15, 4), (12, 7)]);
                line(&[(12, 9), (15, 12), (12, 15)]);
            }
            Repeat => {
                line(&[(2, 8), (2, 4), (13, 4), (11, 2)]);
                line(&[(13, 4), (11, 6)]);
                line(&[(14, 8), (14, 12), (3, 12), (5, 10)]);
                line(&[(3, 12), (5, 14)]);
            }
            Lyrics => {
                line(&[
                    (2, 3),
                    (14, 3),
                    (14, 11),
                    (7, 11),
                    (3, 14),
                    (3, 11),
                    (2, 11),
                    (2, 3),
                ]);
                line(&[(5, 6), (12, 6)]);
                line(&[(5, 8), (10, 8)]);
            }
            Radio => {
                line(&[(3, 2), (1, 5), (1, 11), (3, 14)]);
                line(&[(13, 2), (15, 5), (15, 11), (13, 14)]);
                line(&[(5, 4), (4, 6), (4, 10), (5, 12)]);
                line(&[(11, 4), (12, 6), (12, 10), (11, 12)]);
                fill(
                    dc,
                    area(x + px(7), y + px(7), x + px(10), y + px(10)),
                    color,
                );
            }
            Open => {
                line(&[(2, 13), (2, 4), (6, 4), (8, 6), (14, 6), (14, 13), (2, 13)]);
                line(&[(3, 10), (6, 8), (14, 8)]);
            }
            Queue | Playlist => {
                line(&[(2, 4), (13, 4)]);
                line(&[(2, 8), (9, 8)]);
                line(&[(2, 12), (8, 12)]);
                line(&[(10, 11), (16, 11)]);
                line(&[(13, 8), (13, 15)]);
            }
            Heart => line(&[
                (8, 14),
                (2, 8),
                (2, 5),
                (4, 3),
                (6, 3),
                (8, 5),
                (10, 3),
                (12, 3),
                (14, 5),
                (14, 8),
                (8, 14),
            ]),
            Download => {
                line(&[(8, 2), (8, 10)]);
                line(&[(4, 7), (8, 11), (12, 7)]);
                line(&[(2, 11), (2, 14), (14, 14), (14, 11)]);
            }
            Refresh => {
                line(&[
                    (13, 6),
                    (12, 3),
                    (5, 3),
                    (2, 6),
                    (2, 10),
                    (5, 13),
                    (11, 13),
                    (14, 10),
                ]);
                line(&[(10, 6), (14, 6), (14, 2)]);
            }
            Parent | Up => {
                line(&[(8, 14), (8, 3)]);
                line(&[(4, 7), (8, 3), (12, 7)]);
            }
            Down => {
                line(&[(8, 2), (8, 13)]);
                line(&[(4, 9), (8, 13), (12, 9)]);
            }
            Music => {
                line(&[(6, 12), (6, 4), (13, 2), (13, 10)]);
                fill(
                    dc,
                    area(x + px(3), y + px(11), x + px(7), y + px(14)),
                    color,
                );
                fill(
                    dc,
                    area(x + px(10), y + px(9), x + px(14), y + px(12)),
                    color,
                );
            }
            Disc => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(2), y + px(2), x + px(14), y + px(14));
                Ellipse(dc, x + px(6), y + px(6), x + px(10), y + px(10));
                SelectObject(dc, old);
            }
            Files => {
                line(&[(3, 2), (11, 2), (14, 5), (14, 14), (3, 14), (3, 2)]);
                line(&[(10, 2), (10, 6), (14, 6)]);
                line(&[(5, 9), (12, 9)]);
                line(&[(5, 12), (12, 12)]);
            }
            Person => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(5), y + px(2), x + px(11), y + px(8));
                SelectObject(dc, old);
                line(&[(2, 14), (3, 11), (6, 10), (10, 10), (13, 11), (14, 14)]);
            }
            Settings => {
                line(&[(2, 4), (14, 4)]);
                line(&[(2, 8), (14, 8)]);
                line(&[(2, 12), (14, 12)]);
                fill(dc, area(x + px(5), y + px(2), x + px(7), y + px(6)), color);
                fill(
                    dc,
                    area(x + px(10), y + px(6), x + px(12), y + px(10)),
                    color,
                );
                fill(
                    dc,
                    area(x + px(4), y + px(10), x + px(6), y + px(14)),
                    color,
                );
            }
            Remove => {
                line(&[(2, 4), (14, 4)]);
                line(&[(5, 3), (5, 2), (11, 2), (11, 3)]);
                line(&[(4, 6), (5, 14), (11, 14), (12, 6)]);
                line(&[(7, 7), (7, 12)]);
                line(&[(9, 7), (9, 12)]);
            }
            Stop => fill(
                dc,
                area(x + px(4), y + px(4), x + px(12), y + px(12)),
                color,
            ),
            Exit => {
                line(&[(8, 2), (2, 2), (2, 14), (8, 14)]);
                line(&[(5, 8), (14, 8)]);
                line(&[(11, 5), (14, 8), (11, 11)]);
            }
            Volume => {
                line(&[(2, 6), (5, 6), (9, 2), (9, 14), (5, 10), (2, 10), (2, 6)]);
                line(&[(11, 5), (12, 6), (12, 10), (11, 11)]);
                line(&[(13, 3), (15, 6), (15, 10), (13, 13)]);
            }
            Expand => {
                line(&[(3, 13), (13, 3)]);
                line(&[(8, 3), (13, 3), (13, 8)]);
                line(&[(8, 13), (3, 13), (3, 8)]);
            }
            ChevronUp => {
                line(&[(3, 10), (8, 5), (13, 10)]);
            }
            List => {
                for point in [4, 8, 12] {
                    fill(
                        dc,
                        area(x + px(2), y + px(point - 1), x + px(4), y + px(point + 1)),
                        color,
                    );
                }
                line(&[(6, 4), (14, 4)]);
                line(&[(6, 8), (14, 8)]);
                line(&[(6, 12), (14, 12)]);
            }
            Search => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(2), y + px(2), x + px(11), y + px(11));
                SelectObject(dc, old);
                line(&[(10, 10), (14, 14)]);
            }
            ChevronDown => {
                line(&[(3, 6), (8, 11), (13, 6)]);
            }
            Check => {
                line(&[(2, 8), (6, 12), (14, 3)]);
            }
            Globe => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(2), y + px(2), x + px(14), y + px(14));
                SelectObject(dc, old);
                line(&[(2, 8), (14, 8)]);
                line(&[(8, 2), (8, 14)]);
            }
            Sort => {
                line(&[(5, 3), (5, 13)]);
                line(&[(2, 6), (5, 3), (8, 6)]);
                line(&[(11, 13), (11, 3)]);
                line(&[(8, 10), (11, 13), (14, 10)]);
            }
            ChevronRight => {
                line(&[(6, 3), (11, 8), (6, 13)]);
            }
            Back => {
                line(&[(13, 3), (6, 8), (13, 13)]);
                line(&[(6, 8), (15, 8)]);
            }
            Forward => {
                line(&[(3, 3), (10, 8), (3, 13)]);
                line(&[(1, 8), (10, 8)]);
            }
            Home => {
                line(&[(2, 8), (8, 2), (14, 8)]);
                line(&[(4, 8), (4, 14), (12, 14), (12, 8)]);
            }
            Info => {
                let old = SelectObject(dc, GetStockObject(NULL_BRUSH));
                Ellipse(dc, x + px(2), y + px(2), x + px(14), y + px(14));
                SelectObject(dc, old);
                line(&[(8, 7), (8, 11)]);
                fill(dc, area(x + px(7), y + px(4), x + px(9), y + px(6)), color);
            }
        }
        SelectObject(dc, previous);
        DeleteObject(pen);
    }
}

pub struct MenuVisual<'a> {
    pub label: &'a str,
    pub icon: Option<Icon>,
    pub swatch: Option<COLORREF>,
    pub active: bool,
    pub arrow: bool,
}
pub fn paint_menu(item: &DRAWITEMSTRUCT, item_style: &MenuVisual<'_>) {
    let pressed = item.itemState & ODS_SELECTED as u32 != 0;
    let row = item.rcItem;
    fill(item.hDC, row, panel());
    let inner = inset(row, 4, 1);
    if item_style.active {
        // Crisp accent outline plus a softly tinted fill marks the active theme
        // without the old off-centre ring around the colour swatch.
        rounded(item.hDC, inner, accent(), 7);
        rounded(
            item.hDC,
            inset(row, 5, 2),
            if pressed {
                hover_selected()
            } else {
                palette().selected
            },
            6,
        );
    } else if pressed {
        rounded(item.hDC, inner, hover_row(), 7);
    }
    let middle = (row.top + row.bottom) / 2;
    let slot = row.left + px(18);
    if let Some(icon) = item_style.icon {
        draw_icon(
            item.hDC,
            area(row.left + px(8), row.top, row.left + px(34), row.bottom),
            icon,
            if pressed || item_style.active {
                accent()
            } else {
                muted()
            },
            16,
        );
    } else if let Some(color) = item_style.swatch {
        let radius = px(6);
        // Thin rim keeps light swatches legible against the menu surface.
        ellipse_fill(
            item.hDC,
            area(
                slot - radius - px(1),
                middle - radius - px(1),
                slot + radius + px(2),
                middle + radius + px(2),
            ),
            border(),
        );
        ellipse_fill(
            item.hDC,
            area(
                slot - radius,
                middle - radius,
                slot + radius + 1,
                middle + radius + 1,
            ),
            color,
        );
    }
    let right = row.right
        - px(if item_style.active || item_style.arrow {
            31
        } else {
            9
        });
    label(
        item.hDC,
        area(row.left + px(36), row.top, right, row.bottom),
        item_style.label,
        if item_style.active {
            Font::Medium
        } else {
            Font::Body
        },
        text(),
        DT_LEFT,
    );
    if item_style.active {
        let tick = px(8);
        ellipse_fill(
            item.hDC,
            area(
                row.right - px(25),
                middle - tick,
                row.right - px(9),
                middle + tick,
            ),
            accent(),
        );
        draw_icon(
            item.hDC,
            area(
                row.right - px(25),
                middle - tick,
                row.right - px(9),
                middle + tick,
            ),
            Icon::Check,
            palette().bg,
            11,
        );
    } else if item_style.arrow {
        // Always-visible submenu indicator in its own pill, so it reads as
        // interactive even when the row is not hovered.
        let pill = area(
            row.right - px(28),
            middle - px(9),
            row.right - px(7),
            middle + px(9),
        );
        rounded(
            item.hDC,
            pill,
            if pressed { hover_selected() } else { field() },
            9,
        );
        draw_icon(
            item.hDC,
            pill,
            Icon::ChevronRight,
            if pressed { accent() } else { text() },
            12,
        );
    }
}

fn decode_icon(size: i32) -> HICON {
    let resource = unsafe {
        LoadImageW(
            GetModuleHandleW(std::ptr::null()),
            1usize as *const u16,
            IMAGE_ICON,
            size,
            size,
            0,
        ) as HICON
    };
    if !resource.is_null() {
        return resource;
    }
    let file = include_bytes!("../assets/r-released.ico");
    let count = u16::from_le_bytes([file[4], file[5]]) as usize;
    let Some(entry) = file[6..]
        .chunks_exact(16)
        .take(count)
        .min_by_key(|e| (i32::from(e[0]) - size).abs())
    else {
        return null_mut();
    };
    let Some(offset) = entry[12..16].try_into().ok().map(u32::from_le_bytes) else {
        return null_mut();
    };
    let Some(length) = entry[8..12].try_into().ok().map(u32::from_le_bytes) else {
        return null_mut();
    };
    let start = offset as usize;
    let Some(data) = file.get(start..start + length as usize) else {
        return null_mut();
    };
    unsafe { CreateIconFromResourceEx(data.as_ptr(), length, 1, 0x00030000, size, size, 0) }
}
struct Faces {
    text: Vec<u16>,
    display: Vec<u16>,
    icons: Option<Vec<u16>>,
}
/// Resolves the first installed family by asking GDI which face it actually mapped.
fn resolve_face(candidates: &[&str]) -> Option<Vec<u16>> {
    unsafe {
        let dc = GetDC(null_mut());
        if dc.is_null() {
            return None;
        }
        for candidate in candidates {
            let face = wide(candidate);
            let handle = CreateFontW(-14, 0, 0, 0, 400, 0, 0, 0, 0, 0, 0, 5, 0, face.as_ptr());
            if handle.is_null() {
                continue;
            }
            let previous = SelectObject(dc, handle);
            let mut name = [0u16; 64];
            let length = GetTextFaceW(dc, name.len() as i32, name.as_mut_ptr());
            SelectObject(dc, previous);
            DeleteObject(handle);
            let mut length = length.max(0) as usize;
            while length > 0 && name[length - 1] == 0 {
                length -= 1;
            }
            if &name[..length] == &face[..face.len() - 1] {
                ReleaseDC(null_mut(), dc);
                return Some(face);
            }
        }
        ReleaseDC(null_mut(), dc);
        None
    }
}
struct Sprite {
    dc: HDC,
    bitmap: HBITMAP,
    previous: HGDIOBJ,
}
impl Sprite {
    fn release(&self) {
        unsafe {
            SelectObject(self.dc, self.previous);
            DeleteObject(self.bitmap);
            DeleteDC(self.dc);
        }
    }
}
struct Resources {
    faces: Faces,
    fonts: RefCell<HashMap<u32, [HFONT; 5]>>,
    icon_fonts: RefCell<HashMap<i32, HFONT>>,
    brushes: RefCell<HashMap<COLORREF, HBRUSH>>,
    overlays: RefCell<HashMap<(u32, u32), Option<Sprite>>>,
    blobs: RefCell<HashMap<(u32, u8), Option<Sprite>>>,
    icons: [HICON; 4],
}
impl Resources {
    fn new() -> Self {
        let text = resolve_face(&["Segoe UI Variable Text", "Segoe UI"])
            .unwrap_or_else(|| wide("Segoe UI"));
        let display = resolve_face(&[
            "Segoe UI Variable Display",
            "Segoe UI Variable Text",
            "Segoe UI",
        ])
        .unwrap_or_else(|| text.clone());
        let icons = resolve_face(&["Segoe Fluent Icons", "Segoe MDL2 Assets"]);
        Self {
            faces: Faces {
                text,
                display,
                icons,
            },
            fonts: RefCell::new(HashMap::new()),
            icon_fonts: RefCell::new(HashMap::new()),
            brushes: RefCell::new(HashMap::new()),
            overlays: RefCell::new(HashMap::new()),
            blobs: RefCell::new(HashMap::new()),
            icons: [16, 32, 48, 96].map(decode_icon),
        }
    }
    fn clear_brushes(&self) {
        unsafe {
            for (_, brush) in self.brushes.borrow_mut().drain() {
                if !brush.is_null() {
                    DeleteObject(brush);
                }
            }
            for (_, sprite) in self.overlays.borrow_mut().drain() {
                if let Some(sprite) = sprite {
                    sprite.release();
                }
            }
            for (_, sprite) in self.blobs.borrow_mut().drain() {
                if let Some(sprite) = sprite {
                    sprite.release();
                }
            }
        }
    }
}
impl Drop for Resources {
    fn drop(&mut self) {
        unsafe {
            for handle in self.fonts.get_mut().drain().flat_map(|(_, fonts)| fonts) {
                if !handle.is_null() {
                    DeleteObject(handle);
                }
            }
            for (_, handle) in self.icon_fonts.get_mut().drain() {
                if !handle.is_null() {
                    DeleteObject(handle);
                }
            }
            for (_, brush) in self.brushes.get_mut().drain() {
                if !brush.is_null() {
                    DeleteObject(brush);
                }
            }
            for (_, sprite) in self.overlays.get_mut().drain() {
                if let Some(sprite) = sprite {
                    sprite.release();
                }
            }
            for (_, sprite) in self.blobs.get_mut().drain() {
                if let Some(sprite) = sprite {
                    sprite.release();
                }
            }
            for icon in self.icons {
                if !icon.is_null() {
                    DestroyIcon(icon);
                }
            }
        }
    }
}

#[link(name = "user32", kind = "raw-dylib")]
unsafe extern "system" {
    fn SetProcessDpiAwarenessContext(context: HANDLE) -> i32;
    fn GetDpiForWindow(hwnd: HWND) -> u32;
    fn GetDpiForSystem() -> u32;
}

pub fn initialize_dpi() {
    unsafe {
        SetProcessDpiAwarenessContext((-4isize) as HANDLE);
        set_dpi(GetDpiForSystem());
    }
}

pub fn update_window_dpi(hwnd: HWND) {
    set_dpi(unsafe { GetDpiForWindow(hwnd) });
}
pub fn set_dpi(dpi: u32) {
    DPI.with(|slot| slot.set(if dpi == 0 { 96 } else { dpi }));
}
pub fn px(size: i32) -> i32 {
    DPI.with(|dpi| {
        let magnitude = i64::from(size).abs();
        ((magnitude * i64::from(dpi.get()) + 48) / 96) as i32 * size.signum()
    })
}
pub fn logical(physical: i32) -> i32 {
    DPI.with(|dpi| (i64::from(physical) * 96 / i64::from(dpi.get())) as i32)
}
pub fn pixel_rect(rect: RECT) -> RECT {
    area(px(rect.left), px(rect.top), px(rect.right), px(rect.bottom))
}

#[derive(Default, Clone, Copy)]
pub struct Chrome {
    pub client: RECT,
    pub sidebar: RECT,
    pub player: RECT,
    pub search: RECT,
    pub archive_tabs: RECT,
    pub player_art: RECT,
    pub wrld: bool,
    pub side_panel: RECT,
    pub queue: bool,
    pub queue_empty: bool,
    pub volume_icon: RECT,
    pub dividers: [RECT; 3],
    pub search_control: HWND,
    pub volume_slider: HWND,
}
thread_local! {
    static DPI: Cell<u32> = const { Cell::new(96) };
    static RESOURCES: Resources = Resources::new();
    static CHROME: Cell<Chrome> = Cell::new(Chrome::default());
    static HOVER: Cell<HWND> = const { Cell::new(null_mut()) };
    static KEYBOARD: Cell<bool> = const { Cell::new(true) };
    static COVERS: RefCell<ArtCache> = RefCell::new(ArtCache::default());
    static CURRENT: RefCell<(String, String)> = const { RefCell::new((String::new(), String::new())) };
    static GRADIENT_ON: Cell<bool> = const { Cell::new(false) };
    static GLASS_ON: Cell<bool> = const { Cell::new(false) };
    static GLASS_COVER: Cell<bool> = const { Cell::new(false) };
    static COVER_TINT: Cell<Option<COLORREF>> = const { Cell::new(None) };
}

fn clear_brushes() {
    RESOURCES.with(|res| res.clear_brushes());
}
pub fn set_gradient(enabled: bool) {
    GRADIENT_ON.with(|slot| slot.set(enabled));
    clear_brushes();
}
pub fn gradient_enabled() -> bool {
    GRADIENT_ON.with(Cell::get)
}
pub fn set_glass(enabled: bool, window: HWND) {
    GLASS_ON.with(|slot| slot.set(enabled));
    clear_brushes();
    apply_glass(enabled, window);
}
pub fn glass_enabled() -> bool {
    GLASS_ON.with(Cell::get)
}
const GLASS_OPACITY: u32 = 60;

pub fn set_cover_tint(enabled: bool) {
    GLASS_COVER.with(|slot| slot.set(enabled));
    update_cover_tint();
}

pub fn cover_theme_selected() -> bool {
    GLASS_COVER.with(Cell::get)
}

pub fn fixed_theme_selected(index: usize) -> bool {
    !cover_theme_selected() && index == theme_index()
}

pub fn cover_theme_swatch() -> COLORREF {
    COVER_TINT.with(Cell::get).unwrap_or_else(muted)
}

fn refresh_palette() -> bool {
    let accent = COVER_TINT
        .with(Cell::get)
        .unwrap_or_else(|| theme_color(theme_index()));
    let next = Palette::from_accent(accent);
    let changed = PALETTE.with(|slot| slot.replace(next) != next);
    if changed {
        clear_brushes();
    }
    changed
}

pub fn update_cover_tint() -> bool {
    let tint = if GLASS_COVER.with(Cell::get) {
        COVERS.with(|cache| {
            CURRENT.with(|current| {
                cache
                    .borrow()
                    .entries
                    .get(&current.borrow().0)?
                    .as_ref()
                    .and_then(|cover| cover.tint)
            })
        })
    } else {
        None
    };
    COVER_TINT.with(|slot| slot.set(tint));
    refresh_palette()
}

fn dominant_color(pixels: &[u8]) -> Option<COLORREF> {
    let mut vivid = [0u32; 3];
    let mut neutral = [0u32; 3];
    let mut vivid_count = 0;
    let mut neutral_count = 0;
    // The cover cache stores BGRA. Skip transparent pixels and favour coloured
    // areas over neutral lettering or borders.
    for pixel in pixels.chunks_exact(4).step_by(31) {
        if pixel[3] < 128 {
            continue;
        }
        let rgb = [
            u32::from(pixel[2]),
            u32::from(pixel[1]),
            u32::from(pixel[0]),
        ];
        let peak = rgb[0].max(rgb[1]).max(rgb[2]);
        let low = rgb[0].min(rgb[1]).min(rgb[2]);
        if peak - low > 30 {
            for (sum, value) in vivid.iter_mut().zip(rgb) {
                *sum += value;
            }
            vivid_count += 1;
        }
        for (sum, value) in neutral.iter_mut().zip(rgb) {
            *sum += value;
        }
        neutral_count += 1;
    }
    let (totals, count) = if vivid_count > 0 {
        (vivid, vivid_count)
    } else if neutral_count > 0 {
        (neutral, neutral_count)
    } else {
        return None;
    };
    let [r, g, b] = totals.map(|sum| sum / count);
    let peak = r.max(g).max(b);
    let color = rgb(r as u8, g as u8, b as u8);
    // Very dark covers still need a legible accent for focus and playback controls.
    let lift = 150u32.saturating_sub(peak) * 100 / (255 - peak).max(1);
    Some(mix(color, rgb(255, 255, 255), lift))
}

#[cfg(test)]
#[test]
fn cover_accent_overrides_theme_and_restores_the_saved_choice() {
    set_theme(1);
    COVERS.with(|cache| {
        cache.borrow_mut().entries.insert(
            "test-cover".into(),
            Some(Cover::from_pixels(vec![48, 196, 38, 255])),
        );
    });
    CURRENT.with(|current| current.borrow_mut().0 = "test-cover".into());
    assert!(fixed_theme_selected(1));
    set_cover_tint(true);
    assert!(cover_theme_selected());
    assert!(!fixed_theme_selected(1));
    assert_eq!(accent(), rgb(38, 196, 48));

    set_theme(4);
    assert_eq!(theme_index(), 4);
    assert_eq!(accent(), rgb(38, 196, 48));
    CURRENT.with(|current| current.borrow_mut().0 = "unavailable".into());
    assert!(update_cover_tint());
    assert_eq!(accent(), theme_color(4));

    CURRENT.with(|current| current.borrow_mut().0 = "test-cover".into());
    assert!(update_cover_tint());
    set_cover_tint(false);
    assert!(fixed_theme_selected(4));
    assert_eq!(accent(), theme_color(4));
}

pub fn font(role: Font) -> HFONT {
    let dpi = DPI.with(Cell::get);
    RESOURCES.with(|res| {
        let mut fonts = res.fonts.borrow_mut();
        let current = fonts.entry(dpi).or_insert_with(|| {
            let specs: [(i32, i32, &Vec<u16>); 5] = [
                (-13, 400, &res.faces.text),
                (-14, 400, &res.faces.text),
                (-14, 600, &res.faces.text),
                (-28, 700, &res.faces.display),
                (-19, 700, &res.faces.display),
            ];
            specs.map(|(height, weight, face)| unsafe {
                CreateFontW(
                    px(height),
                    0,
                    0,
                    0,
                    weight,
                    0,
                    0,
                    0,
                    0,
                    0,
                    0,
                    5, // CLEARTYPE_QUALITY
                    0,
                    face.as_ptr(),
                )
            })
        });
        current[role as usize]
    })
}
fn icon_font(size: i32) -> HFONT {
    RESOURCES.with(|res| {
        let mut fonts = res.icon_fonts.borrow_mut();
        *fonts.entry(size).or_insert_with(|| unsafe {
            let Some(face) = res.faces.icons.as_ref() else {
                return null_mut();
            };
            CreateFontW(
                -size,
                0,
                0,
                0,
                400,
                0,
                0,
                0,
                0,
                0,
                0,
                5, // CLEARTYPE_QUALITY
                0,
                face.as_ptr(),
            )
        })
    })
}
pub fn app_icon(index: usize) -> HICON {
    RESOURCES.with(|res| res.icons[index])
}
pub fn brush(color: COLORREF) -> HBRUSH {
    RESOURCES.with(|res| {
        let mut brushes = res.brushes.borrow_mut();
        *brushes
            .entry(color)
            .or_insert_with(|| unsafe { CreateSolidBrush(color) })
    })
}
pub fn apply_font(hwnd: HWND, role: Font) {
    unsafe {
        SendMessageW(hwnd, WM_SETFONT, font(role) as usize, 0);
    }
}

#[link(name = "dwmapi", kind = "raw-dylib")]
unsafe extern "system" {
    fn DwmSetWindowAttribute(hwnd: HWND, attribute: u32, value: *const c_void, size: u32) -> i32;
}
pub fn dark_caption(window: HWND) {
    unsafe {
        let enabled = 1i32;
        let background = backdrop_at_y(0, 1);
        let foreground = mix(muted(), text(), 24);
        let no_border = 0xFFFF_FFFEu32; // DWMWA_COLOR_NONE
        DwmSetWindowAttribute(window, 34, (&no_border as *const u32).cast(), 4);
        DwmSetWindowAttribute(window, 20, (&enabled as *const i32).cast(), 4);
        DwmSetWindowAttribute(window, 35, (&background as *const COLORREF).cast(), 4);
        DwmSetWindowAttribute(window, 36, (&foreground as *const COLORREF).cast(), 4);
    }
}
fn apply_glass(_enabled: bool, window: HWND) {
    // Glass is painted by the app itself (tinted palette surfaces over the
    // optional gradient). Do not enable DWM blur-behind/backdrops here: on
    // Windows 11 that composites acrylic over the client area and washes out
    // the whole theme, and on older builds it has no effect at all.
    dark_caption(window);
}

pub fn area(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
    RECT {
        left,
        top,
        right,
        bottom,
    }
}
pub fn inset(r: RECT, x: i32, y: i32) -> RECT {
    let (x, y) = (px(x), px(y));
    area(r.left + x, r.top + y, r.right - x, r.bottom - y)
}
pub fn fill(dc: HDC, bounds: RECT, color: COLORREF) {
    unsafe {
        SetDCBrushColor(dc, color);
        FillRect(dc, &bounds, GetStockObject(DC_BRUSH));
    }
}
pub fn rounded(dc: HDC, bounds: RECT, color: COLORREF, radius: i32) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    unsafe {
        let previous_pen = SelectObject(dc, GetStockObject(NULL_PEN));
        let previous_brush = SelectObject(dc, GetStockObject(DC_BRUSH));
        SetDCBrushColor(dc, color);
        RoundRect(
            dc,
            bounds.left,
            bounds.top,
            bounds.right,
            bounds.bottom,
            px(radius) * 2,
            px(radius) * 2,
        );
        SelectObject(dc, previous_brush);
        SelectObject(dc, previous_pen);
    }
}
pub fn ellipse_fill(dc: HDC, bounds: RECT, color: COLORREF) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    unsafe {
        let previous_pen = SelectObject(dc, GetStockObject(NULL_PEN));
        let previous_brush = SelectObject(dc, GetStockObject(DC_BRUSH));
        SetDCBrushColor(dc, color);
        Ellipse(dc, bounds.left, bounds.top, bounds.right, bounds.bottom);
        SelectObject(dc, previous_brush);
        SelectObject(dc, previous_pen);
    }
}

#[link(name = "msimg32", kind = "raw-dylib")]
unsafe extern "system" {
    fn GradientFill(
        hdc: HDC,
        pVertex: *mut TRIVERTEX,
        nVertex: u32,
        pMesh: *mut c_void,
        nMesh: u32,
        ulMode: u32,
    ) -> i32;
}
#[repr(C)]
#[allow(non_snake_case)]
struct TRIVERTEX {
    x: i32,
    y: i32,
    Red: u16,
    Green: u16,
    Blue: u16,
    Alpha: u16,
}
#[repr(C)]
#[allow(non_snake_case)]
struct GRADIENT_RECT {
    UpperLeft: u32,
    LowerRight: u32,
}
/// Paints a vertical gradient from `top_color` to `bottom_color` inside `bounds`.
/// Uses msimg32 GradientFill — no extra allocations, no HBITMAP.
pub fn gradient_fill(dc: HDC, bounds: RECT, top_color: COLORREF, bottom_color: COLORREF) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    fn expand(c: COLORREF) -> (u16, u16, u16) {
        (
            ((c & 0xff) as u16) << 8,
            (((c >> 8) & 0xff) as u16) << 8,
            (((c >> 16) & 0xff) as u16) << 8,
        )
    }
    let (tr, tg, tb) = expand(top_color);
    let (br, bg_c, bb) = expand(bottom_color);
    let mut vertices = [
        TRIVERTEX {
            x: bounds.left,
            y: bounds.top,
            Red: tr,
            Green: tg,
            Blue: tb,
            Alpha: 0,
        },
        TRIVERTEX {
            x: bounds.right,
            y: bounds.bottom,
            Red: br,
            Green: bg_c,
            Blue: bb,
            Alpha: 0,
        },
    ];
    let mut mesh = GRADIENT_RECT {
        UpperLeft: 0,
        LowerRight: 1,
    };
    unsafe {
        GradientFill(
            dc,
            vertices.as_mut_ptr(),
            2,
            (&mut mesh as *mut GRADIENT_RECT).cast(),
            1,
            0x00000001, // GRADIENT_FILL_RECT_V
        );
    }
}

#[repr(C)]
#[derive(Clone, Copy)]
struct BlendFunction {
    blend_op: u8,
    blend_flags: u8,
    source_constant_alpha: u8,
    alpha_format: u8,
}
#[link(name = "msimg32", kind = "raw-dylib")]
unsafe extern "system" {
    fn AlphaBlend(
        hdc_dest: HDC,
        xorigin_dest: i32,
        yorigin_dest: i32,
        w_dest: i32,
        h_dest: i32,
        hdc_src: HDC,
        xorigin_src: i32,
        yorigin_src: i32,
        w_src: i32,
        h_src: i32,
        ftn: BlendFunction,
    ) -> i32;
}

fn premultiplied(color: COLORREF, alpha: u8) -> [u8; 4] {
    let a = alpha as u32;
    let b = ((color >> 16) & 0xff) * a / 255;
    let g = ((color >> 8) & 0xff) * a / 255;
    let r = (color & 0xff) * a / 255;
    [b as u8, g as u8, r as u8, alpha]
}
fn make_sprite(width: i32, height: i32, pixels: &[u8]) -> Option<Sprite> {
    if width <= 0 || height <= 0 || pixels.len() < (width * height * 4) as usize {
        return None;
    }
    unsafe {
        let dc = CreateCompatibleDC(null_mut());
        if dc.is_null() {
            return None;
        }
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = width;
        info.bmiHeader.biHeight = -height;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        let mut bits: *mut c_void = null_mut();
        let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        if bitmap.is_null() || bits.is_null() {
            DeleteDC(dc);
            return None;
        }
        let previous = SelectObject(dc, bitmap);
        std::ptr::copy_nonoverlapping(
            pixels.as_ptr(),
            bits.cast::<u8>(),
            (width * height * 4) as usize,
        );
        Some(Sprite {
            dc,
            bitmap,
            previous,
        })
    }
}
fn rgba_key(color: COLORREF, alpha: u8) -> u32 {
    (color & 0x00ff_ffff) | ((alpha as u32) << 24)
}
fn make_overlay(top: (COLORREF, u8), bottom: (COLORREF, u8)) -> Option<Sprite> {
    let mut pixels = [0u8; 64 * 4];
    for (index, row) in pixels.chunks_exact_mut(4).enumerate() {
        let t = index as u32 * 100 / 63;
        let color = mix(top.0, bottom.0, t);
        let alpha = (top.1 as u32 * (100 - t) + bottom.1 as u32 * t) / 100;
        row.copy_from_slice(&premultiplied(color, alpha as u8));
    }
    make_sprite(1, 64, &pixels)
}
/// Alpha-blends a vertical translucent gradient (premultiplied sprite, cached
/// per colour/alpha pair) over whatever is already in `bounds`.
fn overlay(dc: HDC, bounds: RECT, top: (COLORREF, u8), bottom: (COLORREF, u8)) {
    let width = bounds.right - bounds.left;
    let height = bounds.bottom - bounds.top;
    if width <= 0 || height <= 0 || (top.1 == 0 && bottom.1 == 0) {
        return;
    }
    let key = (rgba_key(top.0, top.1), rgba_key(bottom.0, bottom.1));
    RESOURCES.with(|res| {
        let mut map = res.overlays.borrow_mut();
        let sprite = map.entry(key).or_insert_with(|| make_overlay(top, bottom));
        if let Some(sprite) = sprite.as_ref() {
            unsafe {
                AlphaBlend(
                    dc,
                    bounds.left,
                    bounds.top,
                    width,
                    height,
                    sprite.dc,
                    0,
                    0,
                    1,
                    64,
                    BlendFunction {
                        blend_op: 0,
                        blend_flags: 0,
                        source_constant_alpha: 255,
                        alpha_format: 1,
                    },
                );
            }
        }
    });
}
const BLOB_SIZE: usize = 160;
fn make_blob(color: COLORREF, peak: u8) -> Option<Sprite> {
    let mut pixels = vec![0u8; BLOB_SIZE * BLOB_SIZE * 4];
    for y in 0..BLOB_SIZE {
        for x in 0..BLOB_SIZE {
            let dx = (x as f32 + 0.5) / BLOB_SIZE as f32 * 2.0 - 1.0;
            let dy = (y as f32 + 0.5) / BLOB_SIZE as f32 * 2.0 - 1.0;
            let distance = dx * dx + dy * dy;
            let alpha = if distance >= 1.0 {
                0.0
            } else {
                let falloff = 1.0 - distance;
                peak as f32 * falloff * falloff
            };
            let pixel = premultiplied(color, alpha.round().clamp(0.0, 255.0) as u8);
            let index = (y * BLOB_SIZE + x) * 4;
            pixels[index..index + 4].copy_from_slice(&pixel);
        }
    }
    make_sprite(BLOB_SIZE as i32, BLOB_SIZE as i32, &pixels)
}
/// Soft radial colour light blended over the backdrop, giving glass panels
/// richly coloured translucent content to refract.
fn blob_blend(dc: HDC, bounds: RECT, color: COLORREF, peak: u8) {
    let width = bounds.right - bounds.left;
    let height = bounds.bottom - bounds.top;
    if width <= 0 || height <= 0 || peak == 0 {
        return;
    }
    RESOURCES.with(|res| {
        let mut map = res.blobs.borrow_mut();
        let sprite = map
            .entry((color & 0x00ff_ffff, peak))
            .or_insert_with(|| make_blob(color, peak));
        if let Some(sprite) = sprite.as_ref() {
            unsafe {
                AlphaBlend(
                    dc,
                    bounds.left,
                    bounds.top,
                    width,
                    height,
                    sprite.dc,
                    0,
                    0,
                    BLOB_SIZE as i32,
                    BLOB_SIZE as i32,
                    BlendFunction {
                        blend_op: 0,
                        blend_flags: 0,
                        source_constant_alpha: 255,
                        alpha_format: 1,
                    },
                );
            }
        }
    });
}

fn backdrop_at_y(y: i32, height: i32) -> COLORREF {
    let p = palette();
    if !gradient_enabled() {
        return p.bg;
    }
    let tint = accent();
    let glass = GLASS_ON.with(Cell::get);
    let top = mix(p.bg, tint, if glass { 5 } else { 9 });
    let bottom = mix(p.bg, tint, if glass { 1 } else { 0 });
    let height = height.max(1) as i64;
    let percent = ((y.clamp(0, height as i32) as i64 * 100) / height).clamp(0, 100) as u32;
    mix(top, bottom, percent)
}
/// Paints the backdrop behind `local` (coordinates already relative to the DC
/// that is being painted); `origin` is the offset of that DC in main-window
/// client coordinates so gradient stops and colour blobs line up everywhere.
fn paint_backdrop_scene(dc: HDC, local: RECT, origin: POINT) {
    let chrome = CHROME.with(Cell::get);
    let height = chrome.client.bottom.max(1);
    let top = backdrop_at_y(origin.y + local.top, height);
    let bottom = backdrop_at_y(origin.y + local.bottom, height);
    if top == bottom {
        fill(dc, local, top);
    } else {
        gradient_fill(dc, local, top, bottom);
    }
    if !gradient_enabled() {
        return;
    }
    let cw = chrome.client.right.max(1) as f32;
    let ch = chrome.client.bottom.max(1) as f32;
    let min = cw.min(ch);
    let glass = GLASS_ON.with(Cell::get);
    let tint = accent();
    let cool = mix(accent(), rgb(78, 134, 255), 42);
    let glow = mix(tint, rgb(255, 255, 255), 35);
    let ox = origin.x as f32;
    let oy = origin.y as f32;
    let gain = if glass { 20 } else { 14 };
    let blob = |cx: f32, cy: f32, radius: f32, color: COLORREF, peak: u32| {
        let peak = (peak * gain / 100).min(255) as u8;
        let dest = area(
            (cx - radius - ox).round() as i32,
            (cy - radius - oy).round() as i32,
            (cx + radius - ox).round() as i32,
            (cy + radius - oy).round() as i32,
        );
        blob_blend(dc, dest, color, peak);
    };
    blob(cw * 0.80, ch * 0.04, min * 0.62, tint, 132);
    blob(cw * 0.06, ch * 0.95, min * 0.64, cool, 108);
    blob(cw * 0.42, ch * 0.36, min * 0.42, glow, 54);
}
pub fn rgn_round(bounds: RECT, radius: i32) -> HRGN {
    let diameter = px(radius).max(0) * 2;
    unsafe {
        CreateRoundRectRgn(
            bounds.left,
            bounds.top,
            bounds.right,
            bounds.bottom,
            diameter,
            diameter,
        )
    }
}
fn ring_gradient(dc: HDC, bounds: RECT, radius: i32, top: (COLORREF, u8), bottom: (COLORREF, u8)) {
    if bounds.right - bounds.left < 2 || bounds.bottom - bounds.top < 2 {
        return;
    }
    unsafe {
        let saved = SaveDC(dc);
        if saved == 0 {
            return;
        }
        let outer = rgn_round(bounds, radius);
        let inner = rgn_round(
            area(
                bounds.left + 1,
                bounds.top + 1,
                bounds.right - 1,
                bounds.bottom - 1,
            ),
            (radius - 1).max(0),
        );
        if !outer.is_null() && !inner.is_null() {
            CombineRgn(outer, outer, inner, RGN_DIFF);
            ExtSelectClipRgn(dc, outer, RGN_AND);
            overlay(dc, bounds, top, bottom);
        }
        if !inner.is_null() {
            DeleteObject(inner);
        }
        if !outer.is_null() {
            DeleteObject(outer);
        }
        RestoreDC(dc, saved);
    }
}
fn soft_shadow(dc: HDC, bounds: RECT, radius: i32) {
    for (expand, alpha) in [(px(6), 20u8), (px(3), 24u8), (px(1), 26u8)] {
        let layer = area(
            bounds.left - expand,
            bounds.top - expand + px(3),
            bounds.right + expand,
            bounds.bottom + expand + px(3),
        );
        unsafe {
            let saved = SaveDC(dc);
            if saved == 0 {
                continue;
            }
            let rgn = rgn_round(layer, radius + 4);
            if !rgn.is_null() {
                ExtSelectClipRgn(dc, rgn, RGN_AND);
                DeleteObject(rgn);
                overlay(dc, layer, (rgb(0, 0, 0), alpha), (rgb(0, 0, 0), alpha));
            }
            RestoreDC(dc, saved);
        }
    }
}
/// Subtle 1px outline for flat (no gradient, no glass) surfaces: borrows only
/// a little of the theme border so large panels do not get a bright accent rim.
fn flat_edge(base: COLORREF) -> COLORREF {
    mix(base, border(), 36)
}
fn panel_alphas() -> (u8, u8) {
    if GLASS_ON.with(Cell::get) {
        let top = (34 + GLASS_OPACITY * 104 / 100) as u8;
        (top, top.saturating_sub(14).max(18))
    } else {
        (168, 150)
    }
}
/// Core liquid-glass box: translucent tinted gradient body that lets the
/// backdrop show through, a top gloss and bottom caustic sheen, a specular rim
/// (bright at the top, fading down), and an optional soft floating shadow.
#[allow(clippy::too_many_arguments)]
fn glass_fill(
    dc: HDC,
    bounds: RECT,
    radius: i32,
    base: COLORREF,
    tint: COLORREF,
    tint_pct: u32,
    alpha_top: u8,
    alpha_bottom: u8,
    gloss: u8,
    rim_scale: u8,
    shadow: bool,
) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    let glass = GLASS_ON.with(Cell::get);
    let gradient = gradient_enabled();
    if !glass && !gradient {
        // Flat mode: the palette surfaces are already accent-tinted, so keep
        // the opaque base instead of mixing the raw accent into large panels
        // (which turned the sidebar, player and search bar into bright slabs).
        rounded(dc, bounds, flat_edge(base), radius);
        rounded(dc, inset(bounds, 1, 1), base, (radius - 1).max(0));
        return;
    }
    let tinted = mix(base, tint, if glass { tint_pct / 4 } else { tint_pct });
    let top = mix(
        tinted,
        rgb(255, 255, 255),
        if glass { 2 + gloss as u32 / 22 } else { 4 },
    );
    let bottom = mix(tinted, rgb(0, 0, 0), 4);
    if shadow && glass {
        soft_shadow(dc, bounds, radius);
    }
    unsafe {
        let saved = SaveDC(dc);
        if saved == 0 {
            return;
        }
        let rgn = rgn_round(bounds, radius);
        if !rgn.is_null() {
            ExtSelectClipRgn(dc, rgn, RGN_AND);
            DeleteObject(rgn);
            overlay(dc, bounds, (top, alpha_top), (bottom, alpha_bottom));
        }
        RestoreDC(dc, saved);
    }
    if glass {
        let scale = rim_scale as u32;
        ring_gradient(
            dc,
            bounds,
            radius,
            (
                mix(tint, rgb(255, 255, 255), 78),
                (54 * scale / 100).min(255) as u8,
            ),
            (
                mix(tint, rgb(255, 255, 255), 44),
                (21 * scale / 100).min(255) as u8,
            ),
        );
    } else {
        ring_gradient(
            dc,
            bounds,
            radius,
            (mix(border(), rgb(255, 255, 255), 18), 225),
            (border(), 205),
        );
    }
}
fn paint_material(
    dc: HDC,
    bounds_global: RECT,
    origin: POINT,
    radius: i32,
    base: COLORREF,
    tint_pct: u32,
    gloss: u8,
    rim_scale: u8,
    shadow: bool,
    focus: bool,
) {
    let local = area(
        bounds_global.left - origin.x,
        bounds_global.top - origin.y,
        bounds_global.right - origin.x,
        bounds_global.bottom - origin.y,
    );
    let tint = accent();
    let (at, ab) = panel_alphas();
    glass_fill(
        dc, local, radius, base, tint, tint_pct, at, ab, gloss, rim_scale, shadow,
    );
    if focus {
        ring_gradient(dc, local, radius, (accent_hover(), 250), (accent(), 235));
    }
}
/// Paints the complete backdrop and main chrome surface stack for a region of
/// the main window. `origin` is the offset of the destination DC in main-client
/// coordinates and `local_bounds` is the region to paint in destination
/// coordinates. Parent painting and child/control background reconstruction
/// both go through here, so gradients, colour blobs and glass panels line up
/// pixel-for-pixel behind every control.
fn paint_scene(dc: HDC, origin: POINT, local_bounds: RECT) {
    if local_bounds.left >= local_bounds.right || local_bounds.top >= local_bounds.bottom {
        return;
    }
    unsafe {
        let saved = SaveDC(dc);
        if saved == 0 {
            return;
        }
        IntersectClipRect(
            dc,
            local_bounds.left,
            local_bounds.top,
            local_bounds.right,
            local_bounds.bottom,
        );
        paint_backdrop_scene(dc, local_bounds, origin);
        let chrome = CHROME.with(Cell::get);
        let view = area(
            origin.x + local_bounds.left,
            origin.y + local_bounds.top,
            origin.x + local_bounds.right,
            origin.y + local_bounds.bottom,
        );
        let overlaps = |r: RECT, pad: i32| {
            r.left - pad < view.right
                && r.right + pad > view.left
                && r.top - pad < view.bottom
                && r.bottom + pad > view.top
        };
        let p = palette();
        if chrome.sidebar.right > chrome.sidebar.left && overlaps(chrome.sidebar, px(12)) {
            paint_material(
                dc,
                chrome.sidebar,
                origin,
                14,
                p.side,
                42,
                46,
                100,
                true,
                false,
            );
        }
        if chrome.archive_tabs.right > chrome.archive_tabs.left
            && overlaps(chrome.archive_tabs, px(12))
        {
            paint_material(
                dc,
                chrome.archive_tabs,
                origin,
                16,
                p.field,
                26,
                38,
                95,
                false,
                false,
            );
        }
        if chrome.search.right > chrome.search.left && overlaps(chrome.search, px(12)) {
            let focused = GetFocus() == chrome.search_control;
            paint_material(
                dc,
                chrome.search,
                origin,
                17,
                p.field,
                26,
                38,
                95,
                false,
                focused,
            );
        }
        if chrome.side_panel.right > chrome.side_panel.left && overlaps(chrome.side_panel, px(12)) {
            paint_material(
                dc,
                chrome.side_panel,
                origin,
                12,
                p.field,
                24,
                36,
                95,
                true,
                false,
            );
        }
        if chrome.player.right > chrome.player.left && overlaps(chrome.player, px(12)) {
            let radius = if chrome.wrld { 23 } else { 16 };
            paint_material(
                dc,
                chrome.player,
                origin,
                radius,
                p.panel,
                38,
                44,
                100,
                true,
                false,
            );
            if chrome.wrld && !GLASS_ON.with(Cell::get) && !gradient_enabled() {
                let local = area(
                    chrome.player.left - origin.x,
                    chrome.player.top - origin.y,
                    chrome.player.right - origin.x,
                    chrome.player.bottom - origin.y,
                );
                ring_gradient(
                    dc,
                    local,
                    radius,
                    (border_hover(), 255),
                    (border_hover(), 255),
                );
            }
        }
        RestoreDC(dc, saved);
    }
}
/// Paints the backdrop and any glass chrome behind a child control's rectangle
/// (`bounds` in the child's client coordinates) so transparent controls and
/// ownerdraw rows blend seamlessly with the window scene.
pub fn backdrop_child(dc: HDC, hwnd: HWND, bounds: RECT) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    unsafe {
        let parent = GetParent(hwnd);
        if parent.is_null() {
            paint_scene(dc, POINT { x: 0, y: 0 }, bounds);
            return;
        }
        let mut origin = POINT { x: 0, y: 0 };
        MapWindowPoints(hwnd, parent, &mut origin, 1);
        paint_scene(dc, origin, bounds);
    }
}
/// Paints a list row as translucent glass (or a gradient-through tint) instead
/// of an opaque slab, so the window gradient and colour blobs remain visible
/// through every row.
pub fn paint_row(dc: HDC, bounds: RECT, selected: bool, hovered: bool, alt: bool) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    let card = inset(bounds, 1, 1);
    let glass = GLASS_ON.with(Cell::get);
    let gradient = gradient_enabled();
    let p = palette();
    if !glass && !gradient {
        let color = if selected && hovered {
            p.hover_selected
        } else if selected {
            p.selected
        } else if hovered {
            p.hover_row
        } else if alt {
            p.row_alt
        } else {
            p.bg
        };
        rounded(dc, card, color, 6);
        return;
    }
    if glass {
        if selected || hovered {
            rounded(
                dc,
                card,
                mix(p.panel, accent(), if selected { 22 } else { 10 }),
                7,
            );
        } else if alt {
            overlay(dc, card, (text(), 5), (text(), 5));
        }
        return;
    }
    let (base, opacity) = if selected {
        (
            if hovered {
                p.hover_selected
            } else {
                p.selected
            },
            185,
        )
    } else if hovered {
        (p.hover_row, 142)
    } else if alt {
        (p.row_alt, 80)
    } else {
        return;
    };
    glass_fill(
        dc,
        card,
        6,
        base,
        accent(),
        if selected { 18 } else { 5 },
        opacity,
        opacity - 10,
        0,
        0,
        false,
    );
}
/// Paints static text labels directly so they stay transparent over gradients
/// and themed surfaces; text colour still comes from WM_CTLCOLORSTATIC.
pub fn hook_text(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(text_proc), 2, 0);
    }
}
unsafe extern "system" fn text_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            return 1;
        }
        if msg == WM_PAINT {
            let mut paint = PAINTSTRUCT::default();
            let dc = BeginPaint(hwnd, &mut paint);
            let mut client = RECT::default();
            GetClientRect(hwnd, &mut client);
            backdrop_child(dc, hwnd, client);
            let length = GetWindowTextLengthW(hwnd);
            if length > 0 {
                let mut text = vec![0u16; length as usize + 1];
                let copied = GetWindowTextW(hwnd, text.as_mut_ptr(), length + 1);
                let parent = GetParent(hwnd);
                if !parent.is_null() {
                    SendMessageW(parent, WM_CTLCOLORSTATIC, dc as usize, hwnd as isize);
                }
                let font_handle = SendMessageW(hwnd, WM_GETFONT, 0, 0) as HFONT;
                let previous_font = if font_handle.is_null() {
                    null_mut()
                } else {
                    SelectObject(dc, font_handle)
                };
                SetBkMode(dc, TRANSPARENT as i32);
                let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
                let align = match style & 0x3 {
                    1 => DT_CENTER,
                    2 => DT_RIGHT,
                    _ => DT_LEFT,
                };
                let mut rect = client;
                if copied > 0 {
                    DrawTextW(
                        dc,
                        text.as_ptr(),
                        copied,
                        &mut rect,
                        align | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX,
                    );
                }
                if !previous_font.is_null() {
                    SelectObject(dc, previous_font);
                }
            }
            EndPaint(hwnd, &paint);
            return 0;
        }
        if msg == 0x000C {
            let result = DefSubclassProc(hwnd, msg, w, l);
            InvalidateRect(hwnd, null_mut(), 0);
            return result;
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}
/// Lets a gradient-backed list control erase with the same backdrop as the
/// main window instead of a flat background brush.
pub fn hook_backdrop(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(backdrop_proc), 9, 0);
    }
}
unsafe extern "system" fn backdrop_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            let dc = w as HDC;
            let mut client = RECT::default();
            GetClientRect(hwnd, &mut client);
            backdrop_child(dc, hwnd, client);
            return 1;
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}
pub fn label(dc: HDC, mut bounds: RECT, value: &str, role: Font, color: COLORREF, flags: u32) {
    if value.is_empty() || bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    let mut chars = wide(value);
    unsafe {
        let previous = SelectObject(dc, font(role));
        SetTextColor(dc, color);
        SetBkMode(dc, TRANSPARENT as i32);
        DrawTextW(
            dc,
            chars.as_mut_ptr(),
            (chars.len() - 1) as i32,
            &mut bounds,
            flags | DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX,
        );
        SelectObject(dc, previous);
    }
}
pub fn set_chrome(window: HWND, chrome: Chrome) {
    CHROME.with(|slot| slot.set(chrome));
    unsafe {
        InvalidateRect(window, null_mut(), 0);
    }
}
pub fn refresh_volume_icon(window: HWND) {
    CHROME.with(|slot| unsafe {
        let r = inset(slot.get().volume_icon, -px(2), -px(2));
        InvalidateRect(window, &r, 0);
    });
}
pub fn over_volume_icon(point: POINT) -> bool {
    CHROME.with(|slot| unsafe { PtInRect(&slot.get().volume_icon, point) != 0 })
}

pub fn set_queue_empty(window: HWND, empty: bool) {
    CHROME.with(|slot| {
        let mut chrome = slot.get();
        if chrome.queue_empty != empty {
            chrome.queue_empty = empty;
            slot.set(chrome);
            unsafe {
                InvalidateRect(window, &chrome.side_panel, 0);
            }
        }
    });
}
pub fn set_now(window: HWND, path: &str, title: &str) {
    CURRENT.with(|current| *current.borrow_mut() = (path.into(), title.into()));
    COVERS.with(|cache| cache.borrow_mut().prioritize(path));
    refresh_now_art(window);
}
pub fn refresh_now_art(window: HWND) {
    let area = CHROME.with(|chrome| chrome.get().player_art);
    unsafe {
        InvalidateRect(window, &area, 0);
    }
}
pub fn paint(window: HWND, content: impl FnOnce(HDC, RECT)) {
    unsafe {
        let mut paint = PAINTSTRUCT::default();
        let dc = BeginPaint(window, &mut paint);
        let mut client = RECT::default();
        GetClientRect(window, &mut client);
        paint_scene(dc, POINT { x: 0, y: 0 }, client);
        let chrome = CHROME.with(Cell::get);
        if chrome.sidebar.right > 0 {
            let center = chrome.sidebar.left + (chrome.sidebar.right - chrome.sidebar.left) / 2;
            let y = chrome.sidebar.top + px(25);
            DrawIconEx(
                dc,
                center - px(24),
                y,
                app_icon(if px(48) > 48 { 3 } else { 2 }),
                px(48),
                px(48),
                0,
                null_mut(),
                DI_NORMAL,
            );
        }
        if chrome.search.right > 0 {
            draw_icon(
                dc,
                area(
                    chrome.search.left + px(10),
                    chrome.search.top,
                    chrome.search.left + px(34),
                    chrome.search.bottom,
                ),
                Icon::Search,
                muted(),
                16,
            );
        }
        if chrome.side_panel.right > 0 {
            let panel = chrome.side_panel;
            if chrome.queue {
                let line = |top, bottom| {
                    area(
                        panel.left + px(14),
                        panel.top + px(top),
                        panel.right - px(14),
                        panel.top + px(bottom),
                    )
                };
                label(dc, line(8, 32), "Queue", Font::Medium, text(), DT_LEFT);
                if chrome.queue_empty {
                    label(
                        dc,
                        line(36, 61),
                        "The queue is empty",
                        Font::Body,
                        muted(),
                        DT_LEFT,
                    );
                }
            }
        }
        for divider in chrome.dividers {
            if divider.right > divider.left && divider.bottom > divider.top {
                fill(dc, divider, border());
            }
        }
        if chrome.volume_icon.right > chrome.volume_icon.left {
            let muted = SendMessageW(chrome.volume_slider, TBM_GETPOS, 0, 0) == 0;
            // Keep the speaker's rear edge solid even at small font sizes.
            let r = chrome.volume_icon;
            draw_icon_vector(
                dc,
                (r.left + r.right - px(16)) / 2,
                (r.top + r.bottom - px(16)) / 2,
                Icon::Volume,
                if muted { self::muted() } else { text() },
            );
            if muted {
                let pen = CreatePen(PS_SOLID, px(2), accent());
                let old = SelectObject(dc, pen);
                MoveToEx(dc, r.left, r.bottom - 1, null_mut());
                LineTo(dc, r.right, r.top);
                SelectObject(dc, old);
                DeleteObject(pen);
            }
        }
        CURRENT.with(|current| {
            let current = current.borrow();
            if chrome.wrld {
                let saved = SaveDC(dc);
                if saved != 0 {
                    let art = chrome.player_art;
                    let corners = px(20);
                    let mask = CreateRoundRectRgn(
                        art.left, art.top, art.right, art.bottom, corners, corners,
                    );
                    if !mask.is_null() {
                        ExtSelectClipRgn(dc, mask, RGN_AND);
                        DeleteObject(mask);
                    }
                    cover(dc, art, &current.0, &current.1);
                    RestoreDC(dc, saved);
                    return;
                }
            }
            cover(dc, chrome.player_art, &current.0, &current.1);
        });
        content(dc, client);
        EndPaint(window, &paint);
    }
}

pub struct ButtonStyle {
    pub primary: bool,
    pub icon: Option<Icon>,
    pub icon_only: bool,
    pub toggled: bool,
    pub bare: bool,
}
fn ellipse_rgn(bounds: RECT) -> HRGN {
    unsafe { CreateEllipticRgn(bounds.left, bounds.top, bounds.right, bounds.bottom) }
}
fn ellipse_ring_gradient(dc: HDC, bounds: RECT, top: (COLORREF, u8), bottom: (COLORREF, u8)) {
    if bounds.right - bounds.left < 3 || bounds.bottom - bounds.top < 3 {
        return;
    }
    unsafe {
        let saved = SaveDC(dc);
        if saved == 0 {
            return;
        }
        let outer = ellipse_rgn(bounds);
        let inner = ellipse_rgn(area(
            bounds.left + 1,
            bounds.top + 1,
            bounds.right - 1,
            bounds.bottom - 1,
        ));
        if !outer.is_null() && !inner.is_null() {
            CombineRgn(outer, outer, inner, RGN_DIFF);
            ExtSelectClipRgn(dc, outer, RGN_AND);
            overlay(dc, bounds, top, bottom);
        }
        if !inner.is_null() {
            DeleteObject(inner);
        }
        if !outer.is_null() {
            DeleteObject(outer);
        }
        RestoreDC(dc, saved);
    }
}
/// Opaque accent disc (primary transport button) with a liquid-glass gloss and
/// bright upper rim.
fn glass_circle(dc: HDC, bounds: RECT, color: COLORREF, gloss: u8) {
    ellipse_fill(dc, bounds, color);
    if !GLASS_ON.with(Cell::get) {
        return;
    }
    unsafe {
        let saved = SaveDC(dc);
        if saved != 0 {
            let rgn = ellipse_rgn(bounds);
            if !rgn.is_null() {
                ExtSelectClipRgn(dc, rgn, RGN_AND);
                DeleteObject(rgn);
                let middle = bounds.top + (bounds.bottom - bounds.top) * 46 / 100;
                overlay(
                    dc,
                    area(bounds.left, bounds.top, bounds.right, middle),
                    (rgb(255, 255, 255), gloss),
                    (rgb(255, 255, 255), 0),
                );
            }
            RestoreDC(dc, saved);
        }
    }
    ellipse_ring_gradient(
        dc,
        bounds,
        (mix(color, rgb(255, 255, 255), 65), 175),
        (mix(color, rgb(255, 255, 255), 25), 55),
    );
}
/// Translucent tinted glass disc for toggled/hovered bare controls.
fn glass_disc(dc: HDC, bounds: RECT, base: COLORREF, tint: COLORREF, alpha_top: u8, gloss: u8) {
    let tinted = mix(base, tint, 22);
    let top = mix(tinted, rgb(255, 255, 255), 12);
    let bottom = mix(tinted, rgb(0, 0, 0), 10);
    unsafe {
        let saved = SaveDC(dc);
        if saved == 0 {
            return;
        }
        let rgn = ellipse_rgn(bounds);
        if !rgn.is_null() {
            ExtSelectClipRgn(dc, rgn, RGN_AND);
            DeleteObject(rgn);
            overlay(
                dc,
                bounds,
                (top, alpha_top),
                (bottom, alpha_top.saturating_sub(12)),
            );
            if gloss > 0 {
                let middle = bounds.top + (bounds.bottom - bounds.top) * 50 / 100;
                overlay(
                    dc,
                    area(bounds.left, bounds.top, bounds.right, middle),
                    (rgb(255, 255, 255), gloss),
                    (rgb(255, 255, 255), 0),
                );
            }
        }
        RestoreDC(dc, saved);
    }
    if gloss > 0 {
        ellipse_ring_gradient(
            dc,
            bounds,
            (mix(tint, rgb(255, 255, 255), 75), 170),
            (mix(tint, rgb(255, 255, 255), 30), 46),
        );
    }
}
pub fn paint_archive_tab(item: &DRAWITEMSTRUCT, value: &str, selected: bool) {
    let dc = item.hDC;
    let bounds = item.rcItem;
    backdrop_child(dc, item.hwndItem, bounds);
    let hovered = HOVER.with(Cell::get) == item.hwndItem;
    let pressed = item.itemState & ODS_SELECTED as u32 != 0;
    if selected || hovered || pressed {
        let fill = if selected {
            if hovered || pressed {
                palette().hover_selected
            } else {
                palette().selected
            }
        } else {
            palette().hover
        };
        rounded(dc, inset(bounds, 1, 0), fill, 13);
    }
    let focused = KEYBOARD.with(Cell::get)
        && item.itemState & ODS_FOCUS as u32 != 0
        && item.itemState & ODS_NOFOCUSRECT as u32 == 0;
    if focused {
        unsafe {
            DrawFocusRect(dc, &inset(bounds, 4, 3));
        }
    }
    let color = if selected || hovered { text() } else { muted() };
    label(dc, bounds, value, Font::Small, color, DT_CENTER);
}

pub fn paint_button(item: &DRAWITEMSTRUCT, value: &str, style: ButtonStyle) {
    let disabled = item.itemState & ODS_DISABLED as u32 != 0;
    let hovered = !disabled && HOVER.with(|hover| hover.get()) == item.hwndItem;
    let active = !disabled && item.itemState & ODS_SELECTED as u32 != 0;
    let keyboard = KEYBOARD.with(Cell::get);
    let focused = keyboard
        && !disabled
        && item.itemState & ODS_FOCUS as u32 != 0
        && item.itemState & ODS_NOFOCUSRECT as u32 == 0;
    let dc = item.hDC;
    let glass = GLASS_ON.with(Cell::get);
    let gradient = gradient_enabled();
    let tint = accent();
    let op = GLASS_OPACITY;
    if style.bare {
        backdrop_child(dc, item.hwndItem, item.rcItem);
        let foreground = if disabled {
            palette().dim
        } else if style.primary {
            palette().bg
        } else if style.toggled {
            palette().accent
        } else {
            palette().text
        };
        if style.primary {
            let background = if active {
                palette().accent_active
            } else if hovered {
                palette().accent_hover
            } else {
                palette().accent
            };
            if glass {
                glass_circle(dc, item.rcItem, background, 66);
            } else {
                ellipse_fill(dc, item.rcItem, background);
            }
        } else if style.toggled {
            let base = if hovered || active {
                palette().hover_selected
            } else {
                palette().selected
            };
            let circle = inset(item.rcItem, 1, 1);
            if glass {
                let alpha = (150 + op * 50 / 100) as u8;
                glass_disc(dc, circle, base, accent(), alpha, 40);
            } else if gradient {
                glass_disc(dc, circle, base, accent(), 190, 0);
            } else {
                ellipse_fill(dc, circle, base);
            }
        } else if active || hovered {
            let circle = inset(item.rcItem, 1, 1);
            if glass {
                let alpha = ((if active { 64 } else { 44 }) + op * 45 / 100) as u8;
                glass_disc(dc, circle, palette().hover, tint, alpha, 22);
            } else if gradient {
                glass_disc(
                    dc,
                    circle,
                    if active {
                        palette().selected
                    } else {
                        palette().hover
                    },
                    accent(),
                    if active { 170 } else { 120 },
                    0,
                );
            } else {
                ellipse_fill(
                    dc,
                    circle,
                    if active {
                        palette().selected
                    } else {
                        palette().hover
                    },
                );
            }
        }
        let _ = focused;
        if let Some(icon) = style.icon {
            let size = if style.primary { 19 } else { 16 };
            draw_icon(dc, item.rcItem, icon, foreground, size);
        }
        return;
    }
    backdrop_child(dc, item.hwndItem, item.rcItem);
    let mut text = inset(item.rcItem, 4, 0);
    let foreground = if disabled {
        palette().dim
    } else if style.primary {
        palette().bg
    } else if style.toggled {
        palette().accent
    } else {
        palette().text
    };
    let role = if style.primary {
        Font::Medium
    } else {
        Font::Small
    };
    if disabled {
        if glass || gradient {
            glass_fill(
                dc,
                item.rcItem,
                13,
                palette().field,
                tint,
                14,
                120,
                108,
                0,
                70,
                false,
            );
        } else {
            rounded(dc, item.rcItem, palette().border, 13);
            rounded(dc, inset(item.rcItem, 1, 1), palette().field, 12);
        }
    } else if style.primary {
        let background = if active {
            palette().accent_active
        } else if hovered {
            palette().accent_hover
        } else {
            palette().accent
        };
        if glass {
            glass_fill(
                dc,
                item.rcItem,
                13,
                background,
                background,
                0,
                250,
                238,
                60,
                100,
                true,
            );
        } else {
            rounded(dc, item.rcItem, palette().border, 13);
            rounded(dc, inset(item.rcItem, 1, 1), background, 12);
        }
    } else if style.toggled {
        let base = if hovered || active {
            palette().hover_selected
        } else {
            palette().selected
        };
        if glass {
            let alpha = (168 + op * 48 / 100) as u8;
            glass_fill(
                dc,
                item.rcItem,
                13,
                base,
                accent(),
                24,
                alpha,
                alpha.saturating_sub(18).max(120),
                42,
                100,
                false,
            );
        } else if gradient {
            glass_fill(
                dc,
                item.rcItem,
                13,
                base,
                accent(),
                24,
                205,
                186,
                0,
                100,
                false,
            );
        } else {
            rounded(dc, item.rcItem, palette().border, 13);
            rounded(dc, inset(item.rcItem, 1, 1), base, 12);
        }
        if focused {
            ring_gradient(dc, item.rcItem, 13, (accent_hover(), 250), (accent(), 240));
        }
    } else {
        let base = if active {
            palette().selected
        } else if hovered {
            palette().hover
        } else {
            palette().field
        };
        if glass {
            let alpha = ((if active {
                88
            } else if hovered {
                76
            } else {
                58
            }) + op * 72 / 100) as u8;
            glass_fill(
                dc,
                item.rcItem,
                13,
                base,
                tint,
                20,
                alpha,
                alpha.saturating_sub(12),
                if hovered { 34 } else { 28 },
                92,
                false,
            );
            if focused {
                ring_gradient(dc, item.rcItem, 13, (accent_hover(), 250), (accent(), 235));
            }
        } else if gradient {
            glass_fill(
                dc,
                item.rcItem,
                13,
                base,
                accent(),
                20,
                172,
                152,
                0,
                100,
                false,
            );
            if focused {
                ring_gradient(dc, item.rcItem, 13, (accent_hover(), 250), (accent(), 235));
            }
        } else {
            let edge = if focused {
                palette().accent
            } else if hovered {
                palette().border_hover
            } else {
                palette().border
            };
            rounded(dc, item.rcItem, edge, 13);
            rounded(dc, inset(item.rcItem, 1, 1), base, 12);
        }
    }
    if let Some(icon) = style.icon {
        let mut measured = RECT::default();
        let mut chars = wide(value);
        if !style.icon_only {
            unsafe {
                let previous = SelectObject(item.hDC, font(role));
                DrawTextW(
                    item.hDC,
                    chars.as_mut_ptr(),
                    (chars.len() - 1) as i32,
                    &mut measured,
                    DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX,
                );
                SelectObject(item.hDC, previous);
            }
        }
        let width = item.rcItem.right - item.rcItem.left;
        let text_and_icon = measured.right - measured.left + px(22);
        let icon_only = style.icon_only || text_and_icon + px(8) > width;
        let x = item.rcItem.left
            + if icon_only {
                (width - px(16)) / 2
            } else {
                (width - text_and_icon) / 2
            };
        draw_icon(
            item.hDC,
            area(x, item.rcItem.top, x + px(16), item.rcItem.bottom),
            icon,
            foreground,
            16,
        );
        if icon_only {
            return;
        }
        text.left = x + px(22);
    }
    label(
        item.hDC,
        text,
        value,
        role,
        foreground,
        if style.icon.is_some() {
            DT_LEFT
        } else {
            DT_CENTER
        },
    );
}

pub fn paint_theme_button(item: &DRAWITEMSTRUCT, text_value: &str, swatch: COLORREF, active: bool) {
    let hovered = HOVER.with(|cell| cell.get()) == item.hwndItem;
    let pressed = item.itemState & ODS_SELECTED as u32 != 0;
    let row = item.rcItem;
    backdrop_child(item.hDC, item.hwndItem, row);
    if GLASS_ON.with(Cell::get) {
        let op = GLASS_OPACITY;
        let base = if pressed {
            palette().hover_selected
        } else if hovered {
            palette().hover_row
        } else if active {
            palette().selected
        } else {
            palette().field
        };
        let alpha = ((if active {
            176
        } else if hovered || pressed {
            74
        } else {
            58
        }) + op * (if active { 42 } else { 60 }) / 100) as u8;
        glass_fill(
            item.hDC,
            row,
            11,
            base,
            if active { accent() } else { accent() },
            if active { 24 } else { 16 },
            alpha,
            alpha.saturating_sub(12),
            if active {
                40
            } else if hovered {
                28
            } else {
                24
            },
            92,
            false,
        );
    } else if gradient_enabled() {
        let base = if pressed {
            palette().hover_selected
        } else if hovered {
            palette().hover_row
        } else if active {
            palette().selected
        } else {
            palette().field
        };
        glass_fill(
            item.hDC,
            row,
            11,
            base,
            accent(),
            if active { 24 } else { 14 },
            if active { 205 } else { 160 },
            if active { 186 } else { 142 },
            0,
            100,
            false,
        );
    } else {
        let edge = if active {
            accent()
        } else if hovered {
            border_hover()
        } else {
            border()
        };
        rounded(item.hDC, row, edge, 11);
        let background = if pressed {
            hover_selected()
        } else if hovered {
            hover_row()
        } else if active {
            selected()
        } else {
            field()
        };
        rounded(item.hDC, inset(row, 1, 1), background, 10);
    }
    let middle = (row.top + row.bottom) / 2;
    let center = row.left + px(21);
    let radius = px(6);
    ellipse_fill(
        item.hDC,
        area(
            center - radius,
            middle - radius,
            center + radius + 1,
            middle + radius + 1,
        ),
        swatch,
    );
    let right = row.right - if active { px(24) } else { px(9) };
    label(
        item.hDC,
        area(center + px(13), row.top, right, row.bottom),
        text_value,
        if active { Font::Medium } else { Font::Small },
        text(),
        DT_LEFT,
    );
    if active {
        draw_icon(
            item.hDC,
            area(row.right - px(23), row.top, row.right - px(7), row.bottom),
            Icon::Check,
            accent(),
            13,
        );
    }
}

pub fn hook_combo(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(combo_proc), 1, 0);
    }
}

unsafe extern "system" fn combo_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_PAINT {
            let mut paint = PAINTSTRUCT::default();
            let dc = BeginPaint(hwnd, &mut paint);
            let mut client = RECT::default();
            GetClientRect(hwnd, &mut client);
            backdrop_child(dc, hwnd, client);
            let focused = GetFocus() == hwnd;
            let hovered = HOVER.with(Cell::get) == hwnd;
            let field_base = if hovered {
                palette().hover
            } else {
                palette().field
            };
            if GLASS_ON.with(Cell::get) {
                let alpha = ((if hovered { 86 } else { 72 }) + GLASS_OPACITY * 68 / 100) as u8;
                glass_fill(
                    dc,
                    client,
                    13,
                    field_base,
                    accent(),
                    22,
                    alpha,
                    alpha.saturating_sub(12),
                    30,
                    95,
                    false,
                );
                if focused {
                    ring_gradient(dc, client, 13, (accent_hover(), 250), (accent(), 240));
                }
            } else if gradient_enabled() {
                glass_fill(
                    dc,
                    client,
                    13,
                    field_base,
                    accent(),
                    22,
                    172,
                    152,
                    0,
                    100,
                    false,
                );
                if focused {
                    ring_gradient(dc, client, 13, (accent_hover(), 250), (accent(), 240));
                }
            } else {
                rounded(
                    dc,
                    client,
                    if focused {
                        accent()
                    } else if hovered {
                        border_hover()
                    } else {
                        flat_edge(field())
                    },
                    13,
                );
                rounded(dc, inset(client, 1, 1), field(), 12);
            }
            let index = DefSubclassProc(hwnd, CB_GETCURSEL, 0, 0);
            if index >= 0 {
                let length = DefSubclassProc(hwnd, CB_GETLBTEXTLEN, index as usize, 0);
                if (0..2048).contains(&length) {
                    let mut name = vec![0u16; length as usize + 1];
                    DefSubclassProc(
                        hwnd,
                        CB_GETLBTEXT,
                        index as usize,
                        name.as_mut_ptr() as isize,
                    );
                    label(
                        dc,
                        area(12, 0, client.right - 23, client.bottom),
                        &String::from_utf16_lossy(&name[..length as usize]),
                        Font::Small,
                        text(),
                        DT_LEFT,
                    );
                }
            }
            draw_icon(
                dc,
                area(
                    client.right - px(26),
                    0,
                    client.right - px(4),
                    client.bottom,
                ),
                Icon::ChevronDown,
                muted(),
                14,
            );
            EndPaint(hwnd, &paint);
            return 0;
        }
        let result = DefSubclassProc(hwnd, msg, w, l);
        if matches!(
            msg,
            CB_SETCURSEL | WM_SETFOCUS | WM_KILLFOCUS | WM_LBUTTONUP
        ) {
            InvalidateRect(hwnd, null_mut(), 0);
        }
        result
    }
}

pub fn paint_nav(item: &DRAWITEMSTRUCT, value: &str, icon: u16, hovered: bool) {
    backdrop_child(item.hDC, item.hwndItem, item.rcItem);
    let selected = item.itemState & ODS_SELECTED as u32 != 0;
    if selected || hovered {
        let pill = inset(item.rcItem, 2, 2);
        if GLASS_ON.with(Cell::get) {
            let alpha = ((if selected { 166 } else { 62 })
                + GLASS_OPACITY * (if selected { 46 } else { 42 }) / 100)
                as u8;
            let base = if selected {
                if hovered {
                    palette().hover_selected
                } else {
                    palette().selected
                }
            } else {
                palette().hover_row
            };
            glass_fill(
                item.hDC,
                pill,
                6,
                base,
                accent(),
                if selected { 24 } else { 12 },
                alpha,
                alpha.saturating_sub(14),
                if selected { 38 } else { 22 },
                if selected { 100 } else { 78 },
                false,
            );
        } else if gradient_enabled() {
            let base = if selected && hovered {
                palette().hover_selected
            } else if selected {
                palette().selected
            } else {
                palette().hover_row
            };
            glass_fill(
                item.hDC,
                pill,
                6,
                base,
                accent(),
                if selected { 24 } else { 12 },
                if selected { 205 } else { 140 },
                if selected { 186 } else { 120 },
                0,
                100,
                false,
            );
        } else {
            let color = if selected && hovered {
                hover_selected()
            } else if selected {
                palette().selected
            } else {
                hover_row()
            };
            rounded(item.hDC, pill, color, 6);
        }
    }
    if selected {
        let left = item.rcItem.left + px(5);
        let top = item.rcItem.top + px(9);
        rounded(
            item.hDC,
            area(left, top, left + px(2), item.rcItem.bottom - px(9)),
            accent(),
            1,
        );
    }
    let mut rect = item.rcItem;
    rect.left += px(14);
    lucide(
        item.hDC,
        area(rect.left, rect.top, rect.left + px(20), rect.bottom),
        icon,
        if selected { accent() } else { muted() },
        18,
    );
    rect.left += px(28);
    rect.right -= px(5);
    label(
        item.hDC,
        rect,
        value,
        Font::Medium,
        if selected || hovered { text() } else { muted() },
        DT_LEFT,
    );
}
pub fn paint_combo(item: &DRAWITEMSTRUCT, value: &str) {
    let selected =
        item.itemState & ODS_SELECTED as u32 != 0 && item.itemState & ODS_COMBOBOXEDIT as u32 == 0;
    fill(
        item.hDC,
        item.rcItem,
        if selected {
            palette().selected
        } else {
            palette().field
        },
    );
    label(
        item.hDC,
        inset(item.rcItem, 7, 0),
        value,
        Font::Small,
        text(),
        DT_LEFT,
    );
}

pub fn hovered(hwnd: HWND) -> bool {
    HOVER.with(Cell::get) == hwnd
}
pub fn hook_hover(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(hover_proc), 3, 0);
    }
}
unsafe extern "system" fn hover_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND
            && (GetWindowLongW(hwnd, GWL_STYLE) as u32 & 0xf) == BS_OWNERDRAW as u32
        {
            // Ownerdraw buttons paint their full surface (including the scene
            // backdrop) in WM_DRAWITEM; erasing to the system button face first
            // flashes white during page transitions.
            return 1;
        }
        if matches!(
            msg,
            WM_MOUSEMOVE | WM_LBUTTONDOWN | WM_LBUTTONUP | WM_LBUTTONDBLCLK | WM_RBUTTONDOWN
        ) {
            KEYBOARD.with(|cell| cell.set(false));
        } else if matches!(msg, WM_KEYDOWN | WM_SYSKEYDOWN) {
            KEYBOARD.with(|cell| cell.set(true));
        }
        if msg == WM_MOUSEMOVE {
            let former = HOVER.with(|slot| slot.replace(hwnd));
            if former != hwnd {
                if !former.is_null() {
                    InvalidateRect(former, null_mut(), 0);
                }
                let mut hover = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                TrackMouseEvent(&mut hover);
                InvalidateRect(hwnd, null_mut(), 0);
            }
        }
        if (matches!(msg, WM_MOUSELEAVE | WM_NCDESTROY) || (msg == WM_SHOWWINDOW && w == 0))
            && HOVER.with(|slot| slot.get()) == hwnd
        {
            HOVER.with(|slot| slot.set(null_mut()));
            if msg == WM_MOUSELEAVE {
                InvalidateRect(hwnd, null_mut(), 0);
            }
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}

pub fn hook_search(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(search_proc), 1, 0);
    }
}
/// Makes a read-only edit control (lyrics / detail panel) transparent over the
/// composited backdrop instead of showing a flat native background rectangle.
pub fn hook_scene_edit(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(scene_edit_proc), 5, 0);
    }
}
fn paint_child_scene(hwnd: HWND) {
    unsafe {
        let mut client = RECT::default();
        GetClientRect(hwnd, &mut client);
        let dc = GetDC(hwnd);
        if !dc.is_null() {
            backdrop_child(dc, hwnd, client);
            ReleaseDC(hwnd, dc);
        }
    }
}
unsafe extern "system" fn scene_edit_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            return 1;
        }
        if msg == WM_PAINT {
            paint_child_scene(hwnd);
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}
unsafe extern "system" fn search_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            return 1;
        }
        if msg == WM_PAINT {
            paint_child_scene(hwnd);
        }
        let result = DefSubclassProc(hwnd, msg, w, l);
        if msg == WM_PAINT && GetWindowTextLengthW(hwnd) == 0 {
            let chrome = CHROME.with(Cell::get);
            let mut client = RECT::default();
            GetClientRect(hwnd, &mut client);
            let dc = GetDC(hwnd);
            label(
                dc,
                client,
                if chrome.archive_tabs.right > 0 {
                    "Search files and folders…"
                } else {
                    "Search songs, artists, or eras…"
                },
                Font::Body,
                dim(),
                DT_LEFT,
            );
            ReleaseDC(hwnd, dc);
        }
        if matches!(msg, WM_SETFOCUS | WM_KILLFOCUS) {
            let chrome = CHROME.with(Cell::get);
            InvalidateRect(GetParent(hwnd), &chrome.search, 0);
            InvalidateRect(hwnd, null_mut(), 0);
        }
        result
    }
}

fn text_width(dc: HDC, value: &str, role: Font) -> i32 {
    unsafe {
        let previous = SelectObject(dc, font(role));
        let mut chars = wide(value);
        let mut size = SIZE::default();
        GetTextExtentPoint32W(dc, chars.as_mut_ptr(), (chars.len() - 1) as i32, &mut size);
        SelectObject(dc, previous);
        size.cx
    }
}

fn breadcrumb_parts(
    dc: HDC,
    bounds: RECT,
    path: &str,
    hover: Option<i32>,
    draw: bool,
) -> Vec<RECT> {
    let mut parts = Vec::new();
    let mut x = bounds.left + px(8);
    if draw {
        draw_icon(
            dc,
            area(x, bounds.top, x + px(16), bounds.bottom),
            Icon::Home,
            muted(),
            14,
        );
    }
    x += px(20);
    let segments: Vec<&str> = path.split(" > ").collect();
    for (index, part) in segments.iter().enumerate() {
        if x >= bounds.right {
            break;
        }
        let last = index + 1 == segments.len();
        let width = text_width(dc, part, if last { Font::Medium } else { Font::Small });
        let right = (x + width + px(12)).min(bounds.right);
        let segment = area(x, bounds.top + px(3), right, bounds.bottom - px(3));
        let hovered = hover.is_some_and(|mx| mx >= segment.left && mx < segment.right);
        if draw {
            if hovered {
                if GLASS_ON.with(Cell::get) {
                    let alpha = (64 + GLASS_OPACITY * 36 / 100) as u8;
                    glass_fill(
                        dc,
                        segment,
                        5,
                        palette().hover_row,
                        accent(),
                        14,
                        alpha,
                        alpha.saturating_sub(10),
                        20,
                        70,
                        false,
                    );
                } else if gradient_enabled() {
                    glass_fill(
                        dc,
                        segment,
                        5,
                        palette().hover_row,
                        accent(),
                        12,
                        140,
                        120,
                        0,
                        100,
                        false,
                    );
                } else {
                    rounded(dc, segment, hover_row(), 5);
                }
            }
            label(
                dc,
                area(x + px(5), bounds.top, right - px(3), bounds.bottom),
                part,
                if last { Font::Medium } else { Font::Small },
                if last || hovered { text() } else { muted() },
                DT_LEFT,
            );
        }
        parts.push(segment);
        if last {
            break;
        }
        x = right + px(2);
        if x + px(12) >= bounds.right {
            break;
        }
        if draw {
            draw_icon(
                dc,
                area(x, bounds.top, x + px(12), bounds.bottom),
                Icon::ChevronRight,
                dim(),
                10,
            );
        }
        x += px(14);
    }
    parts
}
pub fn paint_breadcrumbs(item: &DRAWITEMSTRUCT, text: &str) {
    let dc = item.hDC;
    let bounds = item.rcItem;
    backdrop_child(dc, item.hwndItem, bounds);
    let mut cursor = POINT::default();
    let hover = unsafe {
        GetCursorPos(&mut cursor);
        ScreenToClient(item.hwndItem, &mut cursor);
        (PtInRect(&bounds, cursor) != 0).then_some(cursor.x)
    };
    breadcrumb_parts(dc, bounds, text, hover, true);
}
pub fn breadcrumb_hit(dc: HDC, bounds: RECT, text: &str, x: i32) -> Option<usize> {
    breadcrumb_parts(dc, bounds, text, None, false)
        .iter()
        .position(|segment| x >= segment.left && x < segment.right)
}

pub const COLUMNS: [&str; 6] = ["TITLE", "ARTIST", "ERA", "CATEGORY", "TIME", "DATE LEAKED"];
pub fn table_header(
    item: &DRAWITEMSTRUCT,
    widths: [i32; 6],
    sort: Option<(usize, bool)>,
    show_title: bool,
) {
    let dc = item.hDC;
    let bounds = item.rcItem;
    backdrop_child(dc, item.hwndItem, bounds);
    fill(
        dc,
        area(
            bounds.left,
            bounds.bottom - px(1),
            bounds.right,
            bounds.bottom,
        ),
        border(),
    );
    let mut x = bounds.left;
    for (index, (name, width)) in COLUMNS.into_iter().zip(widths).enumerate() {
        if width == 0 {
            continue;
        }
        if index == 0 && !show_title {
            // The Files view keeps the name area for alignment but drops the
            // redundant "TITLE" header column label.
            x += width;
            continue;
        }
        let indent = px(if index == 0 { 51 } else { 7 });
        let arrow = sort
            .filter(|(column, _)| *column == index)
            .map(|(_, descending)| {
                if descending {
                    Icon::ChevronDown
                } else {
                    Icon::ChevronUp
                }
            });
        let right = x + width - px(6);
        let color = if arrow.is_some() { accent() } else { muted() };
        label(
            dc,
            area(
                x + indent,
                bounds.top,
                right - if arrow.is_some() { px(14) } else { 0 },
                bounds.bottom,
            ),
            name,
            Font::Small,
            color,
            DT_LEFT,
        );
        if let Some(icon) = arrow {
            draw_icon(
                dc,
                area(right - px(13), bounds.top, right, bounds.bottom),
                icon,
                color,
                11,
            );
        }
        x += width;
    }
}

// Use the same endpoints for painting and pointer input at every DPI.
fn slider_channel(client: RECT) -> RECT {
    let pad = px(6).min(client.right / 3);
    area(pad, 0, (client.right - pad).max(pad + 1), client.bottom)
}

fn slider_value(x: i32, channel: RECT, max: i32) -> i32 {
    let width = channel.right - channel.left;
    ((x - channel.left).clamp(0, width) * max + width / 2) / width
}
#[cfg(test)]
#[test]
fn pointer_maps_to_the_painted_range() {
    let channel = area(8, 0, 68, 24);
    for (x, v) in [
        (-5, 0),
        (8, 0),
        (23, 250),
        (38, 500),
        (53, 750),
        (68, 1000),
        (80, 1000),
    ] {
        assert_eq!(slider_value(x, channel, 1000), v);
        assert_eq!(slider_value(x, channel, 100), v / 10);
    }
}

pub fn hook_slider(hwnd: HWND) {
    unsafe {
        SetWindowSubclass(hwnd, Some(slider_proc), 15, 0);
    }
}

pub fn set_slider_position(hwnd: HWND, value: i32) {
    unsafe {
        if SendMessageW(hwnd, TBM_GETPOS, 0, 0) != value as isize {
            SendMessageW(hwnd, TBM_SETPOS, 0, value as isize);
            InvalidateRect(hwnd, std::ptr::null(), 0);
        }
    }
}

unsafe extern "system" fn slider_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        match msg {
            WM_ERASEBKGND => return 1,
            WM_PAINT => {
                let mut paint = PAINTSTRUCT::default();
                let dc = BeginPaint(hwnd, &mut paint);
                paint_buffered_slider(hwnd, dc);
                EndPaint(hwnd, &paint);
                return 0;
            }
            WM_PRINTCLIENT => {
                paint_slider(hwnd, w as HDC);
                return 0;
            }
            WM_LBUTTONDOWN | WM_LBUTTONDBLCLK => {
                SetFocus(hwnd);
                SetCapture(hwnd);
            }
            WM_MOUSEMOVE | WM_LBUTTONUP if GetCapture() == hwnd => {}
            WM_CANCELMODE => {
                if GetCapture() == hwnd {
                    ReleaseCapture();
                }
                return 0;
            }
            WM_CAPTURECHANGED => {
                InvalidateRect(hwnd, null_mut(), 0);
                SendMessageW(
                    GetParent(hwnd),
                    WM_HSCROLL,
                    TB_ENDTRACK as usize,
                    hwnd as isize,
                );
                return 0;
            }
            _ => return DefSubclassProc(hwnd, msg, w, l),
        }
        let mut client = RECT::default();
        GetClientRect(hwnd, &mut client);
        let max = SendMessageW(hwnd, TBM_GETRANGEMAX, 0, 0) as i32;
        let value = slider_value(l as i16 as i32, slider_channel(client), max);
        let prior = SendMessageW(hwnd, TBM_GETPOS, 0, 0);
        if prior != value as isize || msg != WM_MOUSEMOVE {
            set_slider_position(hwnd, value);
            let code = if msg == WM_LBUTTONUP {
                TB_THUMBPOSITION
            } else {
                TB_THUMBTRACK
            };
            SendMessageW(GetParent(hwnd), WM_HSCROLL, code as usize, hwnd as isize);
        }
        if msg == WM_LBUTTONUP && GetCapture() == hwnd {
            ReleaseCapture();
        }
        0
    }
}

fn paint_buffered_slider(hwnd: HWND, dc: HDC) {
    // Present the background, track and thumb together during fast drags.
    unsafe {
        let mut client = RECT::default();
        GetClientRect(hwnd, &mut client);
        let buffer = CreateCompatibleDC(dc);
        if !buffer.is_null() {
            let image = CreateCompatibleBitmap(dc, client.right, client.bottom);
            if !image.is_null() {
                let previous = SelectObject(buffer, image);
                paint_slider(hwnd, buffer);
                BitBlt(dc, 0, 0, client.right, client.bottom, buffer, 0, 0, SRCCOPY);
                SelectObject(buffer, previous);
                DeleteObject(image);
                DeleteDC(buffer);
                return;
            }
            DeleteDC(buffer);
        }
        paint_slider(hwnd, dc);
    }
}

fn paint_slider(hwnd: HWND, dc: HDC) {
    unsafe {
        let mut client = RECT::default();
        let hovered = HOVER.with(Cell::get) == hwnd || GetCapture() == hwnd;
        let chrome = CHROME.with(Cell::get);
        let volume = chrome.volume_slider == hwnd;
        GetClientRect(hwnd, &mut client);
        let channel = slider_channel(client);
        let value = SendMessageW(hwnd, TBM_GETPOS, 0, 0) as i32;
        let max = SendMessageW(hwnd, TBM_GETRANGEMAX, 0, 0).max(1) as i32;
        let y = client.bottom / 2;
        let x = channel.left + ((channel.right - channel.left) * value + max / 2) / max;
        backdrop_child(dc, hwnd, client);
        if volume {
            let half = px(if chrome.wrld { 1 } else { 3 });
            rounded(
                dc,
                area(channel.left, y - half, channel.right, y + half),
                border(),
                3,
            );
            rounded(
                dc,
                area(channel.left, y - half, x, y + half),
                if hovered {
                    palette().accent_hover
                } else {
                    accent()
                },
                3,
            );
            if hovered {
                let r = px(if chrome.wrld { 3 } else { 5 });
                ellipse_fill(dc, area(x - r, y - r, x + r + 1, y + r + 1), text());
            }
        } else {
            let half = px(if chrome.wrld { 1 } else { 2 });
            rounded(
                dc,
                area(channel.left, y - half, channel.right, y + half),
                if hovered { border_hover() } else { border() },
                2,
            );
            rounded(dc, area(channel.left, y - half, x, y + half), accent(), 2);
            let radius = px(match (chrome.wrld, hovered) {
                (true, true) => 4,
                (true, false) => 3,
                (false, true) => 5,
                (false, false) => 4,
            });
            ellipse_fill(
                dc,
                area(x - radius, y - radius, x + radius, y + radius + 1),
                if hovered { accent() } else { text() },
            );
        }
    }
}

pub fn badge(dc: HDC, bounds: RECT, category: &str) {
    if category.is_empty() {
        return;
    }
    let (fg, bg) = match category {
        "Unreleased" => (rgb(128, 186, 255), rgb(21, 36, 58)),
        "Session" => (rgb(206, 165, 249), rgb(45, 27, 59)),
        "Released" => (rgb(154, 223, 178), rgb(23, 47, 38)),
        "Unsurfaced" => (rgb(239, 186, 121), rgb(57, 41, 29)),
        _ => (muted(), field()),
    };
    let middle = (bounds.top + bounds.bottom) / 2;
    let bounds = area(
        bounds.left,
        middle - px(10),
        bounds.right.min(bounds.left + px(102)),
        middle + px(10),
    );
    rounded(dc, bounds, bg, 4);
    label(
        dc,
        inset(bounds, 4, 0),
        category,
        Font::Small,
        fg,
        DT_CENTER,
    );
}

pub struct Cover {
    pixels: Vec<u8>,
    tint: Option<COLORREF>,
}

impl Cover {
    fn from_pixels(pixels: Vec<u8>) -> Self {
        let tint = dominant_color(&pixels);
        Self { pixels, tint }
    }
}
const COVER_SIZE: u32 = 192;
pub fn artwork_url(path: &str) -> Option<String> {
    if path.is_empty() || path == "null" {
        return None;
    }
    if path.starts_with("/assets/")
        || path.starts_with("/juicewrld/")
        || path.starts_with("/media/")
    {
        Some(format!("https://juicewrldapi.com{path}"))
    } else if path.starts_with("https://juicewrldapi.com/")
        || path.starts_with("https://cdn.discordapp.com/avatars/")
    {
        Some(path.to_owned())
    } else if path.starts_with("Compilation/") || path.starts_with("Cover Arts/") {
        let channel = if path.starts_with("Cover Arts/") {
            "community"
        } else {
            "comp"
        };
        Some(format!(
            "{API}/files/image-thumbnail/?channel={channel}&size=512&path={}",
            encode(path)
        ))
    } else {
        None
    }
}
pub fn load_cover(path: &str) -> io::Result<Cover> {
    let url = artwork_url(path).ok_or_else(|| io::Error::other("Unsupported artwork URL"))?;
    let mut bytes = Vec::new();
    let sized = http::transfer(&url, None, None, &mut bytes, 2 * 1024 * 1024);
    if let Err(error) = sized {
        // The thumbnail route answers 404 for covers that do exist.
        let Some(query) = url.strip_prefix(&format!("{API}/files/image-thumbnail/?")) else {
            return Err(error);
        };
        bytes.clear();
        let small = format!("{API}/files/download/?small=1&{query}");
        http::transfer(&small, None, None, &mut bytes, 2 * 1024 * 1024)?;
    }
    let mut reader = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(2048);
    limits.max_image_height = Some(2048);
    limits.max_alloc = Some(20 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().map_err(io::Error::other)?;
    let mut pixels = image
        .resize_to_fill(
            COVER_SIZE,
            COVER_SIZE,
            image::imageops::FilterType::Lanczos3,
        )
        .into_rgba8()
        .into_raw();
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
    }
    Ok(Cover::from_pixels(pixels))
}
const ART_QUEUE_LIMIT: usize = 3;
type PendingArt = Arc<Mutex<VecDeque<String>>>;

pub struct ArtSender {
    pending: PendingArt,
    wake: mpsc::SyncSender<()>,
}
pub struct ArtReceiver {
    pending: PendingArt,
    wake: mpsc::Receiver<()>,
}

pub fn art_requests() -> (ArtSender, ArtReceiver) {
    let pending = Arc::new(Mutex::new(VecDeque::new()));
    let (send, receive) = mpsc::sync_channel(1);
    (
        ArtSender {
            pending: pending.clone(),
            wake: send,
        },
        ArtReceiver {
            pending,
            wake: receive,
        },
    )
}

impl ArtReceiver {
    pub fn next(&self) -> Option<String> {
        loop {
            if let Some(path) = self.pending.lock().unwrap().pop_front() {
                return Some(path);
            }
            self.wake.recv().ok()?;
        }
    }
}

#[derive(Default)]
struct ArtCache {
    send: Option<ArtSender>,
    entries: HashMap<String, Option<Cover>>,
    completed: VecDeque<String>,
}

impl ArtCache {
    fn request(&mut self, path: &str) {
        self.enqueue(path, false);
    }

    fn prioritize(&mut self, path: &str) {
        self.enqueue(path, true);
    }

    fn enqueue(&mut self, path: &str, priority: bool) {
        let Some(send) = self.send.as_ref().filter(|_| !path.is_empty()) else {
            return;
        };
        let mut pending = send.pending.lock().unwrap();
        if self.entries.contains_key(path) {
            if priority {
                if let Some(index) = pending.iter().position(|queued| queued == path) {
                    let queued = pending.remove(index).unwrap();
                    pending.push_front(queued);
                }
            }
            return;
        }
        if pending.len() >= ART_QUEUE_LIMIT {
            if !priority {
                return;
            }
            if let Some(displaced) = pending.pop_back() {
                self.entries.remove(&displaced);
            }
        }
        if priority {
            pending.push_front(path.to_owned());
        } else {
            pending.push_back(path.to_owned());
        }
        self.entries.insert(path.to_owned(), None);
        drop(pending);
        let _ = send.wake.try_send(());
    }
}

pub fn init_art(send: ArtSender) {
    COVERS.with(|cache| cache.borrow_mut().send = Some(send));
}

#[cfg(test)]
#[test]
fn current_cover_moves_ahead_of_waiting_thumbnails() {
    let (send, worker) = art_requests();
    let mut cache = ArtCache {
        send: Some(send),
        ..ArtCache::default()
    };
    for path in ["first", "second", "third"] {
        cache.request(path);
    }
    cache.prioritize("current");
    assert!(!cache.entries.contains_key("third"));
    assert_eq!(worker.next().as_deref(), Some("current"));
    cache.prioritize("second");
    assert_eq!(worker.next().as_deref(), Some("second"));
    assert_eq!(worker.next().as_deref(), Some("first"));
}

pub fn complete_art(path: String, cover: Option<Cover>) -> bool {
    let current = CURRENT.with(|current| current.borrow().0 == path);
    COVERS.with(|cache| {
        let mut cache = cache.borrow_mut();
        if cache.completed.len() >= 60 {
            if let Some(old) = cache.completed.pop_front() {
                cache.entries.remove(&old);
            }
        }
        cache.entries.insert(path.clone(), cover);
        cache.completed.push_back(path);
    });
    current
}
pub fn media_artwork(path: &str) -> Option<Vec<u8>> {
    COVERS.with(|slot| {
        let cache = slot.borrow();
        let cover = cache.entries.get(path)?.as_ref()?;
        let rgb: Vec<u8> = cover
            .pixels
            .chunks_exact(4)
            .flat_map(|pixel| [pixel[2], pixel[1], pixel[0]])
            .collect();
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 85)
            .encode(&rgb, COVER_SIZE, COVER_SIZE, image::ExtendedColorType::Rgb8)
            .ok()?;
        Some(jpeg)
    })
}

pub fn cover(dc: HDC, bounds: RECT, path: &str, fallback: &str) {
    if bounds.left >= bounds.right || bounds.top >= bounds.bottom {
        return;
    }
    let painted = COVERS.with(|slot| {
        let mut cache = slot.borrow_mut();
        if let Some(Some(cover)) = cache.entries.get(path) {
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: COVER_SIZE as i32,
                    biHeight: -(COVER_SIZE as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    ..Default::default()
                },
                ..Default::default()
            };
            unsafe {
                let original_mode = SetStretchBltMode(dc, HALFTONE);
                let mut original_origin = POINT::default();
                SetBrushOrgEx(dc, 0, 0, &mut original_origin);
                StretchDIBits(
                    dc,
                    bounds.left,
                    bounds.top,
                    bounds.right - bounds.left,
                    bounds.bottom - bounds.top,
                    0,
                    0,
                    COVER_SIZE as i32,
                    COVER_SIZE as i32,
                    cover.pixels.as_ptr().cast(),
                    &info,
                    DIB_RGB_COLORS,
                    SRCCOPY,
                );
                SetBrushOrgEx(dc, original_origin.x, original_origin.y, null_mut());
                if original_mode != 0 {
                    SetStretchBltMode(dc, original_mode);
                }
            }
            true
        } else {
            cache.request(path);
            false
        }
    });
    if !painted {
        let colors = palette();
        let radius = if bounds.bottom - bounds.top >= px(40) {
            8
        } else {
            5
        };
        let empty = path.is_empty() && fallback.is_empty();
        let (background, foreground) = if empty {
            (mix(colors.field, colors.border, 35), colors.muted)
        } else {
            let tint = fallback.bytes().fold(0u8, u8::wrapping_add);
            (
                mix(colors.field, colors.accent, 16 + u32::from(tint % 14)),
                colors.accent,
            )
        };
        if GLASS_ON.with(Cell::get) || gradient_enabled() {
            let glass = GLASS_ON.with(Cell::get);
            let lightness = if empty { 22 } else { 28 };
            let alpha: u8 = if empty { 56 } else { 148 };
            let top: u8 = if glass {
                (alpha as u32 + GLASS_OPACITY * if empty { 48 } else { 44 } / 100) as u8
            } else {
                alpha
            };
            let bottom: u8 = if glass {
                top.saturating_sub(if empty { 14 } else { 18 })
            } else {
                top.saturating_sub(12)
            };
            glass_fill(
                dc,
                bounds,
                radius,
                background,
                accent(),
                lightness,
                top,
                bottom,
                if glass {
                    if empty { 22 } else { 32 }
                } else {
                    0
                },
                84,
                false,
            );
        } else {
            rounded(dc, bounds, background, radius);
        }
        if empty {
            let size = if bounds.bottom - bounds.top >= px(40) {
                26
            } else {
                18
            };
            draw_icon(dc, bounds, Icon::Music, foreground, size);
            return;
        }
        let glyph = fallback
            .chars()
            .find(|x| x.is_alphanumeric())
            .map(|x| x.to_uppercase().to_string())
            .unwrap_or_else(|| "♪".into());
        label(dc, bounds, &glyph, Font::Medium, foreground, DT_CENTER);
    }
}
