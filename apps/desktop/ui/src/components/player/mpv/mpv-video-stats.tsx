import { Check, Loader2, X, Zap } from "lucide-react";
import { type TranslationKey, type UiLocale, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatBytes, formatTime } from "../luna/luna-player-utils";
import type { PlayerScrobbleTelemetry } from "../player-contract";
import {
	PlayerStatsOverlay,
	type PlayerStatsSection,
	useDraggableOverlayFrame,
} from "../ui/player-overlays";
import { FRAME_HEIGHT, FRAME_WIDTH, type MpvState } from "./use-mpv-playback";

const missing = "—";
const fixed = (value: number | null | undefined, unit = "", digits = 0) =>
	value != null && Number.isFinite(value)
		? `${value.toFixed(digits)}${unit}`
		: missing;
const size = (value: number | null | undefined, suffix = "") =>
	value != null && Number.isFinite(value) && value >= 0
		? `${formatBytes(value)}${suffix}`
		: missing;
const bitrate = (value: number | undefined) =>
	fixed(value == null ? null : value / 1000, " kb/s");
const row = (label: string, value?: string | null) => ({
	label,
	value: value || missing,
});

type TranslateFn = (
	key: TranslationKey,
	vars?: Record<string, string | number>,
) => string;

const formatClock = (epochMs: number | null, locale: UiLocale) => {
	if (!epochMs) return null;
	const date = new Date(epochMs);
	if (Number.isNaN(date.getTime())) return null;
	return date.toLocaleTimeString(locale, {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
};

const formatLibraryStatus = (status: string | null, t: TranslateFn) => {
	const value = String(status ?? "").trim().toLowerCase();
	if (value === "watching") return t("player.scrobble.libStatus.watching");
	if (value === "completed") return t("player.scrobble.libStatus.completed");
	if (value === "planned" || value === "planning")
		return t("player.scrobble.libStatus.planned");
	if (value === "paused") return t("player.scrobble.libStatus.paused");
	if (value === "dropped") return t("player.scrobble.libStatus.dropped");
	return null;
};

function buildScrobbleSection(
	state: MpvState,
	scrobbleTelemetry: PlayerScrobbleTelemetry,
	t: TranslateFn,
	locale: UiLocale,
): {
	section: PlayerStatsSection;
	percentNow: number | null;
	targetPercent: number;
} {
	const duration = state.duration > 0 ? state.duration : 0;
	const percentNow =
		duration > 0
			? Math.max(0, Math.min(100, Math.round((state.time / duration) * 100)))
			: null;
	const pctTarget =
		duration > 0 ? duration * (scrobbleTelemetry.thresholdPercent / 100) : null;
	const remTarget =
		duration > scrobbleTelemetry.minDurationForRemaining
			? Math.max(0, duration - scrobbleTelemetry.thresholdRemainingSeconds)
			: null;
	const effectiveTarget =
		pctTarget !== null && remTarget !== null
			? Math.min(pctTarget, remTarget)
			: (pctTarget ?? remTarget);
	const effectiveTargetPercent =
		duration > 0 && effectiveTarget !== null
			? Math.round((effectiveTarget / duration) * 100)
			: scrobbleTelemetry.thresholdPercent;

	const scrobbleStateLabel = (() => {
		if (scrobbleTelemetry.state === "scrobbled")
			return t("player.scrobble.state.scrobbled");
		if (scrobbleTelemetry.state === "saving")
			return t("player.scrobble.state.saving");
		if (scrobbleTelemetry.state === "unavailable")
			return t("player.scrobble.state.unavailable");
		if (scrobbleTelemetry.state === "error")
			return t("player.scrobble.state.error");
		return state.paused
			? t("player.scrobble.state.monitoringPaused")
			: t("player.more.monitoring");
	})();

	const epLabel = scrobbleTelemetry.totalEpisodes
		? t("player.scrobble.epOfTotal", {
				current: scrobbleTelemetry.episodeNumber,
				total: scrobbleTelemetry.totalEpisodes,
			})
		: t("player.episodes.epShort", {
				number: scrobbleTelemetry.episodeNumber,
			});

	const triggerLabel = (() => {
		if (scrobbleTelemetry.state === "unavailable") return missing;
		const targetText =
			effectiveTarget !== null
				? `${effectiveTargetPercent}% (${formatTime(effectiveTarget)})`
				: t("player.scrobble.triggerFallback", {
						percent: scrobbleTelemetry.thresholdPercent,
					});
		if (scrobbleTelemetry.state === "scrobbled") {
			return t("player.scrobble.triggerReached", { target: targetText });
		}
		return percentNow !== null
			? t("player.scrobble.triggerProgress", {
					percent: percentNow,
					target: targetText,
				})
			: t("player.scrobble.triggerAt", { target: targetText });
	})();

	const lastSyncClock = formatClock(scrobbleTelemetry.lastSavedAt, locale);
	const lastSyncLabel =
		scrobbleTelemetry.lastSavedPosition !== null && lastSyncClock
			? `${formatTime(scrobbleTelemetry.lastSavedPosition)} · ${lastSyncClock}`
			: t("player.scrobble.waitingPlayback");

	const scrobbledClock = formatClock(scrobbleTelemetry.scrobbledAt, locale);
	const scrobbledMomentLabel =
		scrobbleTelemetry.scrobbledPosition !== null && scrobbledClock
			? `${formatTime(scrobbleTelemetry.scrobbledPosition)}${scrobbleTelemetry.scrobbledPercent !== null ? ` (${scrobbleTelemetry.scrobbledPercent}%)` : ""} · ${scrobbledClock}`
			: scrobbleTelemetry.state === "scrobbled"
				? t("player.scrobble.completedThisSession")
				: t("player.scrobble.notReachedYet");

	const statusText = formatLibraryStatus(scrobbleTelemetry.libraryStatus, t);
	const watchedText =
		scrobbleTelemetry.libraryProgress !== null
			? scrobbleTelemetry.totalEpisodes
				? t("player.scrobble.watchedOfTotal", {
						watched: scrobbleTelemetry.libraryProgress,
						total: scrobbleTelemetry.totalEpisodes,
					})
				: t("player.scrobble.watchedCount", {
						watched: scrobbleTelemetry.libraryProgress,
					})
			: null;
	const librarySummary =
		[statusText, watchedText].filter(Boolean).join(" · ") || missing;

	const scrobbleRows = [
		row(t("player.scrobble.row.state"), scrobbleStateLabel),
		row(t("player.scrobble.row.episode"), epLabel),
		row(t("player.scrobble.row.trigger"), triggerLabel),
		row(t("player.scrobble.row.lastSync"), lastSyncLabel),
		row(t("player.scrobble.row.scrobbledAt"), scrobbledMomentLabel),
		row(t("player.scrobble.row.localLibrary"), librarySummary),
	];
	if (scrobbleTelemetry.lastError) {
		scrobbleRows.push(
			row(t("player.scrobble.row.error"), scrobbleTelemetry.lastError),
		);
	} else if (scrobbleTelemetry.reason) {
		scrobbleRows.push(
			row(t("player.scrobble.row.detail"), scrobbleTelemetry.reason),
		);
	}

	return {
		section: { title: t("player.more.scrobbling"), rows: scrobbleRows },
		percentNow,
		targetPercent: effectiveTargetPercent,
	};
}

const SCROBBLE_FRAME_STORAGE_KEY = "waluna-scrobble-frame-v1";
const SCROBBLE_INITIAL_FRAME = {
	x: 16,
	y: 12,
	width: 348,
	height: 296,
};

export function MpvScrobbleOverlay({
	state,
	scrobbleTelemetry,
	onForceScrobble,
	onClose,
}: {
	state: MpvState;
	scrobbleTelemetry: PlayerScrobbleTelemetry;
	onForceScrobble?: () => void;
	onClose: () => void;
}) {
	const { t, locale } = useI18n();
	const {
		overlayRef,
		scrollContainerRef,
		frame,
		isDragging,
		beginPointerOperation,
		movePointerOperation,
		endPointerOperation,
	} = useDraggableOverlayFrame({
		storageKey: SCROBBLE_FRAME_STORAGE_KEY,
		initialFrame: SCROBBLE_INITIAL_FRAME,
		minWidth: 280,
		minHeight: 224,
	});
	const { section, percentNow, targetPercent } = buildScrobbleSection(
		state,
		scrobbleTelemetry,
		t,
		locale,
	);
	const isScrobbled = scrobbleTelemetry.state === "scrobbled";
	const isSaving = scrobbleTelemetry.state === "saving";
	const isUnavailable = scrobbleTelemetry.state === "unavailable";
	const isError = scrobbleTelemetry.state === "error";
	const barFill = isScrobbled ? 100 : (percentNow ?? 0);

	return (
		<div
			ref={overlayRef}
			role="dialog"
			aria-label={t("player.scrobble.overlayAria")}
			data-waluna-no-window-drag
			onMouseDown={(event) => event.stopPropagation()}
			onPointerDown={(event) => beginPointerOperation(event, "move")}
			onPointerMove={movePointerOperation}
			onPointerUp={endPointerOperation}
			onPointerCancel={endPointerOperation}
			className={cn(
				"waluna-overlay-font waluna-library-popover pointer-events-auto absolute z-[62] flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-950/90 text-zinc-100 shadow-2xl backdrop-blur-md select-none touch-none",
				isDragging ? "cursor-grabbing" : "cursor-grab",
			)}
			style={{
				left: frame.x,
				top: frame.y,
				width: frame.width,
				height: frame.height,
			}}
		>
			<div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
				<div className="flex items-center gap-2">
					<span
						className={cn(
							"size-2 rounded-full",
							isUnavailable
								? "bg-zinc-500"
								: isError
									? "bg-red-400"
									: isScrobbled
										? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]"
										: "animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]",
						)}
					/>
					<h3 className="text-xs font-semibold tracking-tight text-zinc-100">
						{t("player.more.scrobbling")}
					</h3>
				</div>
				<button
					type="button"
					data-no-overlay-drag
					onClick={onClose}
					onMouseDown={(event) => event.stopPropagation()}
					onPointerDown={(event) => event.stopPropagation()}
					aria-label={t("player.scrobble.closeAria")}
					className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
				>
					<X size={14} />
				</button>
			</div>

			<div
				ref={scrollContainerRef}
				className="player-settings-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3"
			>
				<div className="relative mb-3.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
					<div
						className={cn(
							"h-full rounded-full transition-[width,background-color] duration-300 ease-out",
							isScrobbled ? "bg-emerald-400" : "bg-zinc-300",
						)}
						style={{ width: `${Math.max(0, Math.min(100, barFill))}%` }}
					/>
					<div
						className="absolute top-0 bottom-0 w-0.5 bg-emerald-300/80"
						style={{ left: `${Math.max(0, Math.min(100, targetPercent))}%` }}
						title={t("player.scrobble.triggerTitle", {
							percent: targetPercent,
						})}
					/>
				</div>

				<dl className="space-y-1.5 text-[11px] leading-snug">
					{section.rows.map(({ label, value }) => (
						<div
							key={label}
							className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-x-2"
						>
							<dt className="font-normal text-zinc-400">{label}</dt>
							<dd className="break-words text-right font-medium tabular-nums text-zinc-100">
								{value}
							</dd>
						</div>
					))}
				</dl>
			</div>

			{onForceScrobble && (
				<div className="px-4 pb-3.5 pt-1">
					<button
						type="button"
						data-no-overlay-drag
						disabled={isUnavailable || isSaving}
						onClick={onForceScrobble}
						onMouseDown={(event) => event.stopPropagation()}
						onPointerDown={(event) => event.stopPropagation()}
						className={cn(
							"flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-40",
							isScrobbled
								? "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
								: "bg-zinc-300 text-zinc-950 hover:bg-zinc-200",
						)}
					>
						{isSaving ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								<span>{t("player.scrobble.state.saving")}</span>
							</>
						) : isScrobbled ? (
							<>
								<Check className="size-3.5 text-emerald-400" />
								<span>{t("player.scrobble.forceAgain")}</span>
							</>
						) : (
							<>
								<Zap className="size-3.5" />
								<span>
									{t("player.scrobble.forceEpisode", {
										episode: scrobbleTelemetry.episodeNumber,
									})}
								</span>
							</>
						)}
					</button>
				</div>
			)}

			<button
				type="button"
				data-no-overlay-drag
				aria-label={t("player.scrobble.resizeAria")}
				className="absolute bottom-0 right-0 size-5 cursor-se-resize touch-none"
				onMouseDown={(event) => event.stopPropagation()}
				onPointerDown={(event) => {
					event.stopPropagation();
					beginPointerOperation(event, "resize");
				}}
				onPointerMove={movePointerOperation}
				onPointerUp={endPointerOperation}
				onPointerCancel={endPointerOperation}
			>
				<span
					aria-hidden="true"
					className="absolute bottom-1 right-1 size-2.5 border-b border-r border-white/35"
				/>
			</button>
		</div>
	);
}

