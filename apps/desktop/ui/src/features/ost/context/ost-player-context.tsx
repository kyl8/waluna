import { useQueryClient } from "@tanstack/react-query";
import {
	type Context,
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useWatchTogether } from "@/features/rooms/context/watch-together-context";
import { usePlayerSession } from "@/features/watch/context/player-session-context";
import { ostQueryKeys } from "@/hooks/useOst";
import { getSettings, type WalunaSettings } from "@/lib/settings";
import {
	buildOstStreamUrl,
	getOstLyricsFn,
	type OstLyricLine,
	type OstTrack,
} from "@/server/ost";

export interface OstAnimeMeta {
	animeId: number;
	animeTitle: string;
	fallbackImage?: string;
}

export interface OstPlayerContextValue {
	currentTrack: OstTrack | null;
	animeMeta: OstAnimeMeta | null;
	queue: OstTrack[];
	currentIndex: number;
	isPlaying: boolean;
	isLoading: boolean;
	currentTime: number;
	duration: number;
	volume: number;
	muted: boolean;
	videoOpen: boolean;
	karaokeVideo: boolean;
	lyricsOpen: boolean;
	lyrics: OstLyricLine[];
	lyricsLoading: boolean;
	error: string | null;
	playTrack: (track: OstTrack, queue: OstTrack[], meta: OstAnimeMeta) => void;
	togglePlay: () => void;
	pause: () => void;
	next: () => void;
	prev: () => void;
	seek: (seconds: number) => void;
	setVolume: (nextVol: number) => void;
	toggleMute: () => void;
	toggleVideo: () => void;
	setVideoOpen: (open: boolean) => void;
	toggleKaraokeVideo: () => void;
	toggleLyrics: () => void;
	setLyricsOpen: (open: boolean) => void;
	close: () => void;
	attachMediaHost: (node: HTMLDivElement | null) => void;
}

const OST_CONTEXT_KEY = "__WALUNA_OST_PLAYER_CONTEXT__";
const OstPlayerContext: Context<OstPlayerContextValue | null> =
	((globalThis as Record<string, unknown>)[OST_CONTEXT_KEY] as
		| Context<OstPlayerContextValue | null>
		| undefined) ??
	(() => {
		const ctx = createContext<OstPlayerContextValue | null>(null);
		(globalThis as Record<string, unknown>)[OST_CONTEXT_KEY] = ctx;
		return ctx;
	})();

const VOLUME_STORAGE_KEY = "waluna-ost-volume-v1";

function readInitialVolume(): number {
	if (typeof window === "undefined") return 0.7;
	try {
		const raw = Number(window.localStorage.getItem(VOLUME_STORAGE_KEY));
		if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
	} catch {
		// ignore storage errors
	}
	return 0.7;
}

export function requestPauseOstPlayer() {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new CustomEvent("waluna:ost-pause"));
}

