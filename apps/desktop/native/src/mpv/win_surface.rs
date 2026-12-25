use std::{
    ffi::c_void,
    mem::size_of,
    ptr,
    sync::{
        atomic::{AtomicBool, AtomicIsize, AtomicU32, AtomicU64, Ordering},
        mpsc, Mutex, OnceLock,
    },
};

use serde_json::json;
use tauri::{Emitter, Runtime, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::{
        Dwm::{
            DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
            DWMWA_TRANSITIONS_FORCEDISABLED, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
            DWMWCP_ROUND,
        },
        Gdi::{ClientToScreen, CreateRoundRectRgn, GetStockObject, SetWindowRgn, BLACK_BRUSH},
    },
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{
        Input::KeyboardAndMouse::{ReleaseCapture, SetCapture},
        WindowsAndMessaging::{
            CallWindowProcW, CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect,
            GetCursorPos, GetWindow, GetWindowLongPtrW, GetWindowThreadProcessId, IsIconic,
            IsWindow, IsWindowVisible, LoadCursorW, PostMessageW, RegisterClassW, SetCursor,
            SetWindowLongPtrW, SetWindowPos, ShowWindow, ShowWindowAsync, CS_DBLCLKS, GWLP_WNDPROC,
            GWL_EXSTYLE, GW_HWNDNEXT, GW_HWNDPREV, HTCLIENT, HTTRANSPARENT, HWND_NOTOPMOST,
            HWND_TOP, HWND_TOPMOST, IDC_HAND, IDC_SIZEALL, SWP_HIDEWINDOW, SWP_NOACTIVATE,
            SWP_NOCOPYBITS, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_HIDE,
            SW_SHOWNA, WINDOWPOS, WM_ACTIVATE, WM_ACTIVATEAPP, WM_APP, WM_CAPTURECHANGED,
            WM_CLOSE, WM_DESTROY, WM_LBUTTONDBLCLK, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEACTIVATE,
            WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_MOVE, WM_NCACTIVATE, WM_NCCALCSIZE, WM_NCHITTEST,
            WM_RBUTTONUP, WM_SETCURSOR, WM_SHOWWINDOW, WM_SIZE, WM_WINDOWPOSCHANGED,
            WM_WINDOWPOSCHANGING,
            WNDCLASSW, WNDPROC, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
        },
    },
};

const MA_NOACTIVATE: LRESULT = 3;
const DRAG_THRESHOLD_PX: i32 = 5;

const SURFACE_CLASS_NAME: &[u16] = &[
    b'W' as u16,
    b'a' as u16,
    b'l' as u16,
    b'u' as u16,
    b'n' as u16,
    b'a' as u16,
    b'M' as u16,
    b'p' as u16,
    b'v' as u16,
    b'S' as u16,
    b'u' as u16,
    b'r' as u16,
    b'f' as u16,
    b'a' as u16,
    b'c' as u16,
    b'e' as u16,
    0,
];

const WM_APP_SHOW: u32 = WM_APP + 1;
const WM_APP_HIDE: u32 = WM_APP + 2;
const WM_APP_SYNC: u32 = WM_APP + 3;

#[derive(Clone, Copy)]
pub(super) struct SurfaceViewport {
    pub(super) x: i32,
    pub(super) y: i32,
    pub(super) width: i32,
    pub(super) height: i32,
    pub(super) min_x: i32,
    pub(super) min_y: i32,
    pub(super) max_x: i32,
    pub(super) max_y: i32,
    pub(super) radius_px: i32,
}

