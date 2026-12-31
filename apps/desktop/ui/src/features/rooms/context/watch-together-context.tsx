import { useNavigate } from "@tanstack/react-router";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import {
	computePlaybackCorrection,
	evaluateBufferingBarrier,
} from "@/components/player/utils/watch-together-sync";
import { usePlayerSession } from "@/features/watch/context/player-session-store";
import { t } from "@/lib/i18n";
import {
	isDiscordSourceAuth,
	sourceAuthErrorMessage,
	startSourceConnect,
	subscribeSourceAuthEvents,
} from "@/lib/source-auth-client";
import { walunaSocket } from "@/lib/waluna-socket";
import {
	type CatalogItemView,
	fetchMarketplaceCatalog,
	installMarketplaceItem,
} from "@/server/marketplace";
import {
	type ChatReactionAction,
	createRoomApi,
	extractValidRoomTicket,
	type FloatingReactionKind,
	getCurrentRoomApi,
	joinRoomApi,
	leaveRoomApi,
	type MascotEmoteId,
	type ModerationAction,
	type PlayerSyncStatus,
	type RoomChatMessage,
	type RoomFloatingReaction,
	type RoomMediaState,
	type RoomPlaybackState,
	type RoomPollState,
	type RoomQueueItem,
	type RoomSnapshot,
	sendRoomChatApi,
	sendRoomFloatingReactionApi,
	sendRoomModerationApi,
	sendRoomPlaybackApi,
	sendRoomPollApi,
	sendRoomQueueApi,
} from "@/server/rooms";
import {
	enableSourceFn,
	listSourceAuthFn,
	listSourcesFn,
	reloadSourcesFn,
	type SourceInfo,
} from "@/server/sources";
import { messageMentionsLocalPeer } from "../utils/chat-rich-text";
import { playRoomChime } from "../utils/room-sounds";

export interface PlayerSyncAdapter {
	getCurrentTime: () => number;
	isPaused: () => boolean;
	getRate: () => number;
	setPaused: (paused: boolean) => void;
	seekTo: (seconds: number) => void;
	setRate: (rate: number) => void;
}

export interface PendingSourceSetup {
	media: RoomMediaState;
	reason: "missing" | "disabled" | "auth_required";
	sourceId: string;
	sourceName: string;
	catalogItem: CatalogItemView | null;
	loginUrl?: string;
	isDiscord: boolean;
	fallbackSourceId: string | null;
	fallbackSourceName: string | null;
	busy: boolean;
	authStarted: boolean;
	error: string | null;
}

export interface WatchTogetherContextValue {
	room: RoomSnapshot | null;
	busy: boolean;
	modalOpen: boolean;
	prefillTicket: string;
	panelOpen: boolean;
	fullscreenToastsEnabled: boolean;
	floatingReactionsEnabled: boolean;
	soundEnabled: boolean;
	unreadCount: number;
	typingPeers: Array<{ peerId: string; displayName: string }>;
	fullscreenToastMessage: RoomChatMessage | null;
	floatingReactions: RoomFloatingReaction[];
	bufferingBarrierStartedAtMs: number | null;
	pendingSourceSetup: PendingSourceSetup | null;
	openModal: (prefillTicket?: string) => void;
	closeModal: () => void;
	setPanelOpen: (open: boolean) => void;
	togglePanel: () => void;
	setFullscreenToastsEnabled: (enabled: boolean) => void;
	setFloatingReactionsEnabled: (enabled: boolean) => void;
	setSoundEnabled: (enabled: boolean) => void;
	createRoom: () => Promise<void>;
	joinRoom: (ticketOrUri: string) => Promise<void>;
	leaveRoom: () => Promise<void>;
	sendChat: (
		text: string,
		replyToId?: string,
		emote?: MascotEmoteId,
		mediaUrl?: string,
		inlineMediaB64?: string,
	) => Promise<void>;
	sendEmote: (emote: MascotEmoteId) => Promise<void>;
	sendMedia: (mediaUrl: string, caption?: string, replyToId?: string) => Promise<void>;
	sendInlineMedia: (
		inlineMediaB64: string,
		caption?: string,
		replyToId?: string,
	) => Promise<void>;
	sendFloatingReaction: (
		kind: FloatingReactionKind,
		value: string,
	) => Promise<void>;
	toggleReaction: (messageId: string, emoji: string) => Promise<void>;
	setTyping: (isTyping: boolean) => void;
	moderate: (
		action: ModerationAction,
		options?: {
			targetPeerId?: string;
			allowGuestControl?: boolean;
			locked?: boolean;
		},
	) => Promise<void>;
	addToQueue: (item: {
		anilistId: number;
		episodeNumber: number;
		animeTitle: string;
		animePoster?: string;
		preferredSourceId?: string;
		preferredSourceName?: string;
	}) => Promise<void>;
	removeFromQueue: (itemId: string) => Promise<void>;
	clearQueue: () => Promise<void>;
	playNextInQueue: () => Promise<void>;
	createPoll: (question: string, options: string[]) => Promise<void>;
	votePoll: (optionIndex: number) => Promise<void>;
	closePoll: () => Promise<void>;
	installOrEnablePendingSource: () => Promise<void>;
	connectPendingSourceAuth: () => Promise<void>;
	useFallbackForPendingSource: () => void;
	dismissPendingSourceSetup: () => void;
	openCurrentRoomMedia: () => void;
	notifyLocalPlayPauseSeek: (
		action: "play" | "pause" | "seek",
		positionSec: number,
		playbackRate?: number,
	) => void;
	notifyLocalEpisodeChange: (media: {
		anilistId: number;
		episodeNumber: number;
		animeTitle: string;
		animePoster?: string;
		preferredSourceId?: string;
		preferredSourceName?: string;
		preferredSourceRequiresAuth?: boolean;
		magnetHash?: string;
	}) => void;
	notifyLocalPlayerStatus: (
		status: PlayerSyncStatus,
		positionSec: number,
	) => void;
	forceResumeFromBarrier: () => void;
	clearLocalChat: () => void;
	appendLocalSystemNote: (text: string) => void;
	controlPlaybackFromCommand: (
		action: "play" | "pause" | "seek",
		positionSec?: number,
	) => boolean;
	resyncWithHost: () => boolean;
	getLocalPlayerTime: () => number | null;
	registerPlayerAdapter: (adapter: PlayerSyncAdapter | null) => void;
}

