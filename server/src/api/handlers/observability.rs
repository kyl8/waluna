use axum::extract::Query;
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;
use std::fmt::Write as _;

#[derive(Debug, Deserialize)]
pub struct ExportQuery {
    #[serde(default)]
    format: Option<String>,
}

pub async fn status() -> Json<serde_json::Value> {
    let snapshot = crate::observability::manager().snapshot();
    let active = snapshot
        .tasks
        .iter()
        .filter(|task| {
            !matches!(
                task.status,
                crate::observability::TaskStatus::Completed
                    | crate::observability::TaskStatus::Failed
                    | crate::observability::TaskStatus::Cancelled
            )
        })
        .collect::<Vec<_>>();
    Json(json!({
        "state": snapshot.state,
        "sessionId": snapshot.session_id,
        "uptimeMs": snapshot.uptime_ms,
        "revision": snapshot.revision,
        "globalProgress": snapshot.global_progress,
        "activeTasks": active,
    }))
}

pub async fn analytics() -> Json<crate::observability::ObservabilitySnapshot> {
    Json(crate::observability::manager().snapshot())
}

pub async fn tasks() -> Json<serde_json::Value> {
    let snapshot = crate::observability::manager().snapshot();
    Json(json!({
        "sessionId": snapshot.session_id,
        "revision": snapshot.revision,
        "globalProgress": snapshot.global_progress,
        "tasks": snapshot.tasks,
        "taskDurations": snapshot.task_durations,
    }))
}

pub async fn metrics() -> Json<serde_json::Value> {
    let snapshot = crate::observability::manager().snapshot();
    Json(json!({
        "sessionId": snapshot.session_id,
        "revision": snapshot.revision,
        "resources": snapshot.resources,
        "requests": snapshot.requests,
        "cache": snapshot.cache,
        "database": snapshot.database,
        "taskDurations": snapshot.task_durations,
    }))
}

pub async fn errors() -> Json<serde_json::Value> {
    let snapshot = crate::observability::manager().snapshot();
    Json(json!({
        "sessionId": snapshot.session_id,
        "revision": snapshot.revision,
        "errors": snapshot.errors,
    }))
}

pub async fn resources() -> Json<serde_json::Value> {
    let snapshot = crate::observability::manager().snapshot();
    Json(json!({
        "sessionId": snapshot.session_id,
        "revision": snapshot.revision,
        "resources": snapshot.resources,
    }))
}

pub async fn export(Query(query): Query<ExportQuery>) -> Response {
    let snapshot = crate::observability::manager().snapshot();
    if query.format.as_deref() == Some("markdown") {
        let markdown = render_markdown(&snapshot);
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "text/markdown; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=waluna-diagnostics.md",
                ),
            ],
            markdown,
        )
            .into_response();
    }

    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/json; charset=utf-8"),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=waluna-diagnostics.json",
            ),
        ],
        serde_json::to_string_pretty(&snapshot).unwrap_or_else(|_| "{}".to_string()),
    )
        .into_response()
}