#[derive(Clone, Copy)]
struct MiniDragState {
    start_cursor_x: i32,
    start_cursor_y: i32,
    origin_rx: i32,
    origin_ry: i32,
    last_rx: i32,
    last_ry: i32,
    width: i32,
    height: i32,
    min_x: i32,
    min_y: i32,
    max_x: i32,
    max_y: i32,
    moved: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct AppliedCornerState {
    rounded: bool,
    width: i32,
    height: i32,
    radius_px: i32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct AppliedSurfacePlacement {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    floating_above: bool,
    parent_topmost: bool,
}

type SurfaceEmitter = Box<dyn Fn(&str, serde_json::Value) + Send + Sync>;

static CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();
static VIDEO_HWND: AtomicIsize = AtomicIsize::new(0);
static PARENT_HWND: AtomicIsize = AtomicIsize::new(0);
static PARENT_ORIG_WNDPROC: AtomicIsize = AtomicIsize::new(0);
static SURFACE_VISIBLE: AtomicBool = AtomicBool::new(false);
static FULLSCREEN_ACTIVE: AtomicBool = AtomicBool::new(false);
static SYNCING: AtomicBool = AtomicBool::new(false);

pub(crate) fn set_fullscreen_active(active: bool) {
    FULLSCREEN_ACTIVE.store(active, Ordering::Release);
}
static LAST_ACTIVATION_KIND: AtomicU32 = AtomicU32::new(0);
static SCALE_FACTOR_BITS: AtomicU64 = AtomicU64::new(1.0_f64.to_bits());

const WA_ACTIVE_CLICK: u32 = 2;

pub(crate) fn last_activation_was_click() -> bool {
    LAST_ACTIVATION_KIND.load(Ordering::Acquire) == WA_ACTIVE_CLICK
}
static VIEWPORT_RECT: Mutex<Option<SurfaceViewport>> = Mutex::new(None);
static MINI_DRAG: Mutex<Option<MiniDragState>> = Mutex::new(None);
static CORNER_STATE: Mutex<Option<AppliedCornerState>> = Mutex::new(None);
static SURFACE_PLACEMENT: Mutex<Option<AppliedSurfacePlacement>> = Mutex::new(None);
static EVENT_EMITTER: Mutex<Option<SurfaceEmitter>> = Mutex::new(None);

fn current_viewport() -> Option<SurfaceViewport> {
    VIEWPORT_RECT.lock().ok().and_then(|g| *g)
}

fn current_scale_factor() -> f64 {
    let value = f64::from_bits(SCALE_FACTOR_BITS.load(Ordering::Acquire));
    if value.is_finite() && value > 0.0 {
        value
    } else {
        1.0
    }
}

fn emit_surface_event(event: &str, payload: serde_json::Value) {
    if let Ok(guard) = EVENT_EMITTER.lock() {
        if let Some(emitter) = guard.as_ref() {
            emitter(event, payload);
        }
    }
}

unsafe fn insert_after_for_surface(parent: HWND, video: HWND, floating_above: bool) -> HWND {
    if !floating_above {
        return parent;
    }
    let prev = GetWindow(parent, GW_HWNDPREV);
    if prev.is_null() || prev == video {
        HWND_TOP
    } else {
        prev
    }
}

unsafe fn apply_surface_corners(
    video: HWND,
    width: i32,
    height: i32,
    rounded: bool,
    radius_px: i32,
) {
    let desired = AppliedCornerState {
        rounded,
        width,
        height,
        radius_px,
    };
    if let Ok(mut guard) = CORNER_STATE.lock() {
        if *guard == Some(desired) {
            return;
        }
        *guard = Some(desired);
    }

    if rounded {
        // Suppress Windows 11's faint default popup outline so the Waluna dark frame stays clean.
        let no_border = DWMWA_COLOR_NONE;
        let _ = DwmSetWindowAttribute(
            video,
            DWMWA_BORDER_COLOR as u32,
            (&no_border as *const u32).cast::<c_void>(),
            size_of::<u32>() as u32,
        );
        let pref = DWMWCP_ROUND;
        let hr = DwmSetWindowAttribute(
            video,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&pref as *const i32).cast::<c_void>(),
            size_of::<i32>() as u32,
        );
        if hr == 0 {
            // Windows 11 native GPU anti-aliased rounded corners (8 DIPs) — clear any GDI region.
            SetWindowRgn(video, ptr::null_mut(), 1);
        } else {
            // Windows 10 fallback: clip all 4 corners with a GDI round-rect region.
            let diameter = (radius_px.max(4)) * 2;
            let rgn = CreateRoundRectRgn(0, 0, width + 1, height + 1, diameter, diameter);
            if !rgn.is_null() {
                SetWindowRgn(video, rgn, 1);
            }
        }
    } else {
        let pref = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            video,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&pref as *const i32).cast::<c_void>(),
            size_of::<i32>() as u32,
        );
        SetWindowRgn(video, ptr::null_mut(), 1);
    }
}

