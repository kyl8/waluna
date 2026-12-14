use std::{
    collections::BTreeMap,
    ffi::{c_char, c_int, c_void, CStr, CString},
    path::PathBuf,
    ptr,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{ipc::Response, AppHandle, Manager, Runtime, Url, WebviewWindow};

use crate::DesktopState;

#[cfg(windows)]
mod shared_frame;

type Handle = *mut c_void;
type Render = *mut c_void;

#[repr(C)]
struct RenderParam(c_int, *mut c_void);

#[repr(C)]
struct Event {
    id: c_int,
    error: c_int,
    reply_userdata: u64,
    data: *const c_void,
}

#[repr(C)]
struct EndFile {
    reason: c_int,
    error: c_int,
}

struct Api {
    create: unsafe extern "C" fn() -> Handle,
    initialize: unsafe extern "C" fn(Handle) -> c_int,
    destroy: unsafe extern "C" fn(Handle),
    option: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    set: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    get: unsafe extern "C" fn(Handle, *const c_char) -> *mut c_char,
    free: unsafe extern "C" fn(*mut c_void),
    command: unsafe extern "C" fn(Handle, *const *const c_char) -> c_int,
    wait_event: unsafe extern "C" fn(Handle, f64) -> *const Event,
    render_create: unsafe extern "C" fn(*mut Render, Handle, *mut RenderParam) -> c_int,
    render_update: unsafe extern "C" fn(Render) -> u64,
    render_callback:
        unsafe extern "C" fn(Render, Option<unsafe extern "C" fn(*mut c_void)>, *mut c_void),
    render_frame: unsafe extern "C" fn(Render, *mut RenderParam) -> c_int,
    render_free: unsafe extern "C" fn(Render),
    _library: libloading::Library,
}

impl Api {
    fn load(paths: &[PathBuf]) -> Result<Self, String> {
        let mut found = None;
        for path in paths
            .iter()
            .filter(|path| path.is_absolute() && path.is_file())
        {
            // Load only the configured absolute path or a shipped library.
            if let Ok(library) = unsafe { libloading::Library::new(path) } {
                found = Some(library);
                break;
            }
        }
        let library = found.ok_or(
            "libmpv indisponível. Instale o runtime do Waluna ou configure WALUNA_LIBMPV.",
        )?;
        // Resolve each symbol before retaining the library with its function pointers.
        macro_rules! load {
            ($name:literal) => {
                unsafe { library.get(concat!($name, "\0").as_bytes()) }
                    .map(|value| *value)
                    .map_err(|_| format!("libmpv incompatível: {}", $name))?
            };
        }
        Ok(Self {
            create: load!("mpv_create"),
            initialize: load!("mpv_initialize"),
            destroy: load!("mpv_terminate_destroy"),
            option: load!("mpv_set_option_string"),
            set: load!("mpv_set_property_string"),
            get: load!("mpv_get_property_string"),
            free: load!("mpv_free"),
            command: load!("mpv_command"),
            wait_event: load!("mpv_wait_event"),
            render_create: load!("mpv_render_context_create"),
            render_update: load!("mpv_render_context_update"),
            render_callback: load!("mpv_render_context_set_update_callback"),
            render_frame: load!("mpv_render_context_render"),
            render_free: load!("mpv_render_context_free"),
            _library: library,
        })
    }
}

// shortcut: fixed 720p software frames for the WebView; upgrade with a GPU-backed surface.
const WIDTH: usize = 1280;
const HEIGHT: usize = 720;
const STRIDE: usize = WIDTH * 4;
const FRAME_BYTES: usize = STRIDE * HEIGHT;

#[cfg(not(windows))]
type SharedFrame = ();
#[cfg(windows)]
use shared_frame::SharedFrame;

#[derive(Clone)]
#[repr(C, align(64))]
struct Aligned([u8; 64]);

struct Player {
    api: Api,
    handle: Handle,
    render: Render,
    pixels: Vec<Aligned>,
    shared_frame: Option<SharedFrame>,
    frame_signal: Box<mpsc::SyncSender<()>>,
    frame_ready: Arc<Mutex<mpsc::Receiver<()>>>,
    loaded: bool,
    chapters_sent: bool,
    ended: bool,
    error: Option<String>,
}

// The software renderer has no thread-bound GL context. The mutex serializes
// all calls, including event reads and freeing the render context.
unsafe impl Send for Player {}

unsafe extern "C" fn notify_frame(data: *mut c_void) {
    // The render context is freed before the boxed sender is dropped.
    let signal = unsafe { &*data.cast::<mpsc::SyncSender<()>>() };
    let _ = signal.try_send(());
}

impl Player {
    fn new(
        paths: &[PathBuf],
        url: &Url,
        start: f64,
        autoplay: bool,
        shared_frame: Option<SharedFrame>,
    ) -> Result<Self, String> {
        let api = Api::load(paths)?;
        let handle = unsafe { (api.create)() };
        if handle.is_null() {
            return Err("Não foi possível criar o player libmpv.".into());
        }
        let (frame_signal, frame_ready) = mpsc::sync_channel(1);
        let mut player = Self {
            api,
            handle,
            render: ptr::null_mut(),
            pixels: if shared_frame.is_none() {
                vec![Aligned([0; 64]); FRAME_BYTES / 64]
            } else {
                Vec::new()
            },
            shared_frame,
            frame_signal: Box::new(frame_signal),
            frame_ready: Arc::new(Mutex::new(frame_ready)),
            loaded: false,
            chapters_sent: false,
            ended: false,
            error: None,
        };
        for (key, value) in [
            ("config", "no"),
            ("vo", "libmpv"),
            ("osc", "no"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("autoload-files", "no"),
            ("demuxer-max-bytes", "32MiB"),
            ("demuxer-max-back-bytes", "8MiB"),
            ("demuxer-readahead-secs", "12"),
            ("network-timeout", "20"),
            ("keep-open", "yes"),
            ("idle", "yes"),
            ("pause", if autoplay { "no" } else { "yes" }),
        ] {
            let key = CString::new(key).unwrap();
            let value = CString::new(value).unwrap();
            check(unsafe { (player.api.option)(handle, key.as_ptr(), value.as_ptr()) })?;
        }
        check(unsafe { (player.api.initialize)(handle) })?;
        let mut params = [
            RenderParam(1, b"sw\0".as_ptr().cast_mut().cast()),
            RenderParam(0, ptr::null_mut()),
        ];
        check(unsafe {
            (player.api.render_create)(&mut player.render, handle, params.as_mut_ptr())
        })?;
        unsafe {
            (player.api.render_callback)(
                player.render,
                Some(notify_frame),
                (&mut *player.frame_signal as *mut mpsc::SyncSender<()>).cast(),
            );
        }
        let start = format!("start={}", start.max(0.0));
        player.command(&["loadfile", url.as_str(), "replace", "0", &start])?;
        Ok(player)
    }

    fn command(&self, args: &[&str]) -> Result<(), String> {
        let strings: Vec<_> = args
            .iter()
            .map(|s| CString::new(*s))
            .collect::<Result<_, _>>()
            .map_err(|_| "Comando de reprodução inválido.".to_string())?;
        let mut pointers: Vec<_> = strings.iter().map(|s| s.as_ptr()).collect();
        pointers.push(ptr::null());
        check(unsafe { (self.api.command)(self.handle, pointers.as_ptr()) })
    }

    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        let key = CString::new(key).map_err(|e| e.to_string())?;
        let value = CString::new(value).map_err(|e| e.to_string())?;
        check(unsafe { (self.api.set)(self.handle, key.as_ptr(), value.as_ptr()) })
    }

    fn get(&self, key: &str) -> Option<String> {
        let key = CString::new(key).ok()?;
        let value = unsafe { (self.api.get)(self.handle, key.as_ptr()) };
        if value.is_null() {
            return None;
        }
        let result = unsafe { CStr::from_ptr(value) }
            .to_string_lossy()
            .into_owned();
        unsafe { (self.api.free)(value.cast()) };
        Some(result)
    }

    fn state(&mut self, include_tracks: bool, include_stats: bool) -> Snapshot {
        loop {
            let Some(event) = (unsafe { (self.api.wait_event)(self.handle, 0.0).as_ref() }) else {
                break;
            };
            match event.id {
                0 => break,
                8 => {
                    self.loaded = true;
                    self.chapters_sent = false;
                }
                7 => {
                    if let Some(end) = unsafe { event.data.cast::<EndFile>().as_ref() } {
                        if end.reason == 4 {
                            self.error = Some(format!(
                                "A libmpv não conseguiu reproduzir a mídia ({}).",
                                end.error
                            ));
                        }
                        if end.reason == 0 {
                            self.ended = true;
                        }
                    }
                }
                _ => {}
            }
        }
        let include_chapters = include_tracks && self.loaded && !self.chapters_sent;
        self.chapters_sent |= include_chapters;
        let flag = |key| self.get(key).is_some_and(|value| value == "yes");
        let number = |key| {
            self.get(key)
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|n| n.is_finite())
                .unwrap_or(0.0)
        };
        let tracks = include_tracks.then(|| {
            let count = (number("track-list/count") as usize).min(128);
            (0..count)
                .filter_map(|index| {
                    let property = |name| self.get(&format!("track-list/{index}/{name}"));
                    let kind = property("type")?;
                    if kind != "audio" && kind != "sub" && kind != "video" {
                        return None;
                    }
                    let id = property("id")?;
                    let language = property("lang").unwrap_or_default();
                    let label = property("title")
                        .filter(|value| !value.trim().is_empty())
                        .or_else(|| {
                            if kind == "video" {
                                property("demux-h")
                                    .and_then(|value| value.parse::<u32>().ok())
                                    .filter(|&height| height > 0)
                                    .map(|height| format!("{height}p"))
                            } else {
                                None
                            }
                        })
                        .unwrap_or_default();
                    Some(Track {
                        id,
                        kind,
                        label,
                        language,
                        codec: property("codec").unwrap_or_default(),
                        selected: property("selected").as_deref() == Some("yes"),
                    })
                })
                .collect()
        });
        let chapters = if include_chapters {
            let count = (number("chapter-list/count") as usize).min(128);
            Some(
                (0..count)
                    .filter_map(|index| {
                        let time: f64 = self
                            .get(&format!("chapter-list/{index}/time"))?
                            .parse()
                            .ok()?;
                        if !time.is_finite() || time < 0.0 {
                            return None;
                        }
                        Some(Chapter {
                            time,
                            title: self.get(&format!("chapter-list/{index}/title")),
                        })
                    })
                    .collect(),
            )
        } else {
            None
        };
        let stats = (include_stats && self.loaded).then(|| {
            let value = |key| {
                self.get(key)
                    .and_then(|n| n.parse::<f64>().ok())
                    .filter(|n| n.is_finite() && *n >= 0.0)
            };
            MpvStats {
                video_codec: self.get("video-codec"),
                audio_codec: self.get("audio-codec-name"),
                resolution: self
                    .get("width")
                    .zip(self.get("height"))
                    .map(|(w, h)| format!("{w}×{h}")),
                source_fps: value("container-fps"),
                vo_drops: value("frame-drop-count"),
                decoder_drops: value("decoder-frame-drop-count"),
                buffer_seconds: value("demuxer-cache-duration"),
                buffer_bytes: value("demuxer-cache-state/total-bytes")
                    .or_else(|| value("demuxer-cache-state/fw-bytes")),
                input_bytes_per_second: value("demuxer-cache-state/raw-input-rate")
                    .or_else(|| value("cache-speed")),
                hardware_decoder: self.get("hwdec-current"),
                shared_frames: self.shared_frame.is_some(),
                details: DIAGNOSTIC_PROPERTIES
                    .iter()
                    .filter_map(|&key| {
                        self.get(key)
                            .filter(|value| !value.is_empty())
                            .map(|value| (key, value))
                    })
                    .collect(),
            }
        });
        Snapshot {
            loaded: self.loaded,
            ended: self.ended || flag("eof-reached"),
            paused: flag("pause"),
            buffering: flag("paused-for-cache"),
            muted: flag("mute"),
            time: number("time-pos"),
            duration: number("duration"),
            volume: number("volume") / 100.0,
            speed: number("speed"),
            tracks,
            chapters,
            stats,
            error: self.error.clone(),
        }
    }

    fn frame(&mut self, shared_ready: bool) -> Result<Vec<u8>, String> {
        if unsafe { (self.api.render_update)(self.render) } & 1 == 0 {
            return Ok(Vec::new());
        }
        let mut size = [WIDTH as c_int, HEIGHT as c_int];
        let mut stride = STRIDE;
        let mut block: c_int = 0;
        let buffer = self.pixels.as_mut_ptr().cast::<u8>();
        #[cfg(windows)]
        let buffer = self.shared_frame.as_ref().map_or(buffer, SharedFrame::ptr);
        let mut params = [
            RenderParam(12, (&mut block as *mut c_int).cast()),
            RenderParam(17, size.as_mut_ptr().cast()),
            RenderParam(18, b"rgb0\0".as_ptr().cast_mut().cast()),
            RenderParam(19, (&mut stride as *mut usize).cast()),
            RenderParam(20, buffer.cast()),
            RenderParam(0, ptr::null_mut()),
        ];
        check(unsafe { (self.api.render_frame)(self.render, params.as_mut_ptr()) })?;
        // rgb0's padding is not alpha. Both the shared view and fallback are 64-byte aligned.
        let pixels =
            unsafe { std::slice::from_raw_parts_mut(buffer.cast::<u128>(), FRAME_BYTES / 16) };
        let alpha = u128::from_ne_bytes([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
        for block in pixels {
            *block |= alpha;
        }
        if shared_ready && self.shared_frame.is_some() {
            Ok(vec![1])
        } else {
            Ok(unsafe { std::slice::from_raw_parts(buffer, FRAME_BYTES) }.to_vec())
        }
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        unsafe {
            if !self.render.is_null() {
                (self.api.render_callback)(self.render, None, ptr::null_mut());
                (self.api.render_free)(self.render);
            }
            (self.api.destroy)(self.handle);
        }
    }
}

fn check(code: c_int) -> Result<(), String> {
    if code >= 0 {
        Ok(())
    } else {
        Err(format!("Falha na libmpv ({code})."))
    }
}

#[derive(Serialize)]
struct Track {
    id: String,
    kind: String,
    label: String,
    language: String,
    codec: String,
    selected: bool,
}

#[derive(Serialize)]
struct Chapter {
    time: f64,
    title: Option<String>,
}

// No file paths, headers, proxy URLs or access tokens leave this diagnostics snapshot.
const DIAGNOSTIC_PROPERTIES: &[&str] = &[
    "file-format",
    "file-size",
    "stream-pos",
    "seekable",
    "demuxer-cache-time",
    "demuxer-cache-state/fw-bytes",
    "demuxer-cache-state/eof-cached",
    "demuxer-cache-idle",
    "cache-buffering-state",
    "estimated-vf-fps",
    "current-tracks/video/codec-profile",
    "current-tracks/video/decoder",
    "video-bitrate",
    "video-params/pixelformat",
    "video-params/aspect",
    "video-params/colormatrix",
    "video-params/primaries",
    "video-params/gamma",
    "video-params/colorlevels",
    "video-params/sig-peak",
    "video-params/rotate",
    "audio-bitrate",
    "audio-params/samplerate",
    "audio-params/hr-channels",
    "audio-out-params/samplerate",
    "audio-out-params/hr-channels",
    "audio-params/format",
    "avsync",
    "total-avsync-change",
    "audio-delay",
    "sub-delay",
    "seeking",
    "mistimed-frame-count",
    "vo-delayed-frame-count",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MpvStats {
    video_codec: Option<String>,
    audio_codec: Option<String>,
    resolution: Option<String>,
    source_fps: Option<f64>,
    vo_drops: Option<f64>,
    decoder_drops: Option<f64>,
    buffer_seconds: Option<f64>,
    buffer_bytes: Option<f64>,
    input_bytes_per_second: Option<f64>,
    hardware_decoder: Option<String>,
    shared_frames: bool,
    details: BTreeMap<&'static str, String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    loaded: bool,
    ended: bool,
    paused: bool,
    buffering: bool,
    muted: bool,
    time: f64,
    duration: f64,
    volume: f64,
    speed: f64,
    tracks: Option<Vec<Track>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chapters: Option<Vec<Chapter>>,
    stats: Option<MpvStats>,
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub(crate) enum Control {
    Pause(bool),
    Mute(bool),
    Volume(f64),
    Speed(f64),
    Seek(f64),
    Audio(u32),
    Video(Option<u32>),
    Subtitle(Option<u32>),
    SubtitleScale(f64),
    SubtitlePosition(f64),
}

#[derive(Default)]
pub(crate) struct DesktopMpv {
    slot: Mutex<Option<(u64, u64, Player)>>,
    document: AtomicU64,
}

pub(crate) fn close_document<R: Runtime>(app: AppHandle<R>) {
    let previous = app
        .state::<DesktopMpv>()
        .document
        .fetch_add(1, Ordering::AcqRel);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DesktopMpv>();
        let player = state.slot.lock().ok().and_then(|mut slot| {
            if slot
                .as_ref()
                .is_some_and(|(_, document, _)| *document <= previous)
            {
                slot.take()
            } else {
                None
            }
        });
        drop(player);
    });
}

fn local_media_url(base: &str, raw: &str) -> Result<Url, String> {
    let base = Url::parse(base).map_err(|_| "Endereço do servidor inválido.")?;
    let mut url = Url::parse(raw).map_err(|_| "Endereço de mídia inválido.")?;
    let path = url
        .path()
        .strip_prefix("/api/")
        .unwrap_or_else(|| url.path().trim_start_matches('/'));
    let segments: Vec<_> = path.split('/').collect();
    // Accept original media and proxied upstream playlists, not Waluna's transcode endpoints.
    let allowed = match segments.as_slice() {
        ["stream"] => true,
        ["torrents", id, "stream", index] => !id.is_empty() && index.parse::<usize>().is_ok(),
        ["sources", id, "proxy", token] | ["sources", id, "proxy", token, "playlist.m3u8"] => {
            !id.is_empty() && !token.is_empty()
        }
        _ => false,
    };
    if base.origin() != url.origin()
        || url.scheme() != "http"
        || !allowed
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err("A libmpv aceita apenas URLs de mídia do servidor local do Waluna.".into());
    }
    match url.host_str() {
        Some("0.0.0.0") => url.set_host(Some("127.0.0.1")).map_err(|e| e.to_string())?,
        Some("[::]") => url.set_host(Some("[::1]")).map_err(|e| e.to_string())?,
        _ => {}
    }
    Ok(url)
}

fn api_url<R: Runtime>(app: &AppHandle<R>) -> Result<String, String> {
    app.state::<DesktopState>()
        .backend_info
        .lock()
        .ok()
        .and_then(|info| info.as_ref().map(|info| info.api_url.clone()))
        .ok_or_else(|| "Servidor local indisponível.".to_string())
}

fn assert_main<R: Runtime>(window: &WebviewWindow<R>) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Janela de reprodução inválida.".into())
    }
}

