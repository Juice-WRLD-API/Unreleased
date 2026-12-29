use crate::{
    theme::{self, px},
    wide,
};
use std::{
    cell::Cell,
    mem::size_of,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{
    Foundation::*,
    Graphics::Gdi::*,
    System::LibraryLoader::GetModuleHandleW,
    UI::{Controls::WM_MOUSELEAVE, Input::KeyboardAndMouse::*, Shell::*, WindowsAndMessaging::*},
};

struct Scrollbar {
    list: HWND,
    wheel: Cell<i32>,
    drag: Cell<Option<i32>>,
    hover: Cell<bool>,
    tracking_row: Cell<bool>,
}

#[derive(Clone, Copy)]
struct HotRow {
    list: HWND,
    index: usize,
    bounds: RECT,
}
thread_local! {
    static HOT_ROW: Cell<Option<HotRow>> = const { Cell::new(None) };
}

pub fn row_hovered(list: HWND, index: usize) -> bool {
    HOT_ROW.with(|cell| {
        cell.get()
            .is_some_and(|row| row.list == list && row.index == index)
    })
}

fn item_bounds(list: HWND, index: usize) -> Option<RECT> {
    unsafe {
        let mut rect = RECT::default();
        (SendMessageW(
            list,
            LB_GETITEMRECT,
            index,
            (&mut rect as *mut RECT) as isize,
        ) >= 0)
            .then_some(rect)
    }
}

fn change_hot_row(list: HWND, next: Option<HotRow>) {
    HOT_ROW.with(|cell| {
        let previous = cell.get();
        if next.is_none() && previous.is_none_or(|row| row.list != list) {
            return;
        }
        cell.set(next);
        if previous.map(|row| (row.list, row.index)) == next.map(|row| (row.list, row.index)) {
            return;
        }
        unsafe {
            if let Some(row) = previous {
                if let Some(bounds) = item_bounds(row.list, row.index) {
                    InvalidateRect(row.list, &bounds, 0);
                }
            }
            if let Some(row) = next {
                InvalidateRect(row.list, &row.bounds, 0);
            }
        }
    });
}

fn update_hot_row(list: HWND, point: POINT, moved_content: bool) {
    let unchanged = !moved_content
        && HOT_ROW.with(|cell| {
            cell.get()
                .is_some_and(|row| row.list == list && unsafe { PtInRect(&row.bounds, point) != 0 })
        });
    if unchanged {
        return;
    }
    let packed = u32::from(point.x as u16) | (u32::from(point.y as u16) << 16);
    let item = unsafe { SendMessageW(list, LB_ITEMFROMPOINT, 0, packed as isize) } as u32;
    let next = if item >> 16 == 0 {
        let index = (item & 0xffff) as usize;
        item_bounds(list, index)
            .filter(|bounds| unsafe { PtInRect(bounds, point) != 0 })
            .map(|bounds| HotRow {
                list,
                index,
                bounds,
            })
    } else {
        None
    };
    change_hot_row(list, next);
}
struct Thumb {
    first: i32,
    last: i32,
    page: i32,
    top: i32,
    height: i32,
    travel: i32,
    bounds: RECT,
}
impl Scrollbar {
    fn thumb(&self, hwnd: HWND) -> Option<Thumb> {
        unsafe {
            let mut bounds = RECT::default();
            let mut viewport = RECT::default();
            GetClientRect(hwnd, &mut bounds);
            GetClientRect(self.list, &mut viewport);
            let count = SendMessageW(self.list, LB_GETCOUNT, 0, 0).max(0) as i32;
            let row = SendMessageW(self.list, LB_GETITEMHEIGHT, 0, 0).max(1) as i32;
            let page = (viewport.bottom / row).max(1);
            let last = count - page;
            let track = bounds.bottom - px(4);
            if last <= 0 || track < px(24) {
                return None;
            }
            let first = (SendMessageW(self.list, LB_GETTOPINDEX, 0, 0) as i32).clamp(0, last);
            let height =
                ((track as i64 * page as i64 / count as i64) as i32).clamp(px(20), track - 1);
            let travel = track - height;
            let top = px(2) + (travel as i64 * first as i64 / last as i64) as i32;
            Some(Thumb {
                first,
                last,
                page,
                top,
                height,
                travel,
                bounds,
            })
        }
    }
    fn scroll_to(&self, hwnd: HWND, thumb: &Thumb, first: i32) {
        let first = first.clamp(0, thumb.last);
        if first != thumb.first {
            unsafe {
                SendMessageW(self.list, LB_SETTOPINDEX, first as usize, 0);
                InvalidateRect(hwnd, null(), 0);
            }
        }
    }
}
fn thumb_visible(bar: HWND) -> bool {
    if bar.is_null() {
        return false;
    }
    unsafe {
        let state = (GetWindowLongPtrW(bar, GWLP_USERDATA) as *const Scrollbar).as_ref();
        let Some(state) = state else {
            return false;
        };
        IsWindowVisible(state.list) != 0 && state.thumb(bar).is_some()
    }
}

/// Shows the custom bar only when its list is visible and actually scrollable.
pub fn sync(bar: HWND) {
    if bar.is_null() {
        return;
    }
    let show = thumb_visible(bar);
    unsafe {
        let visible = (GetWindowLongW(bar, GWL_STYLE) as u32 & WS_VISIBLE) != 0;
        if show != visible {
            ShowWindow(bar, if show { SW_SHOWNA } else { SW_HIDE });
        }
        if show {
            InvalidateRect(bar, null(), 0);
        }
    }
}

pub fn attach(parent: HWND, list: HWND) -> HWND {
    unsafe {
        let class = wide("STATIC");
        let hwnd = CreateWindowExW(
            0,
            class.as_ptr(),
            null(),
            WS_CHILD | WS_VISIBLE,
            0,
            0,
            0,
            0,
            parent,
            null_mut(),
            GetModuleHandleW(null()),
            null(),
        );
        if hwnd.is_null() {
            return hwnd;
        }
        let state = Box::into_raw(Box::new(Scrollbar {
            list,
            wheel: Cell::new(0),
            drag: Cell::new(None),
            hover: Cell::new(false),
            tracking_row: Cell::new(false),
        }));
        if SetWindowSubclass(hwnd, Some(bar_proc), 1, state as usize) == 0 {
            drop(Box::from_raw(state));
            DestroyWindow(hwnd);
            return null_mut();
        }
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, state as isize);
        SetWindowSubclass(list, Some(list_proc), 1, hwnd as usize);
        hwnd
    }
}

