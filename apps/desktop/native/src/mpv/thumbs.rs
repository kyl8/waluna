use std::{
    collections::{HashMap, VecDeque},
    ffi::{c_int, c_void, CStr, CString},
    path::PathBuf,
    ptr,
    sync::{mpsc, Arc, Condvar, Mutex},
    time::{Duration, Instant},
};

use super::{check, Api, Handle, Render, RenderParam};

const MAX_THUMB_WIDTH: usize = 208;
const MAX_THUMB_HEIGHT: usize = 120;
const MAX_CACHE_ENTRIES: usize = 64;
const MAX_BG_PRECACHE_PER_WINDOW: usize = 24;
const BG_PRECACHE_PACE: Duration = Duration::from_millis(80);
const WORKER_IDLE_TIMEOUT: Duration = Duration::from_secs(180);
const OPEN_TIMEOUT: Duration = Duration::from_secs(25);
const SEEK_TIMEOUT: Duration = Duration::from_secs(6);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(12);

const MPV_EVENT_SHUTDOWN: c_int = 1;
const MPV_EVENT_END_FILE: c_int = 7;
const MPV_EVENT_FILE_LOADED: c_int = 8;
const MPV_EVENT_PLAYBACK_RESTART: c_int = 21;

struct ThumbRequest {
    bucket: u32,
    time: f64,
    reply: mpsc::SyncSender<Vec<u8>>,
}

#[derive(Default)]
struct WorkerQueue {
    pending: Option<ThumbRequest>,
    media_ready: bool,
    current_time: f64,
    duration: f64,
    buffered_ranges: Vec<(f64, f64)>,
    shutdown: bool,
}

struct SharedWorkerState {
    mutex: Mutex<WorkerQueue>,
    condvar: Condvar,
}

impl SharedWorkerState {
    fn new() -> Self {
        Self {
            mutex: Mutex::new(WorkerQueue::default()),
            condvar: Condvar::new(),
        }
    }

    fn is_shutdown(&self) -> bool {
        self.mutex
            .lock()
            .map(|queue| queue.shutdown)
            .unwrap_or(true)
    }

    fn has_pending_request(&self) -> bool {
        self.mutex
            .lock()
            .map(|queue| queue.shutdown || queue.pending.is_some())
            .unwrap_or(true)
    }

    fn superseded_by_distant_request(&self, current_bucket: u32, elapsed: Duration) -> bool {
        self.mutex
            .lock()
            .map(|queue| {
                if queue.shutdown {
                    return true;
                }
                // Let fast cached seeks (<350ms) finish and deliver a frame instead of
                // thrashing on small mouse movements; only abort slow remote seeks when
                // the user jumped far across the timeline.
                elapsed >= Duration::from_millis(350)
                    && queue
                        .pending
                        .as_ref()
                        .is_some_and(|next| next.bucket.abs_diff(current_bucket) >= 16)
            })
            .unwrap_or(true)
    }
}

#[derive(Default)]
struct ThumbCache {
    entries: HashMap<u32, Vec<u8>>,
    order: VecDeque<u32>,
}

impl ThumbCache {
    fn contains(&self, bucket: u32) -> bool {
        self.entries.contains_key(&bucket)
    }

    fn get(&self, bucket: u32) -> Option<Vec<u8>> {
        self.entries.get(&bucket).cloned()
    }

    fn insert(&mut self, bucket: u32, data: Vec<u8>) {
        if self.entries.contains_key(&bucket) {
            self.entries.insert(bucket, data);
            return;
        }
        while self.order.len() >= MAX_CACHE_ENTRIES {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            }
        }
        self.order.push_back(bucket);
        self.entries.insert(bucket, data);
    }
}

pub(super) struct ThumbnailSession {
    id: u64,
    url: String,
    paths: Vec<PathBuf>,
    initial_start: f64,
    cache: Arc<Mutex<ThumbCache>>,
    shared: Arc<SharedWorkerState>,
    worker_started: Mutex<bool>,
}

impl ThumbnailSession {
    pub(super) fn new(id: u64, url: String, paths: Vec<PathBuf>, initial_start: f64) -> Self {
        Self {
            id,
            url,
            paths,
            initial_start: if initial_start.is_finite() && initial_start > 0.0 {
                initial_start
            } else {
                0.0
            },
            cache: Arc::new(Mutex::new(ThumbCache::default())),
            shared: Arc::new(SharedWorkerState::new()),
            worker_started: Mutex::new(false),
        }
    }