fn with_player<R: Runtime, T>(
    app: &AppHandle<R>,
    id: u64,
    f: impl FnOnce(&mut Player) -> Result<T, String>,
) -> Result<T, String> {
    let state = app.state::<DesktopMpv>();
    let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
    match &mut *slot {
        Some((active, _, player)) if *active == id => f(player),
        _ => Err("Sessão de reprodução encerrada.".into()),
    }
}

fn library_paths<R: Runtime>(app: &AppHandle<R>) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    paths.extend(std::env::var_os("WALUNA_LIBMPV").map(PathBuf::from));
    let names = if cfg!(target_os = "windows") {
        &["libmpv-2.dll"][..]
    } else if cfg!(target_os = "macos") {
        &["libmpv.2.dylib", "libmpv.dylib"][..]
    } else {
        &["libmpv.so.2", "libmpv.so"][..]
    };
    if let Some(dir) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(ToOwned::to_owned))
    {
        paths.extend(names.iter().map(|name| dir.join(name)));
    }
    if let Ok(dir) = app.path().resource_dir() {
        paths.extend(names.iter().map(|name| dir.join("mpv").join(name)));
    }
    if let Ok(dir) = app.path().app_local_data_dir() {
        paths.extend(names.iter().map(|name| dir.join("mpv").join(name)));
    }
    paths
}