/// Synchronizes the backing top-level video popup window with `main`.
/// In full/PiP mode (`VIEWPORT_RECT == None`), places it directly behind `main`
/// covering the full client rect. In miniplayer mode (`VIEWPORT_RECT == Some`),
/// places it immediately above `main` (still behind other apps) at the exact
/// miniplayer video frame rect with native rounded corners.
///
/// Must be called on the UI thread that owns both windows.
unsafe fn sync_video_to_parent_on_ui_thread() {
    if SYNCING.swap(true, Ordering::AcqRel) {
        return;
    }
    let video = VIDEO_HWND.load(Ordering::Acquire) as HWND;
    let parent = PARENT_HWND.load(Ordering::Acquire) as HWND;
    if !video.is_null() && IsWindow(video) != 0 {
        if !SURFACE_VISIBLE.load(Ordering::Acquire)
            || parent.is_null()
            || IsWindow(parent) == 0
            || IsWindowVisible(parent) == 0
            || IsIconic(parent) != 0
        {
            if let Ok(mut guard) = SURFACE_PLACEMENT.lock() {
                *guard = None;
            }
            ShowWindow(video, SW_HIDE);
        } else {
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetClientRect(parent, &mut rect) != 0 {
                let mut origin = POINT {
                    x: rect.left,
                    y: rect.top,
                };
                ClientToScreen(parent, &mut origin);
                let client_w = (rect.right - rect.left).max(1);
                let client_h = (rect.bottom - rect.top).max(1);
                let custom = current_viewport();
                let (x, y, width, height, floating_above, radius_px) = match custom {
                    Some(vp) => {
                        let clamped_w = vp.width.clamp(1, client_w);
                        let clamped_h = vp.height.clamp(1, client_h);
                        let clamped_x = vp.x.clamp(0, (client_w - clamped_w).max(0));
                        let clamped_y = vp.y.clamp(0, (client_h - clamped_h).max(0));
                        (
                            origin.x + clamped_x,
                            origin.y + clamped_y,
                            clamped_w,
                            clamped_h,
                            true,
                            vp.radius_px,
                        )
                    }
                    None => (origin.x, origin.y, client_w, client_h, false, 0),
                };
                let parent_topmost =
                    (GetWindowLongPtrW(parent, GWL_EXSTYLE) & WS_EX_TOPMOST as isize) != 0;
                let video_topmost =
                    (GetWindowLongPtrW(video, GWL_EXSTYLE) & WS_EX_TOPMOST as isize) != 0;
                if parent_topmost && !video_topmost {
                    SetWindowPos(
                        video,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                    );
                } else if !parent_topmost && video_topmost {
                    SetWindowPos(
                        video,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
                    );
                }
                let desired_placement = AppliedSurfacePlacement {
                    x,
                    y,
                    width,
                    height,
                    floating_above,
                    parent_topmost,
                };
                let prev_placement = SURFACE_PLACEMENT.lock().ok().and_then(|g| *g);
                let bounds_changed = prev_placement.is_none_or(|p| {
                    p.x != x || p.y != y || p.width != width || p.height != height
                });
                let already_visible = IsWindowVisible(video) != 0;
                // Always verify actual Win32 Z-order adjacency so Alt+Tab or another app
                // can never remain sandwiched between the transparent WebView2 and the video HWND.
                let z_order_ok = if floating_above {
                    GetWindow(parent, GW_HWNDPREV) == video
                } else {
                    GetWindow(parent, GW_HWNDNEXT) == video
                };
                let insert_after = insert_after_for_surface(parent, video, floating_above);
                if bounds_changed
                    || !already_visible
                    || !z_order_ok
                    || prev_placement != Some(desired_placement)
                {
                    let mut flags = SWP_NOACTIVATE | SWP_SHOWWINDOW;
                    if !bounds_changed {
                        flags |= SWP_NOMOVE | SWP_NOSIZE;
                    } else if !floating_above {
                        // Prevent Windows from blitting stale centered pixels before libmpv
                        // presents the resized D3D11 frame during windowed <-> fullscreen switches.
                        flags |= SWP_NOCOPYBITS;
                    }
                    SetWindowPos(video, insert_after, x, y, width, height, flags);
                    if let Ok(mut guard) = SURFACE_PLACEMENT.lock() {
                        *guard = Some(desired_placement);
                    }
                }
                let corner_radius = if floating_above {
                    radius_px
                } else if parent_topmost {
                    (8.0 * current_scale_factor()).round() as i32
                } else {
                    0
                };
                apply_surface_corners(
                    video,
                    width,
                    height,
                    floating_above || parent_topmost,
                    corner_radius,
                );
            }
        }
    }
    SYNCING.store(false, Ordering::Release);
}

unsafe fn parent_client_origin_and_size(parent: HWND) -> Option<(POINT, i32, i32)> {
    if parent.is_null() || IsWindow(parent) == 0 {
        return None;
    }
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    if GetClientRect(parent, &mut rect) == 0 {
        return None;
    }
    let mut origin = POINT {
        x: rect.left,
        y: rect.top,
    };
    ClientToScreen(parent, &mut origin);
    Some((
        origin,
        (rect.right - rect.left).max(1),
        (rect.bottom - rect.top).max(1),
    ))
}

