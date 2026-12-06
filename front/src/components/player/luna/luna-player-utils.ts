import type { CaptionAppearance } from "../constants/captions";
import type { VideoStats } from "../player-types";

export const LUNA_IDLE_MS = 3000;

export function clamp(value: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
	return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

export function formatTime(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "00:00";
	const seconds = Math.floor(totalSeconds);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const secs = seconds % 60;
	if (hours > 0)
		return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
	return `${minutes}:${String(secs).padStart(2, "0")}`;
}

export function formatBytes(bytes: number | null | undefined): string {
	if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "0 B";
	if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
	if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${Math.round(bytes)} B`;
}

export function initialStats(stats?: Partial<VideoStats>): VideoStats {
	return {
		resolution: "N/A",
		bitrate: "N/A",
		framerate: "N/A",
		codec: "N/A",
		bufferHealth: 0,
		bandwidth: "N/A",
		latency: "N/A",
		downloaded: "N/A",
		segments: 0,
		decodedFrames: 0,
		droppedFrames: 0,
		stalls: 0,
		audioCodec: "N/A",
		currentQuality: "Original",
		mode: "Direct",
		...stats,
	};
}

export function createDefaultCaptionAppearance(): CaptionAppearance {
	return {
		color: "white",
		size: "md",
		bg: "semi",
		position: "bottom",
		bold: false,
	};
}
