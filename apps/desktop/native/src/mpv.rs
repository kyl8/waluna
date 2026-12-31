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
mod thumbs;
#[cfg(windows)]
mod win_surface;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum RenderMode {
    Wid,
    Shared,
    Ipc,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenResult {
    render_mode: RenderMode,
}

pub(super) type Handle = *mut c_void;
pub(super) type Render = *mut c_void;

#[repr(C)]
pub(super) struct RenderParam(pub(super) c_int, pub(super) *mut c_void);

#[repr(C)]
pub(super) struct Event {
    pub(super) id: c_int,
    error: c_int,
    reply_userdata: u64,
    data: *const c_void,
}

#[repr(C)]
struct EndFile {
    reason: c_int,
    error: c_int,
}

pub(super) struct Api {
    pub(super) create: unsafe extern "C" fn() -> Handle,
    pub(super) initialize: unsafe extern "C" fn(Handle) -> c_int,
    pub(super) destroy: unsafe extern "C" fn(Handle),
    pub(super) option: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    set: unsafe extern "C" fn(Handle, *const c_char, *const c_char) -> c_int,
    pub(super) get: unsafe extern "C" fn(Handle, *const c_char) -> *mut c_char,
    pub(super) free: unsafe extern "C" fn(*mut c_void),
    pub(super) command: unsafe extern "C" fn(Handle, *const *const c_char) -> c_int,
    pub(super) wait_event: unsafe extern "C" fn(Handle, f64) -> *const Event,
    pub(super) render_create: unsafe extern "C" fn(*mut Render, Handle, *mut RenderParam) -> c_int,
    pub(super) render_update: unsafe extern "C" fn(Render) -> u64,
    pub(super) render_callback:
        unsafe extern "C" fn(Render, Option<unsafe extern "C" fn(*mut c_void)>, *mut c_void),
    pub(super) render_frame: unsafe extern "C" fn(Render, *mut RenderParam) -> c_int,
    pub(super) render_free: unsafe extern "C" fn(Render),
    _library: libloading::Library,
}

impl Api {
    pub(super) fn load(paths: &[PathBuf]) -> Result<Self, String> {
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
#[cfg(windows)]
use win_surface::WinSurface;

#[derive(Clone)]
#[repr(C, align(64))]
struct Aligned([u8; 64]);

struct Player {
    api: Api,
    handle: Handle,
    render: Render,
    render_mode: RenderMode,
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
    #[cfg(windows)]
    fn new_wid(
        paths: &[PathBuf],
        url: &Url,
        start: f64,
        autoplay: bool,
        wid: i64,
    ) -> Result<Self, String> {
        let api = Api::load(paths)?;
        // SAFETY: mpv_create allocates a fresh libmpv client handle.
        let handle = unsafe { (api.create)() };
        if handle.is_null() {
            return Err("Não foi possível criar o player libmpv.".into());
        }
        let (frame_signal, frame_ready) = mpsc::sync_channel(1);
        let player = Self {
            api,
            handle,
            render: ptr::null_mut(),
            render_mode: RenderMode::Wid,
            pixels: Vec::new(),
            shared_frame: None,
            frame_signal: Box::new(frame_signal),
            frame_ready: Arc::new(Mutex::new(frame_ready)),
            loaded: false,
            chapters_sent: false,
            ended: false,
            error: None,
        };
        let wid_string = wid.to_string();
        for (key, value) in [
            ("config", "no"),
            ("wid", wid_string.as_str()),
            ("vo", "gpu"),
            ("profile", "fast"),
            ("gpu-api", "d3d11"),
            ("hwdec", "auto-safe"),
            ("keepaspect", "yes"),
            ("alang", "jpn,ja,por,pt-BR,pt,eng,en"),
            ("slang", "por,pt-BR,pt,pob,eng,en"),
            ("background-color", "#000000"),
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
            let key = CString::new(key).map_err(|err| err.to_string())?;
            let value = CString::new(value).map_err(|err| err.to_string())?;
            // SAFETY: handle is valid and both strings are NUL-terminated.
            check(unsafe { (player.api.option)(handle, key.as_ptr(), value.as_ptr()) })?;
        }
        // SAFETY: all pre-init options including wid/vo/gpu-api were set above.
        check(unsafe { (player.api.initialize)(handle) })?;
        let start = format!("start={}", start.max(0.0));
        player.command(&["loadfile", url.as_str(), "replace", "0", &start])?;
        Ok(player)
    }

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
        let render_mode = if shared_frame.is_some() {
            RenderMode::Shared
        } else {
            RenderMode::Ipc
        };
        let (frame_signal, frame_ready) = mpsc::sync_channel(1);
        let mut player = Self {
            api,
            handle,
            render: ptr::null_mut(),
            render_mode,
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
            ("hwdec", "auto-copy"),
            ("keepaspect", "yes"),
            ("alang", "jpn,ja,por,pt-BR,pt,eng,en"),
            ("slang", "por,pt-BR,pt,pob,eng,en"),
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
            let key = CString::new(key).map_err(|err| err.to_string())?;
            let value = CString::new(value).map_err(|err| err.to_string())?;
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
                    let label = if kind == "video" {
                        property("demux-h")
                            .and_then(|value| value.parse::<u32>().ok())
                            .filter(|&height| height > 0)
                            .map(|height| match height {
                                2000.. => format!("4K ({height}p)"),
                                1300..=1999 => format!("2K ({height}p)"),
                                _ => format!("{height}p"),
                            })
                            .or_else(|| property("title").filter(|value| !value.trim().is_empty()))
                            .unwrap_or_default()
                    } else {
                        property("title")
                            .filter(|value| !value.trim().is_empty())
                            .unwrap_or_default()
                    };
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
                render_mode: self.render_mode,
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
        let video_aspect = self
            .get("video-params/aspect")
            .and_then(|value| value.parse::<f64>().ok())
            .filter(|n| n.is_finite() && *n > 0.0);
        let time = number("time-pos");
        let duration = number("duration");
        let buffered_until = self
            .get("demuxer-cache-time")
            .and_then(|value| value.parse::<f64>().ok())
            .filter(|n| n.is_finite() && *n >= 0.0);
        let mut buffered_ranges: Vec<BufferedRange> = self
            .get("demuxer-cache-state/seekable-ranges")
            .and_then(|raw| serde_json::from_str::<Vec<BufferedRange>>(&raw).ok())
            .unwrap_or_default()
            .into_iter()
            .filter(|r| r.start.is_finite() && r.end.is_finite() && r.end > r.start)
            .take(16)
            .collect();
        if buffered_ranges.is_empty() {
            if let Some(until) = buffered_until.filter(|&until| until > time && until > 0.0) {
                buffered_ranges.push(BufferedRange {
                    start: 0.0,
                    end: if duration > 0.0 {
                        until.min(duration)
                    } else {
                        until
                    },
                });
            }
        }
        Snapshot {
            loaded: self.loaded,
            ended: self.ended || flag("eof-reached"),
            paused: flag("pause"),
            buffering: flag("paused-for-cache"),
            muted: flag("mute"),
            seekable: flag("seekable"),
            time,
            duration,
            buffered_until,
            buffered_ranges: (!buffered_ranges.is_empty()).then_some(buffered_ranges),
            volume: number("volume") / 100.0,
            speed: number("speed"),
            sub_delay: number("sub-delay"),
            render_mode: self.render_mode,
            video_aspect,
            tracks,
            chapters,
            stats,
            error: self.error.clone(),
        }
    }

    fn frame(&mut self, shared_ready: bool) -> Result<Vec<u8>, String> {
        if self.render.is_null() {
            return Ok(Vec::new());
        }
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

pub(super) fn check(code: c_int) -> Result<(), String> {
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
    render_mode: RenderMode,
    details: BTreeMap<&'static str, String>,
}

#[derive(Deserialize, Serialize)]
struct BufferedRange {
    start: f64,
    end: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    loaded: bool,
    ended: bool,
    paused: bool,
    buffering: bool,
    muted: bool,
    seekable: bool,
    time: f64,
    duration: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    buffered_until: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    buffered_ranges: Option<Vec<BufferedRange>>,
    volume: f64,
    speed: f64,
    sub_delay: f64,
    render_mode: RenderMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    video_aspect: Option<f64>,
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
    SubtitleDelay(f64),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ViewportRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(default)]
    min_x: Option<f64>,
    #[serde(default)]
    min_y: Option<f64>,
    #[serde(default)]
    max_x: Option<f64>,
    #[serde(default)]
    max_y: Option<f64>,
    #[serde(default)]
    radius: Option<f64>,
}

#[derive(Default)]
pub(crate) struct DesktopMpv {
    slot: Mutex<Option<(u64, u64, Player)>>,
    thumbs: Mutex<Option<Arc<thumbs::ThumbnailSession>>>,
    #[cfg(windows)]
    surface: Mutex<Option<WinSurface>>,
    document: AtomicU64,
}

#[cfg(windows)]
pub(crate) fn resize_surface<R: Runtime>(app: &AppHandle<R>, _width: u32, _height: u32) {
    if let Ok(guard) = app.state::<DesktopMpv>().surface.lock() {
        if let Some(surface) = guard.as_ref() {
            surface.sync();
        }
    }
}

#[cfg(not(windows))]
pub(crate) fn resize_surface<R: Runtime>(_app: &AppHandle<R>, _width: u32, _height: u32) {}

pub(crate) fn sync_surface<R: Runtime>(app: &AppHandle<R>) {
    resize_surface(app, 0, 0);
}

#[cfg(windows)]
pub(crate) fn hide_surface<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(guard) = app.state::<DesktopMpv>().surface.lock() {
        if let Some(surface) = guard.as_ref() {
            surface.hide();
        }
    }
}

#[cfg(not(windows))]
pub(crate) fn hide_surface<R: Runtime>(_app: &AppHandle<R>) {}

#[cfg(windows)]
pub(crate) fn destroy_surface<R: Runtime>(app: &AppHandle<R>) {
    let taken = app
        .state::<DesktopMpv>()
        .surface
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());
    drop(taken);
}

#[cfg(windows)]
pub(crate) fn attach_main_window<R: Runtime>(window: &WebviewWindow<R>) {
    win_surface::attach_main_window(window);
}

#[cfg(not(windows))]
pub(crate) fn attach_main_window<R: Runtime>(_window: &WebviewWindow<R>) {}

#[cfg(windows)]
pub(crate) fn set_fullscreen_active(active: bool) {
    win_surface::set_fullscreen_active(active);
}

#[cfg(not(windows))]
pub(crate) fn set_fullscreen_active(_active: bool) {}

#[cfg(windows)]
pub(crate) fn last_activation_was_click() -> bool {
    win_surface::last_activation_was_click()
}

#[cfg(not(windows))]
pub(crate) fn last_activation_was_click() -> bool {
    false
}

#[cfg(not(windows))]
pub(crate) fn destroy_surface<R: Runtime>(_app: &AppHandle<R>) {}

pub(crate) fn close_document<R: Runtime>(app: AppHandle<R>) {
    let previous = app
        .state::<DesktopMpv>()
        .document
        .fetch_add(1, Ordering::AcqRel);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<DesktopMpv>();
        let (player, empty_after) = match state.slot.lock() {
            Ok(mut slot) => {
                let taken = if slot
                    .as_ref()
                    .is_some_and(|(_, document, _)| *document <= previous)
                {
                    slot.take()
                } else {
                    None
                };
                (taken, slot.is_none())
            }
            Err(_) => (None, false),
        };
        drop(player);
        if empty_after {
            if let Ok(mut thumbs) = state.thumbs.lock() {
                if let Some(old) = thumbs.take() {
                    old.shutdown();
                }
            }
            hide_surface(&app);
        }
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

#[cfg(windows)]
fn force_software_render() -> bool {
    matches!(
        std::env::var("WALUNA_MPV_FORCE_SW")
            .ok()
            .as_deref()
            .map(str::trim),
        Some("1" | "true" | "TRUE" | "yes" | "YES")
    )
}

#[cfg(windows)]
async fn ensure_win_surface<R: Runtime>(
    window: &WebviewWindow<R>,
    app: &AppHandle<R>,
) -> Result<(i64, u32, u32), String> {
    let size = window.inner_size().unwrap_or(tauri::PhysicalSize {
        width: 1280,
        height: 720,
    });
    if let Ok(guard) = app.state::<DesktopMpv>().surface.lock() {
        if let Some(surface) = guard.as_ref().filter(|s| s.is_valid()) {
            return Ok((surface.wid(), size.width, size.height));
        }
    }
    let window_clone = window.clone();
    let surface = blocking(move || WinSurface::create(&window_clone)).await?;
    let wid = surface.wid();
    let desktop_mpv = app.state::<DesktopMpv>();
    let mut guard = desktop_mpv
        .surface
        .lock()
        .map_err(|_| "Superfície de vídeo indisponível.".to_string())?;
    *guard = Some(surface);
    Ok((wid, size.width, size.height))
}

#[tauri::command]
pub(crate) async fn waluna_mpv_open<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    url: String,
    start: f64,
    autoplay: bool,
    prefer_shared: Option<bool>,
) -> Result<OpenResult, String> {
    assert_main(&window)?;
    let url = local_media_url(&api_url(&app)?, &url)?;
    let paths = library_paths(&app);
    let document = app.state::<DesktopMpv>().document.load(Ordering::Acquire);
    let prefer_shared = prefer_shared.unwrap_or(false);

    // Initialize the standby thumbnail libmpv instance in parallel right away,
    // holding `loadfile` until the main player caches the header/Cues (or user hovers).
    if let Ok(mut thumbs) = app.state::<DesktopMpv>().thumbs.lock() {
        let session = Arc::new(thumbs::ThumbnailSession::new(
            id,
            url.to_string(),
            paths.clone(),
            start,
        ));
        session.spawn_standby();
        if let Some(old) = thumbs.replace(session) {
            old.shutdown();
        }
    }

    #[cfg(windows)]
    if prefer_shared || force_software_render() {
        // Screen-share / software mode renders frames directly inside the main
        // WebView2 HWND via shared memory so Chrome / Google Meet / Discord
        // capture video + subtitles without the black-screen Win32 overlay gap.
        hide_surface(&app);
    } else {
        match ensure_win_surface(&window, &app).await {
            Ok((wid, _width, _height)) => {
                if let Ok(guard) = app.state::<DesktopMpv>().surface.lock() {
                    if let Some(surface) = guard.as_ref() {
                        surface.show_on_window(&window);
                    }
                }
                let app_for_wid = app.clone();
                let paths_for_wid = paths.clone();
                let url_for_wid = url.clone();
                let wid_attempt = blocking(move || {
                    let state = app_for_wid.state::<DesktopMpv>();
                    if state.document.load(Ordering::Acquire) != document {
                        hide_surface(&app_for_wid);
                        return Err("A tela de reprodução foi fechada.".into());
                    }
                    let previous = {
                        let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
                        slot.take()
                    };
                    drop(previous);

                    let player =
                        Player::new_wid(&paths_for_wid, &url_for_wid, start, autoplay, wid)?;
                    let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
                    if state.document.load(Ordering::Acquire) != document {
                        drop(slot);
                        drop(player);
                        hide_surface(&app_for_wid);
                        return Err("A tela de reprodução foi fechada.".into());
                    }
                    *slot = Some((id, document, player));
                    Ok(OpenResult {
                        render_mode: RenderMode::Wid,
                    })
                })
                .await;

                match wid_attempt {
                    Ok(result) => {
                        sync_surface(&app);
                        crate::set_webview_low_memory(&window, false);
                        return Ok(result);
                    }
                    Err(err) => {
                        hide_surface(&app);
                        if app.state::<DesktopMpv>().document.load(Ordering::Acquire) != document {
                            return Err(err);
                        }
                        tracing::warn!(
                            error = %err,
                            "Native wid GPU initialization failed; falling back to software libmpv"
                        );
                    }
                }
            }
            Err(err) => {
                tracing::warn!(
                    error = %err,
                    "Failed to create native Win32 surface; falling back to software libmpv"
                );
            }
        }
    }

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
        let render_mode = player.render_mode;
        let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
        if state.document.load(Ordering::Acquire) != document {
            drop(slot);
            drop(player);
            return Err("A tela de reprodução foi fechada.".into());
        }
        *slot = Some((id, document, player));
        Ok(OpenResult { render_mode })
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
        let snapshot = with_player(&app, id, |player| {
            Ok(player.state(tracks, stats.unwrap_or(false)))
        })?;
        if snapshot.loaded {
            if let Ok(guard) = app.state::<DesktopMpv>().thumbs.lock() {
                if let Some(session) = guard.as_ref().filter(|s| s.id() == id) {
                    let ranges: Vec<(f64, f64)> = snapshot
                        .buffered_ranges
                        .as_deref()
                        .unwrap_or(&[])
                        .iter()
                        .map(|r| (r.start, r.end))
                        .collect();
                    session.update_playback_state(
                        snapshot.loaded,
                        snapshot.time,
                        snapshot.duration,
                        (!ranges.is_empty()).then_some(ranges.as_slice()),
                    );
                }
            }
        }
        Ok(snapshot)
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
            Control::SubtitleDelay(v) => {
                let clamped = v.clamp(-60.0, 60.0);
                player.set("sub-delay", &format!("{clamped:.2}"))
            }
        })
    })
    .await
}

