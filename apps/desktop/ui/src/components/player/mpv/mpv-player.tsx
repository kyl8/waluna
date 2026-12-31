import { useQuery } from "@tanstack/react-query";
import {
	BookmarkCheck,
	Check,
	Maximize2,
	Pause,
	Play,
	SkipForward,
	X,
} from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	type SetStateAction,
	type WheelEvent as ReactWheelEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { WatchTogetherFloatingReactions } from "@/features/rooms/components/WatchTogetherFloatingReactions";
import { WatchTogetherFullscreenToast } from "@/features/rooms/components/WatchTogetherFullscreenToast";
import { useWatchTogether } from "@/features/rooms/context/watch-together-context";
import { usePlayerSession } from "@/features/watch/context/player-session-store";
import {
	formatQualityLabel,
	parseQualityHeight,
} from "@/features/watch/utils/watch-utils";
import { usePlaybackSettings } from "@/hooks/usePlaybackSettings";
import { useI18n } from "@/lib/i18n";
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
	PlayerHudNotice,
	PlayerNextEpisodeOverlay,
	PlayerPausedTitle,
	PlayerSeekFeedback,
	PlayerSkipIntroButton,
} from "../ui/player-overlays";
import {
	resolveNextEpisode,
	shouldShowUpNextCard,
} from "../utils/next-episode";
import { captureCanvasScreenshot } from "../utils/player-dom";
import { getPrimarySrc } from "../utils/source-utils";
import { matchPreferredTrack, normalizeTrackLang } from "../utils/track-language";
import {
	audioVolumeToSlider,
	sliderToAudioVolume,
} from "../utils/volume-curve";
import {
	INITIAL_WINDOW_FOCUS_STATE,
	reduceWindowFocus,
} from "../utils/window-focus-machine";
import { chapterSkipIntervals, loadEpisodeSkips } from "./episode-skips";
import { MpvLoadingIndicator, PlayerEndedScreen } from "./mpv-loading-stage";
import {
	CompactSeekBar,
	CompactVolumeControl,
	MpvMiniplayerShell,
} from "./mpv-miniplayer-shell";
import { MpvScrobbleOverlay, MpvVideoStats } from "./mpv-video-stats";
import { FRAME_HEIGHT, FRAME_WIDTH, useMpvPlayback } from "./use-mpv-playback";

