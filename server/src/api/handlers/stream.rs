use std::pin::Pin;
use std::task::{Context, Poll};

use axum::{
    body::{Body, Bytes},
    extract::{Path, Query},
    http::{header, HeaderMap, StatusCode},
    response::Response,
};
use futures::Stream;
use serde::Deserialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};
use tokio::time::{sleep, Duration};
use tokio_util::io::ReaderStream;
use tracing::info;

use crate::infra::torrent::StreamPriorityGuard;

use super::torrent::get_client;

/// Chunk size for on-demand HTTP streaming (128 KiB — sweet spot for libmpv/ExoPlayer).
const STREAM_CHUNK_BYTES: usize = 128 * 1024;

#[derive(Debug, Deserialize)]
pub struct StreamQuery {
    pub id: Option<String>,
    pub file: Option<usize>,
    pub file_id: Option<usize>,
}

pub async fn stream(Query(params): Query<StreamQuery>, headers: HeaderMap) -> Response {
    stream_impl(params, headers).await
}

pub async fn stream_head(Query(params): Query<StreamQuery>, headers: HeaderMap) -> Response {
    stream_head_impl(params, headers).await
}

pub async fn stream_by_file(
    Path((id, file_id)): Path<(String, usize)>,
    headers: HeaderMap,
) -> Response {
    let params = StreamQuery {
        id: Some(id),
        file: Some(file_id),
        file_id: None,
    };
    stream_impl(params, headers).await
}

pub async fn stream_head_by_file(
    Path((id, file_id)): Path<(String, usize)>,
    headers: HeaderMap,
) -> Response {
    let params = StreamQuery {
        id: Some(id),
        file: Some(file_id),
        file_id: None,
    };
    stream_head_impl(params, headers).await
}

/// Wraps a chunked `ReaderStream` together with an RAII `StreamPriorityGuard`.
///
/// As chunks flow to the player, the guard slides this `stream_id`'s tracked
/// piece window forward. When libmpv/ExoPlayer seeks, skips episodes, or closes
/// the connection, Axum drops this stream — which synchronously drops BOTH the
/// inner `librqbit::FileStream` (releasing librqbit's lookahead) AND the
/// `StreamPriorityGuard` (removing only this `stream_id` without disturbing
/// sibling connections on the same file).
struct PriorityTrackedStream<S> {
    inner: S,
    guard: StreamPriorityGuard,
}

impl<S> Stream for PriorityTrackedStream<S>
where
    S: Stream<Item = Result<Bytes, std::io::Error>> + Unpin,
{
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        match Pin::new(&mut self.inner).poll_next(cx) {
            Poll::Ready(Some(Ok(chunk))) => {
                self.guard.advance(chunk.len() as u64);
                Poll::Ready(Some(Ok(chunk)))
            }
            other => other,
        }
    }
}

