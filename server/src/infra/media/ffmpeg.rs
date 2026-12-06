use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex as StdMutex;
use std::time::Instant;
use tracing::{debug, warn};

use crate::config::AppConfig;
use crate::logging;
use crate::process::{std_command_no_window, tokio_command_no_window};

/// Tracks the OS PIDs of every FFmpeg child currently running so they can be
/// force-killed cleanly when the desktop host exits.
static ACTIVE_FFMPEG_PIDS: StdMutex<Option<HashSet<u32>>> = StdMutex::new(None);
static MEDIA_TEMP_FILE_SEQUENCE: AtomicU64 = AtomicU64::new(1);

pub fn register_ffmpeg_pid(pid: u32) {
    if let Ok(mut guard) = ACTIVE_FFMPEG_PIDS.lock() {
        guard.get_or_insert_with(HashSet::new).insert(pid);
    }
}

pub fn unregister_ffmpeg_pid(pid: u32) {
    if let Ok(mut guard) = ACTIVE_FFMPEG_PIDS.lock() {
        if let Some(set) = guard.as_mut() {
            set.remove(&pid);
        }
    }
}

pub fn active_ffmpeg_count() -> usize {
    ACTIVE_FFMPEG_PIDS
        .lock()
        .ok()
        .and_then(|guard| guard.as_ref().map(HashSet::len))
        .unwrap_or(0)
}

/// RAII guard that removes a tracked FFmpeg PID when the spawning task ends.
pub(crate) struct FfmpegPidGuard(Option<u32>);

impl FfmpegPidGuard {
    pub(crate) fn new(pid: Option<u32>) -> Self {
        if let Some(pid) = pid {
            register_ffmpeg_pid(pid);
        }
        Self(pid)
    }
}

impl Drop for FfmpegPidGuard {
    fn drop(&mut self) {
        if let Some(pid) = self.0.take() {
            unregister_ffmpeg_pid(pid);
        }
    }
}