unsafe extern "system" fn list_proc(
    list: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    data: usize,
) -> LRESULT {
    unsafe {
        let bar = data as HWND;
        let state = (GetWindowLongPtrW(bar, GWLP_USERDATA) as *const Scrollbar).as_ref();
        if msg == WM_MOUSEMOVE {
            if let Some(state) = state {
                if !state.tracking_row.get() {
                    let mut mouse = TRACKMOUSEEVENT {
                        cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE,
                        hwndTrack: list,
                        dwHoverTime: 0,
                    };
                    state.tracking_row.set(TrackMouseEvent(&mut mouse) != 0);
                }
            }
            update_hot_row(
                list,
                POINT {
                    x: l as i16 as i32,
                    y: (l >> 16) as i16 as i32,
                },
                false,
            );
        } else if matches!(msg, WM_MOUSELEAVE | WM_NCDESTROY) || (msg == WM_SHOWWINDOW && w == 0) {
            if let Some(state) = state {
                state.tracking_row.set(false);
            }
            change_hot_row(list, None);
        } else if msg == LB_RESETCONTENT {
            change_hot_row(list, None);
        }
        if msg == WM_MOUSEWHEEL {
            if let Some(state) = state {
                let amount = state.wheel.get() + (w >> 16) as i16 as i32;
                state.wheel.set(amount % 120);
                let detents = amount / 120;
                if detents != 0 {
                    if let Some(thumb) = state.thumb(bar) {
                        let mut lines = 3u32;
                        SystemParametersInfoW(
                            SPI_GETWHEELSCROLLLINES,
                            0,
                            (&mut lines as *mut u32).cast(),
                            0,
                        );
                        let lines = if lines == u32::MAX {
                            thumb.page
                        } else {
                            lines.min(100) as i32
                        };
                        state.scroll_to(bar, &thumb, thumb.first - detents * lines);
                    }
                }
                return 0;
            }
        }
        let result = DefSubclassProc(list, msg, w, l);
        if matches!(
            msg,
            WM_KEYDOWN
                | WM_VSCROLL
                | WM_SIZE
                | WM_SHOWWINDOW
                | LB_ADDSTRING
                | LB_INSERTSTRING
                | LB_DELETESTRING
                | LB_SETCURSEL
                | LB_SETTOPINDEX
                | LB_RESETCONTENT
        ) {
            sync(bar);
        }
        if matches!(
            msg,
            WM_KEYDOWN | WM_VSCROLL | WM_SIZE | LB_SETCURSEL | LB_SETTOPINDEX
        ) && state.is_some_and(|state| state.tracking_row.get())
        {
            let mut cursor = POINT::default();
            if GetCursorPos(&mut cursor) != 0
                && WindowFromPoint(cursor) == list
                && ScreenToClient(list, &mut cursor) != 0
            {
                update_hot_row(list, cursor, true);
            } else {
                change_hot_row(list, None);
            }
        }
        result
    }
}

