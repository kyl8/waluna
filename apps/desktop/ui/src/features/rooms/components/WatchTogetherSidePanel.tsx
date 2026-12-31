import {
	Bell,
	BellOff,
	Check,
	ChevronDown,
	ChevronRight,
	Copy,
	CornerUpLeft,
	Crown,
	FastForward,
	GripHorizontal,
	ListVideo,
	Loader2,
	Lock,
	LogOut,
	Maximize2,
	MessageSquare,
	Minus,
	PanelRight,
	Pause,
	PictureInPicture2,
	Play,
	RefreshCw,
	SendHorizontal,
	Settings2,
	ShieldAlert,
	SkipForward,
	SlidersHorizontal,
	Smile,
	Sparkles,
	Terminal,
	Trash2,
	Tv,
	Unlock,
	UserMinus,
	UserPlus,
	UserX,
	Volume2,
	VolumeX,
	X,
} from "lucide-react";
import {
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { evaluateBufferingBarrier } from "@/components/player/utils/watch-together-sync";
import {
	ProfileNameplate,
	type ProfileNameplateLike,
} from "@/features/profiles/components/profile-nameplate";
import { StyledUsername } from "@/features/profiles/components/styled-username";
import { ThemedProfileCard } from "@/features/profiles/components/themed-profile-card";
import { usePlayerSession } from "@/features/watch/context/player-session-store";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { useActiveProfile } from "@/hooks/useProfiles";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { resolveCosmeticAssetUrl } from "@/server/cosmetics";
import {
	ALLOWED_ROOM_REACTIONS,
	encodeLocalImageFileForRoom,
	getMascotEmoteSrc,
	type PlayerSyncStatus,
	type RoomChatMessage,
	type RoomPeer,
	resolveRoomInlineMediaUrl,
	resolveSafeRoomAvatarUrl,
	resolveSafeRoomMediaProxyUrl,
} from "@/server/rooms";
import { useWatchTogether } from "../context/watch-together-context";
import {
	computeRoomAutocomplete,
	findRoomCommand,
	isCommandAllowed,
	parseSeekTimestamp,
	ROOM_COMMANDS,
	type RoomCommandDef,
	resolvePeerByArg,
} from "../utils/room-commands";
import {
	MascotStickerPicker,
	RichMessageContent,
	RoomNowPlayingBar,
	RoomPollCard,
	RoomQueueAddOverlay,
	RoomQueueSection,
	RoomSourcePrepareCard,
} from "./WatchTogetherExtras";

const MAX_CHAT_LEN = 400;
const STORAGE_KEY = "waluna-wt-panel-layout-v2";
const NO_SCROLLBAR =
	"[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden";

const MIN_WIDTH = 280;
const MAX_WIDTH = 560;
const MIN_HEIGHT = 300;
const DEFAULT_WIDTH = 324;
const DEFAULT_HEIGHT = 470;
const PILL_WIDTH = 176;
const PILL_HEIGHT = 40;
const EDGE_MARGIN = 12;
const MIN_VALID_VIEWPORT_W = 360;
const MIN_VALID_VIEWPORT_H = 260;

type PanelLayoutMode = "floating" | "docked";
type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

interface PanelLayoutState {
	layoutMode: PanelLayoutMode;
	minimized: boolean;
	x: number;
	y: number;
	width: number;
	height: number;
	opacity: number; // 0.50 .. 0.96
}

const PEER_STATUS_KEY: Record<PlayerSyncStatus, TranslationKey> = {
	loading: "wt.status.loading",
	ready: "wt.status.ready",
	playing: "wt.status.playing",
	paused: "wt.status.paused",
};

function getTopInset(): number {
	if (typeof document === "undefined") return 44;
	const isFs =
		document.documentElement.dataset.walunaNativeFullscreen === "true" ||
		Boolean(document.fullscreenElement);
	return isFs ? 12 : 44;
}

function isViewportValid(): boolean {
	if (typeof window === "undefined") return false;
	return (
		window.innerWidth >= MIN_VALID_VIEWPORT_W &&
		window.innerHeight >= MIN_VALID_VIEWPORT_H
	);
}

function buildDefaultFloatingLayout(): PanelLayoutState {
	const vw = isViewportValid() ? window.innerWidth : 1280;
	const vh = isViewportValid() ? window.innerHeight : 720;
	const topInset = getTopInset();
	return {
		layoutMode: "floating",
		minimized: false,
		x: Math.max(EDGE_MARGIN, vw - DEFAULT_WIDTH - 20),
		y: Math.max(topInset + 8, vh - DEFAULT_HEIGHT - 84),
		width: DEFAULT_WIDTH,
		height: DEFAULT_HEIGHT,
		opacity: 0.9,
	};
}

function clampLayoutToViewport(state: PanelLayoutState): PanelLayoutState {
	if (!isViewportValid()) return state;
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const topInset = getTopInset();

	const maxW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, vw - EDGE_MARGIN * 2));
	const maxH = Math.max(MIN_HEIGHT, vh - topInset - EDGE_MARGIN);

	const width = Math.max(MIN_WIDTH, Math.min(maxW, Math.round(state.width)));
	const height = Math.max(MIN_HEIGHT, Math.min(maxH, Math.round(state.height)));

	const activeW = state.minimized ? PILL_WIDTH : width;
	const activeH = state.minimized ? PILL_HEIGHT : height;

	const x = Math.max(
		EDGE_MARGIN,
		Math.min(
			Math.max(EDGE_MARGIN, vw - activeW - EDGE_MARGIN),
			Math.round(state.x),
		),
	);
	const y = Math.max(
		topInset,
		Math.min(
			Math.max(topInset, vh - activeH - EDGE_MARGIN),
			Math.round(state.y),
		),
	);

	const opacity = Math.max(0.45, Math.min(0.96, state.opacity));
	return { ...state, x, y, width, height, opacity };
}

function hasSavedLayout(): boolean {
	if (typeof window === "undefined") return false;
	try {
		return Boolean(window.localStorage.getItem(STORAGE_KEY));
	} catch {
		return false;
	}
}

function loadInitialLayout(): PanelLayoutState {
	const fallback = buildDefaultFloatingLayout();
	if (typeof window === "undefined") return fallback;
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return clampLayoutToViewport(fallback);
		const parsed = JSON.parse(raw) as Partial<PanelLayoutState>;
		return clampLayoutToViewport({
			layoutMode: parsed.layoutMode === "docked" ? "docked" : "floating",
			minimized: Boolean(parsed.minimized),
			x:
				typeof parsed.x === "number" && Number.isFinite(parsed.x)
					? parsed.x
					: fallback.x,
			y:
				typeof parsed.y === "number" && Number.isFinite(parsed.y)
					? parsed.y
					: fallback.y,
			width:
				typeof parsed.width === "number" && Number.isFinite(parsed.width)
					? parsed.width
					: fallback.width,
			height:
				typeof parsed.height === "number" && Number.isFinite(parsed.height)
					? parsed.height
					: fallback.height,
			opacity:
				typeof parsed.opacity === "number" && Number.isFinite(parsed.opacity)
					? parsed.opacity
					: fallback.opacity,
		});
	} catch {
		return clampLayoutToViewport(fallback);
	}
}

function formatClock(ms: number): string {
	try {
		const date = new Date(ms);
		return `${String(date.getHours()).padStart(2, "0")}:${String(
			date.getMinutes(),
		).padStart(2, "0")}`;
	} catch {
		return "";
	}
}

function safeAccent(color?: string | null): string {
	if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
	return "#e4e4e7";
}

function formatPeerPosition(seconds: number): string {
	const total = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(total / 3600);
	const mins = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	if (hours > 0) {
		return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
	}
	return `${mins}:${String(secs).padStart(2, "0")}`;
}

function PeerAvatar({
	name,
	avatarUrl,
	decorationUrl,
	decorationScale,
	accentColor,
	size = "md",
}: {
	name: string;
	avatarUrl: string | null;
	decorationUrl?: string | null;
	decorationScale?: number | null;
	accentColor: string;
	size?: "xs" | "sm" | "md";
}) {
	const [imgError, setImgError] = useState(false);
	const [decError, setDecError] = useState(false);
	const { enableProfileCosmetics } = useProfileCosmeticsSettings();
	const resolved = useMemo(
		() => resolveSafeRoomAvatarUrl(avatarUrl),
		[avatarUrl],
	);
	const resolvedDecoration = useMemo(() => {
		if (!enableProfileCosmetics || !decorationUrl) return null;
		const clean = decorationUrl.trim();
		if (clean.startsWith("/api/v1/cosmetics/")) {
			return resolveCosmeticAssetUrl(clean) ?? null;
		}
		return resolveSafeRoomAvatarUrl(clean);
	}, [enableProfileCosmetics, decorationUrl]);

	useEffect(() => {
		setDecError(false);
	}, [resolvedDecoration]);

	const scale =
		typeof decorationScale === "number" &&
		Number.isFinite(decorationScale) &&
		decorationScale > 0
			? Math.min(1.5, Math.max(1.0, decorationScale))
			: 1.2;

	const initials = (name.trim().slice(0, 2) || "?").toUpperCase();
	const dim =
		size === "xs"
			? "size-5 text-[9px]"
			: size === "sm"
				? "size-6 text-[10px]"
				: "size-7 text-[11px]";

	const showDecoration =
		enableProfileCosmetics && Boolean(resolvedDecoration) && !decError;

	return (
		<span
			className={cn(
				dim,
				"relative inline-flex shrink-0 items-center justify-center overflow-visible rounded-full",
			)}
		>
			<span className="flex size-full items-center justify-center overflow-hidden rounded-full">
				{resolved && !imgError ? (
					<img
						src={resolved}
						alt=""
						loading="lazy"
						referrerPolicy="no-referrer"
						onError={() => setImgError(true)}
						className="size-full object-cover"
					/>
				) : (
					<span
						aria-hidden="true"
						style={{ color: safeAccent(accentColor) }}
						className="flex size-full items-center justify-center bg-white/[0.08] font-semibold"
					>
						{initials}
					</span>
				)}
			</span>
			{showDecoration && resolvedDecoration && (
				<img
					src={resolvedDecoration}
					alt=""
					aria-hidden="true"
					draggable={false}
					loading="lazy"
					referrerPolicy="no-referrer"
					onError={() => setDecError(true)}
					style={{
						width: `${scale * 100}%`,
						height: `${scale * 100}%`,
					}}
					className="pointer-events-none absolute left-1/2 top-1/2 z-10 max-w-none -translate-x-1/2 -translate-y-1/2 select-none object-contain"
				/>
			)}
		</span>
	);
}

