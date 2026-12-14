use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

use waluna_back::plugins::services::{PluginNativeCursorProfile, PluginUiRegistry};

#[cfg(windows)]
mod win {
    use super::*;
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DestroyCursor, EnumChildWindows, GetAncestor, GetClassNameW, GetCursorPos,
        GetForegroundWindow, GetGUIThreadInfo, GetWindowRect, GetWindowThreadProcessId, IsIconic,
        IsWindowVisible, LoadImageW, SetSystemCursor, SystemParametersInfoW, WindowFromPoint,
        GA_ROOT, GA_ROOTOWNER, GUITHREADINFO, GUI_INMENUMODE, GUI_INMOVESIZE, IMAGE_CURSOR,
        LR_LOADFROMFILE, SPI_SETCURSORS,
    };

    const OCR_NORMAL: u32 = 32512;
    const OCR_IBEAM: u32 = 32513;
    const OCR_WAIT: u32 = 32514;
    const OCR_CROSS: u32 = 32515;
    const OCR_UP: u32 = 32516;
    const OCR_SIZENWSE: u32 = 32642;
    const OCR_SIZENESW: u32 = 32643;
    const OCR_SIZEWE: u32 = 32644;
    const OCR_SIZENS: u32 = 32645;
    const OCR_SIZEALL: u32 = 32646;
    const OCR_NO: u32 = 32648;
    const OCR_HAND: u32 = 32649;
    const OCR_APPSTARTING: u32 = 32650;
    const OCR_HELP: u32 = 32651;

    static CURSORS_CURRENTLY_SWAPPED: AtomicBool = AtomicBool::new(false);

    fn role_ocr_slots() -> &'static [(&'static str, u32)] {
        &[
            ("pointer", OCR_NORMAL),
            ("link", OCR_HAND),
            ("text", OCR_IBEAM),
            ("busy", OCR_WAIT),
            ("work", OCR_APPSTARTING),
            ("cross", OCR_CROSS),
            ("unavailable", OCR_NO),
            ("vert", OCR_SIZENS),
            ("horz", OCR_SIZEWE),
            ("dgn1", OCR_SIZENWSE),
            ("dgn2", OCR_SIZENESW),
            ("move", OCR_SIZEALL),
            ("help", OCR_HELP),
            ("alternate", OCR_UP),
        ]
    }

    pub fn restore_system_cursors_now() {
        if CURSORS_CURRENTLY_SWAPPED.swap(false, Ordering::SeqCst) {
            unsafe {
                SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);
            }
        }
    }

    fn apply_profile_cursors(profile: &PluginNativeCursorProfile) -> bool {
        let size = profile.size.clamp(16, 96);
        let fallback_pointer = profile.roles.get("pointer").map(String::as_str);
        let mut applied_any = false;

        for (role, ocr_id) in role_ocr_slots() {
            let path_opt = profile
                .roles
                .get(*role)
                .map(String::as_str)
                .or(fallback_pointer);
            let Some(raw_path) = path_opt else {
                continue;
            };
            let path = Path::new(raw_path);
            if !path.is_file() {
                continue;
            }
            let wide: Vec<u16> = path
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let handle = unsafe {
                LoadImageW(
                    std::ptr::null_mut(),
                    wide.as_ptr(),
                    IMAGE_CURSOR,
                    size,
                    size,
                    LR_LOADFROMFILE,
                )
            };
            if handle.is_null() {
                continue;
            }
            let ok = unsafe { SetSystemCursor(handle, *ocr_id) };
            if ok == 0 {
                unsafe {
                    DestroyCursor(handle);
                }
            } else {
                applied_any = true;
            }
        }

        if applied_any {
            CURSORS_CURRENTLY_SWAPPED.store(true, Ordering::SeqCst);
        }
        applied_any
    }

    struct ChildPidCollect {
        our_pid: u32,
        pids: Vec<u32>,
    }

    unsafe extern "system" fn collect_child_pid_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut ChildPidCollect);
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid != 0 && pid != ctx.our_pid && !ctx.pids.contains(&pid) {
            ctx.pids.push(pid);
        }
        1
    }

    fn collect_webview_pids(main_hwnd: HWND, our_pid: u32) -> Vec<u32> {
        let mut ctx = ChildPidCollect {
            our_pid,
            pids: Vec::with_capacity(4),
        };
        unsafe {
            EnumChildWindows(
                main_hwnd,
                Some(collect_child_pid_proc),
                (&mut ctx as *mut ChildPidCollect) as LPARAM,
            );
        }
        ctx.pids
    }

    fn window_pid(hwnd: HWND) -> u32 {
        if hwnd.is_null() {
            return 0;
        }
        let mut pid: u32 = 0;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut pid);
        }
        pid
    }

    fn is_win32_popup_menu(hwnd: HWND) -> bool {
        if hwnd.is_null() {
            return false;
        }
        let mut buf = [0u16; 32];
        let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
        if len <= 0 {
            return false;
        }
        let name = String::from_utf16_lossy(&buf[..len as usize]);
        name == "#32768"
    }

    fn should_override_cursors(
        main_hwnd_raw: isize,
        our_pid: u32,
        webview_pids: &[u32],
        currently_applied: bool,
    ) -> bool {
        if main_hwnd_raw == 0 {
            return false;
        }
        let main_hwnd = main_hwnd_raw as *mut c_void;
        unsafe {
            if IsWindowVisible(main_hwnd) == 0 || IsIconic(main_hwnd) != 0 {
                return false;
            }
            let lbutton_down = (GetAsyncKeyState(0x01) as u16 & 0x8000) != 0;
            let fg = GetForegroundWindow();
            if fg.is_null() {
                return currently_applied && lbutton_down;
            }
            let fg_root = GetAncestor(fg, GA_ROOT);
            let fg_owner = GetAncestor(fg, GA_ROOTOWNER);
            let fg_pid = window_pid(fg);
            let is_fg_waluna = fg == main_hwnd
                || fg_root == main_hwnd
                || fg_owner == main_hwnd
                || fg_pid == our_pid
                || webview_pids.contains(&fg_pid);
            if !is_fg_waluna {
                return false;
            }

            if currently_applied && lbutton_down {
                return true;
            }

            let main_tid = GetWindowThreadProcessId(main_hwnd, std::ptr::null_mut());
            if main_tid != 0 {
                let mut gui = GUITHREADINFO {
                    cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                    flags: 0,
                    hwndActive: std::ptr::null_mut(),
                    hwndFocus: std::ptr::null_mut(),
                    hwndCapture: std::ptr::null_mut(),
                    hwndMenuOwner: std::ptr::null_mut(),
                    hwndMoveSize: std::ptr::null_mut(),
                    hwndCaret: std::ptr::null_mut(),
                    rcCaret: RECT {
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                    },
                };
                if GetGUIThreadInfo(main_tid, &mut gui) != 0
                    && ((gui.flags & (GUI_INMOVESIZE | GUI_INMENUMODE)) != 0
                        || !gui.hwndCapture.is_null())
                {
                    return true;
                }
            }

            let mut pt = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut pt) == 0 {
                return false;
            }
            let hit = WindowFromPoint(pt);
            if !hit.is_null() {
                let hit_root = GetAncestor(hit, GA_ROOT);
                let hit_owner = GetAncestor(hit, GA_ROOTOWNER);
                if hit == main_hwnd || hit_root == main_hwnd || hit_owner == main_hwnd {
                    return true;
                }
                let hit_pid = window_pid(hit);
                if hit_pid == our_pid
                    || webview_pids.contains(&hit_pid)
                    || is_win32_popup_menu(hit)
                {
                    return true;
                }
            }

            // Borderless window resize hit zones can sit on the exclusive 1-3px outer edge
            // of GetWindowRect where WindowFromPoint returns the window underneath.
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            GetWindowRect(main_hwnd, &mut rect) != 0
                && pt.x >= rect.left - 3
                && pt.x <= rect.right + 3
                && pt.y >= rect.top - 3
                && pt.y <= rect.bottom + 3
        }
    }

    pub fn spawn_watcher(
        state: Arc<(Mutex<Option<PluginNativeCursorProfile>>, Condvar)>,
        main_hwnd_atomic: &'static AtomicIsize,
    ) {
        std::thread::Builder::new()
            .name("waluna-native-cursors".to_string())
            .spawn(move || {
                let our_pid = unsafe { GetCurrentProcessId() };
                let mut webview_pids: Vec<u32> = Vec::new();
                let mut last_pid_refresh = Instant::now() - Duration::from_secs(10);
                let mut applied_profile: Option<PluginNativeCursorProfile> = None;

                loop {
                    let current_profile = {
                        let (lock, cvar) = &*state;
                        let mut guard = match lock.lock() {
                            Ok(g) => g,
                            Err(poisoned) => poisoned.into_inner(),
                        };
                        while guard.is_none() {
                            if applied_profile.take().is_some() {
                                restore_system_cursors_now();
                            }
                            guard = match cvar.wait(guard) {
                                Ok(g) => g,
                                Err(poisoned) => poisoned.into_inner(),
                            };
                        }
                        guard.clone()
                    };

                    let Some(profile) = current_profile else {
                        continue;
                    };

                    let main_hwnd_raw = main_hwnd_atomic.load(Ordering::Acquire);
                    if main_hwnd_raw != 0
                        && (webview_pids.is_empty()
                            || last_pid_refresh.elapsed() >= Duration::from_secs(1))
                    {
                        webview_pids = collect_webview_pids(main_hwnd_raw as *mut c_void, our_pid);
                        last_pid_refresh = Instant::now();
                    }

                    let currently_swapped = CURSORS_CURRENTLY_SWAPPED.load(Ordering::Acquire);
                    let want_active = should_override_cursors(
                        main_hwnd_raw,
                        our_pid,
                        &webview_pids,
                        currently_swapped,
                    );
                    if want_active {
                        if !currently_swapped || applied_profile.as_ref() != Some(&profile) {
                            if currently_swapped {
                                restore_system_cursors_now();
                            }
                            if apply_profile_cursors(&profile) {
                                applied_profile = Some(profile.clone());
                            }
                        }
                    } else if currently_swapped || applied_profile.is_some() {
                        applied_profile = None;
                        restore_system_cursors_now();
                    }

                    let (lock, cvar) = &*state;
                    if let Ok(guard) = lock.lock() {
                        let _ = cvar.wait_timeout(guard, Duration::from_millis(16));
                    } else {
                        std::thread::sleep(Duration::from_millis(16));
                    }
                }
            })
            .ok();
    }
}