pub(crate) fn runtime_available<R: Runtime>(app: &AppHandle<R>) -> bool {
    library_paths(app)
        .iter()
        .any(|path| path.is_absolute() && path.is_file())
}

#[tauri::command]
pub(crate) async fn waluna_mpv_open<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    url: String,
    start: f64,
    autoplay: bool,
) -> Result<(), String> {
    assert_main(&window)?;
    let url = local_media_url(&api_url(&app)?, &url)?;
    let paths = library_paths(&app);
    let document = app.state::<DesktopMpv>().document.load(Ordering::Acquire);
    #[cfg(windows)]
    let shared = shared_frame::open(&window, id).await;
    #[cfg(not(windows))]
    let shared = None;
    blocking(move || {
        let state = app.state::<DesktopMpv>();
        if state.document.load(Ordering::Acquire) != document {
            return Err("A tela de reprodução foi fechada.".into());
        }
        let previous = {
            let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
            slot.take()
        };
        drop(previous);

        let player = Player::new(&paths, &url, start, autoplay, shared)?;
        let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
        if state.document.load(Ordering::Acquire) != document {
            drop(slot);
            drop(player);
            return Err("A tela de reprodução foi fechada.".into());
        }
        *slot = Some((id, document, player));
        Ok(())
    })
    .await
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| "A tarefa da libmpv falhou.".to_string())?
}