export function WatchTogetherSidePanel() {
	const { t } = useI18n();
	const wt = useWatchTogether();
	const playerSession = usePlayerSession();
	const { data: activeProfile } = useActiveProfile();
	const [layout, setLayout] = useState<PanelLayoutState>(loadInitialLayout);
	const layoutRef = useRef(layout);
	layoutRef.current = layout;
	const hasUserCustomLayoutRef = useRef<boolean>(hasSavedLayout());

	const [peersExpanded, setPeersExpanded] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [stickerOpen, setStickerOpen] = useState(false);
	const [queueAddOpen, setQueueAddOpen] = useState(false);
	const [copied, setCopied] = useState(false);
	const [draft, setDraft] = useState("");
	const [replyTo, setReplyTo] = useState<RoomChatMessage | null>(null);
	const [sending, setSending] = useState(false);
	const [selectedSuggestionIdx, setSelectedSuggestionIdx] = useState(0);
	const [autocompleteDismissed, setAutocompleteDismissed] = useState(false);
	const [dragging, setDragging] = useState(false);
	const [resizing, setResizing] = useState(false);
	const [topInset, setTopInset] = useState<number>(getTopInset);
	const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());

	const feedEndRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const room = wt?.room ?? null;
	const inCompactPlayerMode =
		playerSession?.mode === "mini" || playerSession?.mode === "pip";
	const isOpen = Boolean(wt?.panelOpen && room && !inCompactPlayerMode);

	// Tick live peer timestamps once per second only while participants drawer is expanded
	const hasPlayingPeer = Boolean(
		room?.peers.some((p) => p.playerStatus === "playing"),
	);
	useEffect(() => {
		if (!isOpen || layout.minimized || !peersExpanded || !hasPlayingPeer) {
			return;
		}
		setClockNowMs(Date.now());
		const id = window.setInterval(() => setClockNowMs(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, [hasPlayingPeer, isOpen, layout.minimized, peersExpanded]);

	// When opening for the first time without saved user layout, anchor cleanly to the right side of the real viewport
	useEffect(() => {
		if (!isOpen || !isViewportValid()) return;
		if (!hasUserCustomLayoutRef.current) {
			setLayout(clampLayoutToViewport(buildDefaultFloatingLayout()));
		} else {
			setLayout((prev) => clampLayoutToViewport(prev));
		}
	}, [isOpen]);

	// Persist layout changes only when viewport is valid & user has interacted (prevents minimized 0x0 resize from corrupting coords to top-left)
	useEffect(() => {
		if (!isViewportValid() || !hasUserCustomLayoutRef.current) return;
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
		} catch {
			// Ignore storage quota errors
		}
	}, [layout]);

	// Re-clamp on viewport resize or fullscreen toggle (ignore 0x0 minimized window resizes)
	useEffect(() => {
		if (typeof window === "undefined") return;
		const sync = () => {
			if (!isViewportValid()) return;
			setTopInset(getTopInset());
			setLayout((prev) => clampLayoutToViewport(prev));
		};
		window.addEventListener("resize", sync);
		window.addEventListener("waluna:fullscreen-change", sync);
		document.addEventListener("fullscreenchange", sync);
		return () => {
			window.removeEventListener("resize", sync);
			window.removeEventListener("waluna:fullscreen-change", sync);
			document.removeEventListener("fullscreenchange", sync);
		};
	}, []);

	const messageById = useMemo(() => {
		const map = new Map<string, RoomChatMessage>();
		if (!room) return map;
		for (const msg of room.messages) {
			map.set(msg.id, msg);
		}
		return map;
	}, [room]);

	const barrierStatus = useMemo(() => {
		if (!room || !wt?.bufferingBarrierStartedAtMs) return null;
		return evaluateBufferingBarrier(room.peers, wt.bufferingBarrierStartedAtMs);
	}, [room, wt?.bufferingBarrierStartedAtMs]);

	const autocomplete = useMemo(() => {
		if (!room || autocompleteDismissed) return { kind: "none" as const };
		return computeRoomAutocomplete(draft, room.peers, room.localPeerId, {
			isHost: room.isHost,
			allowGuestControl: room.allowGuestControl,
		});
	}, [autocompleteDismissed, draft, room]);

	const suggestionCount =
		autocomplete.kind === "none" ? 0 : autocomplete.items.length;

	useEffect(() => {
		setSelectedSuggestionIdx(0);
	}, [draft, autocomplete.kind]);

	// Auto-scroll to bottom on new messages
	useEffect(() => {
		if (!isOpen || layout.minimized) return;
		feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
	}, [isOpen, layout.minimized, room?.messages.length]);

	// Drag handler (works on floating header & minimized pill)
	const startDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
		if (event.button !== 0) return;
		if (
			(event.target as HTMLElement | null)?.closest(
				"button, input, textarea, [data-no-panel-drag]",
			)
		) {
			return;
		}
		if (layoutRef.current.layoutMode === "docked" && !layoutRef.current.minimized) {
			return;
		}
		event.stopPropagation();
		event.preventDefault();

		const startX = event.clientX;
		const startY = event.clientY;
		const originX = layoutRef.current.x;
		const originY = layoutRef.current.y;
		setDragging(true);

		const onMove = (ev: PointerEvent) => {
			hasUserCustomLayoutRef.current = true;
			const dx = ev.clientX - startX;
			const dy = ev.clientY - startY;
			setLayout((prev) =>
				clampLayoutToViewport({
					...prev,
					x: originX + dx,
					y: originY + dy,
				}),
			);
		};
		const onUp = () => {
			setDragging(false);
			window.removeEventListener("pointermove", onMove, true);
			window.removeEventListener("pointerup", onUp, true);
			window.removeEventListener("pointercancel", onUp, true);
		};
		window.addEventListener("pointermove", onMove, true);
		window.addEventListener("pointerup", onUp, true);
		window.addEventListener("pointercancel", onUp, true);
	}, []);

	// Resize handler (all 4 edges + 4 corners in floating mode; left edge in docked mode)
	const startResize = useCallback(
		(edge: ResizeEdge) => (event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.button !== 0) return;
			event.stopPropagation();
			event.preventDefault();

			const startX = event.clientX;
			const startY = event.clientY;
			const startState = layoutRef.current;
			setResizing(true);

			const onMove = (ev: PointerEvent) => {
				hasUserCustomLayoutRef.current = true;
				const dx = ev.clientX - startX;
				const dy = ev.clientY - startY;
				const vw = window.innerWidth;
				const vh = window.innerHeight;
				const inset = getTopInset();
				const maxW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, vw - EDGE_MARGIN * 2));
				const maxH = Math.max(MIN_HEIGHT, vh - inset - EDGE_MARGIN);

				if (startState.layoutMode === "docked") {
					const nextW = Math.max(
						MIN_WIDTH,
						Math.min(maxW, Math.round(startState.width - dx)),
					);
					setLayout((prev) => ({ ...prev, width: nextW }));
					return;
				}

				let nextX = startState.x;
				let nextY = startState.y;
				let nextW = startState.width;
				let nextH = startState.height;

				if (edge.includes("e")) {
					nextW = Math.max(
						MIN_WIDTH,
						Math.min(maxW, Math.min(vw - EDGE_MARGIN - startState.x, startState.width + dx)),
					);
				}
				if (edge.includes("w")) {
					const right = startState.x + startState.width;
					const clampedLeft = Math.max(
						EDGE_MARGIN,
						Math.min(right - MIN_WIDTH, startState.x + dx),
					);
					const clampedW = Math.min(maxW, right - clampedLeft);
					nextW = clampedW;
					nextX = right - clampedW;
				}
				if (edge.includes("s")) {
					nextH = Math.max(
						MIN_HEIGHT,
						Math.min(maxH, Math.min(vh - EDGE_MARGIN - startState.y, startState.height + dy)),
					);
				}
				if (edge.includes("n")) {
					const bottom = startState.y + startState.height;
					const clampedTop = Math.max(
						inset,
						Math.min(bottom - MIN_HEIGHT, startState.y + dy),
					);
					const clampedH = Math.min(maxH, bottom - clampedTop);
					nextH = clampedH;
					nextY = bottom - clampedH;
				}

				setLayout((prev) => ({
					...prev,
					x: Math.round(nextX),
					y: Math.round(nextY),
					width: Math.round(nextW),
					height: Math.round(nextH),
				}));
			};

			const onUp = () => {
				setResizing(false);
				window.removeEventListener("pointermove", onMove, true);
				window.removeEventListener("pointerup", onUp, true);
				window.removeEventListener("pointercancel", onUp, true);
			};

			window.addEventListener("pointermove", onMove, true);
			window.addEventListener("pointerup", onUp, true);
			window.addEventListener("pointercancel", onUp, true);
		},
		[],
	);

	if (!wt || !room || !isOpen || typeof document === "undefined") return null;

	const portalTarget = document.fullscreenElement ?? document.body;

	const handleCopyInvite = async () => {
		try {
			await navigator.clipboard.writeText(room.inviteUri);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			// Ignore clipboard failures
		}
	};

	const applyAutocompleteItem = (index: number) => {
		if (autocomplete.kind === "commands") {
			const cmd = autocomplete.items[index];
			if (!cmd) return;
			const needsArg = Boolean(cmd.argHint || cmd.argHintKey);
			setDraft(needsArg ? `/${cmd.name} ` : `/${cmd.name}`);
			if (!needsArg) setAutocompleteDismissed(true);
			inputRef.current?.focus();
			return;
		}
		if (autocomplete.kind === "peers") {
			const peer = autocomplete.items[index];
			if (!peer) return;
			setDraft(`/${autocomplete.command.name} @${peer.displayName}`);
			setAutocompleteDismissed(true);
			inputRef.current?.focus();
			return;
		}
		if (autocomplete.kind === "choices") {
			const choice = autocomplete.items[index];
			if (!choice) return;
			setDraft(`/${autocomplete.command.name} ${choice}`);
			setAutocompleteDismissed(true);
			inputRef.current?.focus();
		}
	};

	const executeSlashCommand = async (rawText: string): Promise<boolean> => {
		const trimmed = rawText.trim();
		if (!trimmed.startsWith("/")) return false;
		const body = trimmed.slice(1).trim();
		const spaceIdx = body.indexOf(" ");
		const cmdName = (spaceIdx === -1 ? body : body.slice(0, spaceIdx)).toLowerCase();
		const arg = spaceIdx === -1 ? "" : body.slice(spaceIdx + 1).trim();

		const cmd = findRoomCommand(cmdName);
		if (!cmd) {
			wt.appendLocalSystemNote(t("wt.cmd.unknown", { name: cmdName }));
			return true;
		}

		if (
			!isCommandAllowed(cmd, {
				isHost: room.isHost,
				allowGuestControl: room.allowGuestControl,
			})
		) {
			wt.appendLocalSystemNote(
				cmd.hostOnly
					? t("wt.cmd.hostOnly", { name: cmd.name })
					: t("wt.cmd.controlRequired", { name: cmd.name }),
			);
			return true;
		}

		switch (cmd.id) {
			case "ban":
			case "kick": {
				const target = resolvePeerByArg(arg, room.peers, room.localPeerId);
				if (!target) {
					wt.appendLocalSystemNote(
						t("wt.cmd.invalidPeer", { name: cmd.name }),
					);
					return true;
				}
				await wt.moderate("kick", { targetPeerId: target.peerId });
				return true;
			}
			case "host": {
				const target = resolvePeerByArg(arg, room.peers, room.localPeerId);
				if (!target) {
					wt.appendLocalSystemNote(t("wt.cmd.invalidPeer", { name: "host" }));
					return true;
				}
				await wt.moderate("transfer_host", { targetPeerId: target.peerId });
				return true;
			}
			case "controle": {
				const lower = arg.toLowerCase();
				if (lower !== "on" && lower !== "off") {
					wt.appendLocalSystemNote(t("wt.cmd.controleUsage"));
					return true;
				}
				await wt.moderate("set_guest_control", {
					allowGuestControl: lower === "on",
				});
				return true;
			}
			case "trancar":
				await wt.moderate("set_locked", { locked: true });
				return true;
			case "destrancar":
				await wt.moderate("set_locked", { locked: false });
				return true;
			case "prox":
				await wt.playNextInQueue();
				return true;
			case "enquete": {
				const parts = arg
					.split("|")
					.map((p) => p.trim())
					.filter(Boolean);
				if (parts.length < 3) {
					wt.appendLocalSystemNote(t("wt.cmd.pollUsage"));
					return true;
				}
				await wt.createPoll(parts[0], parts.slice(1, 5));
				return true;
			}
			case "iniciar":
				wt.forceResumeFromBarrier();
				return true;
			case "play":
				if (!wt.controlPlaybackFromCommand("play")) {
					wt.appendLocalSystemNote(
						t("wt.cmd.openVideoFirst", { name: "play" }),
					);
				}
				return true;
			case "pause":
				if (!wt.controlPlaybackFromCommand("pause")) {
					wt.appendLocalSystemNote(
						t("wt.cmd.openVideoFirst", { name: "pause" }),
					);
				}
				return true;
			case "seek": {
				const secs = parseSeekTimestamp(arg);
				if (secs === null) {
					wt.appendLocalSystemNote(t("wt.cmd.invalidSeek"));
					return true;
				}
				if (!wt.controlPlaybackFromCommand("seek", secs)) {
					wt.appendLocalSystemNote(
						t("wt.cmd.openVideoFirst", { name: "seek" }),
					);
				}
				return true;
			}
			case "convite":
				await handleCopyInvite();
				wt.appendLocalSystemNote(t("wt.cmd.inviteCopied"));
				return true;
			case "sync":
				if (wt.resyncWithHost()) {
					wt.appendLocalSystemNote(t("wt.cmd.synced"));
				} else {
					wt.appendLocalSystemNote(t("wt.cmd.noPlaybackToSync"));
				}
				return true;
			case "limpar":
				wt.clearLocalChat();
				return true;
			case "shrug":
				await wt.sendChat(arg ? `${arg} ¯\\_(ツ)_/¯` : "¯\\_(ツ)_/¯", replyTo?.id);
				return true;
			case "ajuda": {
				const available = ROOM_COMMANDS.filter((c) =>
					isCommandAllowed(c, {
						isHost: room.isHost,
						allowGuestControl: room.allowGuestControl,
					}),
				)
					.map((c) => `/${c.name}`)
					.join(" · ");
				wt.appendLocalSystemNote(
					t("wt.cmd.listPrefix", { commands: available }),
				);
				return true;
			}
			case "sair":
				await wt.leaveRoom();
				return true;
		}
	};

	const handleSend = async (event: React.FormEvent) => {
		event.preventDefault();
		const text = draft.trim();
		if (!text || sending) return;
		setSending(true);
		wt.setTyping(false);
		setAutocompleteDismissed(false);
		try {
			if (text.startsWith("/")) {
				await executeSlashCommand(text);
			} else {
				await wt.sendChat(text, replyTo?.id);
			}
			setDraft("");
			setReplyTo(null);
		} finally {
			setSending(false);
			inputRef.current?.focus();
		}
	};

	const typingText = (() => {
		if (wt.typingPeers.length === 0) return null;
		if (wt.typingPeers.length === 1) {
			return t("wt.typingOne", { name: wt.typingPeers[0].displayName });
		}
		if (wt.typingPeers.length === 2) {
			return t("wt.typingTwo", {
				a: wt.typingPeers[0].displayName,
				b: wt.typingPeers[1].displayName,
			});
		}
		return t("wt.typingMany");
	})();

	const panelBgStyle = {
		backgroundColor: `rgba(10, 10, 13, ${layout.opacity.toFixed(2)})`,
	};

	// Minimized draggable pill
	if (layout.minimized) {
		return createPortal(
			<div
				role="region"
				aria-label={t("wt.minimizedAria")}
				data-waluna-no-window-drag="true"
				data-watch-together-panel="true"
				onPointerDown={startDrag}
				onClick={(e) => e.stopPropagation()}
				onDoubleClick={(e) => {
					e.stopPropagation();
					setLayout((prev) => clampLayoutToViewport({ ...prev, minimized: false }));
				}}
				onWheel={(e) => e.stopPropagation()}
				style={{
					left: layout.x,
					top: layout.y,
					...panelBgStyle,
				}}
				className={cn(
					"waluna-overlay-font fixed z-[260] flex h-10 items-center gap-2 rounded-full px-3 text-zinc-100 shadow-[0_14px_40px_rgba(0,0,0,0.7)] backdrop-blur-2xl select-none",
					dragging ? "cursor-grabbing" : "cursor-grab",
				)}
			>
				<span className="size-2 shrink-0 rounded-full bg-emerald-400" />
				<span className="text-xs font-medium text-zinc-100 tabular-nums">
					{t("wt.onlineCount", { count: room.peers.length })}
				</span>
				<button
					type="button"
					aria-label={t("wt.expand")}
					title={t("wt.expand")}
					onClick={() =>
						setLayout((prev) => clampLayoutToViewport({ ...prev, minimized: false }))
					}
					className="inline-flex size-6 items-center justify-center rounded-full bg-white/[0.08] text-zinc-200 transition-colors hover:bg-white/[0.16] hover:text-white"
				>
					<Maximize2 className="size-3" />
				</button>
				<button
					type="button"
					aria-label={t("wt.closePanel")}
					title={t("wt.closePanel")}
					onClick={() => wt.setPanelOpen(false)}
					className="inline-flex size-6 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-white"
				>
					<X className="size-3.5" />
				</button>
			</div>,
			portalTarget,
		);
	}

	const isDocked = layout.layoutMode === "docked";
	const compactHeader = layout.width < 328;
	const narrowPanel = layout.width < 316;
	const shortPanel = !isDocked && layout.height < 420;
	const canControl = room.isHost || room.allowGuestControl;

	return createPortal(
		<aside
			aria-label={t("wt.roomAria")}
			data-waluna-no-window-drag="true"
			data-watch-together-panel="true"
			onClick={(e) => e.stopPropagation()}
			onDoubleClick={(e) => e.stopPropagation()}
			onPointerDown={(e) => e.stopPropagation()}
			onWheel={(e) => e.stopPropagation()}
			onKeyDown={(e) => e.stopPropagation()}
			style={
				isDocked
					? {
							top: topInset - 8,
							right: 0,
							bottom: 0,
							width: layout.width,
							...panelBgStyle,
						}
					: {
							left: layout.x,
							top: layout.y,
							width: layout.width,
							height: layout.height,
							...panelBgStyle,
						}
			}
			className={cn(
				"waluna-overlay-font fixed z-[260] flex flex-col text-zinc-100 backdrop-blur-2xl select-none",
				isDocked
					? "rounded-l-2xl shadow-[-16px_0_48px_rgba(0,0,0,0.65)]"
					: "rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.78)]",
				(dragging || resizing) && "will-change-[left,top,width,height]",
			)}
		>
			{/* Resize handles (sit on the outer border, outside the clipped inner surface) */}
			{isDocked ? (
				<div
					aria-hidden="true"
					onPointerDown={startResize("w")}
					className="absolute inset-y-2 -left-1.5 z-30 w-3 cursor-ew-resize"
				/>
			) : (
				<>
					<div
						aria-hidden="true"
						onPointerDown={startResize("n")}
						className="absolute inset-x-3 -top-1 z-30 h-2 cursor-ns-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("s")}
						className="absolute inset-x-3 -bottom-1 z-30 h-2 cursor-ns-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("w")}
						className="absolute inset-y-3 -left-1 z-30 w-2 cursor-ew-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("e")}
						className="absolute inset-y-3 -right-1 z-30 w-2 cursor-ew-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("nw")}
						className="absolute -left-1 -top-1 z-30 size-3.5 cursor-nwse-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("ne")}
						className="absolute -right-1 -top-1 z-30 size-3.5 cursor-nesw-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("sw")}
						className="absolute -bottom-1 -left-1 z-30 size-3.5 cursor-nesw-resize"
					/>
					<div
						aria-hidden="true"
						onPointerDown={startResize("se")}
						className="group/se absolute -bottom-1 -right-1 z-30 flex size-4 cursor-nwse-resize items-end justify-end p-1"
					>
						<span className="size-2 rounded-br-[3px] border-b-[1.5px] border-r-[1.5px] border-white/40 opacity-0 transition-opacity group-hover/se:opacity-100" />
					</div>
				</>
			)}

			{/* Clipped inner shell: guarantees chat bar, overlays, and widgets NEVER escape the modal */}
			<div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[inherit]">
				{/* Draggable Header */}
				<div
					onPointerDown={startDrag}
					className={cn(
						"flex shrink-0 items-center justify-between gap-1 px-2.5 py-2",
						!isDocked && (dragging ? "cursor-grabbing" : "cursor-grab"),
					)}
				>
					<div className="flex min-w-0 items-center gap-1.5">
						{!isDocked && (
							<GripHorizontal className="size-3.5 shrink-0 text-zinc-600" />
						)}
						<span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-200 tabular-nums">
							<span className="size-1.5 rounded-full bg-emerald-400" />
							{room.peers.length}
							{room.locked && (
								<Lock
									className="size-2.5 text-zinc-400"
									aria-label={t("wt.roomLocked")}
								/>
							)}
						</span>
						<button
							type="button"
							onClick={() => void handleCopyInvite()}
							title={t("wt.inviteCopyTitle")}
							className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-white/[0.06] px-2 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.12] hover:text-white"
						>
							{copied ? (
								<>
									<Check className="size-3 text-emerald-400" />
									{!compactHeader && <span>{t("common.copied")}</span>}
								</>
							) : (
								<>
									<Copy className="size-3" />
									{!compactHeader && <span>{t("wt.invite")}</span>}
								</>
							)}
						</button>
					</div>

					<div className="flex shrink-0 items-center gap-0.5">
						<button
							type="button"
							aria-label={isDocked ? t("wt.floatWindow") : t("wt.dockRight")}
							title={isDocked ? t("wt.floatWindow") : t("wt.dockRight")}
							onClick={() => {
								hasUserCustomLayoutRef.current = true;
								setLayout((prev) =>
									clampLayoutToViewport({
										...prev,
										layoutMode:
											prev.layoutMode === "docked" ? "floating" : "docked",
									}),
								);
							}}
							className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
						>
							{isDocked ? (
								<PictureInPicture2 className="size-3.5" />
							) : (
								<PanelRight className="size-3.5" />
							)}
						</button>

						<button
							type="button"
							aria-label={t("wt.options")}
							aria-expanded={settingsOpen}
							title={t("wt.options")}
							onClick={() => {
								setSettingsOpen((prev) => {
									const next = !prev;
									if (next) {
										setStickerOpen(false);
										setQueueAddOpen(false);
									}
									return next;
								});
							}}
							className={cn(
								"inline-flex size-7 items-center justify-center rounded-lg transition-colors",
								settingsOpen
									? "bg-white/[0.13] text-white"
									: "text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100",
							)}
						>
							<Settings2 className="size-3.5" />
						</button>

						<button
							type="button"
							aria-label={t("wt.minimize")}
							title={t("wt.minimize")}
							onClick={() =>
								setLayout((prev) =>
									clampLayoutToViewport({ ...prev, minimized: true }),
								)
							}
							className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
						>
							<Minus className="size-3.5" />
						</button>

						<button
							type="button"
							aria-label={t("common.close")}
							title={t("common.close")}
							onClick={() => wt.setPanelOpen(false)}
							className="inline-flex size-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
						>
							<X className="size-3.5" />
						</button>
					</div>
				</div>

				{/* Bounded top deck: scrolls internally without ugly scrollbars */}
				<div
					className={cn(
						"shrink-0 overflow-y-auto overflow-x-hidden",
						NO_SCROLLBAR,
						shortPanel ? "max-h-[42%]" : "max-h-[48%]",
					)}
				>
					{/* Subtle collapsible participants bar (shows featured/local Nameplate even when collapsed) */}
					{(() => {
						const resolvePeerNameplate = (
							peer: RoomPeer,
						): ProfileNameplateLike | null => {
							if (
								peer.peerId === room.localPeerId &&
								activeProfile?.nameplate
							) {
								return activeProfile.nameplate;
							}
							if (peer.nameplateUrl) {
								return {
									url: peer.nameplateUrl,
									paletteColor: peer.nameplatePaletteColor,
									animated: true,
								};
							}
							return null;
						};

						const featuredPeer =
							room.peers.length === 1
								? room.peers[0]
								: (room.peers.find(
										(p) =>
											p.peerId === room.localPeerId &&
											Boolean(resolvePeerNameplate(p)),
									) ??
									room.peers.find((p) => Boolean(resolvePeerNameplate(p))) ??
									room.peers[0]);
						const barNameplate = featuredPeer
							? resolvePeerNameplate(featuredPeer)
							: null;

						return (
							<div className="px-2.5 pb-1">
								<ProfileNameplate
									nameplate={barNameplate}
									alwaysAnimate
									className="rounded-xl bg-white/[0.035] transition-colors hover:bg-white/[0.06]"
								>
									<button
										type="button"
										onClick={() => setPeersExpanded((prev) => !prev)}
										className="flex w-full items-center justify-between px-2.5 py-2 text-[11px] text-zinc-200"
									>
										<div className="flex min-w-0 items-center gap-2">
											<div className="flex -space-x-1.5">
												{room.peers.slice(0, 4).map((peer) => {
													const isLocal = peer.peerId === room.localPeerId;
													return (
														<PeerAvatar
															key={peer.peerId}
															name={peer.displayName}
															avatarUrl={peer.avatarUrl}
															decorationUrl={
																isLocal && activeProfile?.avatarDecoration
																	? activeProfile.avatarDecoration.url
																	: peer.avatarDecorationUrl
															}
															decorationScale={
																isLocal && activeProfile?.avatarDecoration
																	? activeProfile.avatarDecoration.scale
																	: peer.avatarDecorationScale
															}
															accentColor={peer.accentColor}
															size="xs"
														/>
													);
												})}
											</div>
											<span className="truncate font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
												{room.peers.length === 1
													? room.peers[0].displayName
													: t("wt.inRoomCount", { count: room.peers.length })}
											</span>
										</div>
										{peersExpanded ? (
											<ChevronDown className="size-3.5 shrink-0 text-zinc-300" />
										) : (
											<ChevronRight className="size-3.5 shrink-0 text-zinc-300" />
										)}
									</button>
								</ProfileNameplate>

								{peersExpanded && (
									<div
										className={cn(
											"mt-1 max-h-28 space-y-0.5 overflow-y-auto rounded-xl bg-white/[0.025] p-1",
											NO_SCROLLBAR,
										)}
									>
										{room.peers.map((peer) => {
											const isLocal = peer.peerId === room.localPeerId;
											const localTime = isLocal ? wt.getLocalPlayerTime() : null;
											const rate = room.playback?.playbackRate || 1;
											const livePositionSec =
												localTime !== null
													? localTime
													: peer.playerStatus === "playing" &&
															peer.lastSeenMs > 0
														? peer.positionSec +
															Math.max(0, (clockNowMs - peer.lastSeenMs) / 1000) *
																rate
														: peer.positionSec;
											return (
												<PeerRow
													key={peer.peerId}
													peer={peer}
													resolvedNameplate={resolvePeerNameplate(peer)}
													decorationUrlOverride={
														isLocal && activeProfile?.avatarDecoration
															? activeProfile.avatarDecoration.url
															: undefined
													}
													decorationScaleOverride={
														isLocal && activeProfile?.avatarDecoration
															? activeProfile.avatarDecoration.scale
															: undefined
													}
													livePositionSec={livePositionSec}
													isLocal={isLocal}
													canModerate={
														room.isHost && peer.peerId !== room.localPeerId
													}
													onTransferHost={() =>
														void wt.moderate("transfer_host", {
															targetPeerId: peer.peerId,
														})
													}
													onKick={() =>
														void wt.moderate("kick", {
															targetPeerId: peer.peerId,
														})
													}
												/>
											);
										})}
									</div>
								)}
							</div>
						);
					})()}

					{/* Smart source setup card for guests (install / auth / fallback) */}
					{wt.pendingSourceSetup && (
						<RoomSourcePrepareCard
							setup={wt.pendingSourceSetup}
							onInstallOrEnable={() => void wt.installOrEnablePendingSource()}
							onConnectAuth={() => void wt.connectPendingSourceAuth()}
							onUseFallback={wt.useFallbackForPendingSource}
							onDismiss={wt.dismissPendingSourceSetup}
						/>
					)}

					{/* Compact Now Watching bar */}
					{room.media && (
						<RoomNowPlayingBar
							media={room.media}
							canControl={canControl}
							onOpenVideo={wt.openCurrentRoomMedia}
							onQueueNextEpisode={() => {
								if (!room.media) return;
								const same = room.queue.filter(
									(q) => q.anilistId === room.media?.anilistId,
								);
								const maxEp =
									same.length > 0
										? Math.max(...same.map((q) => q.episodeNumber))
										: room.media.episodeNumber;
								void wt.addToQueue({
									anilistId: room.media.anilistId,
									episodeNumber: Math.floor(maxEp) + 1,
									animeTitle: room.media.animeTitle,
									animePoster: room.media.animePoster ?? undefined,
								});
							}}
						/>
					)}

					{/* Shared episode queue (supports adding any anime + episode) */}
					<RoomQueueSection
						items={room.queue ?? []}
						canControl={canControl}
						onOpenAdd={() => {
							setSettingsOpen(false);
							setStickerOpen(false);
							setQueueAddOpen(true);
						}}
						onPlayNext={() => void wt.playNextInQueue()}
						onRemove={(id) => void wt.removeFromQueue(id)}
						onClear={() => void wt.clearQueue()}
					/>

					{/* Active live poll */}
					{room.activePoll && (
						<RoomPollCard
							poll={room.activePoll}
							localPeerId={room.localPeerId}
							canClose={
								room.isHost ||
								room.activePoll.createdByPeerId === room.localPeerId
							}
							onVote={(idx) => void wt.votePoll(idx)}
							onClose={() => void wt.closePoll()}
						/>
					)}

					{/* Host Buffering Barrier Notice */}
					{room.isHost && barrierStatus && !barrierStatus.canResume && (
						<div className="mx-2.5 mb-1 flex items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-1.5 text-[11px]">
							<span className="flex min-w-0 items-center gap-1.5 text-zinc-300">
								<Loader2 className="size-3 shrink-0 animate-spin text-zinc-200" />
								<span className="truncate">
									{t("wt.waitingPeers", {
										count: barrierStatus.loadingPeers.length,
									})}
								</span>
							</span>
							<button
								type="button"
								onClick={wt.forceResumeFromBarrier}
								className="inline-flex shrink-0 items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 text-[10.5px] font-semibold text-zinc-950 transition-colors hover:bg-white"
							>
								<Play className="size-2.5 fill-current" />
								{t("wt.startNow")}
							</button>
						</div>
					)}
				</div>

				{/* Chat Feed (min-h-0 prevents flex overflow; hidden native scrollbar) */}
				<div
					className={cn(
						"min-h-0 flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden px-2.5 py-2 select-text",
						NO_SCROLLBAR,
					)}
				>
					{room.messages.length === 0 ? (
						<div className="flex h-full flex-col items-center justify-center gap-1 text-center text-zinc-500">
							<MessageSquare className="size-4 opacity-40" />
							<p className="text-[11px]">{t("wt.emptyChat")}</p>
						</div>
					) : (
						room.messages.map((msg, index) => {
							if (msg.system) {
								return (
									<SystemEventBadge
										key={msg.id}
										message={msg}
										peers={room.peers}
									/>
								);
							}

							const prev = index > 0 ? room.messages[index - 1] : null;
							const grouped = Boolean(
								prev &&
									!prev.system &&
									prev.senderPeerId === msg.senderPeerId &&
									!msg.replyToId &&
									msg.sentAtMs - prev.sentAtMs < 4 * 60 * 1000,
							);
							const quoted = msg.replyToId
								? messageById.get(msg.replyToId)
								: undefined;
							const senderPeer = room.peers.find(
								(p) => p.peerId === msg.senderPeerId,
							);
							const isLocalSender = msg.senderPeerId === room.localPeerId;
							const senderNameplate: ProfileNameplateLike | null =
								isLocalSender && activeProfile?.nameplate
									? activeProfile.nameplate
									: senderPeer?.nameplateUrl
										? {
												url: senderPeer.nameplateUrl,
												paletteColor: senderPeer.nameplatePaletteColor,
												animated: true,
											}
										: null;
							const isRecentMessage = index >= room.messages.length - 3;

							return (
								<ChatMessageRow
									key={msg.id}
									message={msg}
									peers={room.peers}
									grouped={grouped}
									quoted={quoted}
									compact={narrowPanel}
									localPeerId={room.localPeerId}
									senderNameplate={grouped ? null : senderNameplate}
									animateNameplate={isRecentMessage}
									decorationUrlOverride={
										isLocalSender && activeProfile?.avatarDecoration
											? activeProfile.avatarDecoration.url
											: undefined
									}
									decorationScaleOverride={
										isLocalSender && activeProfile?.avatarDecoration
											? activeProfile.avatarDecoration.scale
											: undefined
									}
									canSeek={canControl}
									onSeekTimestamp={(seconds) => {
										wt.controlPlaybackFromCommand("seek", seconds);
									}}
									onReply={() => {
										setReplyTo(msg);
										inputRef.current?.focus();
									}}
									onToggleReaction={(emoji) =>
										void wt.toggleReaction(msg.id, emoji)
									}
								/>
							);
						})
					)}
					<div ref={feedEndRef} />
				</div>

				{/* Typing Indicator */}
				{typingText && (
					<div className="shrink-0 truncate px-3 pb-1 text-[10.5px] text-zinc-400">
						<span className="animate-pulse">{typingText}</span>
					</div>
				)}

				{/* Reply Preview */}
				{replyTo && (
					<div className="mx-2.5 mb-1 flex shrink-0 items-center justify-between gap-2 rounded-lg bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-300">
						<div className="min-w-0 truncate">
							<span
								className="font-medium"
								style={{ color: safeAccent(replyTo.senderAccent) }}
							>
								{replyTo.senderName}
							</span>
							<span className="text-zinc-400">
								{" "}
								·{" "}
								{replyTo.text ||
									(replyTo.mediaKind === "gif"
										? t("wt.mediaTag.gif")
										: replyTo.mediaUrl || replyTo.inlineMediaId
											? t("wt.mediaTag.image")
											: t("wt.mediaTag.sticker"))}
							</span>
						</div>
						<button
							type="button"
							aria-label={t("wt.cancelReply")}
							onClick={() => setReplyTo(null)}
							className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
						>
							<X className="size-3" />
						</button>
					</div>
				)}

				{/* Strictly pinned Chat Input Composer */}
				<form
					onSubmit={(e) => void handleSend(e)}
					className="shrink-0 p-2 pt-1.5"
				>
					<div className="flex w-full min-w-0 items-center gap-1 overflow-hidden rounded-xl bg-white/[0.05] px-2 py-1.5 transition-colors focus-within:bg-white/[0.08]">
						<button
							type="button"
							aria-label={t("wt.stickersTitle")}
							title={t("wt.stickersTitle")}
							onClick={() => {
								setStickerOpen((prev) => {
									const next = !prev;
									if (next) {
										setSettingsOpen(false);
										setQueueAddOpen(false);
									}
									return next;
								});
							}}
							className={cn(
								"inline-flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
								stickerOpen
									? "bg-white/[0.14] text-white"
									: "text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100",
							)}
						>
							<Smile className="size-3.5" />
						</button>
						<input
							ref={inputRef}
							type="text"
							maxLength={MAX_CHAT_LEN}
							spellCheck={!draft.startsWith("/")}
							autoComplete="off"
							placeholder={
								narrowPanel
									? t("wt.composerCompactPlaceholder")
									: t("wt.composerPlaceholder")
							}
							value={draft}
							onChange={(e) => {
								const next = e.target.value;
								setDraft(next);
								if (next.startsWith("/")) {
									setStickerOpen(false);
									setSettingsOpen(false);
									setQueueAddOpen(false);
								}
								setAutocompleteDismissed(false);
								wt.setTyping(
									next.trim().length > 0 && !next.trim().startsWith("/"),
								);
							}}
							onKeyDown={(e) => {
								if (suggestionCount === 0) return;
								if (e.key === "ArrowDown") {
									e.preventDefault();
									setSelectedSuggestionIdx(
										(prev) => (prev + 1) % suggestionCount,
									);
								} else if (e.key === "ArrowUp") {
									e.preventDefault();
									setSelectedSuggestionIdx(
										(prev) => (prev - 1 + suggestionCount) % suggestionCount,
									);
								} else if (e.key === "Tab") {
									e.preventDefault();
									applyAutocompleteItem(selectedSuggestionIdx);
								} else if (e.key === "Escape") {
									e.preventDefault();
									setAutocompleteDismissed(true);
								} else if (e.key === "Enter") {
									if (autocomplete.kind === "commands") {
										const exact = findRoomCommand(draft.slice(1).trim());
										const picked = autocomplete.items[selectedSuggestionIdx];
										if (
											!exact ||
											(picked &&
												(picked.argHint || picked.argHintKey) &&
												!draft.includes(" "))
										) {
											e.preventDefault();
											applyAutocompleteItem(selectedSuggestionIdx);
										}
									} else if (
										autocomplete.kind === "peers" ||
										autocomplete.kind === "choices"
									) {
										e.preventDefault();
										applyAutocompleteItem(selectedSuggestionIdx);
									}
								}
							}}
							onPaste={(e) => {
								const items = e.clipboardData?.items;
								if (!items) return;
								for (const item of items) {
									if (item.kind === "file" && item.type.startsWith("image/")) {
										const file = item.getAsFile();
										if (!file) continue;
										e.preventDefault();
										void encodeLocalImageFileForRoom(file)
											.then((b64) => {
												const replyId = replyTo?.id;
												setReplyTo(null);
												return wt.sendInlineMedia(b64, draft.trim(), replyId);
											})
											.then(() => setDraft(""))
											.catch((err) => {
												toast.error(
													err instanceof Error
														? err.message
														: t("wt.pasteImageError"),
												);
											});
										return;
									}
								}
							}}
							onBlur={() => wt.setTyping(false)}
							className="h-7 w-0 min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
						/>
						{draft.length > 300 && (
							<span className="shrink-0 text-[10px] tabular-nums text-zinc-500">
								{MAX_CHAT_LEN - draft.length}
							</span>
						)}
						<button
							type="submit"
							aria-label={t("wt.sendMessage")}
							disabled={!draft.trim() || sending}
							className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-950 transition-colors hover:bg-white disabled:bg-white/[0.06] disabled:text-zinc-500"
						>
							<SendHorizontal className="size-3.5" />
						</button>
					</div>
				</form>

				{/* In-panel bounded Options sheet (never escapes modal) */}
				{settingsOpen && (
					<div
						data-no-panel-drag="true"
						className={cn(
							"absolute inset-x-2 top-[46px] z-40 max-h-[calc(100%-56px)] space-y-1.5 overflow-y-auto rounded-xl bg-[#131317]/98 p-2.5 shadow-2xl backdrop-blur-xl",
							NO_SCROLLBAR,
						)}
					>
						<div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
							<div className="mb-2 flex items-center justify-between text-[11px] text-zinc-300">
								<span>{t("wt.opacity")}</span>
								<span className="tabular-nums text-zinc-400">
									{Math.round(layout.opacity * 100)}%
								</span>
							</div>
							<OpacitySlider
								value={Math.round(layout.opacity * 100)}
								min={45}
								max={96}
								onChange={(pct) => {
									hasUserCustomLayoutRef.current = true;
									setLayout((prev) => ({ ...prev, opacity: pct / 100 }));
								}}
							/>
						</div>

						{room.isHost && (
							<>
								<button
									type="button"
									onClick={() =>
										void wt.moderate("set_guest_control", {
											allowGuestControl: !room.allowGuestControl,
										})
									}
									className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-zinc-200 transition-colors hover:bg-white/[0.06]"
								>
									<span className="truncate">{t("wt.guestControl")}</span>
									<span
										className={cn(
											"inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
											room.allowGuestControl ? "bg-zinc-100" : "bg-white/15",
										)}
									>
										<span
											className={cn(
												"size-3 rounded-full transition-transform",
												room.allowGuestControl
													? "translate-x-3 bg-zinc-950"
													: "translate-x-0 bg-zinc-400",
											)}
										/>
									</span>
								</button>

								<button
									type="button"
									onClick={() =>
										void wt.moderate("set_locked", { locked: !room.locked })
									}
									className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-zinc-200 transition-colors hover:bg-white/[0.06]"
								>
									<span className="flex min-w-0 items-center gap-1.5 truncate">
										{room.locked ? (
											<Lock className="size-3 shrink-0 text-zinc-200" />
										) : (
											<Unlock className="size-3 shrink-0 text-zinc-500" />
										)}
										<span className="truncate">{t("wt.lockRoom")}</span>
									</span>
									<span
										className={cn(
											"inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
											room.locked ? "bg-zinc-100" : "bg-white/15",
										)}
									>
										<span
											className={cn(
												"size-3 rounded-full transition-transform",
												room.locked
													? "translate-x-3 bg-zinc-950"
													: "translate-x-0 bg-zinc-400",
											)}
										/>
									</span>
								</button>
							</>
						)}

						<button
							type="button"
							onClick={() =>
								wt.setFloatingReactionsEnabled(!wt.floatingReactionsEnabled)
							}
							className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-zinc-200 transition-colors hover:bg-white/[0.06]"
						>
							<span className="flex min-w-0 items-center gap-1.5 truncate">
								<Sparkles className="size-3 shrink-0 text-zinc-400" />
								<span className="truncate">{t("wt.floatingReactions")}</span>
							</span>
							<span
								className={cn(
									"inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
									wt.floatingReactionsEnabled ? "bg-zinc-100" : "bg-white/15",
								)}
							>
								<span
									className={cn(
										"size-3 rounded-full transition-transform",
										wt.floatingReactionsEnabled
											? "translate-x-3 bg-zinc-950"
											: "translate-x-0 bg-zinc-400",
									)}
								/>
							</span>
						</button>

						<button
							type="button"
							onClick={() => wt.setSoundEnabled(!wt.soundEnabled)}
							className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-zinc-200 transition-colors hover:bg-white/[0.06]"
						>
							<span className="flex min-w-0 items-center gap-1.5 truncate">
								{wt.soundEnabled ? (
									<Volume2 className="size-3 shrink-0 text-zinc-300" />
								) : (
									<VolumeX className="size-3 shrink-0 text-zinc-500" />
								)}
								<span className="truncate">{t("wt.chatSounds")}</span>
							</span>
							<span
								className={cn(
									"inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
									wt.soundEnabled ? "bg-zinc-100" : "bg-white/15",
								)}
							>
								<span
									className={cn(
										"size-3 rounded-full transition-transform",
										wt.soundEnabled
											? "translate-x-3 bg-zinc-950"
											: "translate-x-0 bg-zinc-400",
									)}
								/>
							</span>
						</button>

						<button
							type="button"
							onClick={() =>
								wt.setFullscreenToastsEnabled(!wt.fullscreenToastsEnabled)
							}
							className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-zinc-200 transition-colors hover:bg-white/[0.06]"
						>
							<span className="flex min-w-0 items-center gap-1.5 truncate">
								{wt.fullscreenToastsEnabled ? (
									<Bell className="size-3 shrink-0 text-zinc-300" />
								) : (
									<BellOff className="size-3 shrink-0 text-zinc-500" />
								)}
								<span className="truncate">{t("wt.fullscreenToasts")}</span>
							</span>
							<span
								className={cn(
									"inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
									wt.fullscreenToastsEnabled ? "bg-zinc-100" : "bg-white/15",
								)}
							>
								<span
									className={cn(
										"size-3 rounded-full transition-transform",
										wt.fullscreenToastsEnabled
											? "translate-x-3 bg-zinc-950"
											: "translate-x-0 bg-zinc-400",
									)}
								/>
							</span>
						</button>

						<button
							type="button"
							onClick={() => {
								setSettingsOpen(false);
								void wt.leaveRoom();
							}}
							className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-red-300/90 transition-colors hover:bg-red-500/14 hover:text-red-200"
						>
							<LogOut className="size-3.5 shrink-0" />
							{t("wt.leaveRoom")}
						</button>
					</div>
				)}

				{/* In-panel bounded Queue Add sheet (search any anime + choose episode) */}
				{queueAddOpen && canControl && (
					<RoomQueueAddOverlay
						currentMedia={room.media}
						queue={room.queue ?? []}
						onAdd={wt.addToQueue}
						onClose={() => setQueueAddOpen(false)}
					/>
				)}

				{/* In-panel bounded GIFs / Stickers / Image sheet */}
				{stickerOpen && autocomplete.kind === "none" && (
					<MascotStickerPicker
						onSendChatEmote={(emote) => {
							setStickerOpen(false);
							void wt.sendEmote(emote);
						}}
						onSendFloating={(kind, value) => {
							void wt.sendFloatingReaction(kind, value);
						}}
						onSendMedia={(mediaUrl, caption) => {
							setStickerOpen(false);
							const replyId = replyTo?.id;
							setReplyTo(null);
							void wt.sendMedia(mediaUrl, caption ?? "", replyId);
						}}
						onSendInlineMedia={(inlineMediaB64, caption) => {
							setStickerOpen(false);
							const replyId = replyTo?.id;
							setReplyTo(null);
							void wt.sendInlineMedia(inlineMediaB64, caption ?? "", replyId);
						}}
						onClose={() => setStickerOpen(false)}
					/>
				)}

				{/* In-panel bounded Slash Command Autocomplete sheet */}
				{autocomplete.kind !== "none" && (
					<div
						role="listbox"
						aria-label={t("wt.cmd.listboxAria")}
						className={cn(
							"absolute inset-x-2 bottom-[54px] z-40 max-h-[calc(100%-106px)] overflow-y-auto rounded-xl bg-[#121216]/98 p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.85)] backdrop-blur-2xl",
							NO_SCROLLBAR,
						)}
					>
						{autocomplete.kind === "commands" &&
							autocomplete.items.map((cmd, idx) => {
								const argHintText = cmd.argHintKey
									? t(cmd.argHintKey)
									: cmd.argHint;
								return (
									<button
										key={cmd.id}
										type="button"
										role="option"
										aria-selected={idx === selectedSuggestionIdx}
										onMouseDown={(e) => {
											e.preventDefault();
											applyAutocompleteItem(idx);
										}}
										onMouseEnter={() => setSelectedSuggestionIdx(idx)}
										className={cn(
											"flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors",
											idx === selectedSuggestionIdx
												? "bg-white/[0.11] text-white"
												: "text-zinc-300 hover:bg-white/[0.06]",
										)}
									>
										<div className="flex min-w-0 items-center gap-2">
											<CommandIcon cmd={cmd} />
											<div className="min-w-0">
												<div className="flex items-center gap-1.5">
													<span className="font-mono text-[11.5px] font-semibold text-zinc-100">
														/{cmd.name}
													</span>
													{argHintText && (
														<span className="truncate text-[10.5px] text-zinc-500">
															{argHintText}
														</span>
													)}
												</div>
												<p className="truncate text-[10.5px] text-zinc-400">
													{t(cmd.descriptionKey)}
												</p>
											</div>
										</div>
										{cmd.hostOnly && (
											<span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-300">
												{t("wt.host")}
											</span>
										)}
									</button>
								);
							})}

						{autocomplete.kind === "peers" &&
							autocomplete.items.map((peer, idx) => (
								<button
									key={peer.peerId}
									type="button"
									role="option"
									aria-selected={idx === selectedSuggestionIdx}
									onMouseDown={(e) => {
										e.preventDefault();
										applyAutocompleteItem(idx);
									}}
									onMouseEnter={() => setSelectedSuggestionIdx(idx)}
									className={cn(
										"flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors",
										idx === selectedSuggestionIdx
											? "bg-white/[0.11] text-white"
											: "text-zinc-300 hover:bg-white/[0.06]",
									)}
								>
									<div className="flex min-w-0 items-center gap-2">
										<PeerAvatar
											name={peer.displayName}
											avatarUrl={peer.avatarUrl}
											decorationUrl={peer.avatarDecorationUrl}
											decorationScale={peer.avatarDecorationScale}
											accentColor={peer.accentColor}
											size="xs"
										/>
										<span
											style={{ color: safeAccent(peer.accentColor) }}
											className="truncate text-xs font-medium"
										>
											{peer.displayName}
										</span>
									</div>
									<span className="shrink-0 text-[10px] text-zinc-500">
										{t(PEER_STATUS_KEY[peer.playerStatus] ?? "wt.status.ready")}
									</span>
								</button>
							))}

						{autocomplete.kind === "choices" &&
							autocomplete.items.map((choice, idx) => (
								<button
									key={choice}
									type="button"
									role="option"
									aria-selected={idx === selectedSuggestionIdx}
									onMouseDown={(e) => {
										e.preventDefault();
										applyAutocompleteItem(idx);
									}}
									onMouseEnter={() => setSelectedSuggestionIdx(idx)}
									className={cn(
										"flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-mono text-xs transition-colors",
										idx === selectedSuggestionIdx
											? "bg-white/[0.11] text-white"
											: "text-zinc-300 hover:bg-white/[0.06]",
									)}
								>
									<span>{choice}</span>
									<span className="font-sans text-[10.5px] text-zinc-500">
										{choice === "on"
											? t("wt.cmd.choiceOn")
											: t("wt.cmd.choiceOff")}
									</span>
								</button>
							))}
					</div>
				)}
			</div>
		</aside>,
		portalTarget,
	);
}