    pub(super) fn id(&self) -> u64 {
        self.id
    }

    /// Spawns the worker thread so `ThumbMpv::open` initializes in parallel with
    /// the main player without issuing any HTTP/stream reads until `media_ready`
    /// or an explicit user hover arrives.
    pub(super) fn spawn_standby(&self) {
        self.ensure_worker();
    }

    pub(super) fn update_playback_state(
        &self,
        loaded: bool,
        current_time: f64,
        duration: f64,
        buffered_ranges: Option<&[(f64, f64)]>,
    ) {
        if !loaded {
            return;
        }
        self.ensure_worker();
        if let Ok(mut queue) = self.shared.mutex.lock() {
            if queue.shutdown {
                return;
            }
            let became_ready = !queue.media_ready;
            queue.media_ready = true;
            if current_time.is_finite() && current_time >= 0.0 {
                queue.current_time = current_time;
            }
            if duration.is_finite() && duration > 0.0 {
                queue.duration = duration;
            }
            let ranges_changed = match buffered_ranges {
                Some(ranges) => {
                    let changed = queue.buffered_ranges.len() != ranges.len()
                        || queue
                            .buffered_ranges
                            .iter()
                            .zip(ranges.iter())
                            .any(|((a0, a1), (b0, b1))| {
                                (a0 - b0).abs() > 2.0 || (a1 - b1).abs() > 2.0
                            });
                    if changed {
                        queue.buffered_ranges.clear();
                        queue.buffered_ranges.extend_from_slice(ranges);
                    }
                    changed
                }
                None => false,
            };
            if became_ready || ranges_changed {
                self.shared.condvar.notify_one();
            }
        }
    }

    fn ensure_worker(&self) {
        let Ok(mut started) = self.worker_started.lock() else {
            return;
        };
        if *started {
            return;
        }
        *started = true;
        let paths = self.paths.clone();
        let url = self.url.clone();
        let initial_start = self.initial_start;
        let shared = Arc::clone(&self.shared);
        let cache = Arc::clone(&self.cache);
        let _ = std::thread::Builder::new()
            .name(format!("waluna-mpv-thumbs-{}", self.id))
            .spawn(move || run_worker(paths, url, initial_start, shared, cache));
    }

    pub(super) fn request(&self, time_seconds: f64) -> Vec<u8> {
        let time = if time_seconds.is_finite() && time_seconds >= 0.0 {
            time_seconds
        } else {
            0.0
        };
        let bucket = time.round() as u32;
        if let Ok(cache) = self.cache.lock() {
            if let Some(hit) = cache.get(bucket) {
                return hit;
            }
        }
        if self.shared.is_shutdown() {
            return Vec::new();
        }
        self.ensure_worker();
        let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(1);
        if let Ok(mut queue) = self.shared.mutex.lock() {
            if queue.shutdown {
                return Vec::new();
            }
            // Supersede any queued hover request so fast scrubbing never backs up.
            queue.pending = Some(ThumbRequest {
                bucket,
                time,
                reply: tx,
            });
            self.shared.condvar.notify_one();
        } else {
            return Vec::new();
        }
        rx.recv_timeout(REQUEST_TIMEOUT).unwrap_or_default()
    }

    pub(super) fn shutdown(&self) {
        if let Ok(mut queue) = self.shared.mutex.lock() {
            queue.shutdown = true;
            queue.pending = None;
            self.shared.condvar.notify_all();
        }
        if let Ok(mut cache) = self.cache.lock() {
            cache.entries.clear();
            cache.order.clear();
        }
    }
}

impl Drop for ThumbnailSession {
    fn drop(&mut self) {
        self.shutdown();
    }
}

unsafe extern "C" fn notify_thumb_frame(data: *mut c_void) {
    // SAFETY: render context is freed before the boxed sender is dropped.
    let signal = unsafe { &*data.cast::<mpsc::SyncSender<()>>() };
    let _ = signal.try_send(());
}

