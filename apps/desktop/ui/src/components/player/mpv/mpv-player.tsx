import { useQuery } from "@tanstack/react-query";
import { BookmarkCheck, Check } from "lucide-react";
import {
	type SetStateAction,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import {
	formatQualityLabel,
	parseQualityHeight,
} from "@/features/watch/utils/watch-utils";
import { cn } from "@/lib/utils";
import { ASS_SIZE_SCALE } from "../constants/captions";
import {
	useLunaFullscreenState,
	useLunaKeepControlsVisible,
	useLunaPopupDismiss,
} from "../luna/hooks/use-luna-document-effects";
import { useLunaKeyboardShortcuts } from "../luna/hooks/use-luna-keyboard-shortcuts";
import { LunaActionControls } from "../luna/luna-action-controls";
import { LunaEpisodePanel } from "../luna/luna-episode-panel";
import type { BottomPopup, SettingsPage } from "../luna/luna-player.types";
import {
	clamp,
	createDefaultCaptionAppearance,
	formatTime,
	LUNA_IDLE_MS,
} from "../luna/luna-player-utils";
import { LunaTimeline } from "../luna/luna-timeline";
import { LunaTopControls } from "../luna/luna-top-controls";
import { LunaTransportControls } from "../luna/luna-transport-controls";
import type { PlayerProps } from "../player-contract";
import {
	PlayerPausedTitle,
	PlayerSeekFeedback,
	PlayerSkipIntroButton,
} from "../ui/player-overlays";
import { captureCanvasScreenshot } from "../utils/player-dom";
import { getPrimarySrc } from "../utils/source-utils";
import { chapterSkipIntervals, loadEpisodeSkips } from "./episode-skips";
import { MpvLoadingIndicator } from "./mpv-loading-stage";
import { MpvScrobbleOverlay, MpvVideoStats } from "./mpv-video-stats";
import { FRAME_HEIGHT, FRAME_WIDTH, useMpvPlayback } from "./use-mpv-playback";

const languages = new Intl.DisplayNames("pt-BR", {
	type: "language",
	fallback: "none",
});
function displayLanguage(code: string) {
	if (!code || code === "und") return "";
	try {
		return languages.of(code.replaceAll("_", "-")) ?? code;
	} catch {
		return code;
	}
}

export function MpvPlayer(props: PlayerProps) {
	const container = useRef<HTMLElement>(null);
	const controlsBar = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const [visible, setVisible] = useState(true);
	const [showEpisodes, setShowEpisodes] = useState(false);
	const [showStats, setShowStats] = useState(false);
	const [showScrobble, setShowScrobble] = useState(false);
	const [fullscreen, setFullscreen] = useState(false);
	const [popup, setPopup] = useState<BottomPopup>(null);
	const [settingsPage, setSettingsPage] = useState<SettingsPage>("main");
	const [captions, setCaptions] = useState(createDefaultCaptionAppearance);
	const [dragTime, setDragTime] = useState<number | null>(null);
	const [seekDirection, setSeekDirection] = useState<"fwd" | "bwd" | null>(
		null,
	);
	const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
	const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const popupRef = useRef(popup);
	popupRef.current = popup;
	const { state, control, takeScreenshot, requestThumbnail, getCachedThumbnail } =
		useMpvPlayback(canvas, getPrimarySrc(props.src), props, showStats);
	const isWidMode = state.renderMode === "wid";
	const isTauriDesktop =
		typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

	const duration = state.duration || props.durationSecondsOverride || 0;
	const displayTime = dragTime ?? state.time;
	const episodes = props.episodes ?? [];
	const episodeIndex = props.currentEpisodeIndex ?? 0;
	const subtitles = useMemo(
		() =>
			state.tracks
				.filter((track) => track.kind === "sub")
				.map((track) => ({
					id: track.id,
					label:
						track.label ||
						displayLanguage(track.language) ||
						`Legenda ${track.id}`,
					language: displayLanguage(track.language),
					src: "",
				})),
		[state.tracks],
	);
	const audioTracks = useMemo(
		() =>
			state.tracks
				.filter((track) => track.kind === "audio")
				.map((track) => {
					const language = displayLanguage(track.language);
					return {
						id: track.id,
						label: track.label || language || `Áudio ${track.id}`,
						language,
					};
				}),
		[state.tracks],
	);
	const selectedSubtitle =
		state.tracks.find((track) => track.kind === "sub" && track.selected)?.id ??
		"off";
	const selectedAudio =
		state.tracks.find((track) => track.kind === "audio" && track.selected)
			?.id ?? "";
	const sourceQualities = props.qualities ?? [];
	const videoTrackQualities = useMemo(() => {
		const rawTracks = state.tracks.filter((track) => track.kind === "video");
		if (rawTracks.length <= 1) return [];
		return rawTracks
			.map((track) => {
				const height = parseQualityHeight(track.label);
				return {
					id: track.id,
					label:
						height > 0
							? formatQualityLabel(height, track.label)
							: track.label || `Vídeo ${track.id}`,
					height,
				};
			})
			.sort((a, b) => b.height - a.height);
	}, [state.tracks]);
	const usingSourceQualities = sourceQualities.length > 1;
	const qualities = usingSourceQualities ? sourceQualities : videoTrackQualities;
	const selectedQuality = usingSourceQualities
		? (props.selectedQuality ?? "auto")
		: (state.tracks.find((track) => track.kind === "video" && track.selected)
				?.id ?? "auto");
	const currentQualityLabel =
		selectedQuality === "auto"
			? qualities[0]?.label
				? `Auto (${qualities[0].label})`
				: "Auto"
			: (qualities.find((q) => q.id === selectedQuality)?.label ?? "Auto");
	const controlsVisible =
		visible ||
		state.paused ||
		dragTime !== null ||
		Boolean(popup) ||
		showEpisodes ||
		Boolean(state.error);
	const skipIds = props.episodeSkipIds;
	const skipDuration = Math.round(state.duration);
	const { data: skipTimes, isFetching: fetchingSkips } = useQuery({
		queryKey: [
			"desktop-episode-skips",
			skipIds?.malId,
			skipIds?.anilistId,
			skipIds?.episode,
			skipIds?.title,
			skipIds?.romajiTitle,
			skipIds?.infoSource,
			skipDuration,
		],
		queryFn: ({ signal }) =>
			skipIds ? loadEpisodeSkips(skipIds, skipDuration, signal) : [],
		enabled: Boolean(
			(skipIds?.malId ||
				skipIds?.anilistId ||
				skipIds?.title ||
				skipIds?.romajiTitle) &&
				skipDuration > 0,
		),
		staleTime: 6 * 60 * 60 * 1000,
		gcTime: 10 * 60 * 1000,
		refetchOnWindowFocus: false,
		retry: false,
	});
	const fileSkips = useMemo(
		() => chapterSkipIntervals(state.chapters ?? [], duration),
		[state.chapters, duration],
	);
	const skip =
		skipTimes?.find(
			(item) => state.time >= item.start && state.time < item.end,
		) ??
		fileSkips.find(
			(item) =>
				!skipTimes?.some((remote) => remote.kind === item.kind) &&
				state.time >= item.start &&
				state.time < item.end,
		) ??
		(props.skipIntro &&
		state.time >= props.skipIntro.start &&
		state.time < props.skipIntro.end
			? { ...props.skipIntro, kind: "op" as const }
			: null);
	const seek = (time: number) =>
		control({
			type: "seek",
			value: clamp(time, 0, duration || Number.MAX_SAFE_INTEGER),
		});
	const seekBy = (offset: number) => seek(state.time + offset);
	const togglePlay = () => {
		if (!state.loaded) return;
		if (state.ended) seek(0);
		control({ type: "pause", value: state.ended ? false : !state.paused });
	};
	const setMuted = (action: SetStateAction<boolean>) =>
		control({
			type: "mute",
			value: typeof action === "function" ? action(state.muted) : action,
		});
	const setVolume = (action: SetStateAction<number>) =>
		control({
			type: "volume",
			value: typeof action === "function" ? action(state.volume) : action,
		});
	const setNativeFullscreenFlag = useCallback((value: boolean) => {
		if (value) {
			document.documentElement.dataset.walunaNativeFullscreen = "true";
		} else {
			delete document.documentElement.dataset.walunaNativeFullscreen;
		}
		window.dispatchEvent(new Event("waluna:fullscreen-change"));
	}, []);
	const toggleFullscreen = useCallback(() => {
		if (isTauriDesktop) {
			void import("@tauri-apps/api/window")
				.then(async ({ getCurrentWindow }) => {
					const win = getCurrentWindow();
					const current = await win.isFullscreen();
					const next = !current;
					await win.setFullscreen(next);
					setFullscreen(next);
					setNativeFullscreenFlag(next);
				})
				.catch(() => {});
			return;
		}
		const transition =
			document.fullscreenElement === container.current
				? document.exitFullscreen()
				: container.current?.requestFullscreen();
		void transition?.catch(() => {});
	}, [isTauriDesktop, setNativeFullscreenFlag]);
	const resetIdle = useCallback(() => {
		setVisible(true);
		if (idle.current) clearTimeout(idle.current);
		if (!popup && !showEpisodes)
			idle.current = setTimeout(() => setVisible(false), LUNA_IDLE_MS);
	}, [popup, showEpisodes]);
	const flashSeek = (direction: "fwd" | "bwd") => {
		if (flashTimer.current) clearTimeout(flashTimer.current);
		setSeekDirection(direction);
		flashTimer.current = setTimeout(() => setSeekDirection(null), 500);
	};
	const togglePopup = (
		next: Exclude<BottomPopup, null>,
		page: SettingsPage = "main",
	) => {
		const close =
			popup === next && (next !== "settings" || settingsPage === page);
		if (close) {
			// Freeze current subpage during the close transition so content never snaps mid-exit.
			setPopup(null);
			return;
		}
		if (next === "settings") {
			setSettingsPage(page);
		}
		setPopup(next);
	};

	useLunaFullscreenState(container, setFullscreen);
	useEffect(() => {
		if (!isTauriDesktop) return;
		let cancelled = false;
		const sync = () => {
			void import("@tauri-apps/api/window")
				.then(({ getCurrentWindow }) => getCurrentWindow().isFullscreen())
				.then((value) => {
					if (!cancelled) {
						setFullscreen(value);
						setNativeFullscreenFlag(value);
					}
				})
				.catch(() => {});
		};
		sync();
		window.addEventListener("resize", sync);
		return () => {
			cancelled = true;
			window.removeEventListener("resize", sync);
			setNativeFullscreenFlag(false);
		};
	}, [isTauriDesktop, setNativeFullscreenFlag]);
	useEffect(() => {
		const root = document.documentElement;
		if (isWidMode) {
			root.setAttribute("data-waluna-mpv-wid", "true");
		} else {
			root.removeAttribute("data-waluna-mpv-wid");
		}
		return () => {
			root.removeAttribute("data-waluna-mpv-wid");
		};
	}, [isWidMode]);
	useLunaPopupDismiss(popupRef, setPopup, setSettingsPage);
	useLunaKeepControlsVisible(popup, showEpisodes, setVisible, idle);
	useLunaKeyboardShortcuts({
		onTogglePlay: togglePlay,
		onToggleFullscreen: toggleFullscreen,
		onSeekBy: seekBy,
		onFlashSeek: flashSeek,
		onResetIdle: resetIdle,
		setMuted,
		setVolume,
		setShowStats,
		setBottomPopup: setPopup,
		setSettingsPage,
		setShowEpisodes,
	});
	useEffect(() => {
		if (!state.paused) resetIdle();
		return () => {
			if (idle.current) clearTimeout(idle.current);
		};
	}, [resetIdle, state.paused]);
	useEffect(
		() => () => {
			if (flashTimer.current) clearTimeout(flashTimer.current);
		},
		[],
	);
	useEffect(() => {
		if (state.loaded)
			control({ type: "subtitleScale", value: ASS_SIZE_SCALE[captions.size] });
	}, [captions.size, control, state.loaded]);
	useEffect(() => {
		const viewport = container.current;
		const bar = controlsBar.current;
		if (!state.loaded || !viewport || !bar) return;
		let lastPosition = 0;
		const update = () => {
			const height = viewport.clientHeight;
			const aspect =
				state.videoAspect && state.videoAspect > 0 ? state.videoAspect : 16 / 9;
			const pictureHeight = Math.min(height, viewport.clientWidth / aspect);
			if (!pictureHeight) return;
			const controlsHeight = bar.offsetHeight;
			viewport.style.setProperty("--mpv-chrome-height", `${controlsHeight}px`);
			const overlap = Math.max(
				0,
				controlsHeight + 10 - (height - pictureHeight) / 2,
			);
			const position = controlsVisible
				? Math.round(clamp(100 - (overlap / pictureHeight) * 100, 65, 100))
				: 100;
			if (position !== lastPosition) {
				lastPosition = position;
				control({ type: "subtitlePosition", value: position });
			}
		};
		update();
		if (typeof ResizeObserver === "undefined") return;
		const resize = new ResizeObserver(update);
		resize.observe(viewport);
		resize.observe(bar);
		return () => resize.disconnect();
	}, [control, controlsVisible, state.loaded, state.videoAspect]);

	return createPortal(
		<section
			ref={container}
			data-desktop-mpv-player
			aria-label="Player de vídeo"
			className={cn(
				"group/player fixed inset-0 z-[200] isolate overflow-hidden font-sans text-white select-none",
				isWidMode ? "bg-transparent" : "bg-black",
				!controlsVisible && "cursor-none",
			)}
			onPointerMove={resetIdle}
			onFocus={resetIdle}
			onKeyDownCapture={resetIdle}
		>
			{!isWidMode && (
				<canvas
					ref={canvas}
					width={FRAME_WIDTH}
					height={FRAME_HEIGHT}
					className="absolute inset-0 size-full object-contain"
				/>
			)}
			<button
				className="absolute inset-0 size-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white/70"
				type="button"
				tabIndex={-1}
				aria-label={state.paused ? "Reproduzir" : "Pausar"}
				onClick={() => {
					togglePlay();
					resetIdle();
				}}
			/>
			{!state.firstFrame && props.poster && (
				<img
					src={props.poster}
					alt=""
					className="pointer-events-none absolute inset-0 size-full object-cover opacity-40"
				/>
			)}
			{state.error ? (
				<p
					role="alert"
					className="pointer-events-none absolute inset-x-4 top-1/2 z-30 mx-auto max-w-md -translate-y-1/2 rounded-lg bg-black/85 p-4 text-center text-sm text-white"
				>
					{state.error}
				</p>
			) : (
				(!state.loaded || state.firstFrame === false || state.buffering) && (
					<MpvLoadingIndicator
						imageSrc={props.loadingImageSrc}
						className="pointer-events-none absolute inset-0 z-30 justify-center"
					/>
				)
			)}
			<PlayerSeekFeedback direction={seekDirection} />
			<PlayerPausedTitle
				title={props.title}
				episodeTitle={props.episodeTitle}
				className={state.loaded && state.paused ? "opacity-100" : "opacity-0"}
			/>
			<LunaTopControls
				visible={controlsVisible}
				hasEpisodes={episodes.length > 0}
				showEpisodes={showEpisodes}
				onBack={props.onBack}
				onToggleEpisodes={() => setShowEpisodes(!showEpisodes)}
			/>
			<PlayerSkipIntroButton
				visible={Boolean(skip)}
				label={skip?.kind === "ed" ? "Pular encerramento" : "Pular abertura"}
				controlsVisible={controlsVisible}
				className="bottom-[calc(var(--mpv-chrome-height,5rem)+0.75rem)] z-[41] cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
				onSkip={() => {
					if (skip) seek(skip.end);
				}}
			/>
			<LunaEpisodePanel
				episodes={episodes}
				currentEpisodeIndex={episodeIndex}
				season={props.season}
				visible={controlsVisible}
				showEpisodes={showEpisodes}
				onClose={() => setShowEpisodes(false)}
				onSelect={(episode, index) => {
					setShowEpisodes(false);
					props.onEpisodeSelect?.(episode, index);
				}}
			/>
			{showStats && (
				<MpvVideoStats
					state={state}
					scrobbleTelemetry={props.scrobbleTelemetry}
					skipStatus={
						[
							skipTimes?.length ? `${skipTimes.length} do catálogo` : null,
							fileSkips.length ? `${fileSkips.length} do arquivo` : null,
							props.skipIntro ? "Abertura fornecida pela fonte" : null,
						]
							.filter(Boolean)
							.join(" · ") ||
						(fetchingSkips ? "Consultando…" : "Sem marcação compatível")
					}
					onClose={() => setShowStats(false)}
				/>
			)}
			{showScrobble && props.scrobbleTelemetry && (
				<MpvScrobbleOverlay
					state={state}
					scrobbleTelemetry={props.scrobbleTelemetry}
					onForceScrobble={props.onForceScrobble}
					onClose={() => setShowScrobble(false)}
				/>
			)}
			{props.scrobbleNotice && (
				<div
					role="status"
					aria-live="polite"
					className={cn(
						"waluna-overlay-font waluna-library-popover pointer-events-none absolute right-5 z-[75] inline-flex items-center gap-2 rounded-lg bg-zinc-950/92 px-3.5 py-2 text-xs font-medium text-zinc-100 shadow-2xl backdrop-blur-md",
						fullscreen ? "top-5" : "top-12",
					)}
				>
					{props.scrobbleNotice.kind === "scrobbled" ? (
						<Check className="size-3.5 shrink-0 text-zinc-100" />
					) : (
						<BookmarkCheck className="size-3.5 shrink-0 text-zinc-300" />
					)}
					<span>{props.scrobbleNotice.message}</span>
				</div>
			)}
			<div
				ref={controlsBar}
				data-controls
				data-visible={controlsVisible}
				className={cn(
					"absolute inset-x-0 bottom-0 z-40 isolate flex flex-col gap-2 px-5 pb-4 transition-[transform,opacity] duration-[240ms] motion-reduce:transition-none before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:-z-10 before:h-[calc(100%+5rem)] before:bg-gradient-to-t before:from-black/80 before:via-black/20 before:to-transparent",
					controlsVisible
						? "translate-y-0 opacity-100"
						: "pointer-events-none translate-y-4 opacity-0",
				)}
			>
				<LunaTimeline
					displayTime={displayTime}
					duration={duration}
					durationLabel={formatTime(duration)}
					seekProgress={
						duration > 0 ? clamp((displayTime / duration) * 100, 0, 100) : 0
					}
					bufferedRanges={state.bufferedRanges}
					bufferedUntil={state.bufferedUntil}
					chapters={state.chapters}
					videoAspect={state.videoAspect}
					onRequestThumbnail={
						state.loaded && state.seekable !== false
							? requestThumbnail
							: undefined
					}
					getCachedThumbnail={
						state.loaded && state.seekable !== false
							? getCachedThumbnail
							: undefined
					}
					onDragStart={() => setDragTime(state.time)}
					onDragChange={setDragTime}
					onDragCancel={() => {
						setDragTime(null);
						resetIdle();
					}}
					onDragFinish={(time) => {
						setDragTime(null);
						resetIdle();
						if (state.loaded) seek(time);
					}}
				/>
				<div className="flex w-full items-center justify-between">
					<LunaTransportControls
						paused={state.paused}
						muted={state.muted}
						volume={state.volume}
						volumeProgress={state.muted ? 0 : state.volume * 100}
						onTogglePlay={togglePlay}
						onSeekBy={seekBy}
						onFlashSeek={flashSeek}
						onMutedChange={setMuted}
						onVolumeChange={setVolume}
					/>
					<LunaActionControls
						speed={state.speed}
						hasNext={Boolean(
							props.onNextEpisode && episodeIndex < episodes.length - 1,
						)}
						selectedSubtitle={selectedSubtitle}
						bottomPopup={popup}
						settingsPage={settingsPage}
						showStats={showStats}
						showScrobble={showScrobble}
						scrobbleState={props.scrobbleTelemetry?.state}
						isFullscreen={fullscreen}
						selectedQuality={selectedQuality}
						qualities={qualities}
						subtitles={subtitles}
						selectedAudio={selectedAudio}
						audioTracks={audioTracks}
						captionAppearance={captions}
						currentSubLabel={
							subtitles.find((track) => track.id === selectedSubtitle)?.label ??
							"Desligado"
						}
						currentAudioLabel={
							audioTracks.find((track) => track.id === selectedAudio)?.label ??
							"Auto"
						}
						currentQualityLabel={currentQualityLabel}
						setSettingsPage={setSettingsPage}
						setCaptionAppearance={setCaptions}
						onSubtitleSettings={() => togglePopup("subtitles")}
						onTogglePopup={(next) => togglePopup(next)}
						onNextEpisode={props.onNextEpisode}
						onSpeed={(value) => control({ type: "speed", value })}
						onQuality={(id) => {
							if (usingSourceQualities) {
								props.onQualityChange?.(id, state.time);
							} else {
								control({
									type: "video",
									value: id === "auto" ? null : Number(id),
								});
							}
							setPopup(null);
						}}
						onSubtitle={(id) =>
							control({
								type: "subtitle",
								value: id === "off" ? null : Number(id),
							})
						}
						onAudio={(id) => control({ type: "audio", value: Number(id) })}
						onToggleStats={() => {
							setShowStats(!showStats);
							setPopup(null);
						}}
						onToggleScrobble={
							props.scrobbleTelemetry
								? () => {
										setShowScrobble((prev) => !prev);
										setPopup(null);
									}
								: undefined
						}
						onScreenshot={() => {
							if (state.loaded) {
								if (isWidMode) {
									void takeScreenshot?.(props.title, state.time).catch(
										() => {},
									);
								} else if (canvas.current) {
									captureCanvasScreenshot({
										source: canvas.current,
										width: FRAME_WIDTH,
										height: FRAME_HEIGHT,
										title: props.title,
										timeSeconds: state.time,
									});
								}
							}
							setPopup(null);
						}}
						onToggleFullscreen={toggleFullscreen}
					/>
				</div>
			</div>
		</section>,
		document.body,
	);
}
