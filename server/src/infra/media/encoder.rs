use std::path::Path;
use std::process::Stdio;

use tokio::sync::OnceCell;
use tokio::time::{timeout, Duration};
use tracing::{info, warn};

use crate::infra::media::ffmpeg::FfmpegPidGuard;
use crate::process::tokio_command_no_window;

static PREFERRED_H264_ENCODER: OnceCell<H264Encoder> = OnceCell::const_new();

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum H264Encoder {
    NvidiaNvenc,
    IntelQuickSync,
    AmdAmf,
    SoftwareX264,
}

impl H264Encoder {
    pub fn name(self) -> &'static str {
        match self {
            Self::NvidiaNvenc => "h264_nvenc",
            Self::IntelQuickSync => "h264_qsv",
            Self::AmdAmf => "h264_amf",
            Self::SoftwareX264 => "libx264",
        }
    }

    pub fn is_hardware(self) -> bool {
        self != Self::SoftwareX264
    }

    /// Low-latency streaming settings. Hardware encoders use their native
    /// constant-quality controls; x264 uses ultrafast because these outputs are
    /// transient playback buffers, not archival files. A VBV ceiling prevents
    /// transient 1080p bitrate spikes from ballooning WebView2 MSE buffers.
    pub fn video_args(self, quality: u8) -> Vec<String> {
        let quality = quality.clamp(1, 51).to_string();
        match self {
            Self::NvidiaNvenc => vec![
                "-c:v".into(),
                "h264_nvenc".into(),
                "-preset".into(),
                "p2".into(),
                "-tune".into(),
                "ll".into(),
                "-rc".into(),
                "vbr".into(),
                "-cq".into(),
                quality,
                "-b:v".into(),
                "0".into(),
                "-maxrate".into(),
                "12M".into(),
                "-bufsize".into(),
                "24M".into(),
                "-bf".into(),
                "0".into(),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ],
            Self::IntelQuickSync => vec![
                "-c:v".into(),
                "h264_qsv".into(),
                "-preset".into(),
                "veryfast".into(),
                "-global_quality".into(),
                quality,
                "-maxrate".into(),
                "12M".into(),
                "-bufsize".into(),
                "24M".into(),
                "-bf".into(),
                "0".into(),
                "-pix_fmt".into(),
                "nv12".into(),
            ],
            Self::AmdAmf => vec![
                "-c:v".into(),
                "h264_amf".into(),
                "-quality".into(),
                "speed".into(),
                "-rc".into(),
                "cqp".into(),
                "-qp_i".into(),
                quality.clone(),
                "-qp_p".into(),
                quality,
                "-maxrate".into(),
                "12M".into(),
                "-bufsize".into(),
                "24M".into(),
                "-bf".into(),
                "0".into(),
                "-preanalysis".into(),
                "false".into(),
                "-vbaq".into(),
                "false".into(),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ],
            Self::SoftwareX264 => vec![
                "-c:v".into(),
                "libx264".into(),
                // x264 otherwise creates one frame worker per logical CPU. On
                // high-core-count desktops that inflates both peak RAM and CPU
                // for a transient playback window without improving latency.
                "-threads:v".into(),
                "1".into(),
                "-preset".into(),
                "ultrafast".into(),
                "-tune".into(),
                "zerolatency".into(),
                "-crf".into(),
                quality,
                "-maxrate".into(),
                "12M".into(),
                "-bufsize".into(),
                "24M".into(),
                "-pix_fmt".into(),
                "yuv420p".into(),
            ],
        }
    }
}

pub async fn preferred_h264_encoder(ffmpeg_path: &Path) -> H264Encoder {
    *PREFERRED_H264_ENCODER
        .get_or_init(|| async {
            for candidate in [
                H264Encoder::NvidiaNvenc,
                H264Encoder::IntelQuickSync,
                H264Encoder::AmdAmf,
            ] {
                if encoder_works(ffmpeg_path, candidate).await {
                    info!(
                        encoder = candidate.name(),
                        "FFmpeg hardware H.264 encoder selected"
                    );
                    return candidate;
                }
            }
            info!("No usable FFmpeg hardware H.264 encoder; using ultrafast x264");
            H264Encoder::SoftwareX264
        })
        .await
}

async fn encoder_works(ffmpeg_path: &Path, encoder: H264Encoder) -> bool {
    let mut args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-f".to_string(),
        "lavfi".to_string(),
        "-i".to_string(),
        "color=c=black:s=64x64:r=1:d=0.1".to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-an".to_string(),
    ];
    args.extend(encoder.video_args(23));
    args.extend(["-f".to_string(), "null".to_string(), "-".to_string()]);

    let mut command = tokio_command_no_window(ffmpeg_path);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(err) => {
            warn!(
                encoder = encoder.name(),
                error = %err,
                "FFmpeg encoder capability probe could not start"
            );
            return false;
        }
    };
    let _pid_guard = FfmpegPidGuard::new(child.id());

    matches!(
        timeout(Duration::from_secs(5), child.wait()).await,
        Ok(Ok(status)) if status.success()
    )
}

#[cfg(test)]
mod tests {
    use super::H264Encoder;

    #[test]
    fn software_streaming_args_are_low_latency() {
        let args = H264Encoder::SoftwareX264.video_args(23);
        assert!(args.windows(2).any(|pair| pair == ["-preset", "ultrafast"]));
        assert!(args.windows(2).any(|pair| pair == ["-tune", "zerolatency"]));
        let thread_limit = args
            .windows(2)
            .find(|pair| pair[0] == "-threads:v")
            .and_then(|pair| pair[1].parse::<usize>().ok())
            .expect("software encoder thread limit");
        assert_eq!(thread_limit, 1);
    }

    #[test]
    fn every_encoder_declares_codec_and_pixel_format() {
        for encoder in [
            H264Encoder::NvidiaNvenc,
            H264Encoder::IntelQuickSync,
            H264Encoder::AmdAmf,
            H264Encoder::SoftwareX264,
        ] {
            let args = encoder.video_args(23);
            assert!(args.windows(2).any(|pair| pair[0] == "-c:v"));
            assert!(args.windows(2).any(|pair| pair[0] == "-pix_fmt"));
        }
    }

    #[test]
    fn hardware_encoders_do_not_queue_b_frames() {
        for encoder in [
            H264Encoder::NvidiaNvenc,
            H264Encoder::IntelQuickSync,
            H264Encoder::AmdAmf,
        ] {
            let args = encoder.video_args(23);
            assert!(args.windows(2).any(|pair| pair == ["-bf", "0"]));
        }
    }

    #[test]
    fn amd_encoder_disables_large_analysis_pools() {
        let args = H264Encoder::AmdAmf.video_args(23);
        assert!(args
            .windows(2)
            .any(|pair| pair == ["-preanalysis", "false"]));
        assert!(args.windows(2).any(|pair| pair == ["-vbaq", "false"]));
    }

    #[test]
    fn every_encoder_bounds_peak_vbv_bitrate() {
        for encoder in [
            H264Encoder::NvidiaNvenc,
            H264Encoder::IntelQuickSync,
            H264Encoder::AmdAmf,
            H264Encoder::SoftwareX264,
        ] {
            let args = encoder.video_args(23);
            assert!(args.windows(2).any(|pair| pair[0] == "-maxrate"));
            assert!(args.windows(2).any(|pair| pair[0] == "-bufsize"));
        }
    }
}