unsafe extern "system" fn parent_subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    let orig_ptr = PARENT_ORIG_WNDPROC.load(Ordering::Acquire);
    let orig: WNDPROC = if orig_ptr != 0 {
        // SAFETY: orig_ptr was returned by SetWindowLongPtrW(GWLP_WNDPROC) for this HWND.
        Some(unsafe {
            std::mem::transmute::<
                isize,
                unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT,
            >(orig_ptr)
        })
    } else {
        None
    };

    if msg == WM_ACTIVATE {
        LAST_ACTIVATION_KIND.store((wparam & 0xffff) as u32, Ordering::Release);
    }

    if msg == WM_NCCALCSIZE && FULLSCREEN_ACTIVE.load(Ordering::Acquire) {
        // In borderless fullscreen, force the client area to match the exact monitor
        // rect with 0px inset on every edge (preventing tao's maximized frame inset).
        return 0;
    }

    if msg == WM_NCACTIVATE {
        // On frameless (`decorations: false`) Windows windows, passing lparam = -1
        // prevents DefWindowProcW from painting the native white titlebar ("Waluna Desktop")
        // when Alt+Tabbing out of a maximized/fullscreen window.
        let result = match orig {
            Some(proc_fn) => unsafe { CallWindowProcW(Some(proc_fn), hwnd, msg, wparam, -1) },
            None => unsafe { DefWindowProcW(hwnd, msg, wparam, -1) },
        };
        if SURFACE_VISIBLE.load(Ordering::Acquire) {
            unsafe {
                sync_video_to_parent_on_ui_thread();
            }
        }
        return result;
    }

    if msg == WM_DESTROY && orig_ptr != 0 {
        // SAFETY: restore original window proc before teardown.
        unsafe {
            SetWindowLongPtrW(hwnd, GWLP_WNDPROC, orig_ptr);
        }
        PARENT_ORIG_WNDPROC.store(0, Ordering::Release);
        PARENT_HWND.store(0, Ordering::Release);
    }

    let result = match orig {
        Some(proc_fn) => unsafe { CallWindowProcW(Some(proc_fn), hwnd, msg, wparam, lparam) },
        None => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
    };

    if matches!(
        msg,
        WM_WINDOWPOSCHANGED
            | WM_MOVE
            | WM_SIZE
            | WM_SHOWWINDOW
            | WM_ACTIVATE
            | WM_ACTIVATEAPP
            | WM_NCACTIVATE
    ) && SURFACE_VISIBLE.load(Ordering::Acquire)
    {
        // SAFETY: we are running inside the UI thread's window procedure for `main`.
        unsafe {
            sync_video_to_parent_on_ui_thread();
        }
    }

    result
}

pub(crate) fn attach_main_window<R: Runtime>(window: &WebviewWindow<R>) {
    if let Ok(raw) = window.hwnd() {
        let parent = raw.0 as HWND;
        // SAFETY: called during main window setup on the UI thread with a live HWND.
        unsafe {
            install_parent_subclass(parent);
        }
    }
}

unsafe fn install_parent_subclass(parent: HWND) {
    let current_parent = PARENT_HWND.load(Ordering::Acquire);
    if current_parent == parent as isize && PARENT_ORIG_WNDPROC.load(Ordering::Acquire) != 0 {
        return;
    }
    PARENT_HWND.store(parent as isize, Ordering::Release);
    let existing = GetWindowLongPtrW(parent, GWLP_WNDPROC);
    let target = parent_subclass_proc as *const () as isize;
    if existing != target {
        let prev = SetWindowLongPtrW(parent, GWLP_WNDPROC, target);
        if prev != 0 {
            PARENT_ORIG_WNDPROC.store(prev, Ordering::Release);
        }
    }
}