pub(crate) async fn stream_impl(params: StreamQuery, headers: HeaderMap) -> Response {
    let client = match get_client().await {
        Ok(client) => client,
        Err(err) => {
            return error_response(
                StatusCode::SERVICE_UNAVAILABLE,
                &format!("Torrent client unavailable: {}", err),
            )
        }
    };

    let requested_file_id = params.file.or(params.file_id);
    let target = match client
        .resolve_stream_target(params.id.as_deref(), requested_file_id)
        .await
    {
        Ok(target) => target,
        Err(err) => return error_response(StatusCode::NOT_FOUND, &err.to_string()),
    };

    let file_size = target.file_len;
    if file_size == 0 {
        return error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "Selected torrent file has zero length",
        );
    }

    let range_header = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());

    let (start, end, status) = match range_header {
        Some(value) => match parse_byte_range(value, file_size) {
            Some((start, end)) => (start, end, StatusCode::PARTIAL_CONTENT),
            None => {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
                    .body(Body::from("range not satisfiable"))
                    .unwrap()
            }
        },
        None => (0, file_size.saturating_sub(1), StatusCode::OK),
    };

    let content_length = end.saturating_sub(start).saturating_add(1);

    // Ensure head (EBML/Tracks/ftyp) + tail (MKV Cues/MP4 moov) pieces are
    // prioritized for this file (idempotent across concurrent player connections).
    client.stream_priorities().ensure_head_tail_prebuffer(
        target.handle.clone(),
        &target.download_id,
        target.file_id,
        target.bounds,
    );

    // Stream opening/seek can fail transiently while torrent metadata and piece
    // priorities are warming up, so retry briefly before failing the request.
    let file_stream = {
        let mut opened = None;
        let mut last_error = String::new();

        for attempt in 1..=8 {
            match target.handle.clone().stream(target.file_id) {
                Ok(mut stream) => match stream.seek(SeekFrom::Start(start)).await {
                    Ok(_) => {
                        opened = Some(stream);
                        break;
                    }
                    Err(err) => {
                        last_error = format!("failed to seek to requested range: {}", err);
                    }
                },
                Err(err) => {
                    last_error = format!("failed to open torrent stream: {}", err);
                }
            }

            if attempt < 8 {
                sleep(Duration::from_millis(120)).await;
            }
        }

        match opened {
            Some(stream) => stream,
            None => {
                return error_response(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &format!("Requested range still warming up: {}", last_error),
                )
            }
        }
    };

    let guard = client.stream_priorities().register_stream(
        &target.download_id,
        target.file_id,
        target.bounds,
        start,
    );
    let stream_id = guard.stream_id();
    let piece_range = guard.current_piece_range();

    let chunked = ReaderStream::with_capacity(file_stream.take(content_length), STREAM_CHUNK_BYTES);
    let tracked = PriorityTrackedStream {
        inner: chunked,
        guard,
    };
    let body = Body::from_stream(tracked);

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, guess_content_type(&target.file_name))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, content_length.to_string())
        .header(header::CACHE_CONTROL, "no-store, max-age=0")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type",
        );

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {}-{}/{}", start, end, file_size),
        );
    }

    info!(
        download_id = %target.download_id,
        file_id = target.file_id,
        stream_id,
        file_name = %target.file_name,
        bytes_start = start,
        bytes_end = end,
        piece_start = piece_range.start,
        piece_end = piece_range.end,
        "Serving torrent stream range",
    );

    builder.body(body).unwrap()
}

/// Pure metadata response for `HEAD /stream` and `HEAD /torrents/:id/stream/:file_id`.
///
/// Never opens a `librqbit::FileStream` or triggers piece downloads.
pub(crate) async fn stream_head_impl(params: StreamQuery, headers: HeaderMap) -> Response {
    let client = match get_client().await {
        Ok(client) => client,
        Err(err) => {
            return error_response(
                StatusCode::SERVICE_UNAVAILABLE,
                &format!("Torrent client unavailable: {}", err),
            )
        }
    };

    let requested_file_id = params.file.or(params.file_id);
    let target = match client
        .resolve_stream_target(params.id.as_deref(), requested_file_id)
        .await
    {
        Ok(target) => target,
        Err(err) => return error_response(StatusCode::NOT_FOUND, &err.to_string()),
    };

    let file_size = target.file_len;
    if file_size == 0 {
        return error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "Selected torrent file has zero length",
        );
    }

    let range_header = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());

    let (start, end, status) = match range_header {
        Some(value) => match parse_byte_range(value, file_size) {
            Some((start, end)) => (start, end, StatusCode::PARTIAL_CONTENT),
            None => {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{}", file_size))
                    .body(Body::empty())
                    .unwrap()
            }
        },
        None => (0, file_size.saturating_sub(1), StatusCode::OK),
    };

    let content_length = end.saturating_sub(start).saturating_add(1);
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, guess_content_type(&target.file_name))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, content_length.to_string())
        .header(header::CACHE_CONTROL, "no-store, max-age=0")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Accept-Ranges, Content-Length, Content-Range, Content-Type",
        );

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {}-{}/{}", start, end, file_size),
        );
    }

    info!(
        download_id = %target.download_id,
        file_id = target.file_id,
        file_name = %target.file_name,
        bytes_start = start,
        bytes_end = end,
        "Serving torrent stream head",
    );

    builder.body(Body::empty()).unwrap()
}