#[tauri::command]
pub(crate) fn waluna_mpv_set_viewport<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    rect: Option<ViewportRect>,
) -> Result<(), String> {
    assert_main(&window)?;
    #[cfg(windows)]
    {
        let scale = window.scale_factor().unwrap_or(1.0);
        let physical = rect.and_then(|r| {
            if !r.x.is_finite()
                || !r.y.is_finite()
                || !r.width.is_finite()
                || !r.height.is_finite()
                || r.width <= 0.0
                || r.height <= 0.0
            {
                return None;
            }
            let x = (r.x * scale).round() as i32;
            let y = (r.y * scale).round() as i32;
            let width = (r.width * scale).round().max(1.0) as i32;
            let height = (r.height * scale).round().max(1.0) as i32;
            let min_x = r
                .min_x
                .filter(|v| v.is_finite())
                .map(|v| (v * scale).round() as i32)
                .unwrap_or(0);
            let min_y = r
                .min_y
                .filter(|v| v.is_finite())
                .map(|v| (v * scale).round() as i32)
                .unwrap_or(0);
            let max_x = r
                .max_x
                .filter(|v| v.is_finite())
                .map(|v| (v * scale).round() as i32)
                .unwrap_or(i32::MAX / 2);
            let max_y = r
                .max_y
                .filter(|v| v.is_finite())
                .map(|v| (v * scale).round() as i32)
                .unwrap_or(i32::MAX / 2);
            let radius_px = (r.radius.filter(|v| v.is_finite()).unwrap_or(8.0) * scale)
                .round()
                .max(0.0) as i32;
            Some(win_surface::SurfaceViewport {
                x,
                y,
                width,
                height,
                min_x,
                min_y,
                max_x,
                max_y,
                radius_px,
            })
        });
        if let Ok(guard) = app.state::<DesktopMpv>().surface.lock() {
            if let Some(surface) = guard.as_ref() {
                surface.set_viewport(physical, scale);
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (app, rect);
    }
    Ok(())
}

fn sanitize_screenshot_stem(title: Option<&str>) -> String {
    let raw = title.unwrap_or("waluna").trim();
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        "waluna".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

#[tauri::command]
pub(crate) async fn waluna_mpv_screenshot<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    title: Option<String>,
    time_seconds: Option<f64>,
) -> Result<String, String> {
    assert_main(&window)?;
    let base_dir = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().download_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|err| format!("Diretório de capturas indisponível: {err}"))?
        .join("Waluna");
    std::fs::create_dir_all(&base_dir)
        .map_err(|err| format!("Falha ao preparar pasta de capturas: {err}"))?;
    let stem = sanitize_screenshot_stem(title.as_deref());
    let secs = time_seconds
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| v.floor() as u64)
        .unwrap_or(0);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let file_path = base_dir.join(format!("{stem}-{secs}s-{stamp}.png"));
    let path_str = file_path.to_string_lossy().to_string();
    let path_for_cmd = path_str.clone();
    blocking(move || {
        with_player(&app, id, |player| {
            player.command(&["screenshot-to-file", &path_for_cmd, "subtitles"])
        })
    })
    .await?;
    Ok(path_str)
}

