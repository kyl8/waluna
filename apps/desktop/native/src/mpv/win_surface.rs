use std::{
    ptr,
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        mpsc, OnceLock,
    },
};

use tauri::{Runtime, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Gdi::{ClientToScreen, GetStockObject, BLACK_BRUSH},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::WindowsAndMessaging::{
        CallWindowProcW, CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect,
        GetWindowLongPtrW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
        PostMessageW, RegisterClassW, SetWindowLongPtrW, SetWindowPos, ShowWindow, ShowWindowAsync,
        GWLP_WNDPROC, HTTRANSPARENT, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOZORDER, SWP_SHOWWINDOW,
        SW_HIDE, SW_SHOWNA, WINDOWPOS, WM_ACTIVATE, WM_APP, WM_CLOSE, WM_DESTROY, WM_MOVE,
        WM_NCHITTEST, WM_SHOWWINDOW, WM_SIZE, WM_WINDOWPOSCHANGED, WM_WINDOWPOSCHANGING, WNDCLASSW,
        WNDPROC, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
    },
};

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

static CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();
static VIDEO_HWND: AtomicIsize = AtomicIsize::new(0);
static PARENT_HWND: AtomicIsize = AtomicIsize::new(0);
static PARENT_ORIG_WNDPROC: AtomicIsize = AtomicIsize::new(0);
static SURFACE_VISIBLE: AtomicBool = AtomicBool::new(false);
static SYNCING: AtomicBool = AtomicBool::new(false);

/// Synchronizes the backing top-level video popup window to sit directly
/// behind the main Tauri window in DWM Z-order, covering its exact client rect.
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
                let width = (rect.right - rect.left).max(1);
                let height = (rect.bottom - rect.top).max(1);
                // Placing `video` after `parent` in Z-order positions it
                // immediately underneath the transparent WebView2 window so DWM
                // composites the UI over the D3D11 video surface while blocking
                // desktop windows behind Waluna.
                SetWindowPos(
                    video,
                    parent,
                    origin.x,
                    origin.y,
                    width,
                    height,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
        }
    }
    SYNCING.store(false, Ordering::Release);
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
        Some(unsafe { std::mem::transmute::<isize, unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT>(orig_ptr) })
    } else {
        None
    };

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
        WM_WINDOWPOSCHANGED | WM_MOVE | WM_SIZE | WM_SHOWWINDOW | WM_ACTIVATE
    ) && SURFACE_VISIBLE.load(Ordering::Acquire)
    {
        // SAFETY: we are running inside the UI thread's window procedure for `main`.
        unsafe {
            sync_video_to_parent_on_ui_thread();
        }
    }

    result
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
        // Never intercept mouse hit-testing; the main WebView2 window sits above
        // and handles all user input.
        WM_NCHITTEST => HTTRANSPARENT as LRESULT,
        WM_WINDOWPOSCHANGING => {
            // Keep the video surface pinned directly underneath `main` and never
            // allow libmpv or Windows to activate or raise it above the UI.
            if lparam != 0 {
                // SAFETY: Windows passes a valid `*mut WINDOWPOS` in lparam for WM_WINDOWPOSCHANGING.
                let wp = unsafe { &mut *(lparam as *mut WINDOWPOS) };
                wp.flags |= SWP_NOACTIVATE;
                if (wp.flags & SWP_HIDEWINDOW) == 0 && SURFACE_VISIBLE.load(Ordering::Acquire) {
                    let parent = PARENT_HWND.load(Ordering::Acquire) as HWND;
                    // SAFETY: IsWindow safely probes whether parent is still alive.
                    if !parent.is_null() && unsafe { IsWindow(parent) != 0 } {
                        wp.hwndInsertAfter = parent;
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
                    style: 0,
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

    pub(super) fn hide(&self) {
        SURFACE_VISIBLE.store(false, Ordering::Release);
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