fn error_response(status: StatusCode, message: &str) -> Response {
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");

    if status == StatusCode::SERVICE_UNAVAILABLE {
        builder = builder.header("Retry-After", "2");
    }

    builder
        .body(Body::from(
            serde_json::json!({
                "ok": false,
                "error": message,
            })
            .to_string(),
        ))
        .unwrap()
}

fn guess_content_type(file_name: &str) -> &'static str {
    let ext = std::path::Path::new(file_name)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mkv" => "video/x-matroska",
        "webm" => "video/webm",
        "ogv" | "ogg" => "video/ogg",
        "avi" => "video/x-msvideo",
        "mov" => "video/quicktime",
        "flv" => "video/x-flv",
        "wmv" => "video/x-ms-wmv",
        _ => "application/octet-stream",
    }
}

fn parse_byte_range(range_header: &str, file_size: u64) -> Option<(u64, u64)> {
    let range = range_header.strip_prefix("bytes=")?;
    let (start_raw, end_raw) = range.split_once('-')?;

    if start_raw.is_empty() {
        let suffix_len = end_raw.parse::<u64>().ok()?;
        if suffix_len == 0 {
            return None;
        }
        let end = file_size.checked_sub(1)?;
        let start = file_size.saturating_sub(suffix_len);
        return Some((start, end));
    }

    let start = start_raw.parse::<u64>().ok()?;
    if start >= file_size {
        return None;
    }

    let mut end = if end_raw.is_empty() {
        file_size.checked_sub(1)?
    } else {
        end_raw.parse::<u64>().ok()?
    };

    if end >= file_size {
        end = file_size.checked_sub(1)?;
    }

    if start > end {
        return None;
    }

    Some((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infra::torrent::{FilePieceBounds, StreamPriorityManager};
    use futures::StreamExt;
    use std::sync::Arc;

    #[test]
    fn parses_open_ended_explicit_and_suffix_byte_ranges() {
        assert_eq!(parse_byte_range("bytes=0-", 1000), Some((0, 999)));
        assert_eq!(parse_byte_range("bytes=100-199", 1000), Some((100, 199)));
        assert_eq!(parse_byte_range("bytes=500-5000", 1000), Some((500, 999)));
        assert_eq!(parse_byte_range("bytes=-250", 1000), Some((750, 999)));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), None);
        assert_eq!(parse_byte_range("bytes=200-100", 1000), None);
    }

    #[test]
    fn guesses_video_content_types_for_demuxers() {
        assert_eq!(guess_content_type("Episode 01.mkv"), "video/x-matroska");
        assert_eq!(guess_content_type("Episode 01.MP4"), "video/mp4");
        assert_eq!(guess_content_type("Episode 01.webm"), "video/webm");
        assert_eq!(guess_content_type("Episode 01.ogv"), "video/ogg");
    }

    #[tokio::test]
    async fn priority_tracked_stream_slides_cursor_and_releases_on_drop() {
        let manager = Arc::new(StreamPriorityManager::new());
        let piece_len = 1024 * 1024;
        let bounds = FilePieceBounds::from_file_info(0, 64 * piece_len, piece_len, 0..64);

        let guard1 = manager.register_stream("deadbeef", 0, bounds, 0);
        let guard2 = manager.register_stream("deadbeef", 0, bounds, 60 * piece_len);

        let chunks: Vec<Result<Bytes, std::io::Error>> = vec![
            Ok(Bytes::from(vec![0u8; piece_len as usize])),
            Ok(Bytes::from(vec![0u8; piece_len as usize])),
        ];
        let mut tracked = PriorityTrackedStream {
            inner: futures::stream::iter(chunks),
            guard: guard1,
        };

        assert!(tracked.next().await.is_some());
        assert_eq!(manager.active_ranges("deadbeef", 0)[0].1, 1..17);

        // Simulate libmpv closing connection 1 early (seek) -> drop releases only stream 1
        drop(tracked);
        assert_eq!(manager.active_count("deadbeef", 0), 1);
        assert_eq!(manager.active_ranges("deadbeef", 0)[0].0, guard2.stream_id());

        drop(guard2);
        assert_eq!(manager.active_count("deadbeef", 0), 0);
    }
}