function CommandIcon({ cmd }: { cmd: RoomCommandDef }) {
	const cls = "size-3.5 shrink-0 text-zinc-400";
	switch (cmd.id) {
		case "ban":
			return <ShieldAlert className={cls} />;
		case "kick":
			return <UserX className={cls} />;
		case "host":
			return <Crown className={cls} />;
		case "controle":
			return <SlidersHorizontal className={cls} />;
		case "trancar":
			return <Lock className={cls} />;
		case "destrancar":
			return <Unlock className={cls} />;
		case "prox":
			return <SkipForward className={cls} />;
		case "enquete":
			return <ListVideo className={cls} />;
		case "play":
		case "iniciar":
			return <Play className={cls} />;
		case "pause":
			return <Pause className={cls} />;
		case "seek":
			return <FastForward className={cls} />;
		case "convite":
			return <Copy className={cls} />;
		case "sync":
			return <RefreshCw className={cls} />;
		case "limpar":
			return <Trash2 className={cls} />;
		case "shrug":
			return <Sparkles className={cls} />;
		case "sair":
			return <LogOut className={cls} />;
		default:
			return <Terminal className={cls} />;
	}
}

function SystemEventBadge({
	message,
	peers,
}: {
	message: RoomChatMessage;
	peers: RoomPeer[];
}) {
	const { t } = useI18n();
	const raw = message.text;
	const peer =
		peers.find((p) => p.peerId === message.senderPeerId) ??
		peers.find((p) => raw.startsWith(`${p.displayName} `));
	const accent = safeAccent(peer?.accentColor ?? message.senderAccent);

	// 1. Episode change: "<nick> trocou para <title> · Episódio <N>"
	const epMatch = raw.match(
		/^(.+?)\s+trocou para\s+(.+?)\s*[·•-]\s*Epis[oó]dio\s+(\d+(?:\.\d+)?)$/i,
	);
	if (epMatch) {
		const [, actor, animeTitle, epNum] = epMatch;
		const actorPeer =
			peers.find((p) => p.displayName === actor) ?? peer;
		const actorColor = safeAccent(actorPeer?.accentColor ?? accent);
		return (
			<div className="my-1.5 flex justify-center px-1">
				<div className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1 gap-y-0.5 rounded-xl bg-white/[0.04] px-3 py-1.5 text-center text-[11px] leading-snug text-zinc-400">
					<Tv className="size-3 shrink-0 text-zinc-500" />
					<span style={{ color: actorColor }} className="font-semibold">
						{actor}
					</span>
					<span>{t("wt.system.switchedTo")}</span>
					<span className="font-medium text-zinc-200">{animeTitle}</span>
					<span className="whitespace-nowrap rounded-md bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 tabular-nums">
						{t("player.episodes.epShort", { number: epNum })}
					</span>
				</div>
			</div>
		);
	}

	// 2. Generic "<nick> <rest>" event with contextual icon & colored nick
	const actorCandidates = [
		peer?.displayName,
		message.senderName &&
		message.senderName !== "Sistema" &&
		message.senderName !== t("wt.systemSender")
			? message.senderName
			: null,
	].filter((n): n is string => Boolean(n));

	let matchedActor: string | null = null;
	let restText = raw;
	for (const candidate of actorCandidates) {
		if (raw.startsWith(`${candidate} `)) {
			matchedActor = candidate;
			restText = raw.slice(candidate.length + 1);
			break;
		}
	}

	const lower = raw.toLowerCase();
	const displayRestText =
		restText.trim().toLowerCase() === "entrou na sala"
			? t("wt.system.joined")
			: restText.trim().toLowerCase() === "saiu da sala"
				? t("wt.system.left")
				: restText;
	const Icon =
		lower.includes("entrou na sala") || lower.includes("joined the room")
			? UserPlus
			: lower.includes("saiu da sala") || lower.includes("left the room")
				? UserMinus
				: lower.includes("removido") ||
						lower.includes("expuls") ||
						lower.includes("removed") ||
						lower.includes("kicked")
					? ShieldAlert
					: lower.includes("host")
						? Crown
						: lower.includes("pulou") || lower.includes("jumped")
							? FastForward
							: lower.includes("pausou") || lower.includes("paused")
								? Pause
								: lower.includes("retomou") ||
										lower.includes("iniciou") ||
										lower.includes("resumed") ||
										lower.includes("started")
									? Play
									: Terminal;

	return (
		<div className="my-1 flex justify-center px-1">
			<div className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-1 gap-y-0.5 rounded-xl bg-white/[0.035] px-3 py-1.5 text-center text-[11px] leading-snug text-zinc-400">
				<Icon className="size-3 shrink-0 text-zinc-500" />
				{matchedActor ? (
					<>
						<span style={{ color: accent }} className="font-semibold">
							{matchedActor}
						</span>
						<span>{displayRestText}</span>
					</>
				) : (
					<span>{raw}</span>
				)}
			</div>
		</div>
	);
}