unsafe extern "system" fn surface_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_NCHITTEST => {
            if current_viewport().is_some() {
                // In miniplayer mode, accept client mouse events so dragging, clicking,
                // double-clicking, and scroll-volume work directly on the video surface.
                HTCLIENT as LRESULT
            } else {
                // In full/PiP mode behind `main`, never intercept hit-testing.
                HTTRANSPARENT as LRESULT
            }
        }
        WM_MOUSEACTIVATE => MA_NOACTIVATE,
        WM_SETCURSOR => {
            if current_viewport().is_some() {
                let dragging = MINI_DRAG
                    .lock()
                    .ok()
                    .is_some_and(|g| g.as_ref().is_some_and(|d| d.moved));
                let cursor_id = if dragging { IDC_SIZEALL } else { IDC_HAND };
                // SAFETY: LoadCursorW with null hInstance loads standard system cursors.
                let cursor = unsafe { LoadCursorW(ptr::null_mut(), cursor_id) };
                if !cursor.is_null() {
                    unsafe {
                        SetCursor(cursor);
                    }
                    return 1;
                }
            }
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }
        WM_LBUTTONDOWN => {
            if let Some(vp) = current_viewport() {
                let mut pt = POINT { x: 0, y: 0 };
                // SAFETY: GetCursorPos and SetCapture operate on live UI-thread HWND.
                unsafe {
                    GetCursorPos(&mut pt);
                    SetCapture(hwnd);
                }
                if let Ok(mut guard) = MINI_DRAG.lock() {
                    *guard = Some(MiniDragState {
                        start_cursor_x: pt.x,
                        start_cursor_y: pt.y,
                        origin_rx: vp.x,
                        origin_ry: vp.y,
                        last_rx: vp.x,
                        last_ry: vp.y,
                        width: vp.width,
                        height: vp.height,
                        min_x: vp.min_x,
                        min_y: vp.min_y,
                        max_x: vp.max_x,
                        max_y: vp.max_y,
                        moved: false,
                    });
                }
                emit_surface_event(
                    "waluna:miniplayer-drag",
                    json!({ "phase": "start", "deltaX": 0.0, "deltaY": 0.0 }),
                );
            }
            0
        }
        WM_MOUSEMOVE => {
            let drag_update = if let Ok(mut guard) = MINI_DRAG.lock() {
                if let Some(drag) = guard.as_mut() {
                    let mut pt = POINT { x: 0, y: 0 };
                    unsafe {
                        GetCursorPos(&mut pt);
                    }
                    let dx = pt.x - drag.start_cursor_x;
                    let dy = pt.y - drag.start_cursor_y;
                    if !drag.moved && dx.abs() < DRAG_THRESHOLD_PX && dy.abs() < DRAG_THRESHOLD_PX {
                        None
                    } else {
                        drag.moved = true;
                        let next_rx = (drag.origin_rx + dx).clamp(drag.min_x, drag.max_x.max(drag.min_x));
                        let next_ry = (drag.origin_ry + dy).clamp(drag.min_y, drag.max_y.max(drag.min_y));
                        drag.last_rx = next_rx;
                        drag.last_ry = next_ry;
                        Some((
                            next_rx,
                            next_ry,
                            drag.width,
                            drag.height,
                            next_rx - drag.origin_rx,
                            next_ry - drag.origin_ry,
                        ))
                    }
                } else {
                    None
                }
            } else {
                None
            };

            if let Some((next_rx, next_ry, width, height, clamped_dx, clamped_dy)) = drag_update {
                if let Ok(mut vp_guard) = VIEWPORT_RECT.lock() {
                    if let Some(vp) = vp_guard.as_mut() {
                        vp.x = next_rx;
                        vp.y = next_ry;
                    }
                }
                let parent = PARENT_HWND.load(Ordering::Acquire) as HWND;
                if let Some((origin, client_w, client_h)) =
                    unsafe { parent_client_origin_and_size(parent) }
                {
                    let clamped_x = next_rx.clamp(0, (client_w - width).max(0));
                    let clamped_y = next_ry.clamp(0, (client_h - height).max(0));
                    let insert_after = unsafe { insert_after_for_surface(parent, hwnd, true) };
                    unsafe {
                        SetWindowPos(
                            hwnd,
                            insert_after,
                            origin.x + clamped_x,
                            origin.y + clamped_y,
                            width,
                            height,
                            SWP_NOACTIVATE | SWP_NOSIZE | SWP_SHOWWINDOW,
                        );
                    }
                }
                let scale = current_scale_factor();
                emit_surface_event(
                    "waluna:miniplayer-drag",
                    json!({
                        "phase": "move",
                        "deltaX": f64::from(clamped_dx) / scale,
                        "deltaY": f64::from(clamped_dy) / scale,
                    }),
                );
            }
            0
        }
        WM_LBUTTONUP => {
            let finished = MINI_DRAG.lock().ok().and_then(|mut g| g.take());
            unsafe {
                ReleaseCapture();
            }
            if let Some(drag) = finished {
                if drag.moved {
                    let scale = current_scale_factor();
                    emit_surface_event(
                        "waluna:miniplayer-drag",
                        json!({
                            "phase": "end",
                            "deltaX": f64::from(drag.last_rx - drag.origin_rx) / scale,
                            "deltaY": f64::from(drag.last_ry - drag.origin_ry) / scale,
                        }),
                    );
                } else {
                    emit_surface_event("waluna:miniplayer-click", json!({}));
                }
            }
            0
        }
        WM_CAPTURECHANGED => {
            if let Some(drag) = MINI_DRAG.lock().ok().and_then(|mut g| g.take()) {
                if drag.moved {
                    let scale = current_scale_factor();
                    emit_surface_event(
                        "waluna:miniplayer-drag",
                        json!({
                            "phase": "end",
                            "deltaX": f64::from(drag.last_rx - drag.origin_rx) / scale,
                            "deltaY": f64::from(drag.last_ry - drag.origin_ry) / scale,
                        }),
                    );
                }
            }
            0
        }
        WM_LBUTTONDBLCLK => {
            if let Ok(mut guard) = MINI_DRAG.lock() {
                *guard = None;
            }
            unsafe {
                ReleaseCapture();
            }
            if current_viewport().is_some() {
                emit_surface_event("waluna:miniplayer-dblclick", json!({}));
            }
            0
        }
        WM_MOUSEWHEEL => {
            if current_viewport().is_some() {
                let delta = ((wparam >> 16) as i16) as i32;
                emit_surface_event("waluna:miniplayer-wheel", json!({ "delta": delta }));
            }
            0
        }
        WM_RBUTTONUP => 0,
        WM_WINDOWPOSCHANGING => {
            // Keep the video surface pinned directly relative to `main` and never
            // allow libmpv or Windows to activate it. Preserve explicit TOPMOST /
            // NOTOPMOST z-band transitions so exiting PiP always releases topmost.
            if lparam != 0 {
                // SAFETY: Windows passes a valid `*mut WINDOWPOS` in lparam for WM_WINDOWPOSCHANGING.
                let wp = unsafe { &mut *(lparam as *mut WINDOWPOS) };
                wp.flags |= SWP_NOACTIVATE;
                let is_topmost_transition =
                    wp.hwndInsertAfter == HWND_TOPMOST || wp.hwndInsertAfter == HWND_NOTOPMOST;
                if !is_topmost_transition
                    && (wp.flags & SWP_HIDEWINDOW) == 0
                    && SURFACE_VISIBLE.load(Ordering::Acquire)
                {
                    let parent = PARENT_HWND.load(Ordering::Acquire) as HWND;
                    // SAFETY: IsWindow safely probes whether parent is still alive.
                    if !parent.is_null() && unsafe { IsWindow(parent) != 0 } {
                        let floating = current_viewport().is_some();
                        // SAFETY: parent and hwnd are live HWNDs on this UI thread.
                        wp.hwndInsertAfter =
                            unsafe { insert_after_for_surface(parent, hwnd, floating) };
                        wp.flags &= !SWP_NOZORDER;
                    }
                }
            }
            0
        }
        WM_APP_SHOW => {
            SURFACE_VISIBLE.store(true, Ordering::Release);
            // SAFETY: runs on the UI thread owning both windows.
            unsafe {
                sync_video_to_parent_on_ui_thread();
            }
            0
        }
        WM_APP_HIDE => {
            SURFACE_VISIBLE.store(false, Ordering::Release);
            // SAFETY: hwnd is valid on its owning UI thread.
            unsafe {
                ShowWindow(hwnd, SW_HIDE);
            }
            0
        }
        WM_APP_SYNC => {
            // SAFETY: runs on the UI thread owning both windows.
            unsafe {
                sync_video_to_parent_on_ui_thread();
            }
            0
        }
        WM_CLOSE => {
            SURFACE_VISIBLE.store(false, Ordering::Release);
            // SAFETY: hwnd is a valid window owned by this thread receiving WM_CLOSE.
            unsafe {
                DestroyWindow(hwnd);
            }
            0
        }
        WM_DESTROY => {
            let _ = VIDEO_HWND.compare_exchange(
                hwnd as isize,
                0,
                Ordering::AcqRel,
                Ordering::Acquire,
            );
            0
        }
        _ => {
            // SAFETY: delegates unhandled messages to Windows default window procedure.
            unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
        }
    }
}