#[tauri::command]
pub(crate) async fn waluna_mpv_frame<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    shared_ready: bool,
) -> Result<Response, String> {
    assert_main(&window)?;
    blocking(move || {
        let notification = with_player(&app, id, |player| Ok(Arc::clone(&player.frame_ready)))?;
        // Leave the player mutex free for pause, seek and volume while awaiting the next frame.
        if let Ok(receiver) = notification.lock() {
            let _ = receiver.recv_timeout(Duration::from_millis(7));
        }
        with_player(&app, id, |player| {
            player.frame(shared_ready).map(Response::new)
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn waluna_mpv_state<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    tracks: bool,
    stats: Option<bool>,
) -> Result<Snapshot, String> {
    assert_main(&window)?;
    blocking(move || {
        with_player(&app, id, |player| {
            Ok(player.state(tracks, stats.unwrap_or(false)))
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn waluna_mpv_control<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    control: Control,
) -> Result<(), String> {
    assert_main(&window)?;
    blocking(move || {
        with_player(&app, id, |player| match control {
            Control::Pause(v) => player.set("pause", if v { "yes" } else { "no" }),
            Control::Mute(v) => player.set("mute", if v { "yes" } else { "no" }),
            Control::Volume(v) => {
                player.set("volume", &(v.clamp(0.0, 1.0) * 100.0).to_string())?;
                if v > 0.0 && player.get("mute").as_deref() == Some("yes") {
                    player.set("mute", "no")?;
                }
                Ok(())
            }
            Control::Speed(v) => player.set("speed", &v.clamp(0.25, 3.0).to_string()),
            Control::Seek(v) => {
                player.command(&["seek", &v.max(0.0).to_string(), "absolute+exact"])
            }
            Control::Audio(v) => player.set("aid", &v.to_string()),
            Control::Video(v) => player.set(
                "vid",
                &v.map(|id| id.to_string()).unwrap_or_else(|| "auto".into()),
            ),
            Control::Subtitle(v) => player.set(
                "sid",
                &v.map(|id| id.to_string()).unwrap_or_else(|| "no".into()),
            ),
            Control::SubtitleScale(v) => player.set("sub-scale", &v.clamp(0.25, 3.0).to_string()),
            Control::SubtitlePosition(v) => {
                player.set("sub-pos", &v.clamp(65.0, 100.0).to_string())
            }
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn waluna_mpv_close<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
) -> Result<(), String> {
    assert_main(&window)?;
    blocking(move || {
        let state = app.state::<DesktopMpv>();
        let player = {
            let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
            if slot.as_ref().is_some_and(|(active, _, _)| *active == id) {
                slot.take()
            } else {
                None
            }
        };
        drop(player);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accepts_the_configured_server_and_media_routes() {
        let base = "http://127.0.0.1:8080";
        assert!(local_media_url(base, "http://127.0.0.1:8080/sources/example/proxy/key").is_ok());
        assert!(local_media_url(base, "http://127.0.0.1:8080/api/torrents/id/stream/2").is_ok());
        assert!(local_media_url(base, "http://127.0.0.1:8080/api/hls/playlist/id").is_err());
        assert!(local_media_url(
            base,
            "http://127.0.0.1:8080/sources/example/proxy/key/transcode.m3u8"
        )
        .is_err());
        assert!(local_media_url(base, "http://127.0.0.1:8081/stream").is_err());
        assert!(local_media_url(base, "file:///C:/video.mkv").is_err());
        assert!(local_media_url(base, "http://127.0.0.1:8080/settings").is_err());
    }

    #[test]
    fn decodes_a_real_media_fixture_when_configured() {
        let (Some(library), Ok(media)) = (
            std::env::var_os("WALUNA_LIBMPV"),
            std::env::var("WALUNA_MPV_TEST_URL"),
        ) else {
            return;
        };
        let mut player = Player::new(
            &[library.into()],
            &Url::parse(&media).unwrap(),
            0.0,
            true,
            None,
        )
        .unwrap();
        let start = std::time::Instant::now();
        let mut chapters_received = false;
        let expected_chapter = std::env::var("WALUNA_MPV_EXPECT_CHAPTER").ok();
        while start.elapsed().as_secs() < 10 {
            let state = player.state(true, true);
            assert!(state.error.is_none(), "{:?}", state.error);
            if let Some(chapters) = state.chapters {
                assert!(!chapters_received, "Chapters should be sent only once");
                chapters_received = true;
                if let Some(title) = expected_chapter.as_deref() {
                    assert!(chapters
                        .iter()
                        .any(|chapter| chapter.title.as_deref() == Some(title)));
                }
            }
            let frame = player.frame(false).unwrap();
            if state.loaded
                && state.duration > 0.0
                && frame
                    .chunks_exact(4)
                    .any(|pixel| pixel[0] != 0 || pixel[1] != 0 || pixel[2] != 0)
            {
                assert_eq!(frame.len(), FRAME_BYTES);
                let stats = state.stats.expect("Loaded video has a diagnostic snapshot");
                assert!(stats.video_codec.is_some());
                assert!(stats.resolution.is_some());
                assert!(stats.details.contains_key("file-format"));
                assert!(chapters_received);
                assert!(player.state(true, false).stats.is_none());
                player.set("pause", "yes").unwrap();
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        panic!("libmpv did not render a frame");
    }

    #[test]
    fn measures_render_cadence_and_reopens_when_configured() {
        let (Some(library), Ok(media)) = (
            std::env::var_os("WALUNA_LIBMPV"),
            std::env::var("WALUNA_MPV_BENCH_URL"),
        ) else {
            return;
        };
        let library = PathBuf::from(library);
        let media = Url::parse(&media).unwrap();
        for cycle in 1..=3 {
            let mut player =
                Player::new(std::slice::from_ref(&library), &media, 0.0, true, None).unwrap();
            let started = std::time::Instant::now();
            let mut sampled_at = None;
            let mut frames = 0_u32;
            let mut loaded = false;
            loop {
                if !loaded {
                    let state = player.state(false, false);
                    assert!(state.error.is_none(), "{:?}", state.error);
                    loaded = state.loaded;
                }
                let _ = player
                    .frame_ready
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_millis(25));
                if !player.frame(false).unwrap().is_empty() && loaded {
                    sampled_at.get_or_insert_with(std::time::Instant::now);
                    frames += 1;
                }
                if sampled_at.is_some_and(|at| at.elapsed().as_secs_f64() >= 3.0) {
                    break;
                }
                assert!(started.elapsed().as_secs() < 12, "fixture did not start");
            }
            let elapsed = sampled_at.unwrap().elapsed().as_secs_f64();
            let stats = player.state(false, true).stats.unwrap();
            eprintln!("cadence {cycle}: {:.2} renderer fps, source {:?}, VO drops {:?}, decoder drops {:?}",
                f64::from(frames) / elapsed, stats.source_fps, stats.vo_drops, stats.decoder_drops);
            assert!(frames > 30, "renderer did not produce a sustained stream");
            drop(player);
        }
    }
}