function OpacitySlider({
	value,
	min,
	max,
	onChange,
}: {
	value: number;
	min: number;
	max: number;
	onChange: (value: number) => void;
}) {
	const { t } = useI18n();
	const trackRef = useRef<HTMLDivElement>(null);
	const draggingRef = useRef(false);

	const updateFromClientX = useCallback(
		(clientX: number) => {
			const rect = trackRef.current?.getBoundingClientRect();
			if (!rect || rect.width <= 0) return;
			const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
			onChange(Math.round(min + ratio * (max - min)));
		},
		[max, min, onChange],
	);

	const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

	return (
		<div
			ref={trackRef}
			role="slider"
			tabIndex={0}
			aria-label={t("wt.opacityAria")}
			aria-valuemin={min}
			aria-valuemax={max}
			aria-valuenow={value}
			onPointerDown={(event) => {
				if (event.button !== 0) return;
				event.stopPropagation();
				event.preventDefault();
				draggingRef.current = true;
				try {
					event.currentTarget.setPointerCapture?.(event.pointerId);
				} catch {
					// Ignore capture failures
				}
				updateFromClientX(event.clientX);
			}}
			onPointerMove={(event) => {
				if (!draggingRef.current) return;
				event.stopPropagation();
				updateFromClientX(event.clientX);
			}}
			onPointerUp={(event) => {
				if (!draggingRef.current) return;
				draggingRef.current = false;
				event.stopPropagation();
				try {
					if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
						event.currentTarget.releasePointerCapture(event.pointerId);
					}
				} catch {
					// Ignore release failures
				}
			}}
			onPointerCancel={() => {
				draggingRef.current = false;
			}}
			onKeyDown={(event) => {
				if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
					event.preventDefault();
					onChange(Math.max(min, value - 5));
				} else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
					event.preventDefault();
					onChange(Math.min(max, value + 5));
				}
			}}
			className="relative flex h-4 w-full cursor-pointer items-center touch-none select-none focus-visible:outline-none"
		>
			<div className="relative h-1 w-full overflow-hidden rounded-full bg-white/15">
				<div
					className="absolute inset-y-0 left-0 rounded-full bg-zinc-100"
					style={{ width: `${pct}%` }}
				/>
			</div>
			<div
				className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.65)] transition-transform active:scale-110"
				style={{ left: `${pct}%` }}
			/>
		</div>
	);
}