fn ensure_class_registered() -> Result<(), String> {
    CLASS_REGISTERED
        .get_or_init(|| {
            // SAFETY: GetModuleHandleW(null) returns the current process HINSTANCE,
            // GetStockObject(BLACK_BRUSH) returns a static GDI brush handle, and
            // SURFACE_CLASS_NAME is NUL-terminated static UTF-16.
            unsafe {
                let hinstance = GetModuleHandleW(ptr::null());
                let wc = WNDCLASSW {
                    style: CS_DBLCLKS,
                    lpfnWndProc: Some(surface_wnd_proc),
                    cbClsExtra: 0,
                    cbWndExtra: 0,
                    hInstance: hinstance,
                    hIcon: ptr::null_mut(),
                    hCursor: ptr::null_mut(),
                    hbrBackground: GetStockObject(BLACK_BRUSH),
                    lpszMenuName: ptr::null(),
                    lpszClassName: SURFACE_CLASS_NAME.as_ptr(),
                };
                if RegisterClassW(&wc) == 0 {
                    // ERROR_CLASS_ALREADY_EXISTS (1410) is harmless if already registered.
                    let err = std::io::Error::last_os_error();
                    if err.raw_os_error() != Some(1410) {
                        return Err(format!("Falha ao registrar classe da superfície mpv: {err}"));
                    }
                }
            }
            Ok(())
        })
        .clone()
}