fn render_markdown(snapshot: &crate::observability::ObservabilitySnapshot) -> String {
    let mut output = String::with_capacity(32 * 1024);
    let latest = snapshot.resources.last();
    let cpu_values = snapshot
        .resources
        .iter()
        .filter_map(|sample| sample.cpu_percent)
        .collect::<Vec<_>>();
    let memory_values = snapshot
        .resources
        .iter()
        .map(total_private_bytes)
        .collect::<Vec<_>>();
    let gpu_values = snapshot
        .resources
        .iter()
        .filter_map(|sample| sample.gpu_percent)
        .collect::<Vec<_>>();
    let gpu_memory_values = snapshot
        .resources
        .iter()
        .filter_map(|sample| sample.gpu_memory_bytes)
        .collect::<Vec<_>>();
    let latest_player = snapshot
        .tasks
        .iter()
        .rev()
        .find(|task| task.category == "player.open");

    let _ = writeln!(output, "# Waluna diagnostics\n");
    let _ = writeln!(output, "## Session\n");
    let _ = writeln!(output, "- Session: `{}`", snapshot.session_id);
    let _ = writeln!(output, "- Started: {}", snapshot.started_at);
    let _ = writeln!(output, "- Uptime: {} ms", snapshot.uptime_ms);
    let _ = writeln!(output, "- Level: `{:?}`", snapshot.level);
    let _ = writeln!(output, "- State: `{}`", snapshot.state);
    let _ = writeln!(output, "- Revision: {}\n", snapshot.revision);

    let _ = writeln!(output, "## Resources\n");
    let _ = writeln!(
        output,
        "- CPU current / average / peak: {} / {} / {}",
        format_percent(latest.and_then(|sample| sample.cpu_percent)),
        format_percent(average(&cpu_values)),
        format_percent(maximum(&cpu_values)),
    );
    let _ = writeln!(
        output,
        "- Private memory current / average / peak: {} / {} / {}",
        format_bytes(memory_values.last().copied()),
        format_bytes(average_u64(&memory_values)),
        format_bytes(memory_values.iter().copied().max()),
    );
    let _ = writeln!(
        output,
        "- GPU current / average / peak: {} / {} / {}",
        format_percent(gpu_values.last().copied()),
        format_percent(average(&gpu_values)),
        format_percent(maximum(&gpu_values)),
    );
    let _ = writeln!(
        output,
        "- GPU memory current / average / peak: {} / {} / {}\n",
        format_bytes(gpu_memory_values.last().copied()),
        format_bytes(average_u64(&gpu_memory_values)),
        format_bytes(gpu_memory_values.iter().copied().max()),
    );

    if let Some(player) = latest_player {
        let _ = writeln!(output, "## Latest player operation\n");
        let _ = writeln!(
            output,
            "- Correlation: `{}`",
            player.correlation_id.as_deref().unwrap_or("unavailable")
        );
        let _ = writeln!(output, "- Status: `{:?}`", player.status);
        let _ = writeln!(
            output,
            "- TTFF: {} ms",
            player.duration_ms.unwrap_or_default()
        );
        let _ = writeln!(
            output,
            "- Critical progress: {:.1}%\n",
            player.aggregate_progress * 100.0
        );
        let _ = writeln!(output, "| Stage | Status | Duration | Message |");
        let _ = writeln!(output, "| --- | --- | ---: | --- |");
        for task in snapshot
            .tasks
            .iter()
            .filter(|task| task.parent_id.as_deref() == Some(player.id.as_str()))
        {
            let _ = writeln!(
                output,
                "| `{}` | `{:?}` | {} ms | {} |",
                task.category,
                task.status,
                task.duration_ms.unwrap_or_default(),
                markdown_text(&task.message),
            );
        }
        output.push('\n');
    }

    let mut slow_tasks = snapshot.task_durations.iter().collect::<Vec<_>>();
    slow_tasks.sort_by(|left, right| right.1.ema_ms.total_cmp(&left.1.ema_ms));
    let _ = writeln!(output, "## Bottlenecks\n");
    let _ = writeln!(output, "| Task | EMA | Average | Samples | Max |");
    let _ = writeln!(output, "| --- | ---: | ---: | ---: | ---: |");
    for (category, stats) in slow_tasks.into_iter().take(20) {
        let _ = writeln!(
            output,
            "| `{}` | {:.1} ms | {:.1} ms | {} | {} ms |",
            category, stats.ema_ms, stats.average_ms, stats.samples, stats.max_ms,
        );
    }
    output.push('\n');

    let _ = writeln!(output, "## Cache and database\n");
    let _ = writeln!(
        output,
        "- Cache: {} hits, {} misses, {} evictions, {} invalidations, {} ms total",
        snapshot.cache.hits,
        snapshot.cache.misses,
        snapshot.cache.evictions,
        snapshot.cache.invalidations,
        snapshot.cache.total_time_ms,
    );
    let _ = writeln!(
        output,
        "- SQLite: {} reads, {} writes, {} slow operations, {} ms total\n",
        snapshot.database.reads,
        snapshot.database.writes,
        snapshot.database.slow_operations,
        snapshot.database.total_time_ms,
    );

    let _ = writeln!(output, "## Processes\n");
    let _ = writeln!(
        output,
        "| PID | Kind | Name | CPU | Private | Working set | Threads |"
    );
    let _ = writeln!(output, "| ---: | --- | --- | ---: | ---: | ---: | ---: |");
    for process in latest
        .into_iter()
        .flat_map(|sample| sample.processes.iter())
    {
        let _ = writeln!(
            output,
            "| {} | `{}` | {} | {} | {} | {} | {} |",
            process.pid,
            process.kind,
            markdown_text(&process.name),
            format_percent(process.cpu_percent),
            format_bytes(process.private_bytes),
            format_bytes(process.working_set_bytes),
            process
                .threads
                .map(|value| value.to_string())
                .unwrap_or_else(|| "unavailable".to_string()),
        );
    }
    output.push('\n');

    let _ = writeln!(output, "## Recent requests\n");
    let _ = writeln!(
        output,
        "| Time | Provider | Request | Status | Duration | Bytes | Cache |"
    );
    let _ = writeln!(output, "| --- | --- | --- | ---: | ---: | ---: | --- |");
    for request in snapshot.requests.iter().rev().take(200) {
        let _ = writeln!(
            output,
            "| {} | `{}` | `{} {}` | {} | {} ms | {} | {} |",
            request.timestamp,
            request.provider,
            request.method,
            request.endpoint,
            request.status,
            request.duration_ms,
            request
                .response_bytes
                .map(|value| value.to_string())
                .unwrap_or_else(|| "unavailable".to_string()),
            request.cache.as_deref().unwrap_or("unavailable"),
        );
    }
    output.push('\n');

    let _ = writeln!(output, "## Errors\n");
    if snapshot.errors.is_empty() {
        let _ = writeln!(output, "No errors recorded.\n");
    } else {
        let _ = writeln!(
            output,
            "| Time | Severity | Subsystem | Operation | Error | Count |"
        );
        let _ = writeln!(output, "| --- | --- | --- | --- | --- | ---: |");
        for error in snapshot.errors.iter().rev() {
            let _ = writeln!(
                output,
                "| {} | `{}` | `{}` | {} | {} | {} |",
                error.timestamp,
                error.severity,
                error.subsystem,
                markdown_text(&error.operation),
                markdown_text(&error.message),
                error.occurrences,
            );
        }
        output.push('\n');
    }

    let _ = writeln!(output, "## Task inventory\n");
    let _ = writeln!(
        output,
        "| Task | Parent | Category | Status | Criticality | Duration | Progress |"
    );
    let _ = writeln!(output, "| --- | --- | --- | --- | --- | ---: | ---: |");
    for task in snapshot.tasks.iter().rev().take(300) {
        let _ = writeln!(
            output,
            "| `{}` | `{}` | `{}` | `{:?}` | `{:?}` | {} ms | {:.1}% |",
            task.id,
            task.parent_id.as_deref().unwrap_or("-"),
            task.category,
            task.status,
            task.criticality,
            task.duration_ms.unwrap_or_default(),
            task.aggregate_progress * 100.0,
        );
    }
    output
}

fn total_private_bytes(sample: &crate::observability::ResourceSample) -> u64 {
    let process_total = sample
        .processes
        .iter()
        .filter_map(|process| process.private_bytes)
        .sum::<u64>();
    if process_total > 0 {
        process_total
    } else {
        sample.private_bytes.unwrap_or_default()
    }
}

fn average(values: &[f64]) -> Option<f64> {
    (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
}

fn maximum(values: &[f64]) -> Option<f64> {
    values.iter().copied().reduce(f64::max)
}

fn average_u64(values: &[u64]) -> Option<u64> {
    (!values.is_empty()).then(|| {
        (values.iter().map(|value| *value as u128).sum::<u128>() / values.len() as u128) as u64
    })
}

fn format_percent(value: Option<f64>) -> String {
    value
        .map(|value| format!("{value:.2}%"))
        .unwrap_or_else(|| "unavailable".to_string())
}

fn format_bytes(value: Option<u64>) -> String {
    value
        .map(|value| format!("{value} bytes"))
        .unwrap_or_else(|| "unavailable".to_string())
}

fn markdown_text(value: &str) -> String {
    value.replace('|', "\\|").replace(['\r', '\n'], " ")
}