function PeerRow({
	peer,
	resolvedNameplate,
	decorationUrlOverride,
	decorationScaleOverride,
	livePositionSec,
	isLocal,
	canModerate,
	onTransferHost,
	onKick,
}: {
	peer: RoomPeer;
	resolvedNameplate: ProfileNameplateLike | null;
	decorationUrlOverride?: string;
	decorationScaleOverride?: number;
	livePositionSec: number;
	isLocal: boolean;
	canModerate: boolean;
	onTransferHost: () => void;
	onKick: () => void;
}) {
	const { t } = useI18n();
	const { data: activeProfile } = useActiveProfile();
	const { enableProfileCosmetics } = useProfileCosmeticsSettings();
	const [popoutOpen, setPopoutOpen] = useState(false);
	const peerTheme =
		enableProfileCosmetics
			? isLocal && activeProfile?.profileTheme
				? activeProfile.profileTheme
				: peer.profileTheme
			: null;
	const peerNameStyle =
		enableProfileCosmetics
			? isLocal && activeProfile?.nameStyle
				? activeProfile.nameStyle
				: peer.nameStyle
			: null;

	return (
		<div className="space-y-1">
			<ProfileNameplate
				nameplate={resolvedNameplate}
				alwaysAnimate
				className="group rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
			>
				<div className="flex items-center justify-between gap-2">
					<button
						type="button"
						onClick={() => setPopoutOpen((v) => !v)}
						className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
					>
						<PeerAvatar
							name={peer.displayName}
							avatarUrl={peer.avatarUrl}
							decorationUrl={decorationUrlOverride ?? peer.avatarDecorationUrl}
							decorationScale={
								decorationScaleOverride ?? peer.avatarDecorationScale
							}
							accentColor={peer.accentColor}
							size="sm"
						/>
						<div className="min-w-0">
							<div className="flex items-center gap-1.5">
								<span
									style={
										peerNameStyle
											? undefined
											: { color: safeAccent(peer.accentColor) }
									}
									className="truncate text-[11.5px] font-medium"
								>
									{peerNameStyle ? (
										<StyledUsername
											name={peer.displayName}
											style={peerNameStyle}
											className="text-[11.5px] font-semibold"
										/>
									) : (
										peer.displayName
									)}
								</span>
								{isLocal && (
									<span className="text-[10px] text-zinc-400">
										{t("wt.you")}
									</span>
								)}
								{peer.isHost && (
									<span className="rounded bg-white/10 px-1 py-0.5 text-[9.5px] font-medium text-zinc-200">
										{t("wt.host")}
									</span>
								)}
							</div>
							<div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
								{peer.playerStatus === "loading" && (
									<Loader2 className="size-2.5 animate-spin" />
								)}
								<span>
									{t(PEER_STATUS_KEY[peer.playerStatus] ?? "wt.status.ready")}
								</span>
								{(livePositionSec > 0 || peer.playerStatus === "playing") && (
									<span className="font-mono text-[9.5px] text-zinc-400 tabular-nums">
										· {formatPeerPosition(livePositionSec)}
									</span>
								)}
							</div>
						</div>
					</button>

					{canModerate && (
						<div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
							<button
								type="button"
								title={t("wt.transferHost")}
								aria-label={`${t("wt.transferHost")} - ${peer.displayName}`}
								onClick={onTransferHost}
								className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
							>
								<Crown className="size-3" />
							</button>
							<button
								type="button"
								title={t("wt.kick")}
								aria-label={`${t("wt.kick")} ${peer.displayName}`}
								onClick={onKick}
								className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 hover:bg-red-500/15 hover:text-red-300"
							>
								<UserX className="size-3" />
							</button>
						</div>
					)}
				</div>
			</ProfileNameplate>

			{popoutOpen && (
				<ThemedProfileCard
					theme={peerTheme}
					rimWidth={1.5}
					roundedClassName="rounded-xl"
					innerClassName="p-3"
				>
					<div className="flex items-center gap-3">
						<PeerAvatar
							name={peer.displayName}
							avatarUrl={peer.avatarUrl}
							decorationUrl={decorationUrlOverride ?? peer.avatarDecorationUrl}
							decorationScale={
								decorationScaleOverride ?? peer.avatarDecorationScale
							}
							accentColor={peer.accentColor}
							size="md"
						/>
						<div className="min-w-0 flex-1">
							<div className="flex items-center gap-1.5">
								<span className="truncate text-xs font-semibold text-white">
									{peerNameStyle ? (
										<StyledUsername
											name={peer.displayName}
											style={peerNameStyle}
											className="text-xs font-semibold"
										/>
									) : (
										peer.displayName
									)}
								</span>
								{peer.isHost && (
									<span
										style={{
											backgroundColor:
												"var(--profile-pill-bg, rgba(255,255,255,0.08))",
											borderColor:
												"var(--profile-pill-border, rgba(255,255,255,0.1))",
										}}
										className="rounded-full border px-1.5 py-0.5 text-[9px] font-medium text-zinc-100"
									>
										{t("wt.host")}
									</span>
								)}
							</div>
							<p
								style={{
									color: "var(--profile-text-muted, rgb(161 161 170))",
								}}
								className="mt-0.5 text-[10.5px]"
							>
								{t(PEER_STATUS_KEY[peer.playerStatus] ?? "wt.status.ready")}
								{livePositionSec > 0
									? ` · ${formatPeerPosition(livePositionSec)}`
									: ""}
							</p>
						</div>
					</div>
				</ThemedProfileCard>
			)}
		</div>
	);
}

