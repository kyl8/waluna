use std::collections::HashMap;
use std::io::SeekFrom;
use std::ops::Range;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use librqbit::ManagedTorrent;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, warn};

/// Number of initial pieces to prioritize for MKV EBML/Tracks/SeekHead or MP4 ftyp.
pub const HEAD_PREBUFFER_PIECES: u32 = 4;
/// Number of trailing pieces to prioritize for MKV Cues or MP4 moov atoms at EOF.
pub const TAIL_PREBUFFER_PIECES: u32 = 3;
/// Cap head prebuffer size on very large piece-length torrents (e.g., 16 MiB pieces).
const MAX_HEAD_PREBUFFER_BYTES: u64 = 16 * 1024 * 1024;
/// Cap tail prebuffer size on very large piece-length torrents.
const MAX_TAIL_PREBUFFER_BYTES: u64 = 12 * 1024 * 1024;
/// Sliding lookahead window tracked ahead of each active HTTP reader cursor.
pub const SLIDING_WINDOW_BYTES: u64 = 16 * 1024 * 1024;
/// Maximum wall-clock duration a background head/tail prebuffer task can stay alive.
const PREBUFFER_TIMEOUT: Duration = Duration::from_secs(90);

/// Piece geometry for a specific file inside a single- or multi-file torrent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FilePieceBounds {
    pub file_offset: u64,
    pub file_len: u64,
    pub piece_length: u64,
    pub first_piece: u32,
    pub last_piece: u32,
}

impl FilePieceBounds {
    pub fn from_file_info(
        file_offset: u64,
        file_len: u64,
        piece_length: u64,
        piece_range: Range<u32>,
    ) -> Self {
        let safe_piece_len = piece_length.max(1);
        let first_piece = if piece_range.start < piece_range.end {
            piece_range.start
        } else {
            (file_offset / safe_piece_len) as u32
        };
        let last_piece = if piece_range.start < piece_range.end {
            piece_range.end.saturating_sub(1)
        } else {
            (file_offset.saturating_add(file_len.saturating_sub(1)) / safe_piece_len) as u32
        };
        Self {
            file_offset,
            file_len,
            piece_length: safe_piece_len,
            first_piece,
            last_piece: last_piece.max(first_piece),
        }
    }

    pub fn head_piece_range(&self) -> Range<u32> {
        let end_exclusive = self
            .first_piece
            .saturating_add(HEAD_PREBUFFER_PIECES)
            .min(self.last_piece.saturating_add(1));
        self.first_piece..end_exclusive
    }

    pub fn tail_piece_range(&self) -> Range<u32> {
        let end_exclusive = self.last_piece.saturating_add(1);
        let start = end_exclusive
            .saturating_sub(TAIL_PREBUFFER_PIECES)
            .max(self.first_piece);
        start..end_exclusive
    }

    pub fn head_byte_len(&self) -> u64 {
        if self.file_len == 0 {
            return 0;
        }
        let target = self
            .piece_length
            .saturating_mul(HEAD_PREBUFFER_PIECES as u64)
            .max(256 * 1024)
            .min(MAX_HEAD_PREBUFFER_BYTES);
        target.min(self.file_len)
    }

    pub fn tail_byte_start(&self) -> u64 {
        if self.file_len == 0 {
            return 0;
        }
        let tail_bytes = self
            .piece_length
            .saturating_mul(TAIL_PREBUFFER_PIECES as u64)
            .max(256 * 1024)
            .min(MAX_TAIL_PREBUFFER_BYTES)
            .min(self.file_len);
        self.file_len.saturating_sub(tail_bytes)
    }