export function OstPlayerProvider({ children }: { children: ReactNode }) {
	const queryClient = useQueryClient();
	const playerSession = usePlayerSession();
	const watchTogether = useWatchTogether();

	const mediaRef = useRef<HTMLVideoElement | null>(null);
	const videoHostRef = useRef<HTMLDivElement | null>(null);
	const hiddenHostRef = useRef<HTMLDivElement | null>(null);
	const activeSrcKeyRef = useRef<string | null>(null);
	const lyricsCacheRef = useRef<Map<string, OstLyricLine[]>>(new Map());

	const [currentTrack, setCurrentTrack] = useState<OstTrack | null>(null);
	const [animeMeta, setAnimeMeta] = useState<OstAnimeMeta | null>(null);
	const [queue, setQueue] = useState<OstTrack[]>([]);
	const [currentIndex, setCurrentIndex] = useState(-1);
	const [isPlaying, setIsPlaying] = useState(false);
	const [isLoading, setIsLoading] = useState(false);
	const [currentTime, setCurrentTime] = useState(0);
	const [duration, setDuration] = useState(0);
	const [volume, setVolumeState] = useState<number>(readInitialVolume);
	const [muted, setMuted] = useState(false);
	const [videoOpen, setVideoOpenState] = useState(false);
	const [karaokeVideo, setKaraokeVideo] = useState(true);
	const [lyricsOpen, setLyricsOpenState] = useState(false);
	const [lyrics, setLyrics] = useState<OstLyricLine[]>([]);
	const [lyricsLoading, setLyricsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const queueRef = useRef(queue);
	queueRef.current = queue;
	const currentIndexRef = useRef(currentIndex);
	currentIndexRef.current = currentIndex;
	const currentTrackRef = useRef(currentTrack);
	currentTrackRef.current = currentTrack;
	const animeMetaRef = useRef(animeMeta);
	animeMetaRef.current = animeMeta;
	const karaokeVideoRef = useRef(karaokeVideo);
	karaokeVideoRef.current = karaokeVideo;

	const syncMediaElementHost = useCallback((open: boolean) => {
		const media = mediaRef.current;
		if (!media) return;
		const target = open ? videoHostRef.current : hiddenHostRef.current;
		if (target && media.parentElement !== target) {
			const shouldResume = !media.paused && !media.ended;
			target.appendChild(media);
			if (shouldResume && media.paused) {
				void media.play().catch(() => {});
			}
		}
		if (open) {
			media.className = "h-full w-full bg-black object-contain";
		} else {
			media.className = "pointer-events-none h-0 w-0 opacity-0";
		}
	}, []);

	const attachMediaHost = useCallback(
		(node: HTMLDivElement | null) => {
			videoHostRef.current = node;
			syncMediaElementHost(Boolean(node));
		},
		[syncMediaElementHost],
	);

	const fetchLyricsForTrack = useCallback((kid: string) => {
		const cached = lyricsCacheRef.current.get(kid);
		if (cached) {
			setLyrics(cached);
			setLyricsLoading(false);
			return;
		}
		setLyrics([]);
		setLyricsLoading(true);
		void getOstLyricsFn({ data: kid })
			.then((res) => {
				const lines = Array.isArray(res?.data) ? res.data : [];
				lyricsCacheRef.current.set(kid, lines);
				if (currentTrackRef.current?.kid === kid) {
					setLyrics(lines);
					setLyricsLoading(false);
				}
			})
			.catch(() => {
				if (currentTrackRef.current?.kid === kid) {
					setLyrics([]);
					setLyricsLoading(false);
				}
			});
	}, []);

	const pause = useCallback(() => {
		const media = mediaRef.current;
		if (media && !media.paused) {
			media.pause();
		}
		setIsPlaying(false);
	}, []);

	const close = useCallback(() => {
		const media = mediaRef.current;
		if (media) {
			media.pause();
			media.removeAttribute("src");
			media.load();
		}
		activeSrcKeyRef.current = null;
		setCurrentTrack(null);
		setAnimeMeta(null);
		setQueue([]);
		setCurrentIndex(-1);
		setIsPlaying(false);
		setIsLoading(false);
		setCurrentTime(0);
		setDuration(0);
		setVideoOpenState(false);
		setLyricsOpenState(false);
		setLyrics([]);
		setError(null);
	}, []);

	const loadAndPlay = useCallback(
		(track: OstTrack, nextQueue: OstTrack[], meta: OstAnimeMeta) => {
			const idx = nextQueue.findIndex((t) => t.kid === track.kid);
			setQueue(nextQueue);
			setCurrentIndex(idx >= 0 ? idx : 0);
			setCurrentTrack(track);
			setAnimeMeta(meta);
			setError(null);
			setCurrentTime(0);
			setDuration(track.durationSec || 0);
			setIsLoading(true);
			if (!track.hasVideo) {
				setVideoOpenState(false);
			}

			fetchLyricsForTrack(track.kid);

			const media = mediaRef.current;
			if (!media) return;

			const useKaraoke = karaokeVideoRef.current && Boolean(track.hardsubFile);
			const srcUrl = buildOstStreamUrl(
				track.kid,
				useKaraoke ? { hardsub: true } : { raw: true },
			);
			const srcKey = `${track.kid}:${useKaraoke ? "karaoke" : "raw"}`;

			if (activeSrcKeyRef.current !== srcKey) {
				activeSrcKeyRef.current = srcKey;
				media.src = srcUrl;
				media.load();
			}
			media.volume = volume;
			media.muted = muted;
			void media.play().catch((err) => {
				if (err?.name !== "AbortError") {
					setIsPlaying(false);
					setIsLoading(false);
				}
			});

			if (!track.cached) {
				window.setTimeout(() => {
					void queryClient.invalidateQueries({
						queryKey: ostQueryKeys.anime(meta.animeId),
					});
					void queryClient.invalidateQueries({
						queryKey: ostQueryKeys.cacheStats,
					});
				}, 6000);
			}
		},
		[fetchLyricsForTrack, muted, queryClient, volume],
	);

	const playTrack = useCallback(
		(track: OstTrack, nextQueue: OstTrack[], meta: OstAnimeMeta) => {
			if (currentTrackRef.current?.kid === track.kid) {
				const media = mediaRef.current;
				if (!media) return;
				if (media.paused) {
					void media.play().catch(() => {});
				} else {
					media.pause();
				}
				return;
			}
			loadAndPlay(track, nextQueue, meta);
		},
		[loadAndPlay],
	);

	const togglePlay = useCallback(() => {
		const media = mediaRef.current;
		if (!media || !currentTrackRef.current) return;
		if (media.paused) {
			void media.play().catch(() => {});
		} else {
			media.pause();
		}
	}, []);

	const next = useCallback(() => {
		const list = queueRef.current;
		const meta = animeMetaRef.current;
		if (!list.length || !meta) return;
		const nextIdx = (currentIndexRef.current + 1) % list.length;
		const target = list[nextIdx];
		if (target) loadAndPlay(target, list, meta);
	}, [loadAndPlay]);

	const prev = useCallback(() => {
		const media = mediaRef.current;
		if (media && media.currentTime > 3) {
			media.currentTime = 0;
			setCurrentTime(0);
			return;
		}
		const list = queueRef.current;
		const meta = animeMetaRef.current;
		if (!list.length || !meta) return;
		const prevIdx =
			(currentIndexRef.current - 1 + list.length) % list.length;
		const target = list[prevIdx];
		if (target) loadAndPlay(target, list, meta);
	}, [loadAndPlay]);

	const seek = useCallback((seconds: number) => {
		const media = mediaRef.current;
		if (!media || !Number.isFinite(seconds)) return;
		const max = Number.isFinite(media.duration) ? media.duration : seconds;
		const clamped = Math.max(0, Math.min(seconds, max));
		media.currentTime = clamped;
		setCurrentTime(clamped);
	}, []);

	const setVolume = useCallback((nextVol: number) => {
		const clamped = Math.max(0, Math.min(1, nextVol));
		setVolumeState(clamped);
		if (clamped > 0) setMuted(false);
		const media = mediaRef.current;
		if (media) {
			media.volume = clamped;
			if (clamped > 0) media.muted = false;
		}
		try {
			window.localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
		} catch {
			// ignore
		}
	}, []);

	const toggleMute = useCallback(() => {
		setMuted((prevMuted) => {
			const nextMuted = !prevMuted;
			if (mediaRef.current) mediaRef.current.muted = nextMuted;
			return nextMuted;
		});
	}, []);

	const setVideoOpen = useCallback(
		(open: boolean) => {
			const track = currentTrackRef.current;
			const media = mediaRef.current;
			if (open && (!track || !track.hasVideo)) return;
			setVideoOpenState(open);
			if (open) {
				setLyricsOpenState(false);
				// For audio-only tracks with karaoke hardsub, ensure the hardsub video stream is active
				if (
					track &&
					media &&
					!track.mediaIsVideo &&
					track.hardsubFile &&
					activeSrcKeyRef.current !== `${track.kid}:karaoke`
				) {
					const savedTime = media.currentTime || 0;
					activeSrcKeyRef.current = `${track.kid}:karaoke`;
					setIsLoading(true);
					media.src = buildOstStreamUrl(track.kid, { hardsub: true });
					media.load();
					const restore = () => {
						media.removeEventListener("loadedmetadata", restore);
						if (savedTime > 0 && Number.isFinite(media.duration)) {
							media.currentTime = Math.min(savedTime, media.duration);
						}
						void media.play().catch(() => setIsLoading(false));
					};
					media.addEventListener("loadedmetadata", restore);
				}
			}
			syncMediaElementHost(open);
		},
		[syncMediaElementHost],
	);

	const toggleVideo = useCallback(() => {
		setVideoOpen(!videoOpen);
	}, [setVideoOpen, videoOpen]);

	const toggleKaraokeVideo = useCallback(() => {
		const track = currentTrackRef.current;
		const media = mediaRef.current;
		const nextKaraoke = !karaokeVideoRef.current;
		karaokeVideoRef.current = nextKaraoke;
		setKaraokeVideo(nextKaraoke);

		if (!track || !media || !track.hardsubFile || !track.mediaIsVideo) return;

		const savedTime = media.currentTime || 0;
		const shouldPlay = !media.paused || videoOpen;
		const srcUrl = buildOstStreamUrl(
			track.kid,
			nextKaraoke ? { hardsub: true } : { raw: true },
		);
		const srcKey = `${track.kid}:${nextKaraoke ? "karaoke" : "raw"}`;
		if (activeSrcKeyRef.current === srcKey) return;

		activeSrcKeyRef.current = srcKey;
		setIsLoading(true);
		media.src = srcUrl;
		media.load();
		const restore = () => {
			media.removeEventListener("loadedmetadata", restore);
			media.removeEventListener("canplay", restore);
			if (savedTime > 0 && Number.isFinite(media.duration)) {
				media.currentTime = Math.min(savedTime, media.duration);
			}
			if (shouldPlay) {
				void media.play().catch(() => {
					setIsLoading(false);
				});
			} else {
				setIsLoading(false);
			}
		};
		media.addEventListener("loadedmetadata", restore);
		media.addEventListener("canplay", restore);
	}, [videoOpen]);

	const setLyricsOpen = useCallback((open: boolean) => {
		setLyricsOpenState(open);
		if (open) {
			setVideoOpenState(false);
			syncMediaElementHost(false);
		}
	}, [syncMediaElementHost]);

	const toggleLyrics = useCallback(() => {
		setLyricsOpen(!lyricsOpen);
	}, [lyricsOpen, setLyricsOpen]);

	// Keep 60fps smooth karaoke syllable timing when lyrics strip is open & playing
	useEffect(() => {
		if (!isPlaying || !lyricsOpen) return;
		let frame = 0;
		const tick = () => {
			if (mediaRef.current) {
				setCurrentTime(mediaRef.current.currentTime || 0);
			}
			frame = window.requestAnimationFrame(tick);
		};
		frame = window.requestAnimationFrame(tick);
		return () => window.cancelAnimationFrame(frame);
	}, [isPlaying, lyricsOpen]);

	useEffect(() => {
		if (mediaRef.current) {
			mediaRef.current.volume = volume;
			mediaRef.current.muted = muted;
		}
	}, [muted, volume]);

	useEffect(() => {
		if (playerSession?.session) {
			pause();
		}
	}, [pause, playerSession?.session]);

	const wtIsPlaying = Boolean(watchTogether?.room?.playback?.isPlaying);
	useEffect(() => {
		if (wtIsPlaying) {
			pause();
		}
	}, [pause, wtIsPlaying]);

	useEffect(() => {
		const onExternalPause = () => pause();
		window.addEventListener("waluna:ost-pause", onExternalPause);
		return () => window.removeEventListener("waluna:ost-pause", onExternalPause);
	}, [pause]);

	useEffect(() => {
		if (!getSettings().ost.enableOstPlayer) {
			close();
		}
		const onSettingsChanged = (event: Event) => {
			const detail = (event as CustomEvent<WalunaSettings>).detail;
			if (detail && detail.ost && !detail.ost.enableOstPlayer) {
				close();
			}
		};
		window.addEventListener("waluna-settings-changed", onSettingsChanged);
		return () =>
			window.removeEventListener("waluna-settings-changed", onSettingsChanged);
	}, [close]);

	const value = useMemo<OstPlayerContextValue>(
		() => ({
			currentTrack,
			animeMeta,
			queue,
			currentIndex,
			isPlaying,
			isLoading,
			currentTime,
			duration,
			volume,
			muted,
			videoOpen,
			karaokeVideo,
			lyricsOpen,
			lyrics,
			lyricsLoading,
			error,
			playTrack,
			togglePlay,
			pause,
			next,
			prev,
			seek,
			setVolume,
			toggleMute,
			toggleVideo,
			setVideoOpen,
			toggleKaraokeVideo,
			toggleLyrics,
			setLyricsOpen,
			close,
			attachMediaHost,
		}),
		[
			animeMeta,
			attachMediaHost,
			close,
			currentIndex,
			currentTime,
			currentTrack,
			duration,
			error,
			isLoading,
			isPlaying,
			karaokeVideo,
			lyrics,
			lyricsLoading,
			lyricsOpen,
			muted,
			next,
			pause,
			playTrack,
			prev,
			queue,
			seek,
			setLyricsOpen,
			setVideoOpen,
			setVolume,
			toggleKaraokeVideo,
			toggleLyrics,
			toggleMute,
			togglePlay,
			toggleVideo,
			videoOpen,
			volume,
		],
	);

	return (
		<OstPlayerContext.Provider value={value}>
			{children}
			{/* Single persistent media host so toggling Video mode never re-downloads or interrupts the stream */}
			<div
				ref={hiddenHostRef}
				aria-hidden="true"
				className="pointer-events-none fixed -left-[9999px] -top-[9999px] h-0 w-0 overflow-hidden opacity-0"
			>
				<video
					ref={mediaRef}
					playsInline
					preload="auto"
					className="pointer-events-none h-0 w-0 opacity-0"
					onPlay={() => {
						setIsPlaying(true);
						setIsLoading(false);
					}}
					onPause={() => setIsPlaying(false)}
					onWaiting={() => setIsLoading(true)}
					onCanPlay={() => setIsLoading(false)}
					onLoadedMetadata={(e) => {
						const d = e.currentTarget.duration;
						if (Number.isFinite(d) && d > 0) setDuration(d);
					}}
					onTimeUpdate={(e) => {
						setCurrentTime(e.currentTarget.currentTime || 0);
					}}
					onEnded={() => {
						if (queueRef.current.length > 1) {
							next();
						} else {
							setIsPlaying(false);
						}
					}}
					onError={() => {
						const active = currentTrackRef.current;
						const media = mediaRef.current;
						// If karaoke hardsub MP4 fails to decode on this machine, seamlessly fall back to raw stream
						if (
							active &&
							media &&
							activeSrcKeyRef.current === `${active.kid}:karaoke`
						) {
							activeSrcKeyRef.current = `${active.kid}:raw`;
							media.src = buildOstStreamUrl(active.kid, { raw: true });
							media.load();
							void media.play().catch(() => {
								setIsLoading(false);
								setIsPlaying(false);
								setError("playback_error");
							});
							return;
						}
						setIsLoading(false);
						setIsPlaying(false);
						setError("playback_error");
					}}
				/>
			</div>
		</OstPlayerContext.Provider>
	);
}

export function useOstPlayer() {
	return useContext(OstPlayerContext);
}