export function MpvVideoStats({
	state,
	scrobbleTelemetry,
	skipStatus,
	onClose,
}: {
	state: MpvState;
	scrobbleTelemetry?: PlayerScrobbleTelemetry | null;
	skipStatus: string;
	onClose: () => void;
}) {
	const { t, locale } = useI18n();
	const stats = state.stats;
	const isWid = state.renderMode === "wid" || stats?.renderMode === "wid";
	const yesNo = (value?: string) =>
		value === "yes"
			? t("player.stats.yes")
			: value === "no"
				? t("player.stats.no")
				: missing;
	const detail = (key: string) => stats?.details?.[key];
	const numeric = (key: string) => {
		const value = detail(key);
		return value !== undefined && Number.isFinite(Number(value))
			? Number(value)
			: undefined;
	};
	const track = (kind: "audio" | "sub") => {
		const current = state.tracks.find(
			(track) => track.kind === kind && track.selected,
		);
		if (!current)
			return state.loaded && kind === "sub" ? t("player.stats.subOff") : missing;
		return [`#${current.id}`, current.label, current.language, current.codec]
			.filter(Boolean)
			.join(" · ");
	};
	const sections: PlayerStatsSection[] = [
		{
			title: t("player.stats.section.video"),
			rows: [
				row(t("player.stats.video.resolution"), stats?.resolution),
				row(
					isWid
						? t("player.stats.video.output")
						: t("player.stats.video.canvasOutput"),
					isWid
						? t("player.stats.video.nativeGpu")
						: `${FRAME_WIDTH}×${FRAME_HEIGHT} · RGB`,
				),
				row(t("player.stats.video.codec"), stats?.videoCodec),
				row(
					t("player.stats.video.profileDecoder"),
					[
						detail("current-tracks/video/codec-profile"),
						detail("current-tracks/video/decoder"),
					]
						.filter(Boolean)
						.join(" · "),
				),
				row(
					t("player.stats.video.decoding"),
					stats?.hardwareDecoder === "no"
						? t("player.stats.video.software")
						: stats?.hardwareDecoder,
				),
				row(t("player.stats.video.bitrate"), bitrate(numeric("video-bitrate"))),
				row(
					t("player.stats.video.pixelFormat"),
					detail("video-params/pixelformat"),
				),
				row(
					t("player.stats.video.aspectRotation"),
					`${fixed(numeric("video-params/aspect"), ":1", 2)} · ${fixed(numeric("video-params/rotate"), "°")}`,
				),
				row(
					t("player.stats.video.colorMatrixRange"),
					[
						detail("video-params/colormatrix"),
						detail("video-params/colorlevels"),
					]
						.filter(Boolean)
						.join(" · "),
				),
				row(
					t("player.stats.video.primariesTransfer"),
					[detail("video-params/primaries"), detail("video-params/gamma")]
						.filter(Boolean)
						.join(" · "),
				),
				row(
					t("player.stats.video.sigPeak"),
					fixed(numeric("video-params/sig-peak"), "", 2),
				),
			],
		},
		{
			title: t("player.stats.section.playback"),
			rows: [
				row(
					t("player.stats.playback.state"),
					state.ended
						? t("player.stats.state.ended")
						: state.buffering
							? t("player.stats.state.buffering")
							: !state.loaded
								? t("player.stats.state.loading")
								: detail("seeking") === "yes"
									? t("player.stats.state.seeking")
									: state.paused
										? t("player.stats.state.paused")
										: t("player.stats.state.playing"),
				),
				row(
					t("player.stats.playback.positionDuration"),
					`${formatTime(state.time)} / ${state.duration ? formatTime(state.duration) : missing}`,
				),
				row(t("player.stats.playback.speed"), fixed(state.speed, "×", 2)),
				row(
					t("player.stats.playback.sourceFps"),
					fixed(stats?.sourceFps, " fps", 2),
				),
				row(
					t("player.stats.playback.vfFps"),
					fixed(numeric("estimated-vf-fps"), " fps", 2),
				),
				...(!isWid
					? [
							row(
								t("player.stats.playback.webviewFps"),
								fixed(
									state.paused || state.buffering || state.ended
										? null
										: state.presentedFps,
									" fps",
									1,
								),
							),
							row(
								t("player.stats.playback.presentedFrames"),
								fixed(state.presentedFrames),
							),
						]
					: []),
				row(t("player.stats.playback.voDrops"), fixed(stats?.voDrops)),
				row(
					t("player.stats.playback.decoderDrops"),
					fixed(stats?.decoderDrops),
				),
				row(
					t("player.stats.playback.mistimedDelayed"),
					`${fixed(numeric("mistimed-frame-count"))} / ${fixed(numeric("vo-delayed-frame-count"))}`,
				),
				row(
					t("player.stats.playback.frameTransport"),
					isWid || state.frameDelivery === "wid"
						? t("player.stats.transport.wid")
						: state.frameDelivery === "shared"
							? t("player.stats.transport.shared")
							: state.frameDelivery === "ipc"
								? t("player.stats.transport.ipc")
								: missing,
				),
				row(t("player.stats.playback.skipMarkers"), skipStatus),
				row(
					t("player.stats.playback.fileChapters"),
					fixed(state.chapters?.length),
				),
			],
		},
		{
			title: t("player.stats.section.audioSub"),
			rows: [
				row(t("player.stats.audio.track"), track("audio")),
				row(t("player.stats.audio.codec"), stats?.audioCodec),
				row(t("player.stats.audio.bitrate"), bitrate(numeric("audio-bitrate"))),
				row(
					t("player.stats.audio.inputRateChannels"),
					`${fixed(numeric("audio-params/samplerate"), " Hz")} · ${detail("audio-params/hr-channels") ?? missing}`,
				),
				row(
					t("player.stats.audio.outputRateChannels"),
					`${fixed(numeric("audio-out-params/samplerate"), " Hz")} · ${detail("audio-out-params/hr-channels") ?? missing}`,
				),
				row(
					t("player.stats.audio.sampleFormat"),
					detail("audio-params/format"),
				),
				row(
					t("player.stats.audio.volume"),
					state.muted
						? t("player.stats.audio.muted")
						: fixed(state.volume * 100, "%"),
				),
				row(
					t("player.stats.audio.avSync"),
					fixed((numeric("avsync") ?? NaN) * 1000, " ms", 1),
				),
				row(
					t("player.stats.audio.avSyncTotal"),
					fixed((numeric("total-avsync-change") ?? NaN) * 1000, " ms", 1),
				),
				row(
					t("player.stats.audio.delay"),
					fixed(numeric("audio-delay"), " s", 3),
				),
				row(t("player.stats.sub.track"), track("sub")),
				row(t("player.stats.sub.delay"), fixed(numeric("sub-delay"), " s", 3)),
			],
		},
		{
			title: t("player.stats.section.inputBuffer"),
			rows: [
				row(t("player.stats.input.container"), detail("file-format")),
				row(t("player.stats.input.mediaSize"), size(numeric("file-size"))),
				row(t("player.stats.input.streamPos"), size(numeric("stream-pos"))),
				row(t("player.stats.input.seekable"), yesNo(detail("seekable"))),
				row(
					t("player.stats.input.readRate"),
					size(stats?.inputBytesPerSecond, "/s"),
				),
				row(
					t("player.stats.input.bufferDuration"),
					fixed(stats?.bufferSeconds, " s", 1),
				),
				row(t("player.stats.input.bufferSize"), size(stats?.bufferBytes)),
				row(
					t("player.stats.input.forwardBytes"),
					size(numeric("demuxer-cache-state/fw-bytes")),
				),
				row(
					t("player.stats.input.bufferUntil"),
					fixed(numeric("demuxer-cache-time"), " s", 1),
				),
				row(
					t("player.stats.input.resumeFill"),
					fixed(numeric("cache-buffering-state"), "%"),
				),
				row(
					t("player.stats.input.cacheIdle"),
					yesNo(detail("demuxer-cache-idle")),
				),
				row(
					t("player.stats.input.eofCached"),
					yesNo(detail("demuxer-cache-state/eof-cached")),
				),
			],
		},
	];

	if (scrobbleTelemetry) {
		sections.unshift(
			buildScrobbleSection(state, scrobbleTelemetry, t, locale).section,
		);
	}

	return <PlayerStatsOverlay nativeSections={sections} onClose={onClose} />;
}