static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);
static SHARED_PROFILE: OnceLock<Arc<(Mutex<Option<PluginNativeCursorProfile>>, Condvar)>> =
    OnceLock::new();
static WATCHER_STARTED: AtomicBool = AtomicBool::new(false);

fn shared_state() -> &'static Arc<(Mutex<Option<PluginNativeCursorProfile>>, Condvar)> {
    SHARED_PROFILE.get_or_init(|| Arc::new((Mutex::new(None), Condvar::new())))
}

pub fn attach_registry(registry: PluginUiRegistry) {
    let state = shared_state().clone();
    if let Ok(mut guard) = state.0.lock() {
        *guard = registry.current_native_cursors();
        state.1.notify_all();
    }

    #[cfg(windows)]
    if !WATCHER_STARTED.swap(true, Ordering::SeqCst) {
        win::spawn_watcher(state.clone(), &MAIN_HWND);
    }

    let mut rx = registry.subscribe_native_cursors();
    tauri::async_runtime::spawn(async move {
        loop {
            if rx.changed().await.is_err() {
                break;
            }
            let next = rx.borrow().clone();
            if let Ok(mut guard) = state.0.lock() {
                *guard = next;
                state.1.notify_all();
            }
        }
    });
}

pub fn set_main_hwnd(hwnd: isize) {
    MAIN_HWND.store(hwnd, Ordering::Release);
    shared_state().1.notify_all();
}

pub fn restore_system_cursors() {
    #[cfg(windows)]
    win::restore_system_cursors_now();
    shared_state().1.notify_all();
}

pub fn wake_watcher() {
    shared_state().1.notify_all();
}