/// Force-kills every FFmpeg process this app spawned.
pub fn kill_all_ffmpeg() {
    let pids: Vec<u32> = match ACTIVE_FFMPEG_PIDS.lock() {
        Ok(mut guard) => guard
            .as_mut()
            .map(|set| set.drain().collect())
            .unwrap_or_default(),
        Err(_) => Vec::new(),
    };

    for pid in pids {
        #[cfg(windows)]
        {
            let _ = std_command_no_window("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        #[cfg(not(windows))]
        {
            let _ = std::process::Command::new("kill")
                .args(["-9", &pid.to_string()])
                .status();
        }
    }
}

struct TemporaryMediaOutput {
    path: PathBuf,
    keep: bool,
}

impl TemporaryMediaOutput {
    fn beside(destination: &Path) -> Self {
        let extension = destination
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("bin");
        let sequence = MEDIA_TEMP_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let path = destination.with_extension(format!(
            "{}.waluna-{}-{}.part",
            extension,
            std::process::id(),
            sequence
        ));
        Self { path, keep: false }
    }
}

impl Drop for TemporaryMediaOutput {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn external_tool_path_arg(path: &Path) -> String {
    let mut value = path.to_string_lossy().to_string();
    if cfg!(windows) {
        value = value.replace('/', "\\");
        if let Some(stripped) = value.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{}", stripped);
        }
        if let Some(stripped) = value.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    value
}

fn project_root() -> PathBuf {
    std::env::current_dir()
        .ok()
        .and_then(|cwd| {
            let path_str = cwd.to_string_lossy();
            if path_str.contains("target") {
                cwd.parent().map(|p| p.to_path_buf())
            } else {
                Some(cwd)
            }
        })
        .unwrap_or_else(|| PathBuf::from("."))
}

fn configured_media_binary_path(configured: &str, binary_name: &str) -> PathBuf {
    let configured = configured.trim();
    if !configured.is_empty() {
        let configured_path = PathBuf::from(configured);
        if configured_path.is_absolute() {
            return configured_path;
        }
        if let Ok(cwd) = std::env::current_dir() {
            let cwd_candidate = cwd.join(&configured_path);
            if cwd_candidate.exists() {
                return cwd_candidate;
            }
        }
        let project_candidate = project_root().join(&configured_path);
        if project_candidate.exists() {
            return project_candidate;
        }
    }

    if cfg!(windows) {
        project_root()
            .join("ffmpeg/bin")
            .join(format!("{}.exe", binary_name))
    } else {
        project_root().join("ffmpeg/bin").join(binary_name)
    }
}

pub fn ffmpeg_path() -> PathBuf {
    configured_media_binary_path(&AppConfig::active().media.ffmpeg_path, "ffmpeg")
}

fn ffprobe_path() -> PathBuf {
    configured_media_binary_path(&AppConfig::active().media.ffprobe_path, "ffprobe")
}

async fn run_media_command(executable: &Path, args: &[&str]) -> std::io::Result<Output> {
    let mut command = tokio_command_no_window(executable);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let child = command.spawn()?;
    let _pid_guard = FfmpegPidGuard::new(child.id());
    child.wait_with_output().await
}

pub async fn run_ffprobe(args: &[&str]) -> Result<serde_json::Value, String> {
    let probe_path = ffprobe_path();
    let ffprobe_executable = if fs::metadata(&probe_path).is_ok() {
        probe_path
    } else {
        PathBuf::from("ffprobe")
    };
    let started = Instant::now();
    let safe_args = args
        .iter()
        .map(|arg| (*arg).to_string())
        .collect::<Vec<_>>();
    let command = logging::sanitize_command(&ffprobe_executable, &safe_args);
    debug!(command = %command, "ffprobe started");

    let output = run_media_command(&ffprobe_executable, args)
        .await
        .map_err(|e| {
            warn!(
                command = %command,
                error = %e,
                duration_ms = started.elapsed().as_millis() as u64,
                "ffprobe spawn failed"
            );
            format!(
                "Execução do ffprobe falhou ({}): {}",
                ffprobe_executable.display(),
                e
            )
        })?;

    if !output.status.success() {
        let stderr_raw = String::from_utf8_lossy(&output.stderr);
        let stderr = logging::summarize_stderr(stderr_raw.as_ref());
        warn!(
            command = %command,
            status = %output.status,
            stderr = %stderr,
            duration_ms = started.elapsed().as_millis() as u64,
            "ffprobe failed"
        );
        return Err(format!("Erro do ffprobe: {}", stderr));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed = serde_json::from_str(&stdout).map_err(|e| {
        warn!(
            command = %command,
            error = %e,
            duration_ms = started.elapsed().as_millis() as u64,
            "ffprobe JSON parse failed"
        );
        format!("Erro ao analisar JSON: {}", e)
    })?;
    debug!(
        command = %command,
        duration_ms = started.elapsed().as_millis() as u64,
        "ffprobe completed"
    );
    Ok(parsed)
}

pub async fn run_ffmpeg_to_file(args: &[&str], destination: &Path) -> Result<u64, String> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Falha ao criar diretório de mídia: {}", error))?;
    }

    let mut temporary = TemporaryMediaOutput::beside(destination);
    let output_arg = external_tool_path_arg(&temporary.path);
    let configured = ffmpeg_path();
    let ffmpeg_executable = if fs::metadata(&configured).is_ok() {
        configured
    } else {
        PathBuf::from("ffmpeg")
    };
    let started = Instant::now();
    let mut owned_args = args
        .iter()
        .map(|arg| (*arg).to_string())
        .collect::<Vec<_>>();
    owned_args.extend(["-y".to_string(), output_arg]);
    let safe_command = logging::sanitize_command(&ffmpeg_executable, &owned_args);
    debug!(command = %safe_command, "ffmpeg file output started");

    let mut command = tokio_command_no_window(&ffmpeg_executable);
    command
        .args(&owned_args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let child = command.spawn().map_err(|error| {
        warn!(
            command = %safe_command,
            error = %error,
            "ffmpeg file output spawn failed"
        );
        format!("Execução do ffmpeg falhou: {}", error)
    })?;
    let _pid_guard = FfmpegPidGuard::new(child.id());
    let output = child
        .wait_with_output()
        .await
        .map_err(|error| format!("Falha ao aguardar FFmpeg: {}", error))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Erro do ffmpeg: {}", stderr));
    }

    let bytes = fs::metadata(&temporary.path)
        .map_err(|error| format!("FFmpeg não produziu o arquivo esperado: {}", error))?
        .len();
    if bytes == 0 {
        return Err("FFmpeg produziu um arquivo vazio".to_string());
    }

    if fs::metadata(destination)
        .map(|metadata| metadata.len() > 0)
        .unwrap_or(false)
    {
        debug!(
            path = %destination.display(),
            "ffmpeg file output already published by another request"
        );
    } else {
        let _ = fs::remove_file(destination);
        fs::rename(&temporary.path, destination)
            .map_err(|error| format!("Falha ao publicar mídia extraída: {}", error))?;
        temporary.keep = true;
    }

    debug!(
        command = %safe_command,
        bytes,
        duration_ms = started.elapsed().as_millis() as u64,
        "ffmpeg file output completed"
    );
    Ok(bytes)
}

#[cfg(test)]
mod resource_tests {
    use super::*;

    #[test]
    fn abandoned_temporary_media_output_is_removed() {
        let root = std::env::temp_dir().join(format!(
            "waluna-media-output-test-{}-{}",
            std::process::id(),
            MEDIA_TEMP_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&root).expect("test directory");
        let destination = root.join("subtitle.sup");
        let temporary_path = {
            let temporary = TemporaryMediaOutput::beside(&destination);
            fs::write(&temporary.path, b"partial subtitle").expect("temporary output");
            let path = temporary.path.clone();
            drop(temporary);
            path
        };

        assert!(!temporary_path.exists());
        fs::remove_dir_all(root).expect("remove test directory");
    }
}