export function MpvPlayer(props: PlayerProps) {
	const { t, locale } = useI18n();
	const languageNames = useMemo(() => {
		try {
			return new Intl.DisplayNames(locale, {
				type: "language",
				fallback: "none",
			});
		} catch {
			return null;
		}
	}, [locale]);
	const displayLanguage = useCallback(
		(code: string) => {
			if (!code || code === "und") return "";
			try {
				return languageNames?.of(code.replaceAll("_", "-")) ?? code;
			} catch {
				return code;
			}
		},
		[languageNames],
	);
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
	const [hudMessage, setHudMessage] = useState<string | null>(null);
	const [subDelay, setSubDelay] = useState(0);
	const [autoplayCancelled, setAutoplayCancelled] = useState(false);
	const [autoplaySecondsLeft, setAutoplaySecondsLeft] = useState<number | null>(
		null,
	);
	const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
	const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const hudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const fullscreenPendingRef = useRef<boolean | null>(null);
	const fullscreenAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const windowFocusRef = useRef(INITIAL_WINDOW_FOCUS_STATE);
	const appliedLangSrcRef = useRef<string>("");
	const popupRef = useRef(popup);
	popupRef.current = popup;
	const playerSession = usePlayerSession();
	const watchTogether = useWatchTogether();
	const playerMode = playerSession?.mode ?? "full";
	const isMiniMode = playerMode === "mini";
	const isPipMode = playerMode === "pip";
	const { playback, patchPlayback } = usePlaybackSettings();
	const primarySrc = getPrimarySrc(props.src);
	const {
		state,
		control,
		takeScreenshot,
		requestThumbnail,
		getCachedThumbnail,
	} = useMpvPlayback(
		canvas,
		primarySrc,
		props,
		showStats,
		playback.screenShareMode,
	);
	const stateRef = useRef(state);
	stateRef.current = state;
	const isWidMode = state.renderMode === "wid";
	const isTauriDesktop =
		typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

	const showHud = useCallback((message: string) => {
		if (hudTimer.current) clearTimeout(hudTimer.current);
		setHudMessage(message);
		hudTimer.current = setTimeout(() => setHudMessage(null), 1300);
	}, []);

	const duration = state.duration || props.durationSecondsOverride || 0;
	const displayTime = dragTime ?? state.time;
	const episodes = props.episodes ?? [];
	const episodeIndex = props.currentEpisodeIndex ?? 0;
	const nextEpisodeInfo = useMemo(
		() =>
			resolveNextEpisode(episodes, episodeIndex, {
				skipFillers: playback.skipFillers,
			}),
		[episodes, episodeIndex, playback.skipFillers],
	);
	const triggerNextEpisode = useCallback(() => {
		if (nextEpisodeInfo && props.onEpisodeSelect) {
			props.onEpisodeSelect(nextEpisodeInfo.episode, nextEpisodeInfo.index);
			return;
		}
		props.onNextEpisode?.();
	}, [nextEpisodeInfo, props.onEpisodeSelect, props.onNextEpisode]);
	const hasNextEpisode = Boolean(
		nextEpisodeInfo ||
			(props.onNextEpisode && episodeIndex < episodes.length - 1),
	);
	const volumeSlider = audioVolumeToSlider(
		state.volume,
		playback.exponentialVolume,
	);
	const subtitles = useMemo(
		() =>
			state.tracks
				.filter((track) => track.kind === "sub")
				.map((track) => ({
					id: track.id,
					label:
						track.label ||
						displayLanguage(track.language) ||
						t("player.tracks.subtitleNumber", { id: track.id }),
					language: displayLanguage(track.language),
					src: "",
				})),
		[displayLanguage, state.tracks, t],
	);
	const internalAudioTracks = useMemo(
		() =>
			state.tracks
				.filter((track) => track.kind === "audio")
				.map((track) => {
					const language = displayLanguage(track.language);
					return {
						id: track.id,
						label:
							track.label ||
							language ||
							t("player.tracks.audioNumber", { id: track.id }),
						language,
					};
				}),
		[displayLanguage, state.tracks, t],
	);
	const sourceAudioOptions = props.sourceAudioOptions ?? [];
	const usingSourceAudio = sourceAudioOptions.length > 1;
	const audioTracks = usingSourceAudio
		? sourceAudioOptions
		: internalAudioTracks;
	const selectedSubtitle =
		state.tracks.find((track) => track.kind === "sub" && track.selected)?.id ??
		"off";
	const selectedAudio = usingSourceAudio
		? props.selectedSourceAudio || sourceAudioOptions[0]?.id || ""
		: (state.tracks.find((track) => track.kind === "audio" && track.selected)
				?.id ?? "");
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
							: track.label || t("player.tracks.videoNumber", { id: track.id }),
					height,
				};
			})
			.sort((a, b) => b.height - a.height);
	}, [state.tracks, t]);
	const usingSourceQualities = sourceQualities.length > 1;
	const qualities = usingSourceQualities
		? sourceQualities
		: videoTrackQualities;
	const selectedQuality = usingSourceQualities
		? (props.selectedQuality ?? "auto")
		: (state.tracks.find((track) => track.kind === "video" && track.selected)
				?.id ?? "auto");
	const currentQualityLabel =
		selectedQuality === "auto"
			? qualities[0]?.label
				? t("player.settings.autoWithLabel", { label: qualities[0].label })
				: t("player.settings.auto")
			: (qualities.find((q) => q.id === selectedQuality)?.label ??
				t("player.settings.auto"));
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
	const seek = useCallback(
		(time: number) => {
			const clamped = clamp(time, 0, duration || Number.MAX_SAFE_INTEGER);
			control({
				type: "seek",
				value: clamped,
			});
			watchTogether?.notifyLocalPlayPauseSeek(
				"seek",
				clamped,
				stateRef.current.speed || 1,
			);
		},
		[control, duration, watchTogether],
	);
	const seekBy = useCallback(
		(offset: number) => seek(stateRef.current.time + offset),
		[seek],
	);
	const togglePlay = useCallback(() => {
		const current = stateRef.current;
		if (!current.loaded) return;
		if (current.ended) seek(0);
		const nextPaused = current.ended ? false : !current.paused;
		windowFocusRef.current = reduceWindowFocus(
			windowFocusRef.current,
			{ type: nextPaused ? "manual-pause" : "manual-play" },
			{
				onWindowBlurAction: playback.onWindowBlurAction,
				autoResumeOnFocus: playback.autoResumeOnFocus,
			},
		).state;
		control({ type: "pause", value: nextPaused });
		watchTogether?.notifyLocalPlayPauseSeek(
			nextPaused ? "pause" : "play",
			current.ended ? 0 : current.time,
			current.speed || 1,
		);
	}, [
		control,
		playback.autoResumeOnFocus,
		playback.onWindowBlurAction,
		seek,
		watchTogether,
	]);
	const setMuted = useCallback(
		(action: SetStateAction<boolean>) =>
			control({
				type: "mute",
				value:
					typeof action === "function" ? action(stateRef.current.muted) : action,
			}),
		[control],
	);
	const setVolume = useCallback(
		(action: SetStateAction<number>) => {
			const currentSlider = audioVolumeToSlider(
				stateRef.current.volume,
				playback.exponentialVolume,
			);
			const nextSlider = clamp(
				typeof action === "function" ? action(currentSlider) : action,
				0,
				1,
			);
			const nextAudio = sliderToAudioVolume(
				nextSlider,
				playback.exponentialVolume,
			);
			control({ type: "volume", value: nextAudio });
		},
		[control, playback.exponentialVolume],
	);
	const applySubtitleDelay = useCallback(
		(nextSeconds: number) => {
			const clamped = Math.round(clamp(nextSeconds, -60, 60) * 10) / 10;
			setSubDelay(clamped);
			control({ type: "subtitleDelay", value: clamped });
			const sign = clamped > 0 ? "+" : "";
			showHud(
				t("player.hud.subtitleDelay", {
					value: `${sign}${clamped.toFixed(1)}s`,
				}),
			);
		},
		[control, showHud, t],
	);
	const adjustSubtitleDelay = useCallback(
		(delta: number) => {
			setSubDelay((prev) => {
				const clamped = Math.round(clamp(prev + delta, -60, 60) * 10) / 10;
				control({ type: "subtitleDelay", value: clamped });
				const sign = clamped > 0 ? "+" : "";
				showHud(
					t("player.hud.subtitleDelay", {
						value: `${sign}${clamped.toFixed(1)}s`,
					}),
				);
				return clamped;
			});
		},
		[control, showHud, t],
	);
	const handleQuickSkip85s = useCallback(() => {
		if (!stateRef.current.loaded) return;
		seekBy(85);
		showHud("+85s");
	}, [seekBy, showHud]);
	const handleTopBack = useCallback(() => {
		if (
			!watchTogether?.room &&
			!stateRef.current.ended &&
			playback.backToMiniplayer &&
			playback.miniplayerEnabled &&
			playerSession &&
			stateRef.current.loaded
		) {
			setPopup(null);
			playerSession.enterMiniplayer();
			return;
		}
		props.onBack?.();
	}, [
		playback.backToMiniplayer,
		playback.miniplayerEnabled,
		playerSession,
		props.onBack,
		watchTogether?.room,
	]);
	const handlePlayerWheel = useCallback(
		(event: ReactWheelEvent<HTMLElement>) => {
			if (
				!playback.wheelVolumeEnabled ||
				popup ||
				showEpisodes ||
				isMiniMode
			) {
				return;
			}
			const delta = event.deltaY < 0 ? 0.05 : -0.05;
			setVolume((value) => clamp(value + delta, 0, 1));
		},
		[
			isMiniMode,
			playback.wheelVolumeEnabled,
			popup,
			setVolume,
			showEpisodes,
		],
	);
	const setNativeFullscreenFlag = useCallback((value: boolean) => {
		if (value) {
			document.documentElement.dataset.walunaNativeFullscreen = "true";
		} else {
			delete document.documentElement.dataset.walunaNativeFullscreen;
		}
		window.dispatchEvent(new Event("waluna:fullscreen-change"));
	}, []);
	const setFsTransitionAttr = useCallback(
		(phase: "hiding" | "entering" | "exiting" | null) => {
			if (typeof document === "undefined") return;
			if (phase) {
				document.documentElement.dataset.walunaFsTransition = phase;
			} else {
				delete document.documentElement.dataset.walunaFsTransition;
			}
		},
		[],
	);
	const toggleFullscreen = useCallback(() => {
		if (isTauriDesktop) {
			const current =
				fullscreenPendingRef.current ??
				(document.documentElement.dataset.walunaNativeFullscreen === "true" ||
					fullscreen);
			const next = !current;
			fullscreenPendingRef.current = next;
			if (fullscreenAnimTimer.current) {
				clearTimeout(fullscreenAnimTimer.current);
				fullscreenAnimTimer.current = null;
			}
			// Hide both topbar and player controls on the exact same compositor frame
			// before snapping the native HWND (no staggered flicker, no stale progressbar).
			setFsTransitionAttr("hiding");
			window.requestAnimationFrame(() => {
				setFullscreen(next);
				setNativeFullscreenFlag(next);
				void import("@tauri-apps/api/core")
					.then(({ invoke }) =>
						invoke<boolean>("waluna_window_set_fullscreen", {
							enabled: next,
						}),
					)
					.catch(async () => {
						const { getCurrentWindow } = await import(
							"@tauri-apps/api/window"
						);
						await getCurrentWindow().setFullscreen(next);
						return next;
					})
					.finally(() => {
						// Wait for WebView2 to settle on the new bounds, then glide
						// controls (and topbar on exit) in together via GPU transform/opacity.
						window.requestAnimationFrame(() => {
							setFsTransitionAttr(next ? "entering" : "exiting");
							fullscreenAnimTimer.current = setTimeout(() => {
								setFsTransitionAttr(null);
								if (fullscreenPendingRef.current === next) {
									fullscreenPendingRef.current = null;
								}
							}, 190);
						});
					});
			});
			return;
		}
		const transition =
			document.fullscreenElement === container.current
				? document.exitFullscreen()
				: container.current?.requestFullscreen();
		void transition?.catch(() => {});
	}, [fullscreen, isTauriDesktop, setFsTransitionAttr, setNativeFullscreenFlag]);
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
			if (fullscreenPendingRef.current !== null) return;
			void import("@tauri-apps/api/core")
				.then(({ invoke }) => invoke<boolean>("waluna_window_is_fullscreen"))
				.catch(async () => {
					const { getCurrentWindow } = await import("@tauri-apps/api/window");
					return getCurrentWindow().isFullscreen();
				})
				.then((value) => {
					if (!cancelled && fullscreenPendingRef.current === null) {
						setFullscreen(Boolean(value));
						setNativeFullscreenFlag(Boolean(value));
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
		if (isMiniMode) {
			root.setAttribute("data-waluna-mpv-mini", "true");
		} else {
			root.removeAttribute("data-waluna-mpv-mini");
		}
		return () => {
			root.removeAttribute("data-waluna-mpv-wid");
			root.removeAttribute("data-waluna-mpv-mini");
		};
	}, [isMiniMode, isWidMode]);
	useEffect(() => {
		if (typeof state.subDelay === "number" && Number.isFinite(state.subDelay)) {
			const rounded = Math.round(state.subDelay * 10) / 10;
			setSubDelay((prev) => (Math.abs(prev - rounded) >= 0.05 ? rounded : prev));
		}
	}, [state.subDelay]);
	useEffect(() => {
		setAutoplayCancelled(false);
		setAutoplaySecondsLeft(null);
		setSubDelay(0);
	}, [primarySrc]);
	// Auto-apply remembered audio and subtitle languages once per loaded stream.
	useEffect(() => {
		if (
			!playback.rememberTrackLanguages ||
			!state.loaded ||
			state.tracks.length === 0 ||
			appliedLangSrcRef.current === primarySrc
		) {
			return;
		}
		appliedLangSrcRef.current = primarySrc;
		if (!usingSourceAudio && playback.preferredAudioLang) {
			const matchedAudio = matchPreferredTrack(
				state.tracks.filter((track) => track.kind === "audio"),
				playback.preferredAudioLang,
			);
			if (matchedAudio && !matchedAudio.selected) {
				control({ type: "audio", value: Number(matchedAudio.id) });
			}
		}
		if (playback.preferredSubtitleLang) {
			const matchedSub = matchPreferredTrack(
				state.tracks.filter((track) => track.kind === "sub"),
				playback.preferredSubtitleLang,
			);
			if (matchedSub && !matchedSub.selected) {
				control({ type: "subtitle", value: Number(matchedSub.id) });
			}
		}
	}, [
		control,
		playback.preferredAudioLang,
		playback.preferredSubtitleLang,
		playback.rememberTrackLanguages,
		primarySrc,
		state.loaded,
		state.tracks,
		usingSourceAudio,
	]);
	// Autoplay countdown at episode end.
	useEffect(() => {
		if (
			!state.ended ||
			!playback.autoplayNext ||
			!nextEpisodeInfo ||
			autoplayCancelled
		) {
			setAutoplaySecondsLeft(null);
			return;
		}
		const totalSeconds = Math.max(0, Math.round(playback.autoplayCountdownSec));
		if (totalSeconds === 0) {
			triggerNextEpisode();
			return;
		}
		setAutoplaySecondsLeft(totalSeconds);
		const timer = window.setInterval(() => {
			setAutoplaySecondsLeft((current) => {
				if (current === null) return null;
				if (current <= 1) {
					window.clearInterval(timer);
					triggerNextEpisode();
					return 0;
				}
				return current - 1;
			});
		}, 1000);
		return () => window.clearInterval(timer);
	}, [
		autoplayCancelled,
		nextEpisodeInfo,
		playback.autoplayCountdownSec,
		playback.autoplayNext,
		state.ended,
		triggerNextEpisode,
	]);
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
		onQuickSkip85s: playback.quickSkip85sEnabled
			? handleQuickSkip85s
			: undefined,
		onToggleMiniplayer:
			!watchTogether?.room && playback.miniplayerEnabled && playerSession
				? () => {
						if (isMiniMode) playerSession.expandToFull();
						else playerSession.enterMiniplayer();
					}
				: undefined,
		onAdjustSubtitleDelay: playback.subtitleDelayEnabled
			? adjustSubtitleDelay
			: undefined,
		onResetSubtitleDelay: playback.subtitleDelayEnabled
			? () => applySubtitleDelay(0)
			: undefined,
		onToggleWatchTogetherChat: watchTogether?.room
			? () => watchTogether.togglePanel()
			: undefined,
		disabled: isMiniMode,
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
			if (hudTimer.current) clearTimeout(hudTimer.current);
			if (fullscreenAnimTimer.current)
				clearTimeout(fullscreenAnimTimer.current);
			setFsTransitionAttr(null);
		},
		[setFsTransitionAttr],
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

	// Alt+Tab / window focus automation: on Tauri desktop listens exclusively to native
	// Win32 WM_ACTIVATE-backed events (with transition guard & click-vs-Alt+Tab detection)
	// so PiP never steals focus or pops back to fullscreen while interacting with PiP controls.
	useEffect(() => {
		if (playback.onWindowBlurAction === "none" || playback.screenShareMode) {
			if (isPipMode && windowFocusRef.current.pipByBlur) {
				playerSession?.exitPip();
			}
			windowFocusRef.current = {
				...windowFocusRef.current,
				pausedByBlur: false,
				pipByBlur: false,
			};
			return;
		}
		const prefs = {
			onWindowBlurAction: playback.onWindowBlurAction,
			autoResumeOnFocus: playback.autoResumeOnFocus,
		};
		let blurTimer: number | null = null;
		const clearBlurTimer = () => {
			if (blurTimer !== null) {
				window.clearTimeout(blurTimer);
				blurTimer = null;
			}
		};

		const applyBlur = () => {
			clearBlurTimer();
			if (document.documentElement.hasAttribute("data-waluna-window-hidden")) {
				return;
			}
			const current = stateRef.current;
			const isPlaying = current.loaded && !current.paused && !current.ended;
			if (!isPlaying || isMiniMode) return;
			const transition = reduceWindowFocus(
				windowFocusRef.current,
				{ type: "blur", isPlaying, isPipActive: isPipMode },
				prefs,
			);
			windowFocusRef.current = transition.state;
			if (transition.effect === "pause") {
				control({ type: "pause", value: true });
			} else if (transition.effect === "enter-pip" && !watchTogether?.room) {
				setPopup(null);
				playerSession?.enterPip({ noActivate: true });
			}
		};

		const onNativeBlur = (event: Event) => {
			const detail = (event as CustomEvent<{ minimized?: boolean }>).detail;
			if (detail?.minimized) {
				clearBlurTimer();
				return;
			}
			clearBlurTimer();
			blurTimer = window.setTimeout(applyBlur, 120);
		};

		const onNativeFocus = (event: Event) => {
			clearBlurTimer();
			const detail = (
				event as CustomEvent<{ viaClick?: boolean; intentional?: boolean }>
			).detail;
			const current = stateRef.current;
			const transition = reduceWindowFocus(
				windowFocusRef.current,
				{
					type: "focus",
					isPaused: current.paused,
					isPipActive: isPipMode,
					viaClick: Boolean(detail?.viaClick),
					intentional: detail?.intentional,
				},
				prefs,
			);
			windowFocusRef.current = transition.state;
			if (transition.effect === "exit-pip") {
				playerSession?.exitPip();
			} else if (transition.effect === "resume") {
				control({ type: "pause", value: false });
			}
		};

		if (isTauriDesktop) {
			window.addEventListener("waluna:window-blur", onNativeBlur);
			window.addEventListener("waluna:window-focus", onNativeFocus);
			return () => {
				clearBlurTimer();
				window.removeEventListener("waluna:window-blur", onNativeBlur);
				window.removeEventListener("waluna:window-focus", onNativeFocus);
			};
		}

		const onBrowserBlur = () => {
			clearBlurTimer();
			blurTimer = window.setTimeout(applyBlur, 120);
		};
		const onBrowserFocus = () => onNativeFocus(new CustomEvent("focus"));
		window.addEventListener("blur", onBrowserBlur);
		window.addEventListener("focus", onBrowserFocus);
		return () => {
			clearBlurTimer();
			window.removeEventListener("blur", onBrowserBlur);
			window.removeEventListener("focus", onBrowserFocus);
		};
	}, [
		control,
		isMiniMode,
		isPipMode,
		isTauriDesktop,
		playback.autoResumeOnFocus,
		playback.onWindowBlurAction,
		playback.screenShareMode,
		playerSession,
	]);

	const isInitialLoading =
		!state.error &&
		(!state.loaded ||
			state.firstFrame === false ||
			(Boolean(state.loadedUrl) && state.loadedUrl !== primarySrc));

	// Bridge WatchTogether P2P smooth playback sync to libmpv controls
	useEffect(() => {
		if (!watchTogether) return;
		watchTogether.registerPlayerAdapter({
			getCurrentTime: () => stateRef.current.time,
			isPaused: () => stateRef.current.paused,
			getRate: () => stateRef.current.speed || 1,
			setPaused: (paused) => control({ type: "pause", value: paused }),
			seekTo: (seconds) =>
				control({
					type: "seek",
					value: clamp(seconds, 0, duration || Number.MAX_SAFE_INTEGER),
				}),
			setRate: (rate) => control({ type: "speed", value: rate }),
		});
		return () => watchTogether.registerPlayerAdapter(null);
	}, [control, duration, watchTogether]);

	// Report player buffering / ready / playing / paused status & live position to WatchTogether peers
	const lastWtStatusRef = useRef<string>("");
	const hasActiveRoom = Boolean(watchTogether?.room);
	useEffect(() => {
		if (!hasActiveRoom || !watchTogether) {
			lastWtStatusRef.current = "";
			return;
		}
		const status =
			isInitialLoading || state.buffering
				? "loading"
				: state.paused
					? "paused"
					: "playing";
		if (lastWtStatusRef.current !== status) {
			lastWtStatusRef.current = status;
			watchTogether.notifyLocalPlayerStatus(status, stateRef.current.time);
		}
		if (status === "loading") return;
		const id = window.setInterval(() => {
			const cur = stateRef.current;
			const liveStatus = cur.buffering
				? "loading"
				: cur.paused
					? "paused"
					: "playing";
			watchTogether.notifyLocalPlayerStatus(liveStatus, cur.time);
		}, 4000);
		return () => window.clearInterval(id);
	}, [hasActiveRoom, isInitialLoading, state.buffering, state.paused, watchTogether]);
	const onReadyToDisplay = props.onReadyToDisplay;
	useEffect(() => {
		if (!isInitialLoading) {
			onReadyToDisplay?.();
		}
	}, [isInitialLoading, onReadyToDisplay]);

	const edSkipStart =
		skipTimes?.find((item) => item.kind === "ed")?.start ??
		fileSkips.find((item) => item.kind === "ed")?.start ??
		null;
	const showUpNextOverlay =
		state.loaded &&
		playback.autoplayNext &&
		Boolean(nextEpisodeInfo) &&
		!autoplayCancelled &&
		shouldShowUpNextCard({
			time: state.time,
			duration,
			ended: state.ended,
			endingStart: edSkipStart,
		});
	const showEndedScreen =
		state.loaded &&
		state.ended &&
		!isMiniMode &&
		!isPipMode &&
		(!playback.autoplayNext || autoplayCancelled || !nextEpisodeInfo);
	const upNextSecondsLeft = state.ended
		? (autoplaySecondsLeft ?? 0)
		: Math.max(0, duration - state.time);

	// Keep the paused title card visible while paused — including when settings/popups
	// are open — hiding it during host-managed initial loading or diagnostic/ended/PiP overlays.
	const pausedOverlayVisible =
		state.paused &&
		!(isInitialLoading && props.suppressInitialLoading) &&
		!showEndedScreen &&
		!showStats &&
		!showScrobble &&
		!isPipMode;

	if (isMiniMode && playerSession) {
		return createPortal(
			<MpvMiniplayerShell
				title={props.title}
				episodeTitle={props.episodeTitle}
				paused={state.paused}
				currentTime={state.time}
				duration={duration}
				muted={state.muted}
				volume={volumeSlider}
				hasNext={hasNextEpisode}
				isWidMode={isWidMode}
				isTauriDesktop={isTauriDesktop}
				videoContent={
					!isWidMode ? (
						<canvas
							ref={canvas}
							width={FRAME_WIDTH}
							height={FRAME_HEIGHT}
							className="size-full object-contain"
						/>
					) : null
				}
				onTogglePlay={togglePlay}
				onSeek={(time) => {
					if (state.loaded) seek(time);
				}}
				onMutedChange={setMuted}
				onVolumeChange={setVolume}
				onNextEpisode={hasNextEpisode ? triggerNextEpisode : undefined}
				onWheelVolume={
					playback.wheelVolumeEnabled
						? (deltaY) => {
								const delta = deltaY < 0 ? 0.05 : -0.05;
								setVolume((value) => clamp(value + delta, 0, 1));
							}
						: undefined
				}
				onExpand={playerSession.expandToFull}
				onClose={playerSession.closeSession}
			/>,
			document.body,
		);
	}

	if (isPipMode && playerSession) {
		const handleExitPip = () => {
			windowFocusRef.current = reduceWindowFocus(
				windowFocusRef.current,
				{ type: "pip-exit" },
				{
					onWindowBlurAction: playback.onWindowBlurAction,
					autoResumeOnFocus: playback.autoResumeOnFocus,
				},
			).state;
			playerSession.exitPip();
		};
		const startPipResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
			if (event.button !== 0 || !isTauriDesktop) return;
			event.stopPropagation();
			event.preventDefault();
			void import("@tauri-apps/api/core")
				.then(({ invoke }) => invoke("waluna_window_start_resize_se"))
				.catch(() => {});
		};
		return createPortal(
			<section
				ref={container}
				data-desktop-mpv-player
				data-waluna-pip-player
				aria-label={t("player.more.pip")}
				onWheel={handlePlayerWheel}
				className={cn(
					"group/pip fixed inset-0 z-[200] isolate overflow-hidden font-sans text-white select-none",
					isWidMode ? "bg-transparent" : "bg-black",
				)}
			>
				{!isWidMode && (
					<canvas
						ref={canvas}
						width={FRAME_WIDTH}
						height={FRAME_HEIGHT}
						className="absolute inset-0 size-full object-contain"
					/>
				)}
				<div
					data-tauri-drag-region
					className="absolute inset-x-0 top-0 z-20 flex h-10 items-center justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent px-2.5 opacity-0 transition-opacity duration-150 group-hover/pip:opacity-100"
				>
					<div
						data-tauri-drag-region
						className="flex min-w-0 flex-1 items-center"
					>
						{props.logo ? (
							<OptimizedImage
								src={props.logo}
								alt={props.title || "Waluna"}
								variant="logo"
								priority
								placeholder="none"
								className="pointer-events-none h-5 w-[min(140px,55vw)] bg-transparent"
								imgClassName="object-contain object-left"
								fallback={
									<span className="truncate text-[11px] font-medium text-white/90">
										{props.title || "Waluna"}
									</span>
								}
							/>
						) : (
							<span
								data-tauri-drag-region
								className="truncate text-[11px] font-medium text-white/90"
							>
								{props.title || "Waluna"}
							</span>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-0.5">
						<button
							type="button"
							data-waluna-no-window-drag
							aria-label={t("player.pip.restoreAria")}
							title={t("player.pip.restoreTitle")}
							onClick={handleExitPip}
							className="inline-flex size-7 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/15 hover:text-white"
						>
							<Maximize2 size={14} />
						</button>
						<button
							type="button"
							data-waluna-no-window-drag
							aria-label={t("player.pip.closeAria")}
							title={t("common.close")}
							onClick={() => playerSession.closeSession()}
							className="inline-flex size-7 items-center justify-center rounded-md text-white/80 transition-colors hover:bg-white/15 hover:text-white"
						>
							<X size={14} />
						</button>
					</div>
				</div>
				<button
					type="button"
					aria-label={
						state.paused
							? t("player.controls.play")
							: t("player.controls.pause")
					}
					onClick={togglePlay}
					onDoubleClick={handleExitPip}
					className="absolute inset-0 z-10 size-full"
				/>
				<div
					data-waluna-no-window-drag
					className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-1 bg-gradient-to-t from-black/88 via-black/45 to-transparent px-3 pb-2 pt-5 opacity-0 transition-opacity duration-150 group-hover/pip:pointer-events-auto group-hover/pip:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100"
				>
					<CompactSeekBar
						currentTime={state.time}
						duration={duration}
						onSeek={(time) => {
							if (state.loaded) seek(time);
						}}
					/>
					<div className="flex items-center justify-between gap-2 pr-3">
						<div className="flex items-center gap-1">
							<button
								type="button"
								data-waluna-no-window-drag
								aria-label={
									state.paused
										? t("player.controls.play")
										: t("player.controls.pause")
								}
								onClick={togglePlay}
								className="inline-flex size-7 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/15 hover:text-white"
							>
								{state.paused ? (
									<Play size={14} className="fill-current" />
								) : (
									<Pause size={14} className="fill-current" />
								)}
							</button>
							<CompactVolumeControl
								muted={state.muted}
								volume={volumeSlider}
								onMutedChange={setMuted}
								onVolumeChange={setVolume}
							/>
							{hasNextEpisode && (
								<button
									type="button"
									data-waluna-no-window-drag
									aria-label={t("player.controls.nextEpisode")}
									onClick={triggerNextEpisode}
									className="inline-flex size-7 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/15 hover:text-white"
								>
									<SkipForward size={14} />
								</button>
							)}
						</div>
						{duration > 0 && (
							<span className="text-[10.5px] font-medium tabular-nums text-white/70">
								{formatTime(state.time)} / {formatTime(duration)}
							</span>
						)}
					</div>
				</div>
				{isTauriDesktop && (
					<button
						type="button"
						data-waluna-no-window-drag
						aria-label={t("player.pip.resizeAria")}
						title={t("player.mini.resizeTitle")}
						onPointerDown={startPipResize}
						className="absolute bottom-0 right-0 z-30 size-5 cursor-se-resize touch-none opacity-0 transition-opacity duration-150 group-hover/pip:opacity-75 hover:!opacity-100"
					>
						<span
							aria-hidden="true"
							className="absolute bottom-1 right-1 size-2.5 border-b border-r border-white/50"
						/>
					</button>
				)}
				<PlayerHudNotice message={hudMessage} />
			</section>,
			document.body,
		);
	}

	return createPortal(
		<section
			ref={container}
			data-desktop-mpv-player
			aria-label={t("player.aria.videoPlayer")}
			className={cn(
				"group/player fixed inset-0 z-[200] isolate overflow-hidden font-sans text-white select-none",
				isWidMode ? "bg-transparent" : "bg-black",
				!controlsVisible && "cursor-none",
			)}
			onPointerMove={resetIdle}
			onFocus={resetIdle}
			onKeyDownCapture={resetIdle}
			onWheel={handlePlayerWheel}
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
				aria-label={
					state.paused ? t("player.controls.play") : t("player.controls.pause")
				}
				onClick={() => {
					togglePlay();
					resetIdle();
				}}
				onDoubleClick={() => {
					if (playback.doubleClickFullscreenEnabled) {
						toggleFullscreen();
					}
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
				((!props.suppressInitialLoading && isInitialLoading) ||
					(state.loaded && state.firstFrame !== false && state.buffering)) && (
					<MpvLoadingIndicator
						imageSrc={props.loadingImageSrc}
						className="pointer-events-none absolute inset-0 z-30 justify-center"
					/>
				)
			)}
			<PlayerSeekFeedback direction={seekDirection} />
			<PlayerHudNotice message={hudMessage} />
			{showUpNextOverlay && nextEpisodeInfo && (
				<PlayerNextEpisodeOverlay
					episodeTitle={nextEpisodeInfo.episode.title}
					episodeNumber={nextEpisodeInfo.episode.number}
					thumbnail={nextEpisodeInfo.episode.image}
					secondsLeft={upNextSecondsLeft}
					skippedFillers={nextEpisodeInfo.skippedFillers}
					controlsVisible={controlsVisible}
					onWatchNow={triggerNextEpisode}
					onCancel={() => {
						setAutoplayCancelled(true);
						setAutoplaySecondsLeft(null);
					}}
				/>
			)}
			{showEndedScreen && (
				<PlayerEndedScreen
					title={props.title}
					logo={props.logo}
					episodeTitle={props.episodeTitle}
					poster={props.poster}
					nextEpisode={nextEpisodeInfo?.episode ?? null}
					skippedFillers={nextEpisodeInfo?.skippedFillers ?? 0}
					onNextEpisode={nextEpisodeInfo ? triggerNextEpisode : undefined}
					onReplay={() => {
						setAutoplayCancelled(false);
						seek(0);
						control({ type: "pause", value: false });
					}}
					onBack={props.onBack}
				/>
			)}
			{pausedOverlayVisible && (
				<PlayerPausedTitle
					title={props.title}
					logo={props.logo}
					episodeTitle={props.episodeTitle}
				/>
			)}
			<LunaTopControls
				visible={controlsVisible}
				hasEpisodes={episodes.length > 0}
				showEpisodes={showEpisodes}
				onBack={props.onBack || playerSession ? handleTopBack : undefined}
				onToggleEpisodes={() => setShowEpisodes(!showEpisodes)}
				watchTogetherActive={Boolean(watchTogether?.room)}
				watchTogetherPanelOpen={Boolean(watchTogether?.panelOpen)}
				watchTogetherPeerCount={watchTogether?.room?.peers.length ?? 0}
				watchTogetherUnread={watchTogether?.unreadCount ?? 0}
				onToggleWatchTogether={
					watchTogether
						? () => {
								if (watchTogether.room) {
									watchTogether.togglePanel();
								} else {
									watchTogether.openModal();
								}
							}
						: undefined
				}
			/>
			<WatchTogetherFullscreenToast fullscreen={fullscreen} />
			<WatchTogetherFloatingReactions />
			<PlayerSkipIntroButton
				visible={!showUpNextOverlay && !showEndedScreen && Boolean(skip)}
				label={
					skip?.kind === "ed"
						? t("player.skip.ending")
						: t("player.skip.opening")
				}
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
							skipTimes?.length
								? t("player.stats.skip.fromCatalog", {
										count: skipTimes.length,
									})
								: null,
							fileSkips.length
								? t("player.stats.skip.fromFile", { count: fileSkips.length })
								: null,
							props.skipIntro ? t("player.stats.skip.fromSource") : null,
						]
							.filter(Boolean)
							.join(" · ") ||
						(fetchingSkips
							? t("player.stats.skip.checking")
							: t("player.stats.skip.none"))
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
				data-visible={!isInitialLoading && controlsVisible}
				className={cn(
					"absolute inset-x-0 bottom-0 z-40 isolate flex flex-col gap-2 px-5 pb-4 transition-[transform,opacity] duration-[240ms] motion-reduce:transition-none before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:-z-10 before:h-[calc(100%+5rem)] before:bg-gradient-to-t before:from-black/80 before:via-black/20 before:to-transparent",
					!isInitialLoading && controlsVisible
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
						volume={volumeSlider}
						volumeProgress={state.muted ? 0 : volumeSlider * 100}
						onTogglePlay={togglePlay}
						onSeekBy={seekBy}
						onFlashSeek={flashSeek}
						onMutedChange={setMuted}
						onVolumeChange={setVolume}
					/>
					<LunaActionControls
						speed={state.speed}
						hasNext={hasNextEpisode}
						selectedSubtitle={selectedSubtitle}
						bottomPopup={popup}
						settingsPage={settingsPage}
						showStats={showStats}
						showScrobble={showScrobble}
						scrobbleState={props.scrobbleTelemetry?.state}
						screenShareMode={playback.screenShareMode}
						isFullscreen={fullscreen}
						selectedQuality={selectedQuality}
						qualities={qualities}
						subtitles={subtitles}
						selectedAudio={selectedAudio}
						audioTracks={audioTracks}
						captionAppearance={captions}
						currentSubLabel={
							subtitles.find((track) => track.id === selectedSubtitle)?.label ??
							t("player.settings.off")
						}
						currentAudioLabel={
							audioTracks.find((track) => track.id === selectedAudio)?.label ??
							t("player.settings.auto")
						}
						currentQualityLabel={currentQualityLabel}
						subtitleDelay={subDelay}
						onSubtitleDelayChange={
							playback.subtitleDelayEnabled ? applySubtitleDelay : undefined
						}
						playbackSettings={playback}
						onPatchPlayback={patchPlayback}
						setSettingsPage={setSettingsPage}
						setCaptionAppearance={setCaptions}
						onSubtitleSettings={() => togglePopup("subtitles")}
						onTogglePopup={(next) => togglePopup(next)}
						onNextEpisode={hasNextEpisode ? triggerNextEpisode : undefined}
						onMiniplayer={
							!watchTogether?.room &&
							playback.miniplayerEnabled &&
							playerSession
								? () => {
										setPopup(null);
										playerSession.enterMiniplayer();
									}
								: undefined
						}
						onPictureInPicture={
							!watchTogether?.room && playerSession
								? () => {
										setPopup(null);
										playerSession.togglePip();
									}
								: undefined
						}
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
						onSubtitle={(id) => {
							control({
								type: "subtitle",
								value: id === "off" ? null : Number(id),
							});
							if (playback.rememberTrackLanguages) {
								const picked = state.tracks.find(
									(track) => track.kind === "sub" && track.id === id,
								);
								patchPlayback({
									preferredSubtitleLang:
										id === "off"
											? ""
											: normalizeTrackLang(picked?.language || picked?.label),
								});
							}
						}}
						onAudio={(id) => {
							if (usingSourceAudio) {
								props.onSourceAudioChange?.(id, state.time);
								setPopup(null);
							} else {
								control({ type: "audio", value: Number(id) });
								if (playback.rememberTrackLanguages) {
									const picked = state.tracks.find(
										(track) => track.kind === "audio" && track.id === id,
									);
									const lang = normalizeTrackLang(
										picked?.language || picked?.label,
									);
									if (lang) patchPlayback({ preferredAudioLang: lang });
								}
							}
						}}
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
						onToggleScreenShare={
							isTauriDesktop
								? () => {
										const next = !playback.screenShareMode;
										patchPlayback({ screenShareMode: next });
										showHud(
											next
												? t("player.hud.screenShareOn")
												: t("player.hud.screenShareOff"),
										);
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