struct ThumbMpv {
    api: Api,
    handle: Handle,
    render: Render,
    _frame_signal: Box<mpsc::SyncSender<()>>,
    frame_ready: mpsc::Receiver<()>,
    loaded: bool,
    aspect: f64,
    scratch: Vec<u8>,
}

impl ThumbMpv {
    fn open(paths: &[PathBuf]) -> Result<Self, String> {
        let api = Api::load(paths)?;
        // SAFETY: mpv_create allocates a new lightweight libmpv instance.
        let handle = unsafe { (api.create)() };
        if handle.is_null() {
            return Err("Falha ao criar worker de miniaturas libmpv.".into());
        }
        let (frame_signal, frame_ready) = mpsc::sync_channel(2);
        let mut mpv = Self {
            api,
            handle,
            render: ptr::null_mut(),
            _frame_signal: Box::new(frame_signal),
            frame_ready,
            loaded: false,
            aspect: 16.0 / 9.0,
            scratch: Vec::new(),
        };

        // Lightweight po5/thumbfast profile: no audio/subs, keyframe-only fast seeking,
        // fast lavc flags, small demuxer cache, software thumbnail render context.
        for (key, value) in [
            ("config", "no"),
            ("vo", "libmpv"),
            ("osc", "no"),
            ("osd-level", "0"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("autoload-files", "no"),
            ("aid", "no"),
            ("sid", "no"),
            ("sub-auto", "no"),
            ("audio-file-auto", "no"),
            ("pause", "yes"),
            ("keep-open", "yes"),
            ("idle", "yes"),
            ("hr-seek", "no"),
            ("hwdec", "no"),
            // Single-threaded lavc eliminates FFmpeg frame-threading delay (2-3 frames),
            // so libmpv outputs keyframe #1 immediately on packet #1 instead of scanning
            // across entire 5-10s GOPs just to flush a multi-thread decoder queue.
            ("vd-lavc-fast", "yes"),
            ("vd-lavc-skiploopfilter", "all"),
            ("vd-lavc-skipidct", "nonkey"),
            ("vd-lavc-threads", "1"),
            ("sws-fast", "yes"),
            ("sws-scaler", "fast-bilinear"),
            ("video-sync", "desync"),
            ("untimed", "yes"),
            ("cache-pause", "no"),
            ("cache-pause-initial", "no"),
            ("demuxer-hysteresis-secs", "0"),
            ("stream-lavf-o", "multiple_requests=1,reconnect=1,reconnect_streamed=1"),
            ("demuxer-lavf-o", "fflags=+fastseek"),
            ("demuxer-max-bytes", "12MiB"),
            ("demuxer-max-back-bytes", "4MiB"),
            ("demuxer-readahead-secs", "5"),
            ("demuxer-seekable-cache", "yes"),
            ("cache", "yes"),
            ("network-timeout", "20"),
        ] {
            let key = CString::new(key).map_err(|err| err.to_string())?;
            let value = CString::new(value).map_err(|err| err.to_string())?;
            // SAFETY: handle is valid and both strings are NUL-terminated.
            let _ = unsafe { (mpv.api.option)(handle, key.as_ptr(), value.as_ptr()) };
        }
        // SAFETY: initialize libmpv after options are configured.
        check(unsafe { (mpv.api.initialize)(handle) })?;
        let mut params = [
            RenderParam(1, b"sw\0".as_ptr().cast_mut().cast()),
            RenderParam(0, ptr::null_mut()),
        ];
        // SAFETY: sw render context has no GL dependency and runs on this worker thread.
        check(unsafe { (mpv.api.render_create)(&mut mpv.render, handle, params.as_mut_ptr()) })?;
        unsafe {
            (mpv.api.render_callback)(
                mpv.render,
                Some(notify_thumb_frame),
                (&*mpv._frame_signal as *const mpsc::SyncSender<()>)
                    .cast_mut()
                    .cast(),
            );
        }
        Ok(mpv)
    }

    fn command(&self, args: &[&str]) -> Result<(), String> {
        let strings: Vec<_> = args
            .iter()
            .map(|s| CString::new(*s))
            .collect::<Result<_, _>>()
            .map_err(|_| "Comando de miniatura inválido.".to_string())?;
        let mut pointers: Vec<_> = strings.iter().map(|s| s.as_ptr()).collect();
        pointers.push(ptr::null());
        // SAFETY: pointers is NUL-terminated and all CStrings live across the call.
        check(unsafe { (self.api.command)(self.handle, pointers.as_ptr()) })
    }

    fn get(&self, key: &str) -> Option<String> {
        let key = CString::new(key).ok()?;
        // SAFETY: handle is valid; returned pointer is freed with mpv_free.
        let raw = unsafe { (self.api.get)(self.handle, key.as_ptr()) };
        if raw.is_null() {
            return None;
        }
        let text = unsafe { CStr::from_ptr(raw) }.to_string_lossy().into_owned();
        unsafe { (self.api.free)(raw.cast()) };
        Some(text)
    }

    fn drain_frame_signals(&self) {
        while self.frame_ready.try_recv().is_ok() {}
    }

    fn load_media(&mut self, url: &str, start: f64, shared: &SharedWorkerState) -> bool {
        self.drain_frame_signals();
        let start_opt = format!("start={:.2}", start.max(0.0));
        if let Err(err) = self.command(&["loadfile", url, "replace", "0", &start_opt]) {
            tracing::warn!(error = %err, "Thumbnail worker failed to load media");
            return false;
        }
        let started = Instant::now();
        let deadline = started + OPEN_TIMEOUT;
        let mut file_loaded = false;
        let mut restarted_at: Option<Instant> = None;
        while Instant::now() < deadline {
            if shared.is_shutdown() {
                return false;
            }
            // Drain all queued startup events so FILE_LOADED / PLAYBACK_RESTART arrive promptly.
            let mut wait = 0.015;
            loop {
                // SAFETY: handle is valid and single-threaded inside this worker.
                let event_ptr = unsafe { (self.api.wait_event)(self.handle, wait) };
                wait = 0.0;
                if event_ptr.is_null() {
                    break;
                }
                let id = unsafe { (*event_ptr).id };
                if id == 0 {
                    break;
                }
                if id == MPV_EVENT_FILE_LOADED {
                    file_loaded = true;
                } else if id == MPV_EVENT_PLAYBACK_RESTART {
                    restarted_at.get_or_insert_with(Instant::now);
                } else if id == MPV_EVENT_SHUTDOWN || id == MPV_EVENT_END_FILE {
                    tracing::warn!(
                        event_id = id,
                        elapsed_ms = started.elapsed().as_millis() as u64,
                        "Thumbnail worker load_media ended prematurely"
                    );
                    return false;
                }
            }
            let updated = self.frame_ready.try_recv().is_ok()
                || unsafe { (self.api.render_update)(self.render) } & 1 != 0;
            if file_loaded
                && (updated
                    || restarted_at.is_some_and(|at| at.elapsed() >= Duration::from_millis(120)))
            {
                self.loaded = true;
                if let Some(aspect) = self
                    .get("video-params/aspect")
                    .and_then(|v| v.parse::<f64>().ok())
                    .filter(|v| v.is_finite() && *v > 0.2 && *v < 5.0)
                {
                    self.aspect = aspect;
                }
                tracing::info!(
                    elapsed_ms = started.elapsed().as_millis() as u64,
                    aspect = self.aspect,
                    updated,
                    "Thumbnail worker ready"
                );
                return true;
            }
        }
        tracing::warn!(
            file_loaded,
            elapsed_ms = started.elapsed().as_millis() as u64,
            "Thumbnail worker load_media timed out"
        );
        if file_loaded {
            self.loaded = true;
            return true;
        }
        false
    }

    fn drain_events(&self) {
        loop {
            // SAFETY: handle is valid and single-threaded inside this worker.
            let event_ptr = unsafe { (self.api.wait_event)(self.handle, 0.0) };
            if event_ptr.is_null() || unsafe { (*event_ptr).id } == 0 {
                break;
            }
        }
    }

    fn seek_and_render(
        &mut self,
        bucket: u32,
        time: f64,
        first_load: bool,
        background: bool,
        shared: &SharedWorkerState,
    ) -> Option<Vec<u8>> {
        let started = Instant::now();
        if !first_load {
            let prev_pos = self
                .get("time-pos")
                .and_then(|v| v.parse::<f64>().ok())
                .filter(|v| v.is_finite());
            // Drain any leftover events/render flags from the previous seek before issuing a new one.
            self.drain_events();
            self.drain_frame_signals();
            let _ = unsafe { (self.api.render_update)(self.render) };

            let target = format!("{:.2}", time.max(0.0));
            if self
                .command(&["seek", &target, "absolute+keyframes"])
                .is_err()
            {
                return None;
            }
            let deadline = started + if background {
                Duration::from_secs(2)
            } else {
                SEEK_TIMEOUT
            };
            let mut restarted_at: Option<Instant> = None;
            let mut got_new_frame = false;
            while Instant::now() < deadline {
                if background {
                    if shared.has_pending_request() {
                        return None;
                    }
                } else if shared.superseded_by_distant_request(bucket, started.elapsed()) {
                    return None;
                }
                let mut wait = 0.002;
                loop {
                    // SAFETY: handle is valid and owned exclusively by this worker thread.
                    let event_ptr = unsafe { (self.api.wait_event)(self.handle, wait) };
                    wait = 0.0;
                    if event_ptr.is_null() {
                        break;
                    }
                    let id = unsafe { (*event_ptr).id };
                    if id == 0 {
                        break;
                    }
                    if id == MPV_EVENT_PLAYBACK_RESTART {
                        restarted_at.get_or_insert_with(Instant::now);
                    } else if id == MPV_EVENT_SHUTDOWN {
                        return None;
                    }
                }
                let seeking = self.get("seeking").as_deref() == Some("yes");
                let updated = self.frame_ready.try_recv().is_ok()
                    || unsafe { (self.api.render_update)(self.render) } & 1 != 0;
                if updated {
                    got_new_frame = true;
                }
                if !seeking && restarted_at.is_some() {
                    if got_new_frame {
                        break;
                    }
                    // If the target lands on the exact same keyframe GOP as the previous seek,
                    // mpv emits PLAYBACK_RESTART without re-uploading a frame.
                    let cur_pos = self
                        .get("time-pos")
                        .and_then(|v| v.parse::<f64>().ok())
                        .filter(|v| v.is_finite());
                    let same_keyframe = match (prev_pos, cur_pos) {
                        (Some(prev), Some(cur)) => (prev - cur).abs() < 0.05,
                        _ => false,
                    };
                    if same_keyframe
                        && restarted_at
                            .is_some_and(|at| at.elapsed() >= Duration::from_millis(10))
                    {
                        got_new_frame = true;
                        break;
                    }
                }
            }
            if !got_new_frame {
                if !background {
                    tracing::debug!(
                        target_time = time,
                        elapsed_ms = started.elapsed().as_millis() as u64,
                        "Thumbnail seek timed out without fresh frame"
                    );
                }
                return None;
            }
            tracing::debug!(
                target_time = time,
                cur_pos = self.get("time-pos").unwrap_or_default(),
                elapsed_ms = started.elapsed().as_millis() as u64,
                background,
                "Thumbnail seek rendered"
            );
        }
        if shared.is_shutdown() || (background && shared.has_pending_request()) {
            return None;
        }
        self.render_current()
    }

    fn render_current(&mut self) -> Option<Vec<u8>> {
        if self.render.is_null() {
            return None;
        }
        let (width, height) = compute_thumb_dimensions(self.aspect);
        let stride = width * 4;
        let byte_len = stride * height;
        if self.scratch.len() != byte_len {
            self.scratch.resize(byte_len, 0);
        }
        let mut size = [width as c_int, height as c_int];
        let mut stride_param = stride;
        let mut block: c_int = 0;
        let mut params = [
            RenderParam(12, (&mut block as *mut c_int).cast()),
            RenderParam(17, size.as_mut_ptr().cast()),
            RenderParam(18, b"rgb0\0".as_ptr().cast_mut().cast()),
            RenderParam(19, (&mut stride_param as *mut usize).cast()),
            RenderParam(20, self.scratch.as_mut_ptr().cast()),
            RenderParam(0, ptr::null_mut()),
        ];
        // SAFETY: scratch buffer has `stride * height` bytes matching `size` and `stride_param`.
        let rc = unsafe { (self.api.render_frame)(self.render, params.as_mut_ptr()) };
        if rc < 0 {
            tracing::warn!(code = rc, "Thumbnail worker render_frame failed");
            return None;
        }
        let mut packet = Vec::with_capacity(4 + byte_len);
        packet.extend_from_slice(&(width as u16).to_le_bytes());
        packet.extend_from_slice(&(height as u16).to_le_bytes());
        for px in self.scratch.chunks_exact(4) {
            packet.push(px[0]);
            packet.push(px[1]);
            packet.push(px[2]);
            packet.push(255);
        }
        Some(packet)
    }
}

impl Drop for ThumbMpv {
    fn drop(&mut self) {
        // SAFETY: free software render context before destroying libmpv handle.
        unsafe {
            if !self.render.is_null() {
                (self.api.render_callback)(self.render, None, ptr::null_mut());
                (self.api.render_free)(self.render);
            }
            (self.api.destroy)(self.handle);
        }
    }
}

fn compute_thumb_dimensions(aspect: f64) -> (usize, usize) {
    let safe_aspect = if aspect.is_finite() && aspect > 0.25 && aspect < 4.5 {
        aspect
    } else {
        16.0 / 9.0
    };
    let max_w = MAX_THUMB_WIDTH as f64;
    let max_h = MAX_THUMB_HEIGHT as f64;
    let (raw_w, raw_h) = if max_w / safe_aspect <= max_h {
        (max_w, max_w / safe_aspect)
    } else {
        (max_h * safe_aspect, max_h)
    };
    let width = ((raw_w.round() as usize).clamp(32, MAX_THUMB_WIDTH) / 4) * 4;
    let height = (raw_h.round() as usize).clamp(18, MAX_THUMB_HEIGHT);
    (width.max(32), height)
}

fn thumbnail_step_for_duration(duration: f64) -> u32 {
    if duration > 3600.0 {
        10
    } else if duration > 600.0 {
        4
    } else {
        1
    }
}

/// Picks the closest uncached quantized timeline bucket strictly inside the
/// already-buffered playback ranges (within a rolling window around `current_time`)
/// so background precaching never triggers upstream network requests and follows
/// playback naturally as new minutes buffer.
fn pick_buffered_background_bucket(queue: &WorkerQueue, cache: &ThumbCache) -> Option<u32> {
    if queue.buffered_ranges.is_empty() {
        return None;
    }
    let step = thumbnail_step_for_duration(queue.duration);
    let anchor = queue.current_time.max(0.0);
    let window_start = (anchor - 48.0).max(0.0);
    let window_end = anchor + 96.0;
    let mut cached_in_window = 0usize;
    let mut best: Option<(f64, u32)> = None;
    for &(start, end) in &queue.buffered_ranges {
        let safe_start = start.max(window_start);
        let safe_end = if queue.duration > 0.0 {
            end.min(queue.duration).min(window_end)
        } else {
            end.min(window_end)
        };
        if safe_end - safe_start < step as f64 {
            continue;
        }
        // Stay slightly inside the buffered boundaries so seeks hit local RAM/disk cleanly.
        let inner_start = (safe_start + 0.5).min(safe_end);
        let inner_end = (safe_end - 1.0).max(inner_start);
        let first_bucket = ((inner_start / step as f64).ceil() as u32) * step;
        let last_bucket = ((inner_end / step as f64).floor() as u32) * step;
        let mut bucket = first_bucket;
        let mut scanned = 0usize;
        while bucket <= last_bucket && scanned < 64 {
            if cache.contains(bucket) {
                cached_in_window += 1;
            } else {
                let dist = (bucket as f64 - anchor).abs();
                if best.is_none_or(|(best_dist, _)| dist < best_dist) {
                    best = Some((dist, bucket));
                }
            }
            bucket = bucket.saturating_add(step);
            scanned += 1;
        }
    }
    if cached_in_window >= MAX_BG_PRECACHE_PER_WINDOW {
        return None;
    }
    best.map(|(_, bucket)| bucket)
}

fn cache_initial_frame(cache: &Arc<Mutex<ThumbCache>>, start: f64, duration: f64, packet: Vec<u8>) {
    if let Ok(mut guard) = cache.lock() {
        let exact_bucket = start.round() as u32;
        let step = thumbnail_step_for_duration(duration);
        let quantized = ((start / step as f64).round() as u32) * step;
        guard.insert(exact_bucket, packet.clone());
        if quantized != exact_bucket {
            guard.insert(quantized, packet);
        }
    }
}

fn run_worker(
    paths: Vec<PathBuf>,
    url: String,
    initial_start: f64,
    shared: Arc<SharedWorkerState>,
    cache: Arc<Mutex<ThumbCache>>,
) {
    // Initialize the lightweight libmpv instance immediately in parallel with the
    // main player, WITHOUT opening the stream yet (zero competing HTTP requests).
    let mut mpv: Option<ThumbMpv> = match ThumbMpv::open(&paths) {
        Ok(instance) => Some(instance),
        Err(err) => {
            tracing::warn!(error = %err, "Thumbnail worker failed to initialize libmpv");
            return;
        }
    };

    // Wait until either the main player finishes caching the header/Cues
    // (`media_ready == true`) OR the user hovers the timeline early.
    let early_action = {
        let Ok(mut queue) = shared.mutex.lock() else {
            return;
        };
        while !queue.shutdown && !queue.media_ready && queue.pending.is_none() {
            let Ok(guard) = shared.condvar.wait(queue) else {
                return;
            };
            queue = guard;
        }
        if queue.shutdown {
            return;
        }
        (
            queue.pending.take(),
            queue.current_time.max(initial_start),
            queue.duration,
        )
    };

    match early_action {
        (Some(req), _, _) => {
            if let Some(instance) = mpv.as_mut() {
                if instance.load_media(&url, req.time, &shared) {
                    if let Some(packet) =
                        instance.seek_and_render(req.bucket, req.time, true, false, &shared)
                    {
                        if let Ok(mut guard) = cache.lock() {
                            guard.insert(req.bucket, packet.clone());
                        }
                        let _ = req.reply.try_send(packet);
                    } else {
                        let _ = req.reply.try_send(Vec::new());
                    }
                } else {
                    mpv = None;
                    let _ = req.reply.try_send(Vec::new());
                }
            }
        }
        (None, start_time, duration) => {
            if let Some(instance) = mpv.as_mut() {
                if instance.load_media(&url, start_time, &shared) {
                    if let Some(packet) = instance.render_current() {
                        cache_initial_frame(&cache, start_time, duration, packet);
                    }
                } else {
                    mpv = None;
                }
            }
        }
    }

    let mut last_active = Instant::now();
    loop {
        enum WorkerAction {
            Request(ThumbRequest),
            Background(u32),
            ReleaseIdle,
            Shutdown,
        }

        let action = {
            let Ok(mut queue) = shared.mutex.lock() else {
                break;
            };
            loop {
                if queue.shutdown {
                    break WorkerAction::Shutdown;
                }
                if let Some(req) = queue.pending.take() {
                    break WorkerAction::Request(req);
                }
                if mpv.as_ref().is_some_and(|instance| instance.loaded) {
                    let bg_candidate = cache
                        .lock()
                        .ok()
                        .and_then(|c| pick_buffered_background_bucket(&queue, &c));
                    if let Some(bucket) = bg_candidate {
                        let Ok((guard, _)) = shared.condvar.wait_timeout(queue, BG_PRECACHE_PACE)
                        else {
                            return;
                        };
                        queue = guard;
                        if queue.shutdown {
                            break WorkerAction::Shutdown;
                        }
                        if let Some(req) = queue.pending.take() {
                            break WorkerAction::Request(req);
                        }
                        break WorkerAction::Background(bucket);
                    }
                    let remaining = WORKER_IDLE_TIMEOUT.saturating_sub(last_active.elapsed());
                    if remaining.is_zero() {
                        break WorkerAction::ReleaseIdle;
                    }
                    let Ok((guard, timeout)) = shared.condvar.wait_timeout(queue, remaining) else {
                        return;
                    };
                    queue = guard;
                    if timeout.timed_out() && queue.pending.is_none() && !queue.shutdown {
                        break WorkerAction::ReleaseIdle;
                    }
                } else {
                    let Ok(guard) = shared.condvar.wait(queue) else {
                        return;
                    };
                    queue = guard;
                }
            }
        };

        match action {
            WorkerAction::Shutdown => break,
            WorkerAction::ReleaseIdle => {
                mpv = None;
                tracing::debug!("Thumbnail worker released idle libmpv instance");
            }
            WorkerAction::Background(bucket) => {
                if let Some(instance) = mpv.as_mut().filter(|i| i.loaded) {
                    if let Some(packet) =
                        instance.seek_and_render(bucket, bucket as f64, false, true, &shared)
                    {
                        if let Ok(mut guard) = cache.lock() {
                            guard.insert(bucket, packet);
                        }
                    }
                }
            }
            WorkerAction::Request(req) => {
                last_active = Instant::now();
                if let Ok(guard) = cache.lock() {
                    if let Some(hit) = guard.get(req.bucket) {
                        let _ = req.reply.try_send(hit);
                        continue;
                    }
                }

                let mut first_load = false;
                if mpv.is_none() {
                    match ThumbMpv::open(&paths) {
                        Ok(instance) => mpv = Some(instance),
                        Err(err) => {
                            tracing::warn!(error = %err, "Thumbnail worker failed to open libmpv");
                            let _ = req.reply.try_send(Vec::new());
                            break;
                        }
                    }
                }
                if let Some(instance) = mpv.as_mut() {
                    if !instance.loaded {
                        if !instance.load_media(&url, req.time, &shared) {
                            mpv = None;
                            let _ = req.reply.try_send(Vec::new());
                            continue;
                        }
                        first_load = true;
                    }
                    if let Some(packet) = instance.seek_and_render(
                        req.bucket,
                        req.time,
                        first_load,
                        false,
                        &shared,
                    ) {
                        if let Ok(mut guard) = cache.lock() {
                            guard.insert(req.bucket, packet.clone());
                        }
                        let _ = req.reply.try_send(packet);
                    } else {
                        let _ = req.reply.try_send(Vec::new());
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_aligned_thumbnail_dimensions_for_common_aspects() {
        let (w16, h16) = compute_thumb_dimensions(16.0 / 9.0);
        assert_eq!(w16, 208);
        assert_eq!(h16, 117);
        assert_eq!(w16 % 4, 0);

        let (w43, h43) = compute_thumb_dimensions(4.0 / 3.0);
        assert_eq!(w43 % 4, 0);
        assert!(h43 <= MAX_THUMB_HEIGHT);
        assert!(w43 <= MAX_THUMB_WIDTH);

        let (w_bad, h_bad) = compute_thumb_dimensions(f64::NAN);
        assert_eq!((w_bad, h_bad), (208, 117));
    }

    #[test]
    fn cache_evicts_oldest_entries_beyond_capacity() {
        let mut cache = ThumbCache::default();
        for i in 0..(MAX_CACHE_ENTRIES as u32 + 5) {
            cache.insert(i, vec![i as u8]);
        }
        assert!(cache.get(0).is_none());
        assert!(cache.get(4).is_none());
        assert_eq!(cache.get(5), Some(vec![5]));
        assert_eq!(
            cache.get(MAX_CACHE_ENTRIES as u32 + 4),
            Some(vec![(MAX_CACHE_ENTRIES + 4) as u8])
        );
    }

    #[test]
    fn renders_real_thumbnail_when_libmpv_present() {
        let dll = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("debug")
            .join("mpv")
            .join("libmpv-2.dll");
        if !dll.is_file() {
            return;
        }
        let session = ThumbnailSession::new(
            1,
            "av://lavfi:testsrc=duration=20:size=640x360:rate=24".to_string(),
            vec![dll],
            0.0,
        );
        let first = session.request(2.0);
        assert!(first.len() > 4, "expected non-empty thumbnail packet, got {} bytes", first.len());
        let w = u16::from_le_bytes([first[0], first[1]]) as usize;
        let h = u16::from_le_bytes([first[2], first[3]]) as usize;
        assert_eq!(first.len(), 4 + w * h * 4);
        assert!(
            first[4..].chunks_exact(4).any(|px| px[0] > 0 || px[1] > 0 || px[2] > 0),
            "expected non-black decoded pixels"
        );
        let second = session.request(12.0);
        assert_eq!(second.len(), 4 + w * h * 4);
        assert_ne!(
            first, second,
            "seeking to a different timestamp must decode a different frame"
        );
        session.shutdown();
    }
}