function ChatMessageRow({
	message,
	peers,
	grouped,
	quoted,
	compact,
	localPeerId,
	senderNameplate,
	animateNameplate = false,
	decorationUrlOverride,
	decorationScaleOverride,
	canSeek,
	onSeekTimestamp,
	onReply,
	onToggleReaction,
}: {
	message: RoomChatMessage;
	peers: RoomPeer[];
	grouped: boolean;
	quoted?: RoomChatMessage;
	compact?: boolean;
	localPeerId: string;
	senderNameplate?: ProfileNameplateLike | null;
	animateNameplate?: boolean;
	decorationUrlOverride?: string;
	decorationScaleOverride?: number;
	canSeek: boolean;
	onSeekTimestamp: (seconds: number) => void;
	onReply: () => void;
	onToggleReaction: (emoji: string) => void;
}) {
	const { t } = useI18n();
	const reactionEntries = Object.entries(message.reactions).filter(
		([, reactedPeers]) => reactedPeers.length > 0,
	);
	const emoteSrc = getMascotEmoteSrc(message.emote);
	const proxiedMediaSrc = useMemo(
		() =>
			resolveRoomInlineMediaUrl(message.inlineMediaId) ??
			resolveSafeRoomMediaProxyUrl(message.mediaUrl),
		[message.inlineMediaId, message.mediaUrl],
	);
	const [mediaFailed, setMediaFailed] = useState(false);
	const quickEmojis = compact
		? ALLOWED_ROOM_REACTIONS.slice(0, 3)
		: ALLOWED_ROOM_REACTIONS.slice(0, 5);

	const rowBody = (
		<>
			{/* Quick Hover Actions (Reactions + Reply) — stays inside row, never clipped */}
			<div className="pointer-events-none absolute right-1 top-0.5 z-10 flex items-center gap-0.5 rounded-lg bg-[#15151a]/95 px-1 py-0.5 opacity-0 shadow-lg backdrop-blur-md transition-opacity group-hover:pointer-events-auto group-hover:opacity-100">
				{quickEmojis.map((emoji) => (
					<button
						key={emoji}
						type="button"
						onClick={() => onToggleReaction(emoji)}
						className="inline-flex size-5 items-center justify-center rounded text-[11.5px] transition-transform hover:scale-110 hover:bg-white/10"
					>
						{emoji}
					</button>
				))}
				<button
					type="button"
					title={t("wt.reply")}
					aria-label={t("wt.replyAria")}
					onClick={onReply}
					className="inline-flex size-5 items-center justify-center rounded text-zinc-400 hover:bg-white/10 hover:text-white"
				>
					<CornerUpLeft className="size-3" />
				</button>
			</div>

			{/* Quoted reply block */}
			{quoted && (
				<div className="mb-1 ml-9 flex items-center gap-1.5 truncate rounded-md bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-zinc-400">
					<CornerUpLeft className="size-2.5 shrink-0 opacity-70" />
					<span
						className="shrink-0 font-medium"
						style={{ color: safeAccent(quoted.senderAccent) }}
					>
						{quoted.senderName}
					</span>
					<span className="truncate">
						{quoted.text ||
							(quoted.mediaKind === "gif"
								? t("wt.mediaTag.gif")
								: quoted.mediaUrl || quoted.inlineMediaId
									? t("wt.mediaTag.image")
									: t("wt.mediaTag.sticker"))}
					</span>
				</div>
			)}

			<div className="flex min-w-0 items-start gap-2">
				{grouped ? (
					<span className="w-7 shrink-0 pt-0.5 text-center text-[9.5px] tabular-nums text-zinc-600 opacity-0 transition-opacity group-hover:opacity-100">
						{formatClock(message.sentAtMs)}
					</span>
				) : (
					<PeerAvatar
						name={message.senderName}
						avatarUrl={message.senderAvatar}
						decorationUrl={
							decorationUrlOverride ??
							peers.find((p) => p.peerId === message.senderPeerId)
								?.avatarDecorationUrl
						}
						decorationScale={
							decorationScaleOverride ??
							peers.find((p) => p.peerId === message.senderPeerId)
								?.avatarDecorationScale
						}
						accentColor={message.senderAccent}
						size="md"
					/>
				)}

				<div className="min-w-0 flex-1">
					{!grouped && (() => {
						const senderPeer = peers.find(
							(p) => p.peerId === message.senderPeerId,
						);
						const senderStyle = senderPeer?.nameStyle ?? null;
						return (
							<div className="flex items-baseline gap-1.5">
								<span
									style={
										senderStyle
											? undefined
											: { color: safeAccent(message.senderAccent) }
									}
									className="truncate text-[12px] font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
								>
									{senderStyle ? (
										<StyledUsername
											name={message.senderName}
											style={senderStyle}
											className="text-[12px] font-semibold"
										/>
									) : (
										message.senderName
									)}
								</span>
								<span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
									{formatClock(message.sentAtMs)}
								</span>
							</div>
						);
					})()}
					{emoteSrc && (
						<img
							src={emoteSrc}
							alt={message.emote || t("wt.mediaAlt.sticker")}
							width={72}
							height={72}
							draggable={false}
							className="my-1 size-[72px] object-contain"
						/>
					)}
					{proxiedMediaSrc && !mediaFailed && (
						<div className="relative my-1 inline-block max-w-full overflow-hidden rounded-lg bg-black/40">
							<img
								src={proxiedMediaSrc}
								alt={
									message.mediaKind === "gif"
										? t("wt.mediaAlt.gif")
										: t("wt.mediaAlt.image")
								}
								loading="lazy"
								decoding="async"
								referrerPolicy="no-referrer"
								draggable={false}
								onError={() => setMediaFailed(true)}
								className="block max-h-44 max-w-full rounded-lg object-contain"
							/>
							{message.mediaKind === "gif" && (
								<span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 py-0.5 text-[9px] font-bold tracking-wide text-zinc-200">
									GIF
								</span>
							)}
						</div>
					)}
					{message.text && (
						<p className="break-words [overflow-wrap:anywhere] text-[12.5px] leading-snug text-zinc-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]">
							<RichMessageContent
								text={message.text}
								peers={peers}
								localPeerId={localPeerId}
								canSeek={canSeek}
								onSeekTimestamp={onSeekTimestamp}
							/>
						</p>
					)}

					{reactionEntries.length > 0 && (
						<div className="mt-1 flex flex-wrap gap-1">
							{reactionEntries.map(([emoji, reactedPeers]) => {
								const reacted = reactedPeers.includes(localPeerId);
								return (
									<button
										key={emoji}
										type="button"
										onClick={() => onToggleReaction(emoji)}
										className={cn(
											"inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] tabular-nums transition-colors",
											reacted
												? "bg-white/15 text-white"
												: "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.09]",
										)}
									>
										<span>{emoji}</span>
										<span>{reactedPeers.length}</span>
									</button>
								);
							})}
						</div>
					)}
				</div>
			</div>
		</>
	);

	if (senderNameplate && !grouped) {
		return (
			<ProfileNameplate
				nameplate={senderNameplate}
				alwaysAnimate={animateNameplate}
				animateOnHoverOnly={!animateNameplate}
				className="group relative mt-1.5 rounded-xl px-2.5 py-1.5 transition-colors hover:bg-white/[0.035]"
			>
				{rowBody}
			</ProfileNameplate>
		);
	}

	return (
		<div
			className={cn(
				"group relative rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.035]",
				!grouped && "mt-1.5",
			)}
		>
			{rowBody}
		</div>
	);
}