    /// Computes the torrent-global piece range `[start..end)` for the sliding
    /// lookahead window beginning at `byte_pos` within this file.
    pub fn sliding_piece_range(&self, byte_pos: u64) -> Range<u32> {
        let clamped_pos = byte_pos.min(self.file_len.saturating_sub(1));
        let abs_start = self.file_offset.saturating_add(clamped_pos);
        let abs_end = abs_start
            .saturating_add(SLIDING_WINDOW_BYTES)
            .min(self.file_offset.saturating_add(self.file_len));
        let start_piece = ((abs_start / self.piece_length) as u32)
            .clamp(self.first_piece, self.last_piece);
        let end_piece = (abs_end.div_ceil(self.piece_length) as u32)
            .max(start_piece.saturating_add(1))
            .min(self.last_piece.saturating_add(1));
        start_piece..end_piece
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveStreamLease {
    pub stream_id: u64,
    pub byte_position: u64,
    pub piece_range: Range<u32>,
}

/// Coordinates active HTTP stream readers and head+tail file prebuffers.
///
/// Each HTTP connection receives a unique `stream_id` and an RAII
/// `StreamPriorityGuard`. Dropping a single connection (e.g., on seek) releases
/// only that `stream_id` without disrupting concurrent connections from libmpv
/// or ExoPlayer reading cues/subtitles on the same file.
#[derive(Default)]
pub struct StreamPriorityManager {
    next_stream_id: AtomicU64,
    active_streams: Mutex<HashMap<(String, usize), HashMap<u64, ActiveStreamLease>>>,
    prebuffers: Mutex<HashMap<(String, usize), CancellationToken>>,
}

impl StreamPriorityManager {
    pub fn new() -> Self {
        Self::default()
    }

    fn key(download_id: &str, file_id: usize) -> (String, usize) {
        (download_id.to_ascii_lowercase(), file_id)
    }

    pub fn register_stream(
        self: &Arc<Self>,
        download_id: &str,
        file_id: usize,
        bounds: FilePieceBounds,
        start_byte: u64,
    ) -> StreamPriorityGuard {
        let stream_id = self.next_stream_id.fetch_add(1, Ordering::Relaxed) + 1;
        let piece_range = bounds.sliding_piece_range(start_byte);
        let key = Self::key(download_id, file_id);

        let active_readers = {
            let mut map = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
            let entry = map.entry(key).or_default();
            entry.insert(
                stream_id,
                ActiveStreamLease {
                    stream_id,
                    byte_position: start_byte,
                    piece_range: piece_range.clone(),
                },
            );
            entry.len()
        };

        debug!(
            download_id = %download_id,
            file_id,
            stream_id,
            start_byte,
            piece_start = piece_range.start,
            piece_end = piece_range.end,
            active_readers,
            "Registered torrent HTTP stream reader"
        );

        StreamPriorityGuard {
            download_id: download_id.to_ascii_lowercase(),
            file_id,
            stream_id,
            bounds,
            cursor: start_byte,
            last_piece_range: piece_range,
            manager: Arc::clone(self),
        }
    }

    fn update_stream_range(
        &self,
        download_id: &str,
        file_id: usize,
        stream_id: u64,
        byte_position: u64,
        piece_range: Range<u32>,
    ) {
        let key = Self::key(download_id, file_id);
        let mut map = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(readers) = map.get_mut(&key) {
            if let Some(lease) = readers.get_mut(&stream_id) {
                lease.byte_position = byte_position;
                lease.piece_range = piece_range;
            }
        }
    }

    pub fn release_stream(&self, download_id: &str, file_id: usize, stream_id: u64) {
        let key = Self::key(download_id, file_id);
        let remaining = {
            let mut map = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
            let remaining_count = if let Some(readers) = map.get_mut(&key) {
                readers.remove(&stream_id);
                let count = readers.len();
                if count == 0 {
                    map.remove(&key);
                }
                count
            } else {
                0
            };
            remaining_count
        };

        debug!(
            download_id = %download_id,
            file_id,
            stream_id,
            remaining_readers = remaining,
            "Released torrent HTTP stream priority lease"
        );
    }

    pub fn active_ranges(&self, download_id: &str, file_id: usize) -> Vec<(u64, Range<u32>)> {
        let key = Self::key(download_id, file_id);
        let map = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
        let mut ranges: Vec<(u64, Range<u32>)> = map
            .get(&key)
            .map(|readers| {
                readers
                    .values()
                    .map(|lease| (lease.stream_id, lease.piece_range.clone()))
                    .collect()
            })
            .unwrap_or_default();
        ranges.sort_unstable_by_key(|(id, _)| *id);
        ranges
    }

    pub fn active_count(&self, download_id: &str, file_id: usize) -> usize {
        let key = Self::key(download_id, file_id);
        let map = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
        map.get(&key).map(|readers| readers.len()).unwrap_or(0)
    }

    /// Starts an idempotent, cancellable head+tail prebuffer for `(download_id, file_id)`.
    ///
    /// Opens two short-lived `librqbit::FileStream` handles:
    /// - Head: first `HEAD_PREBUFFER_PIECES` (MKV EBML/Tracks/SeekHead or MP4 ftyp)
    /// - Tail: last `TAIL_PREBUFFER_PIECES` (MKV Cues or MP4 moov at EOF)
    ///
    /// `librqbit` automatically interleaves and prioritizes both windows ahead of
    /// regular piece selection. Each handle drops immediately once its bytes are
    /// verified on disk so bandwidth returns 100% to active playback.
    pub fn ensure_head_tail_prebuffer(
        self: &Arc<Self>,
        handle: Arc<ManagedTorrent>,
        download_id: &str,
        file_id: usize,
        bounds: FilePieceBounds,
    ) {
        if bounds.file_len == 0 {
            return;
        }

        let key = Self::key(download_id, file_id);
        let token = {
            let mut prebuffers = self.prebuffers.lock().unwrap_or_else(|e| e.into_inner());
            if prebuffers.contains_key(&key) {
                return;
            }
            let token = CancellationToken::new();
            prebuffers.insert(key.clone(), token.clone());
            token
        };

        let head_len = bounds.head_byte_len();
        let tail_start = bounds.tail_byte_start();
        let head_pieces = bounds.head_piece_range();
        let tail_pieces = bounds.tail_piece_range();
        let manager = Arc::clone(self);
        let dl_id = key.0.clone();

        info!(
            download_id = %dl_id,
            file_id,
            first_piece = bounds.first_piece,
            last_piece = bounds.last_piece,
            head_pieces = ?head_pieces,
            tail_pieces = ?tail_pieces,
            head_bytes = head_len,
            tail_start,
            "Starting head+tail prebuffer for torrent file"
        );

        tokio::spawn(async move {
            let head_fut = prefetch_file_range(
                handle.clone(),
                file_id,
                0,
                head_len,
                token.clone(),
                "head",
                &dl_id,
            );
            let tail_fut = async {
                let effective_tail_start = tail_start.max(head_len);
                if effective_tail_start < bounds.file_len {
                    prefetch_file_range(
                        handle.clone(),
                        file_id,
                        effective_tail_start,
                        bounds.file_len - effective_tail_start,
                        token.clone(),
                        "tail",
                        &dl_id,
                    )
                    .await;
                }
            };

            let _ = tokio::time::timeout(PREBUFFER_TIMEOUT, async {
                tokio::join!(head_fut, tail_fut);
            })
            .await;

            let mut prebuffers = manager
                .prebuffers
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if prebuffers
                .get(&key)
                .is_some_and(|existing| existing.is_cancelled() || !token.is_cancelled())
            {
                prebuffers.remove(&key);
            }
            debug!(download_id = %dl_id, file_id, "Finished head+tail prebuffer task");
        });
    }

    pub fn cancel_prebuffers_for(&self, download_id: &str, keep_file_id: Option<usize>) {
        let normalized = download_id.to_ascii_lowercase();
        let mut prebuffers = self.prebuffers.lock().unwrap_or_else(|e| e.into_inner());
        let keys: Vec<(String, usize)> = prebuffers
            .keys()
            .filter(|(id, fid)| {
                id == &normalized && keep_file_id.map_or(true, |keep| *fid != keep)
            })
            .cloned()
            .collect();
        for key in keys {
            if let Some(token) = prebuffers.remove(&key) {
                token.cancel();
            }
        }
    }

    pub fn shutdown(&self) {
        let mut prebuffers = self.prebuffers.lock().unwrap_or_else(|e| e.into_inner());
        for (_, token) in prebuffers.drain() {
            token.cancel();
        }
        let mut active = self.active_streams.lock().unwrap_or_else(|e| e.into_inner());
        active.clear();
    }
}

async fn prefetch_file_range(
    handle: Arc<ManagedTorrent>,
    file_id: usize,
    start_byte: u64,
    mut remaining: u64,
    cancel: CancellationToken,
    label: &'static str,
    download_id: &str,
) {
    if remaining == 0 || cancel.is_cancelled() {
        return;
    }

    let mut stream = match handle.stream(file_id) {
        Ok(stream) => stream,
        Err(err) => {
            debug!(
                download_id = %download_id,
                file_id,
                region = label,
                error = %err,
                "Could not open prebuffer stream"
            );
            return;
        }
    };

    if start_byte > 0 {
        if let Err(err) = stream.seek(SeekFrom::Start(start_byte)).await {
            warn!(
                download_id = %download_id,
                file_id,
                region = label,
                start_byte,
                error = %err,
                "Failed to seek prebuffer stream"
            );
            return;
        }
    }

    let mut scratch = vec![0u8; 64 * 1024];
    while remaining > 0 {
        let to_read = (remaining as usize).min(scratch.len());
        tokio::select! {
            biased;
            _ = cancel.cancelled() => {
                debug!(download_id = %download_id, file_id, region = label, "Prebuffer cancelled");
                return;
            }
            read_res = stream.read(&mut scratch[..to_read]) => {
                match read_res {
                    Ok(0) => break,
                    Ok(n) => remaining = remaining.saturating_sub(n as u64),
                    Err(err) => {
                        debug!(
                            download_id = %download_id,
                            file_id,
                            region = label,
                            error = %err,
                            "Prebuffer read ended early"
                        );
                        break;
                    }
                }
            }
        }
    }

    debug!(
        download_id = %download_id,
        file_id,
        region = label,
        "Prebuffer region ready — releasing priority handle"
    );
}

/// RAII lease bound to the lifetime of a single HTTP response body stream.
pub struct StreamPriorityGuard {
    download_id: String,
    file_id: usize,
    stream_id: u64,
    bounds: FilePieceBounds,
    cursor: u64,
    last_piece_range: Range<u32>,
    manager: Arc<StreamPriorityManager>,
}

impl StreamPriorityGuard {
    pub fn stream_id(&self) -> u64 {
        self.stream_id
    }

    pub fn current_piece_range(&self) -> Range<u32> {
        self.last_piece_range.clone()
    }

    /// Slides this stream's tracked piece window forward as bytes are streamed.
    pub fn advance(&mut self, bytes: u64) {
        if bytes == 0 {
            return;
        }
        self.cursor = self.cursor.saturating_add(bytes).min(self.bounds.file_len);
        let next_range = self.bounds.sliding_piece_range(self.cursor);
        if next_range != self.last_piece_range {
            self.last_piece_range = next_range.clone();
            self.manager.update_stream_range(
                &self.download_id,
                self.file_id,
                self.stream_id,
                self.cursor,
                next_range,
            );
        }
    }
}

impl Drop for StreamPriorityGuard {
    fn drop(&mut self) {
        self.manager
            .release_stream(&self.download_id, self.file_id, self.stream_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multifile_piece_bounds_account_for_mid_piece_offset() {
        // Piece length = 1 MiB. Episode 2 starts at 10.5 MiB and is 50 MiB long.
        let piece_len = 1024 * 1024;
        let offset = 10 * piece_len + 512 * 1024;
        let len = 50 * piece_len;
        let bounds = FilePieceBounds::from_file_info(offset, len, piece_len, 10..61);

        assert_eq!(bounds.first_piece, 10);
        assert_eq!(bounds.last_piece, 60);
        assert_eq!(bounds.head_piece_range(), 10..14);
        assert_eq!(bounds.tail_piece_range(), 58..61);
        assert_eq!(bounds.head_byte_len(), 4 * piece_len);
        assert_eq!(bounds.tail_byte_start(), len - 3 * piece_len);

        // Sliding window at byte 0 starts at piece 10 and covers ~16 MiB ahead.
        let win_start = bounds.sliding_piece_range(0);
        assert_eq!(win_start.start, 10);
        assert_eq!(win_start.end, 27);

        // Near EOF, window clamps cleanly to last_piece + 1.
        let win_eof = bounds.sliding_piece_range(len - 512 * 1024);
        assert_eq!(win_eof, 60..61);
    }

    #[test]
    fn raii_guard_drop_releases_only_its_own_stream_id() {
        let manager = Arc::new(StreamPriorityManager::new());
        let piece_len = 1024 * 1024;
        let bounds = FilePieceBounds::from_file_info(0, 100 * piece_len, piece_len, 0..100);

        // Simulate libmpv opening connection 1 (video at byte 0) and connection 2 (Cues at EOF)
        let mut guard_video = manager.register_stream("abc123", 0, bounds, 0);
        let guard_cues = manager.register_stream("abc123", 0, bounds, 98 * piece_len);

        assert_eq!(manager.active_count("abc123", 0), 2);
        let ranges = manager.active_ranges("abc123", 0);
        assert_eq!(ranges.len(), 2);
        assert_eq!(ranges[0].1, 0..16);
        assert_eq!(ranges[1].1, 98..100);

        // Advance connection 1 cursor by 4 MiB -> its sliding window shifts without touching connection 2
        guard_video.advance(4 * piece_len);
        let shifted = manager.active_ranges("abc123", 0);
        assert_eq!(shifted[0].1, 4..20);
        assert_eq!(shifted[1].1, 98..100);

        // Drop connection 1 (user seeked) -> ONLY stream 1 is removed; connection 2 remains intact!
        drop(guard_video);
        assert_eq!(manager.active_count("abc123", 0), 1);
        let remaining = manager.active_ranges("abc123", 0);
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].0, guard_cues.stream_id());
        assert_eq!(remaining[0].1, 98..100);

        // Drop connection 2 -> map cleans up completely
        drop(guard_cues);
        assert_eq!(manager.active_count("abc123", 0), 0);
        assert!(manager.active_ranges("abc123", 0).is_empty());
    }
}