#[tauri::command]
pub(crate) async fn waluna_mpv_thumb<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
    id: u64,
    time: f64,
) -> Result<Response, String> {
    assert_main(&window)?;
    let session = {
        let state = app.state::<DesktopMpv>();
        let guard = state
            .thumbs
            .lock()
            .map_err(|_| "Miniaturas indisponíveis.".to_string())?;
        guard
            .as_ref()
            .filter(|session| session.id() == id)
            .cloned()
    };
    let Some(session) = session else {
        return Ok(Response::new(Vec::new()));
    };
    let bytes = blocking(move || Ok(session.request(time))).await?;
    Ok(Response::new(bytes))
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
        if let Ok(mut thumbs) = state.thumbs.lock() {
            if thumbs.as_ref().is_some_and(|session| session.id() == id) {
                if let Some(old) = thumbs.take() {
                    old.shutdown();
                }
            }
        }
        let (player, empty_after) = {
            let mut slot = state.slot.lock().map_err(|_| "Player indisponível.")?;
            let taken = if slot.as_ref().is_some_and(|(active, _, _)| *active == id) {
                slot.take()
            } else {
                None
            };
            (taken, slot.is_none())
        };
        drop(player);
        if empty_after {
            if let Ok(mut thumbs) = state.thumbs.lock() {
                if let Some(old) = thumbs.take() {
                    old.shutdown();
                }
            }
            hide_surface(&app);
            if let Some(main_win) = app.get_webview_window("main") {
                crate::set_webview_low_memory(&main_win, false);
            }
        }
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