unsafe extern "system" fn bar_proc(
    hwnd: HWND,
    msg: u32,
    w: WPARAM,
    l: LPARAM,
    _: usize,
    data: usize,
) -> LRESULT {
    unsafe {
        let state = &*(data as *const Scrollbar);
        match msg {
            WM_NCHITTEST => return HTCLIENT as isize,
            WM_NCDESTROY => {
                RemoveWindowSubclass(state.list, Some(list_proc), 1);
                RemoveWindowSubclass(hwnd, Some(bar_proc), 1);
                SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
                drop(Box::from_raw(data as *mut Scrollbar));
                return DefSubclassProc(hwnd, msg, w, l);
            }
            WM_ERASEBKGND => return 1,
            WM_PAINT => {
                let mut paint = PAINTSTRUCT::default();
                let dc = BeginPaint(hwnd, &mut paint);
                if let Some(thumb) = state.thumb(hwnd) {
                    if theme::glass_enabled() || theme::gradient_enabled() {
                        theme::backdrop_child(dc, hwnd, paint.rcPaint);
                    } else {
                        theme::fill(dc, paint.rcPaint, theme::bg());
                    }
                    let middle = thumb.bounds.right / 2;
                    let color = if state.drag.get().is_some() {
                        theme::accent()
                    } else if state.hover.get() {
                        theme::muted()
                    } else {
                        theme::border()
                    };
                    theme::rounded(
                        dc,
                        theme::area(
                            middle - px(2),
                            px(2),
                            middle + px(2),
                            thumb.bounds.bottom - px(2),
                        ),
                        theme::field(),
                        2,
                    );
                    theme::rounded(
                        dc,
                        theme::area(
                            middle - px(3),
                            thumb.top,
                            middle + px(3),
                            thumb.top + thumb.height,
                        ),
                        color,
                        3,
                    );
                }
                EndPaint(hwnd, &paint);
                return 0;
            }
            WM_LBUTTONDOWN => {
                if let Some(thumb) = state.thumb(hwnd) {
                    let y = (l >> 16) as i16 as i32;
                    if (thumb.top..thumb.top + thumb.height).contains(&y) {
                        SetCapture(hwnd);
                        state.drag.set(Some(y - thumb.top));
                        InvalidateRect(hwnd, null(), 0);
                    } else {
                        let step = if y < thumb.top {
                            -thumb.page
                        } else {
                            thumb.page
                        };
                        state.scroll_to(hwnd, &thumb, thumb.first + step);
                    }
                }
                return 0;
            }
            WM_MOUSEMOVE => {
                if !state.hover.replace(true) {
                    let mut mouse = TRACKMOUSEEVENT {
                        cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE,
                        hwndTrack: hwnd,
                        dwHoverTime: 0,
                    };
                    TrackMouseEvent(&mut mouse);
                    InvalidateRect(hwnd, null(), 0);
                }
                if let (Some(anchor), Some(thumb)) = (state.drag.get(), state.thumb(hwnd)) {
                    let y = (l >> 16) as i16 as i32;
                    let pos = (y - anchor - px(2)).clamp(0, thumb.travel);
                    let first = ((pos as i64 * thumb.last as i64 + i64::from(thumb.travel / 2))
                        / i64::from(thumb.travel)) as i32;
                    state.scroll_to(hwnd, &thumb, first);
                }
                return 0;
            }
            WM_MOUSELEAVE => {
                state.hover.set(false);
                InvalidateRect(hwnd, null(), 0);
                return 0;
            }
            WM_LBUTTONUP | WM_CAPTURECHANGED => {
                if state.drag.take().is_some() {
                    if GetCapture() == hwnd {
                        ReleaseCapture();
                    }
                    InvalidateRect(hwnd, null(), 0);
                }
                return 0;
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, w, l)
    }
}