type GlobalWithWatchTogether = typeof globalThis & {
	__WALUNA_WATCH_TOGETHER_CTX__?: React.Context<WatchTogetherContextValue | null>;
};

const globalWatchTogetherStore = globalThis as GlobalWithWatchTogether;

const WatchTogetherContext =
	globalWatchTogetherStore.__WALUNA_WATCH_TOGETHER_CTX__ ??
	createContext<WatchTogetherContextValue | null>(null);

if (import.meta.env.DEV) {
	globalWatchTogetherStore.__WALUNA_WATCH_TOGETHER_CTX__ = WatchTogetherContext;
}

export function useWatchTogether() {
	return useContext(WatchTogetherContext);
}

function pickBestFallbackSource(
	sources: SourceInfo[],
	excludeId: string | null,
	authConnectedMap: Map<string, boolean>,
): SourceInfo | null {
	const candidates = sources
		.filter(
			(s) =>
				s.enabled &&
				s.id !== excludeId &&
				(s.source_type === "anime" || s.source_type === "streaming"),
		)
		.sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
	// Prefer a source that needs no auth or is already connected
	const ready = candidates.find(
		(s) => !s.has_auth || authConnectedMap.get(s.id) === true,
	);
	return ready ?? candidates[0] ?? null;
}

export function WatchTogetherProvider({ children }: { children: ReactNode }) {
	const navigate = useNavigate();
	const playerSession = usePlayerSession();
	const [room, setRoom] = useState<RoomSnapshot | null>(null);
	const [busy, setBusy] = useState(false);
	const [modalOpen, setModalOpen] = useState(false);
	const [prefillTicket, setPrefillTicket] = useState("");
	const [panelOpen, setPanelOpenState] = useState(false);
	const [fullscreenToastsEnabled, setFullscreenToastsEnabled] = useState(true);
	const [floatingReactionsEnabled, setFloatingReactionsEnabled] =
		useState(true);
	const [soundEnabled, setSoundEnabled] = useState(true);
	const [unreadCount, setUnreadCount] = useState(0);
	const [typingMap, setTypingMap] = useState<
		Record<string, { displayName: string; expiresAt: number }>
	>({});
	const [fullscreenToastMessage, setFullscreenToastMessage] =
		useState<RoomChatMessage | null>(null);
	const [floatingReactions, setFloatingReactions] = useState<
		RoomFloatingReaction[]
	>([]);
	const [bufferingBarrierStartedAtMs, setBufferingBarrierStartedAtMs] =
		useState<number | null>(null);
	const [pendingSourceSetup, setPendingSourceSetup] =
		useState<PendingSourceSetup | null>(null);

	const roomRef = useRef<RoomSnapshot | null>(room);
	roomRef.current = room;
	const panelOpenRef = useRef(panelOpen);
	panelOpenRef.current = panelOpen;
	const fullscreenToastsRef = useRef(fullscreenToastsEnabled);
	fullscreenToastsRef.current = fullscreenToastsEnabled;
	const floatingReactionsRef = useRef(floatingReactionsEnabled);
	floatingReactionsRef.current = floatingReactionsEnabled;
	const soundEnabledRef = useRef(soundEnabled);
	soundEnabledRef.current = soundEnabled;
	const pendingSourceRef = useRef<PendingSourceSetup | null>(
		pendingSourceSetup,
	);
	pendingSourceRef.current = pendingSourceSetup;
	const adapterRef = useRef<PlayerSyncAdapter | null>(null);
	const lastSeqByPeerRef = useRef<Record<string, number>>({});
	const suppressOutboundUntilRef = useRef<number>(0);
	const fullscreenToastTimerRef = useRef<number | null>(null);
	const typingOutboundTimerRef = useRef<number | null>(null);
	const lastTypingSentRef = useRef<boolean>(false);

	const setPanelOpen = useCallback((open: boolean) => {
		setPanelOpenState(open);
		if (open) setUnreadCount(0);
	}, []);

	const togglePanel = useCallback(() => {
		setPanelOpenState((prev) => {
			const next = !prev;
			if (next) setUnreadCount(0);
			return next;
		});
	}, []);

	const openModal = useCallback((ticket?: string) => {
		if (ticket) {
			const safe = extractValidRoomTicket(ticket);
			setPrefillTicket(safe ? `waluna://room/${safe}` : "");
		}
		setModalOpen(true);
	}, []);

	const closeModal = useCallback(() => {
		setModalOpen(false);
	}, []);

	const registerPlayerAdapter = useCallback(
		(adapter: PlayerSyncAdapter | null) => {
			adapterRef.current = adapter;
		},
		[],
	);

	const getLocalPlayerTime = useCallback((): number | null => {
		const adapter = adapterRef.current;
		if (!adapter) return null;
		const t = adapter.getCurrentTime();
		return Number.isFinite(t) && t >= 0 ? t : null;
	}, []);

	// Hydrate active room on mount
	useEffect(() => {
		let cancelled = false;
		void getCurrentRoomApi()
			.then((snapshot) => {
				if (!cancelled && snapshot) {
					setRoom(snapshot);
				}
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);

	// Listen for `waluna://room/<ticket>` deep links (URL query or Tauri native event)
	useEffect(() => {
		if (typeof window === "undefined") return;
		const handleIncomingUri = (raw: string) => {
			const ticket = extractValidRoomTicket(raw);
			if (!ticket) return;
			setPrefillTicket(`waluna://room/${ticket}`);
			setModalOpen(true);
		};

		const params = new URLSearchParams(window.location.search);
		const urlRoom = params.get("room");
		if (urlRoom) handleIncomingUri(urlRoom);

		const onCustomDeepLink = (ev: Event) => {
			const detail = (ev as CustomEvent<string>).detail;
			if (typeof detail === "string") handleIncomingUri(detail);
		};
		window.addEventListener("waluna:room-invite", onCustomDeepLink);

		let unlistenTauri: (() => void) | null = null;
		if ("__TAURI_INTERNALS__" in window) {
			void import("@tauri-apps/api/event")
				.then(({ listen }) =>
					listen<string>("waluna://room-invite", (event) => {
						if (typeof event.payload === "string") {
							handleIncomingUri(event.payload);
						}
					}),
				)
				.then((unlisten) => {
					unlistenTauri = unlisten;
				})
				.catch(() => {});
		}

		return () => {
			window.removeEventListener("waluna:room-invite", onCustomDeepLink);
			unlistenTauri?.();
		};
	}, []);

	// Clean expired typing indicators every 1.5s
	useEffect(() => {
		const id = window.setInterval(() => {
			const now = Date.now();
			setTypingMap((prev) => {
				const entries = Object.entries(prev).filter(
					([, v]) => v.expiresAt > now,
				);
				if (entries.length === Object.keys(prev).length) return prev;
				return Object.fromEntries(entries);
			});
		}, 1500);
		return () => window.clearInterval(id);
	}, []);

	const navigateToMediaWithSource = useCallback(
		(media: RoomMediaState, chosenSourceId: string | null) => {
			if (!Number.isInteger(media.anilistId) || media.anilistId <= 0) return;

			// If no streaming source available but Host shared a safe infohash, open Torrent stream
			if (!chosenSourceId && media.magnetHash) {
				void navigate({
					to: "/watch/$id",
					params: { id: media.magnetHash },
					search: {
						type: "torrent",
						animeId: String(media.anilistId),
						animeTitle: media.animeTitle,
						ep: media.episodeNumber,
					} as never,
				});
				return;
			}

			if (!chosenSourceId) {
				void navigate({
					to: "/info/$id",
					params: { id: String(media.anilistId) },
				});
				return;
			}

			void navigate({
				to: "/watch/$id",
				params: { id: String(media.anilistId) },
				search: {
					type: "anime",
					animeId: String(media.anilistId),
					animeTitle: media.animeTitle,
					ep: media.episodeNumber,
					source: chosenSourceId,
				} as never,
			});
		},
		[navigate],
	);

	// Smart Guest Media Resolver:
	// Checks local sources & auth -> prompts 1-click install/login card from trusted Marketplace
	// while keeping playerStatus="loading" so Host waits -> falls back cleanly if unavailable or declined.
	const resolveAndOpenRoomMedia = useCallback(
		async (media: RoomMediaState) => {
			if (!Number.isInteger(media.anilistId) || media.anilistId <= 0) return;
			void sendRoomPlaybackApi({
				action: "player_status",
				playerStatus: "loading",
				positionSec: 0,
			}).catch(() => {});
			setBufferingBarrierStartedAtMs(Date.now());

			const preferredId = media.preferredSourceId?.trim() || null;

			try {
				const [sourcesRes, authRes] = await Promise.all([
					listSourcesFn().catch(() => ({ ok: false, data: [] as SourceInfo[] })),
					listSourceAuthFn().catch(() => ({ ok: false, data: [] })),
				]);
				const sources = sourcesRes?.data ?? [];
				const authItems = authRes?.data ?? [];
				const authBySource = new Map(authItems.map((a) => [a.sourceId, a]));
				const connectedMap = new Map(
					authItems.map((a) => [a.sourceId, Boolean(a.connected)]),
				);

				const fallback = pickBestFallbackSource(
					sources,
					preferredId,
					connectedMap,
				);

				if (!preferredId) {
					setPendingSourceSetup(null);
					navigateToMediaWithSource(media, fallback?.id ?? null);
					return;
				}

				const installed = sources.find((s) => s.id === preferredId);
				const authInfo = authBySource.get(preferredId);

				if (installed) {
					if (!installed.enabled) {
						setPendingSourceSetup({
							media,
							reason: "disabled",
							sourceId: installed.id,
							sourceName: installed.name || media.preferredSourceName || installed.id,
							catalogItem: null,
							loginUrl: authInfo?.loginUrl,
							isDiscord: authInfo ? isDiscordSourceAuth(authInfo) : false,
							fallbackSourceId: fallback?.id ?? null,
							fallbackSourceName: fallback?.name ?? null,
							busy: false,
							authStarted: false,
							error: null,
						});
						setPanelOpenState(true);
						return;
					}

					const needsAuth = Boolean(
						(installed.has_auth || authInfo?.hasAuth || media.preferredSourceRequiresAuth) &&
							authInfo &&
							!authInfo.connected,
					);
					if (needsAuth) {
						setPendingSourceSetup({
							media,
							reason: "auth_required",
							sourceId: installed.id,
							sourceName:
								authInfo?.sourceName ||
								installed.name ||
								media.preferredSourceName ||
								installed.id,
							catalogItem: null,
							loginUrl: authInfo?.loginUrl,
							isDiscord: authInfo ? isDiscordSourceAuth(authInfo) : false,
							fallbackSourceId: fallback?.id ?? null,
							fallbackSourceName: fallback?.name ?? null,
							busy: false,
							authStarted: false,
							error: null,
						});
						setPanelOpenState(true);
						return;
					}

					setPendingSourceSetup(null);
					navigateToMediaWithSource(media, installed.id);
					return;
				}

				// Source is NOT installed -> look up ONLY in user's trusted Marketplace catalog (zero untrusted URLs!)
				const catalogRes = await fetchMarketplaceCatalog({
					kind: "source",
				}).catch(() => ({ ok: false, data: [] as CatalogItemView[] }));
				const catalogItem =
					(catalogRes?.data ?? []).find(
						(item) => item.kind === "source" && item.id === preferredId,
					) ?? null;

				if (catalogItem) {
					setPendingSourceSetup({
						media,
						reason: "missing",
						sourceId: preferredId,
						sourceName:
							catalogItem.name || media.preferredSourceName || preferredId,
						catalogItem,
						isDiscord: false,
						fallbackSourceId: fallback?.id ?? null,
						fallbackSourceName: fallback?.name ?? null,
						busy: false,
						authStarted: false,
						error: null,
					});
					setPanelOpenState(true);
					return;
				}

				// Not found in trusted Marketplace -> automatic fallback!
				setPendingSourceSetup(null);
				if (fallback) {
					toast.message(
						t("wt.toast.sourceFallback", {
							source: media.preferredSourceName || preferredId,
							fallback: fallback.name,
						}),
					);
				}
				navigateToMediaWithSource(media, fallback?.id ?? null);
			} catch {
				setPendingSourceSetup(null);
				navigateToMediaWithSource(media, preferredId);
			}
		},
		[navigateToMediaWithSource],
	);

	// Listen for native source auth completion while `pendingSourceSetup.reason === "auth_required"`
	useEffect(() => {
		const pending = pendingSourceSetup;
		if (!pending || pending.reason !== "auth_required") return;
		const sourceId = pending.sourceId;
		const media = pending.media;

		const finishAuth = () => {
			setPendingSourceSetup(null);
			toast.success(
				t("wt.toast.sourceConnected", { source: pending.sourceName }),
			);
			navigateToMediaWithSource(media, sourceId);
		};

		const unsub = subscribeSourceAuthEvents((event) => {
			if (
				event.sourceId !== sourceId &&
				event.requestedSourceId !== sourceId
			) {
				return;
			}
			if (event.ok) {
				finishAuth();
			} else if (!event.cancelled && event.error) {
				setPendingSourceSetup((prev) =>
					prev && prev.sourceId === sourceId
						? { ...prev, busy: false, authStarted: false, error: event.error || null }
						: prev,
				);
			}
		});

		let pollId: number | null = null;
		if (pending.authStarted) {
			pollId = window.setInterval(() => {
				void listSourceAuthFn()
					.then((res) => {
						const item = res?.data?.find((a) => a.sourceId === sourceId);
						if (item?.connected) {
							finishAuth();
						}
					})
					.catch(() => {});
			}, 2200);
		}

		return () => {
			unsub();
			if (pollId !== null) window.clearInterval(pollId);
		};
	}, [navigateToMediaWithSource, pendingSourceSetup]);

	const installOrEnablePendingSource = useCallback(async () => {
		const pending = pendingSourceRef.current;
		if (!pending || pending.busy) return;
		setPendingSourceSetup((prev) =>
			prev ? { ...prev, busy: true, error: null } : prev,
		);

		try {
			if (pending.reason === "missing" && pending.catalogItem) {
				const item = pending.catalogItem;
				const res = await installMarketplaceItem({
					repoId: item.repoId,
					kind: "source",
					id: item.id,
					autoUpdate: true,
					manifestUrl: item.manifestUrl,
					payloadUrl: item.payloadUrl,
					sha256: item.sha256 ?? null,
				});
				if (!res.ok) {
					throw new Error(res.error || t("wt.error.installSource"));
				}
				await reloadSourcesFn().catch(() => {});
			} else if (pending.reason === "disabled") {
				await enableSourceFn({ data: pending.sourceId });
			}

			// Re-check auth after install/enable (e.g. Anitsu requires Discord auth)
			const [sourcesRes, authRes] = await Promise.all([
				listSourcesFn().catch(() => ({ ok: false, data: [] as SourceInfo[] })),
				listSourceAuthFn().catch(() => ({ ok: false, data: [] })),
			]);
			const installed = sourcesRes?.data?.find(
				(s) => s.id === pending.sourceId,
			);
			const authInfo = authRes?.data?.find(
				(a) => a.sourceId === pending.sourceId,
			);

			if (
				(installed?.has_auth || authInfo?.hasAuth || pending.media.preferredSourceRequiresAuth) &&
				authInfo &&
				!authInfo.connected
			) {
				setPendingSourceSetup((prev) =>
					prev
						? {
								...prev,
								reason: "auth_required",
								loginUrl: authInfo.loginUrl,
								isDiscord: isDiscordSourceAuth(authInfo),
								busy: false,
								error: null,
							}
						: prev,
				);
				return;
			}

			setPendingSourceSetup(null);
			toast.success(t("wt.toast.sourceReady", { source: pending.sourceName }));
			navigateToMediaWithSource(pending.media, pending.sourceId);
		} catch (err) {
			const msg =
				err instanceof Error ? err.message : t("wt.error.prepareSource");
			setPendingSourceSetup((prev) =>
				prev ? { ...prev, busy: false, error: msg } : prev,
			);
		}
	}, [navigateToMediaWithSource]);

	const connectPendingSourceAuth = useCallback(async () => {
		const pending = pendingSourceRef.current;
		if (!pending || pending.busy) return;
		setPendingSourceSetup((prev) =>
			prev ? { ...prev, busy: true, error: null } : prev,
		);
		try {
			await startSourceConnect({
				sourceId: pending.sourceId,
				sourceName: pending.sourceName,
				loginUrl: pending.loginUrl,
			});
			setPendingSourceSetup((prev) =>
				prev ? { ...prev, busy: false, authStarted: true } : prev,
			);
		} catch (err) {
			const msg = sourceAuthErrorMessage(err, pending.sourceName);
			setPendingSourceSetup((prev) =>
				prev ? { ...prev, busy: false, authStarted: false, error: msg } : prev,
			);
		}
	}, []);

	const useFallbackForPendingSource = useCallback(() => {
		const pending = pendingSourceRef.current;
		if (!pending) return;
		setPendingSourceSetup(null);
		navigateToMediaWithSource(pending.media, pending.fallbackSourceId);
	}, [navigateToMediaWithSource]);

	const dismissPendingSourceSetup = useCallback(() => {
		setPendingSourceSetup(null);
	}, []);

	const openCurrentRoomMedia = useCallback(() => {
		const activeMedia = roomRef.current?.media;
		if (!activeMedia) return;
		void resolveAndOpenRoomMedia(activeMedia);
	}, [resolveAndOpenRoomMedia]);

	const applyRemotePlaybackSync = useCallback((sync: RoomPlaybackState) => {
		const activeRoom = roomRef.current;
		const adapter = adapterRef.current;
		if (!activeRoom || !adapter) return;

		const decision = computePlaybackCorrection({
			sync,
			currentPosSec: adapter.getCurrentTime(),
			currentPaused: adapter.isPaused(),
			currentRate: adapter.getRate(),
			localPeerId: activeRoom.localPeerId,
			lastAppliedSeqByPeer: lastSeqByPeerRef.current,
		});

		if (decision.kind === "ignore") return;
		lastSeqByPeerRef.current[sync.senderPeerId] = sync.seq;
		suppressOutboundUntilRef.current = Date.now() + 900;

		if (decision.kind === "seek") {
			adapter.seekTo(decision.expectedPosSec);
			if (Math.abs(adapter.getRate() - decision.targetRate) > 0.01) {
				adapter.setRate(decision.targetRate);
			}
			if (decision.needsPlayStateChange) {
				adapter.setPaused(decision.targetPaused);
			}
			return;
		}

		if (decision.kind === "nudge") {
			if (Math.abs(adapter.getRate() - decision.targetRate) > 0.01) {
				adapter.setRate(decision.targetRate);
			}
			if (decision.needsPlayStateChange) {
				adapter.setPaused(decision.targetPaused);
			}
			return;
		}

		if (decision.kind === "noop") {
			if (decision.needsRateReset) {
				adapter.setRate(decision.targetRate);
			}
			if (decision.needsPlayStateChange) {
				adapter.setPaused(decision.targetPaused);
			}
		}
	}, []);

	const applyRemoteMediaChanged = useCallback(
		(media: RoomMediaState) => {
			const activeRoom = roomRef.current;
			if (!activeRoom || media.updatedByPeerId === activeRoom.localPeerId) {
				return;
			}
			void resolveAndOpenRoomMedia(media);
		},
		[resolveAndOpenRoomMedia],
	);

	// Subscribe to real-time /ws room events
	useEffect(() => {
		walunaSocket.connect(["downloads", "plugins", "rooms"]);

		const unsubUpdated = walunaSocket.onType("room_updated", (msg) => {
			const payload = msg.payload as {
				active?: boolean;
				kicked?: boolean;
				room?: RoomSnapshot | null;
			};
			if (payload?.kicked) {
				toast.error(t("wt.toast.kicked"));
			}
			if (!payload?.active || !payload?.room) {
				setRoom(null);
				setPanelOpenState(false);
				setUnreadCount(0);
				setBufferingBarrierStartedAtMs(null);
				setPendingSourceSetup(null);
				lastSeqByPeerRef.current = {};
				return;
			}
			setRoom(payload.room);
		});

		const unsubPeer = walunaSocket.onType("room_peer_event", (msg) => {
			const payload = msg.payload as { kind?: string };
			if (payload?.kind === "joined" && soundEnabledRef.current) {
				playRoomChime("join");
			}
		});

		const unsubPlayback = walunaSocket.onType("room_playback_sync", (msg) => {
			const payload = msg.payload as {
				kind?: "playback_sync" | "media_changed";
				isLocal?: boolean;
				playback?: RoomPlaybackState;
				media?: RoomMediaState;
			};
			if (payload?.isLocal) return;
			if (payload?.kind === "playback_sync" && payload.playback) {
				setRoom((prev) =>
					prev ? { ...prev, playback: payload.playback ?? null } : prev,
				);
				applyRemotePlaybackSync(payload.playback);
			} else if (payload?.kind === "media_changed" && payload.media) {
				setRoom((prev) =>
					prev ? { ...prev, media: payload.media ?? null } : prev,
				);
				applyRemoteMediaChanged(payload.media);
			}
		});

		const unsubChat = walunaSocket.onType("room_chat_message", (msg) => {
			const payload = msg.payload as {
				isLocal?: boolean;
				message?: RoomChatMessage;
			};
			const incoming = payload?.message;
			if (!incoming) return;
			setRoom((prev) => {
				if (!prev) return prev;
				if (prev.messages.some((m) => m.id === incoming.id)) return prev;
				const nextMsgs = [...prev.messages, incoming].slice(-200);
				return { ...prev, messages: nextMsgs };
			});
			if (!payload.isLocal && !incoming.system) {
				const currentRoom = roomRef.current;
				const localPeer = currentRoom?.peers.find(
					(p) => p.peerId === currentRoom.localPeerId,
				);
				const mentioned = messageMentionsLocalPeer(
					incoming.text,
					localPeer?.displayName,
				);
				if (soundEnabledRef.current) {
					if (mentioned) {
						playRoomChime("mention");
					} else if (!panelOpenRef.current) {
						playRoomChime("message");
					}
				}
				if (!panelOpenRef.current) {
					setUnreadCount((c) => c + 1);
					if (fullscreenToastsRef.current) {
						setFullscreenToastMessage(incoming);
						if (fullscreenToastTimerRef.current) {
							window.clearTimeout(fullscreenToastTimerRef.current);
						}
						fullscreenToastTimerRef.current = window.setTimeout(() => {
							setFullscreenToastMessage(null);
						}, 4200);
					}
				}
			}
		});

		const unsubReaction = walunaSocket.onType("room_chat_reaction", (msg) => {
			const payload = msg.payload as {
				messageId?: string;
				reactions?: Record<string, string[]>;
			};
			if (!payload?.messageId || !payload?.reactions) return;
			setRoom((prev) => {
				if (!prev) return prev;
				return {
					...prev,
					messages: prev.messages.map((m) =>
						m.id === payload.messageId
							? { ...m, reactions: payload.reactions! }
							: m,
					),
				};
			});
		});

		const unsubTyping = walunaSocket.onType("room_typing", (msg) => {
			const payload = msg.payload as {
				peerId?: string;
				displayName?: string;
				isTyping?: boolean;
			};
			if (!payload?.peerId) return;
			if (payload.peerId === roomRef.current?.localPeerId) return;
			setTypingMap((prev) => {
				const next = { ...prev };
				if (payload.isTyping) {
					next[payload.peerId!] = {
						displayName: payload.displayName || t("wt.someone"),
						expiresAt: Date.now() + 4500,
					};
				} else {
					delete next[payload.peerId!];
				}
				return next;
			});
		});

		const unsubQueue = walunaSocket.onType("room_queue_updated", (msg) => {
			const payload = msg.payload as { items?: RoomQueueItem[] };
			if (!Array.isArray(payload?.items)) return;
			setRoom((prev) => (prev ? { ...prev, queue: payload.items! } : prev));
		});

		const unsubPoll = walunaSocket.onType("room_poll_updated", (msg) => {
			const payload = msg.payload as { poll?: RoomPollState | null };
			setRoom((prev) =>
				prev ? { ...prev, activePoll: payload?.poll ?? null } : prev,
			);
		});

		const unsubFloating = walunaSocket.onType(
			"room_floating_reaction",
			(msg) => {
				if (!floatingReactionsRef.current) return;
				const payload = msg.payload as {
					peerId?: string;
					displayName?: string;
					accentColor?: string;
					kind?: FloatingReactionKind;
					value?: string;
				};
				if (!payload?.value || !payload?.kind) return;
				const id = `fr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
				const item: RoomFloatingReaction = {
					id,
					peerId: payload.peerId || "",
					displayName: payload.displayName || "",
					accentColor: payload.accentColor || "#e4e4e7",
					kind: payload.kind,
					value: payload.value,
					createdAtMs: Date.now(),
				};
				setFloatingReactions((prev) => [...prev.slice(-7), item]);
				window.setTimeout(() => {
					setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
				}, 2800);
			},
		);

		return () => {
			unsubUpdated();
			unsubPeer();
			unsubPlayback();
			unsubChat();
			unsubReaction();
			unsubTyping();
			unsubQueue();
			unsubPoll();
			unsubFloating();
			if (fullscreenToastTimerRef.current) {
				window.clearTimeout(fullscreenToastTimerRef.current);
			}
		};
	}, [applyRemoteMediaChanged, applyRemotePlaybackSync]);

	// Host buffering barrier watcher: auto-resumes when all peers are ready or after 5s timeout
	useEffect(() => {
		if (!room || !room.isHost || !bufferingBarrierStartedAtMs) return;
		const check = () => {
			const status = evaluateBufferingBarrier(
				room.peers,
				bufferingBarrierStartedAtMs,
			);
			if (status.canResume) {
				setBufferingBarrierStartedAtMs(null);
				const adapter = adapterRef.current;
				if (adapter) {
					const pos = adapter.getCurrentTime();
					adapter.setPaused(false);
					void sendRoomPlaybackApi({
						action: "play",
						positionSec: pos,
						playbackRate: adapter.getRate(),
					}).catch(() => {});
				}
			}
		};
		check();
		const id = window.setInterval(check, 500);
		return () => window.clearInterval(id);
	}, [room, bufferingBarrierStartedAtMs]);

	const createRoom = useCallback(async () => {
		setBusy(true);
		try {
			const snapshot = await createRoomApi();
			if (playerSession && playerSession.mode !== "full") {
				playerSession.expandToFull();
			}
			setRoom(snapshot);
			setModalOpen(false);
			setPanelOpen(true);
			toast.success(t("wt.toast.roomCreated"));
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : t("wt.error.createRoom"),
			);
		} finally {
			setBusy(false);
		}
	}, [playerSession, setPanelOpen]);

	const joinRoom = useCallback(
		async (ticketOrUri: string) => {
			setBusy(true);
			try {
				const snapshot = await joinRoomApi(ticketOrUri);
				if (playerSession && playerSession.mode !== "full") {
					playerSession.expandToFull();
				}
				setRoom(snapshot);
				setModalOpen(false);
				setPanelOpen(true);
				toast.success(t("wt.toast.joinedRoom"));
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : t("wt.error.joinRoom"),
				);
			} finally {
				setBusy(false);
			}
		},
		[playerSession, setPanelOpen],
	);

	const leaveRoom = useCallback(async () => {
		setBusy(true);
		try {
			await leaveRoomApi();
			setRoom(null);
			setPanelOpenState(false);
			setUnreadCount(0);
			setBufferingBarrierStartedAtMs(null);
			setPendingSourceSetup(null);
			toast.message(t("wt.toast.leftRoom"));
		} finally {
			setBusy(false);
		}
	}, []);

	const sendChat = useCallback(
		async (
			text: string,
			replyToId?: string,
			emote?: MascotEmoteId,
			mediaUrl?: string,
			inlineMediaB64?: string,
		) => {
			const trimmed = text.trim();
			const cleanMedia = mediaUrl?.trim() || undefined;
			const cleanInline = inlineMediaB64?.trim() || undefined;
			if (!trimmed && !emote && !cleanMedia && !cleanInline) return;
			try {
				const snapshot = await sendRoomChatApi({
					text: trimmed ? trimmed.slice(0, 400) : undefined,
					emote,
					mediaUrl: cleanMedia,
					inlineMediaB64: cleanInline,
					replyToId,
				});
				if (snapshot) setRoom(snapshot);
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : t("wt.error.sendMessage"),
				);
			}
		},
		[],
	);

	const sendEmote = useCallback(
		async (emote: MascotEmoteId) => {
			await sendChat("", undefined, emote);
		},
		[sendChat],
	);

	const sendMedia = useCallback(
		async (mediaUrl: string, caption = "", replyToId?: string) => {
			await sendChat(caption, replyToId, undefined, mediaUrl);
		},
		[sendChat],
	);

	const sendInlineMedia = useCallback(
		async (inlineMediaB64: string, caption = "", replyToId?: string) => {
			await sendChat(caption, replyToId, undefined, undefined, inlineMediaB64);
		},
		[sendChat],
	);

	const sendFloatingReaction = useCallback(
		async (kind: FloatingReactionKind, value: string) => {
			try {
				await sendRoomFloatingReactionApi({ kind, value });
			} catch {
				// Ignore transient rate-limit
			}
		},
		[],
	);

	const toggleReaction = useCallback(
		async (messageId: string, emoji: string) => {
			const activeRoom = roomRef.current;
			if (!activeRoom) return;
			const msg = activeRoom.messages.find((m) => m.id === messageId);
			const alreadyReacted =
				msg?.reactions[emoji]?.includes(activeRoom.localPeerId) ?? false;
			const action: ChatReactionAction = alreadyReacted ? "remove" : "add";
			try {
				const snapshot = await sendRoomChatApi({
					reactionMessageId: messageId,
					reactionEmoji: emoji,
					reactionAction: action,
				});
				if (snapshot) setRoom(snapshot);
			} catch {
				// Ignore transient reaction failure
			}
		},
		[],
	);

	const setTyping = useCallback((isTyping: boolean) => {
		if (!roomRef.current) return;
		if (lastTypingSentRef.current === isTyping) return;
		lastTypingSentRef.current = isTyping;
		void sendRoomChatApi({ isTyping }).catch(() => {});
		if (typingOutboundTimerRef.current) {
			window.clearTimeout(typingOutboundTimerRef.current);
		}
		if (isTyping) {
			typingOutboundTimerRef.current = window.setTimeout(() => {
				if (lastTypingSentRef.current) {
					lastTypingSentRef.current = false;
					void sendRoomChatApi({ isTyping: false }).catch(() => {});
				}
			}, 3000);
		}
	}, []);

	const moderate = useCallback(
		async (
			action: ModerationAction,
			options?: {
				targetPeerId?: string;
				allowGuestControl?: boolean;
				locked?: boolean;
			},
		) => {
			try {
				const snapshot = await sendRoomModerationApi({
					action,
					targetPeerId: options?.targetPeerId,
					allowGuestControl: options?.allowGuestControl,
					locked: options?.locked,
				});
				if (snapshot) setRoom(snapshot);
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : t("wt.error.actionNotAllowed"),
				);
			}
		},
		[],
	);

	const addToQueue = useCallback(
		async (item: {
			anilistId: number;
			episodeNumber: number;
			animeTitle: string;
			animePoster?: string;
			preferredSourceId?: string;
			preferredSourceName?: string;
		}) => {
			try {
				const snapshot = await sendRoomQueueApi({
					action: "add",
					...item,
				});
				if (snapshot) setRoom(snapshot);
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : t("wt.error.addToQueue"),
				);
			}
		},
		[],
	);

	const removeFromQueue = useCallback(async (itemId: string) => {
		try {
			const snapshot = await sendRoomQueueApi({ action: "remove", itemId });
			if (snapshot) setRoom(snapshot);
		} catch {
			// Ignore
		}
	}, []);

	const clearQueue = useCallback(async () => {
		try {
			const snapshot = await sendRoomQueueApi({ action: "clear" });
			if (snapshot) setRoom(snapshot);
		} catch {
			// Ignore
		}
	}, []);

	const playNextInQueue = useCallback(async () => {
		try {
			const snapshot = await sendRoomQueueApi({ action: "play_next" });
			if (snapshot) {
				setRoom(snapshot);
				if (snapshot.media) {
					void resolveAndOpenRoomMedia(snapshot.media);
				}
			}
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : t("wt.error.queueEmpty"),
			);
		}
	}, [resolveAndOpenRoomMedia]);

	const createPoll = useCallback(
		async (question: string, options: string[]) => {
			try {
				const snapshot = await sendRoomPollApi({
					action: "create",
					question,
					options,
				});
				if (snapshot) setRoom(snapshot);
			} catch (err) {
				toast.error(
					err instanceof Error ? err.message : t("wt.error.createPoll"),
				);
			}
		},
		[],
	);

	const votePoll = useCallback(async (optionIndex: number) => {
		const activePoll = roomRef.current?.activePoll;
		if (!activePoll) return;
		try {
			const snapshot = await sendRoomPollApi({
				action: "vote",
				pollId: activePoll.id,
				optionIndex,
			});
			if (snapshot) setRoom(snapshot);
		} catch {
			// Ignore
		}
	}, []);

	const closePoll = useCallback(async () => {
		const activePoll = roomRef.current?.activePoll;
		if (!activePoll) return;
		try {
			const snapshot = await sendRoomPollApi({
				action: "close",
				pollId: activePoll.id,
			});
			if (snapshot) setRoom(snapshot);
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : t("wt.error.closePoll"),
			);
		}
	}, []);

	const notifyLocalPlayPauseSeek = useCallback(
		(
			action: "play" | "pause" | "seek",
			positionSec: number,
			playbackRate = 1.0,
		) => {
			const activeRoom = roomRef.current;
			if (!activeRoom) return;
			if (Date.now() < suppressOutboundUntilRef.current) return;
			if (!activeRoom.isHost && !activeRoom.allowGuestControl) return;

			if (
				action === "seek" &&
				activeRoom.isHost &&
				activeRoom.peers.length > 1
			) {
				const prevPos = activeRoom.playback?.positionSec ?? 0;
				if (Math.abs(positionSec - prevPos) > 10) {
					setBufferingBarrierStartedAtMs(Date.now());
				}
			}

			void sendRoomPlaybackApi({
				action,
				positionSec,
				playbackRate,
			}).catch(() => {});
		},
		[],
	);

	const notifyLocalEpisodeChange = useCallback(
		(media: {
			anilistId: number;
			episodeNumber: number;
			animeTitle: string;
			animePoster?: string;
			preferredSourceId?: string;
			preferredSourceName?: string;
			preferredSourceRequiresAuth?: boolean;
			magnetHash?: string;
		}) => {
			const activeRoom = roomRef.current;
			if (!activeRoom) return;
			if (!activeRoom.isHost && !activeRoom.allowGuestControl) return;
			if (activeRoom.isHost && activeRoom.peers.length > 1) {
				setBufferingBarrierStartedAtMs(Date.now());
			}
			void sendRoomPlaybackApi({
				action: "change_episode",
				...media,
			}).catch(() => {});
		},
		[],
	);

	const notifyLocalPlayerStatus = useCallback(
		(status: PlayerSyncStatus, positionSec: number) => {
			if (!roomRef.current) return;
			void sendRoomPlaybackApi({
				action: "player_status",
				playerStatus: status,
				positionSec,
			}).catch(() => {});
		},
		[],
	);

	const forceResumeFromBarrier = useCallback(() => {
		setBufferingBarrierStartedAtMs(null);
		const adapter = adapterRef.current;
		if (!adapter) return;
		adapter.setPaused(false);
		void sendRoomPlaybackApi({
			action: "play",
			positionSec: adapter.getCurrentTime(),
			playbackRate: adapter.getRate(),
		}).catch(() => {});
	}, []);

	const clearLocalChat = useCallback(() => {
		setRoom((prev) => (prev ? { ...prev, messages: [] } : prev));
	}, []);

	const appendLocalSystemNote = useCallback((text: string) => {
		const clean = text.trim().slice(0, 400);
		if (!clean) return;
		setRoom((prev) => {
			if (!prev) return prev;
			const local = prev.peers.find((p) => p.peerId === prev.localPeerId);
			const note: RoomChatMessage = {
				id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
				senderPeerId: prev.localPeerId,
				senderName: local?.displayName || t("wt.systemSender"),
				senderAvatar: local?.avatarUrl ?? null,
				senderAccent: local?.accentColor || "#e4e4e7",
				text: clean,
				replyToId: null,
				sentAtMs: Date.now(),
				system: true,
				reactions: {},
			};
			return {
				...prev,
				messages: [...prev.messages, note].slice(-200),
			};
		});
	}, []);

	const controlPlaybackFromCommand = useCallback(
		(action: "play" | "pause" | "seek", positionSec?: number): boolean => {
			const activeRoom = roomRef.current;
			const adapter = adapterRef.current;
			if (!activeRoom || !adapter) return false;
			if (!activeRoom.isHost && !activeRoom.allowGuestControl) return false;
			const targetPos =
				typeof positionSec === "number" && Number.isFinite(positionSec)
					? Math.max(0, positionSec)
					: adapter.getCurrentTime();
			suppressOutboundUntilRef.current = Date.now() + 700;
			if (action === "play") {
				adapter.setPaused(false);
			} else if (action === "pause") {
				adapter.setPaused(true);
			} else if (action === "seek") {
				adapter.seekTo(targetPos);
			}
			void sendRoomPlaybackApi({
				action,
				positionSec: targetPos,
				playbackRate: adapter.getRate(),
			}).catch(() => {});
			return true;
		},
		[],
	);

	const resyncWithHost = useCallback((): boolean => {
		const activeRoom = roomRef.current;
		const adapter = adapterRef.current;
		if (!activeRoom?.playback || !adapter) return false;
		const pb = activeRoom.playback;
		const elapsed = pb.isPlaying
			? Math.max(0, (Date.now() - pb.sentAtMs) / 1000) * pb.playbackRate
			: 0;
		const expected = Math.max(0, pb.positionSec + elapsed);
		suppressOutboundUntilRef.current = Date.now() + 900;
		adapter.seekTo(expected);
		adapter.setRate(pb.playbackRate || 1);
		adapter.setPaused(!pb.isPlaying);
		return true;
	}, []);

	const typingPeers = useMemo(
		() =>
			Object.entries(typingMap).map(([peerId, info]) => ({
				peerId,
				displayName: info.displayName,
			})),
		[typingMap],
	);

	const value = useMemo<WatchTogetherContextValue>(
		() => ({
			room,
			busy,
			modalOpen,
			prefillTicket,
			panelOpen,
			fullscreenToastsEnabled,
			floatingReactionsEnabled,
			soundEnabled,
			unreadCount,
			typingPeers,
			fullscreenToastMessage,
			floatingReactions,
			bufferingBarrierStartedAtMs,
			pendingSourceSetup,
			openModal,
			closeModal,
			setPanelOpen,
			togglePanel,
			setFullscreenToastsEnabled,
			setFloatingReactionsEnabled,
			setSoundEnabled,
			createRoom,
			joinRoom,
			leaveRoom,
			sendChat,
			sendEmote,
			sendMedia,
			sendInlineMedia,
			sendFloatingReaction,
			toggleReaction,
			setTyping,
			moderate,
			addToQueue,
			removeFromQueue,
			clearQueue,
			playNextInQueue,
			createPoll,
			votePoll,
			closePoll,
			installOrEnablePendingSource,
			connectPendingSourceAuth,
			useFallbackForPendingSource,
			dismissPendingSourceSetup,
			openCurrentRoomMedia,
			notifyLocalPlayPauseSeek,
			notifyLocalEpisodeChange,
			notifyLocalPlayerStatus,
			forceResumeFromBarrier,
			clearLocalChat,
			appendLocalSystemNote,
			controlPlaybackFromCommand,
			resyncWithHost,
			getLocalPlayerTime,
			registerPlayerAdapter,
		}),
		[
			room,
			busy,
			modalOpen,
			prefillTicket,
			panelOpen,
			fullscreenToastsEnabled,
			floatingReactionsEnabled,
			soundEnabled,
			unreadCount,
			typingPeers,
			fullscreenToastMessage,
			floatingReactions,
			bufferingBarrierStartedAtMs,
			pendingSourceSetup,
			openModal,
			closeModal,
			setPanelOpen,
			togglePanel,
			createRoom,
			joinRoom,
			leaveRoom,
			sendChat,
			sendEmote,
			sendMedia,
			sendInlineMedia,
			sendFloatingReaction,
			toggleReaction,
			setTyping,
			moderate,
			addToQueue,
			removeFromQueue,
			clearQueue,
			playNextInQueue,
			createPoll,
			votePoll,
			closePoll,
			installOrEnablePendingSource,
			connectPendingSourceAuth,
			useFallbackForPendingSource,
			dismissPendingSourceSetup,
			openCurrentRoomMedia,
			notifyLocalPlayPauseSeek,
			notifyLocalEpisodeChange,
			notifyLocalPlayerStatus,
			forceResumeFromBarrier,
			clearLocalChat,
			appendLocalSystemNote,
			controlPlaybackFromCommand,
			resyncWithHost,
			getLocalPlayerTime,
			registerPlayerAdapter,
		],
	);

	return (
		<WatchTogetherContext.Provider value={value}>
			{children}
		</WatchTogetherContext.Provider>
	);
}