pub(super) struct WinSurface {
    hwnd: isize,
}

impl WinSurface {
    pub(super) fn create<R: Runtime>(window: &WebviewWindow<R>) -> Result<Self, String> {
        ensure_class_registered()?;
        let emitter_win = window.clone();
        if let Ok(mut guard) = EVENT_EMITTER.lock() {
            *guard = Some(Box::new(move |event, payload| {
                let _ = emitter_win.emit(event, payload);
            }));
        }
        if let Ok(scale) = window.scale_factor() {
            if scale.is_finite() && scale > 0.0 {
                SCALE_FACTOR_BITS.store(scale.to_bits(), Ordering::Release);
            }
        }
        let (sender, receiver) = mpsc::sync_channel::<Result<isize, String>>(1);
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                let result = (|| -> Result<isize, String> {
                    let parent_hwnd = target
                        .hwnd()
                        .map_err(|err| format!("HWND da janela principal indisponível: {err}"))?
                        .0 as HWND;

                    let mut rect = RECT {
                        left: 0,
                        top: 0,
                        right: 1280,
                        bottom: 720,
                    };
                    let mut origin = POINT { x: 0, y: 0 };
                    // SAFETY: parent_hwnd is the live main Tauri window on the UI thread.
                    unsafe {
                        if GetClientRect(parent_hwnd, &mut rect) != 0 {
                            origin.x = rect.left;
                            origin.y = rect.top;
                            ClientToScreen(parent_hwnd, &mut origin);
                        }
                    }
                    let width = (rect.right - rect.left).max(1);
                    let height = (rect.bottom - rect.top).max(1);

                    // Create an unowned, borderless top-level popup window (no taskbar
                    // icon, never takes focus) so DWM composites the transparent
                    // WebView2 window directly over this opaque D3D11 video surface.
                    // SAFETY: class is registered above; runs on the UI thread.
                    let video = unsafe {
                        let hinstance = GetModuleHandleW(ptr::null());
                        CreateWindowExW(
                            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                            SURFACE_CLASS_NAME.as_ptr(),
                            ptr::null(),
                            WS_POPUP | WS_CLIPSIBLINGS | WS_CLIPCHILDREN,
                            origin.x,
                            origin.y,
                            width,
                            height,
                            ptr::null_mut(),
                            ptr::null_mut(),
                            hinstance,
                            ptr::null(),
                        )
                    };
                    if video.is_null() {
                        return Err(format!(
                            "Falha ao criar janela de vídeo do player: {}",
                            std::io::Error::last_os_error()
                        ));
                    }

                    VIDEO_HWND.store(video as isize, Ordering::Release);
                    // Suppress DWM window transition animations on the backing popup so it
                    // always snaps in lockstep with `main` during maximize/fullscreen toggles.
                    let disable_transitions: i32 = 1;
                    // SAFETY: `video` is a live HWND created above and attribute value is a stack i32.
                    unsafe {
                        let _ = DwmSetWindowAttribute(
                            video,
                            DWMWA_TRANSITIONS_FORCEDISABLED as u32,
                            (&disable_transitions as *const i32).cast::<c_void>(),
                            size_of::<i32>() as u32,
                        );
                    }
                    if let Ok(mut guard) = CORNER_STATE.lock() {
                        *guard = None;
                    }
                    if let Ok(mut guard) = SURFACE_PLACEMENT.lock() {
                        *guard = None;
                    }
                    // SAFETY: parent_hwnd is live on the UI thread; subclass tracks
                    // move/resize/minimize/z-order changes synchronously.
                    unsafe {
                        install_parent_subclass(parent_hwnd);
                    }
                    Ok(video as isize)
                })();
                let _ = sender.send(result);
            })
            .map_err(|err| format!("Falha ao agendar criação da superfície na UI thread: {err}"))?;

        let hwnd = receiver
            .recv()
            .map_err(|_| "Canal de criação da superfície mpv fechado.".to_string())??;
        Ok(Self { hwnd })
    }

    pub(super) fn is_valid(&self) -> bool {
        if self.hwnd == 0 {
            return false;
        }
        // SAFETY: IsWindow safely probes whether a raw HWND still refers to a live window.
        unsafe { IsWindow(self.hwnd as HWND) != 0 }
    }

    pub(super) fn wid(&self) -> i64 {
        self.hwnd as i64
    }

    pub(super) fn sync(&self) {
        if !self.is_valid() {
            return;
        }
        let hwnd = self.hwnd as HWND;
        // SAFETY: HWND is verified live; run inline on UI thread or post to its queue.
        unsafe {
            if GetWindowThreadProcessId(hwnd, ptr::null_mut()) == GetCurrentThreadId() {
                sync_video_to_parent_on_ui_thread();
            } else {
                PostMessageW(hwnd, WM_APP_SYNC, 0, 0);
            }
        }
    }

    pub(super) fn show_on_window<R: Runtime>(&self, window: &WebviewWindow<R>) {
        if !self.is_valid() {
            return;
        }
        SURFACE_VISIBLE.store(true, Ordering::Release);
        let hwnd = self.hwnd as HWND;
        // SAFETY: check whether we are already on the UI thread.
        let same_thread =
            unsafe { GetWindowThreadProcessId(hwnd, ptr::null_mut()) == GetCurrentThreadId() };
        if same_thread {
            unsafe {
                sync_video_to_parent_on_ui_thread();
            }
            return;
        }
        let (tx, rx) = mpsc::sync_channel::<()>(1);
        if window
            .run_on_main_thread(move || {
                // SAFETY: executes on the UI thread owning both windows.
                unsafe {
                    sync_video_to_parent_on_ui_thread();
                }
                let _ = tx.send(());
            })
            .is_ok()
        {
            let _ = rx.recv_timeout(std::time::Duration::from_millis(250));
        } else {
            // SAFETY: fallback to async message if main-thread dispatch fails.
            unsafe {
                ShowWindowAsync(hwnd, SW_SHOWNA);
                PostMessageW(hwnd, WM_APP_SHOW, 0, 0);
            }
        }
    }

    pub(super) fn set_viewport(&self, viewport: Option<SurfaceViewport>, scale: f64) {
        if scale.is_finite() && scale > 0.0 {
            SCALE_FACTOR_BITS.store(scale.to_bits(), Ordering::Release);
        }
        if viewport.is_none() {
            if let Ok(mut guard) = MINI_DRAG.lock() {
                *guard = None;
            }
        }
        if let Ok(mut guard) = VIEWPORT_RECT.lock() {
            *guard = viewport;
        }
        self.sync();
    }

    pub(super) fn hide(&self) {
        SURFACE_VISIBLE.store(false, Ordering::Release);
        if let Ok(mut guard) = MINI_DRAG.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = VIEWPORT_RECT.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = SURFACE_PLACEMENT.lock() {
            *guard = None;
        }
        if !self.is_valid() {
            return;
        }
        let hwnd = self.hwnd as HWND;
        // SAFETY: hide synchronously on UI thread or asynchronously across threads.
        unsafe {
            if GetWindowThreadProcessId(hwnd, ptr::null_mut()) == GetCurrentThreadId() {
                ShowWindow(hwnd, SW_HIDE);
            } else {
                ShowWindowAsync(hwnd, SW_HIDE);
                PostMessageW(hwnd, WM_APP_HIDE, 0, 0);
            }
        }
    }
}

impl Drop for WinSurface {
    fn drop(&mut self) {
        SURFACE_VISIBLE.store(false, Ordering::Release);
        if let Ok(mut guard) = MINI_DRAG.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = VIEWPORT_RECT.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = CORNER_STATE.lock() {
            *guard = None;
        }
        if let Ok(mut guard) = SURFACE_PLACEMENT.lock() {
            *guard = None;
        }
        if !self.is_valid() {
            return;
        }
        let hwnd = self.hwnd as HWND;
        // SAFETY: DestroyWindow must run on the owning thread; otherwise post WM_CLOSE so
        // surface_wnd_proc destroys it cleanly on the UI thread.
        unsafe {
            if GetWindowThreadProcessId(hwnd, ptr::null_mut()) == GetCurrentThreadId() {
                DestroyWindow(hwnd);
            } else {
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
        }
    }
}
