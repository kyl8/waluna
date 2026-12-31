import type { NameStyleConfig, ProfileTheme } from "./cosmetics";
import { getApiUrl, rustFetch } from "./utils";

export type PlayerSyncStatus = "loading" | "ready" | "playing" | "paused";
export type ChatReactionAction = "add" | "remove";
export type ModerationAction =
	| "kick"
	| "transfer_host"
	| "set_guest_control"
	| "set_locked";
export type FloatingReactionKind = "emoji" | "emote";
export type RoomMediaKind = "gif" | "image";

export const ALLOWED_ROOM_MEDIA_HOSTS = [
	"cdn.otakugifs.xyz",
	"nekos.best",
	"media.tenor.com",
	"c.tenor.com",
	"media1.tenor.com",
	"media.giphy.com",
	"media0.giphy.com",
	"media1.giphy.com",
	"media2.giphy.com",
	"media3.giphy.com",
	"media4.giphy.com",
	"i.giphy.com",
	"static.klipy.com",
	"media.klipy.com",
	"i.imgur.com",
	"cdn.discordapp.com",
	"media.discordapp.net",
	"s4.anilist.co",
	"image.tmdb.org",
	"files.catbox.moe",
	"i.waifu.pics",
] as const;

const ALLOWED_MEDIA_EXTENSIONS = [
	".gif",
	".webp",
	".png",
	".jpg",
	".jpeg",
	".avif",
] as const;

export const ALLOWED_ROOM_REACTIONS = [
	"👍",
	"❤️",
	"😂",
	"😮",
	"🔥",
	"😢",
	"👏",
	"✨",
] as const;

export const ALLOWED_MASCOT_EMOTES = [
	{ id: "confused", label: "Confusa", src: "/brand/emotes/confused.webp" },
	{ id: "sad", label: "Triste", src: "/brand/emotes/sad.webp" },
	{ id: "sleepy", label: "Com sono", src: "/brand/emotes/sleepy.webp" },
	{ id: "uneasy", label: "Tensa", src: "/brand/emotes/uneasy.webp" },
	{ id: "distant", label: "Distante", src: "/brand/emotes/distant.webp" },
	{
		id: "closed-eyes",
		label: "Serena",
		src: "/brand/emotes/closed-eyes.webp",
	},
] as const;

export type MascotEmoteId = (typeof ALLOWED_MASCOT_EMOTES)[number]["id"];

export function getMascotEmoteSrc(id?: string | null): string | null {
	if (!id) return null;
	const found = ALLOWED_MASCOT_EMOTES.find((e) => e.id === id);
	return found ? found.src : null;
}

export interface RoomPeer {
	peerId: string;
	displayName: string;
	avatarUrl: string | null;
	avatarDecorationUrl?: string | null;
	avatarDecorationScale?: number | null;
	nameplateUrl?: string | null;
	nameplatePaletteColor?: string | null;
	profileTheme?: ProfileTheme | null;
	nameStyle?: NameStyleConfig | null;
	accentColor: string;
	isHost: boolean;
	playerStatus: PlayerSyncStatus;
	positionSec: number;
	isTyping: boolean;
	lastSeenMs: number;
}

export interface RoomMediaState {
	anilistId: number;
	episodeNumber: number;
	animeTitle: string;
	animePoster: string | null;
	preferredSourceId: string | null;
	preferredSourceName: string | null;
	preferredSourceRequiresAuth: boolean;
	magnetHash: string | null;
	updatedByPeerId: string;
	updatedAtMs: number;
}

export interface RoomPlaybackState {
	isPlaying: boolean;
	positionSec: number;
	playbackRate: number;
	sentAtMs: number;
	seq: number;
	senderPeerId: string;
}

export interface RoomChatMessage {
	id: string;
	senderPeerId: string;
	senderName: string;
	senderAvatar: string | null;
	senderAccent: string;
	text: string;
	emote?: string | null;
	mediaUrl?: string | null;
	mediaKind?: RoomMediaKind | null;
	inlineMediaId?: string | null;
	replyToId: string | null;
	sentAtMs: number;
	system: boolean;
	reactions: Record<string, string[]>;
}

export interface RoomGifItem {
	id: string;
	url: string;
	previewUrl: string;
	title: string;
	provider: string;
}

export interface RoomGifCategory {
	id: string;
	label: string;
}

export interface RoomGifSearchResponse {
	ok: boolean;
	query: string;
	category: string;
	categories: RoomGifCategory[];
	items: RoomGifItem[];
}

export interface RoomQueueItem {
	id: string;
	anilistId: number;
	episodeNumber: number;
	animeTitle: string;
	animePoster: string | null;
	preferredSourceId?: string | null;
	preferredSourceName?: string | null;
	addedByPeerId: string;
}

export interface RoomPollState {
	id: string;
	question: string;
	options: string[];
	votes: Record<string, number>;
	createdByPeerId: string;
	createdByName: string;
	createdAtMs: number;
}

export interface RoomFloatingReaction {
	id: string;
	peerId: string;
	displayName: string;
	accentColor: string;
	kind: FloatingReactionKind;
	value: string;
	createdAtMs: number;
}

export interface RoomSnapshot {
	roomId: string;
	ticket: string;
	inviteUri: string;
	localPeerId: string;
	hostPeerId: string;
	isHost: boolean;
	allowGuestControl: boolean;
	locked: boolean;
	peers: RoomPeer[];
	media: RoomMediaState | null;
	playback: RoomPlaybackState | null;
	messages: RoomChatMessage[];
	queue: RoomQueueItem[];
	activePoll: RoomPollState | null;
}

export interface RoomMutationResponse {
	ok: boolean;
	roomId?: string;
	ticket?: string;
	inviteUri?: string;
	isHost?: boolean;
	data?: RoomSnapshot | null;
	error?: string;
}

const ROOM_URI_RE = /^waluna:\/\/room\/([A-Za-z0-9_-]{8,4096})$/i;
const RAW_TICKET_RE = /^[A-Za-z0-9_-]{8,4096}$/;

/** Strictly validates a `waluna://room/<ticket>` URI or raw base64url ticket string. */
export function extractValidRoomTicket(input: string): string | null {
	const trimmed = input.trim();
	if (!trimmed || trimmed.length > 4120) return null;
	const uriMatch = ROOM_URI_RE.exec(trimmed);
	if (uriMatch) return uriMatch[1];
	if (RAW_TICKET_RE.test(trimmed)) return trimmed;
	return null;
}

/**
 * Strictly validates a WatchTogether chat GIF/Image URL on the client before sending
 * OR rendering (mirrors the Rust backend allowlist & raster extension policy).
 */
export function validateSafeRoomMediaUrl(raw?: string | null): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 512) return null;
	if (/[\s<>'"\\`\u0000-\u001F\u007F-\u009F]/.test(trimmed)) return null;
	const rawLower = trimmed.toLowerCase();
	if (
		rawLower.includes("..") ||
		rawLower.includes("%2e") ||
		rawLower.includes("%2f") ||
		rawLower.includes("%5c") ||
		rawLower.includes("%00")
	) {
		return null;
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== "https:") return null;
		if (parsed.username || parsed.password) return null;
		if (parsed.port && parsed.port !== "443") return null;
		const host = parsed.hostname.toLowerCase();
		if (
			!(ALLOWED_ROOM_MEDIA_HOSTS as readonly string[]).includes(host)
		) {
			return null;
		}
		const lowerPath = parsed.pathname.toLowerCase();
		if (
			lowerPath.includes("..") ||
			lowerPath.includes("%2e") ||
			lowerPath.includes("%2f") ||
			lowerPath.includes("%5c") ||
			lowerPath.includes("%00")
		) {
			return null;
		}
		if (!ALLOWED_MEDIA_EXTENSIONS.some((ext) => lowerPath.endsWith(ext))) {
			return null;
		}
		return parsed.toString();
	} catch {
		return null;
	}
}

/** Routes validated WatchTogether chat media through the hardened Rust magic-byte proxy. */
export function resolveSafeRoomMediaProxyUrl(
	raw?: string | null,
): string | null {
	const safe = validateSafeRoomMediaUrl(raw);
	if (!safe) return null;
	return `${getApiUrl()}/rooms/media/proxy?url=${encodeURIComponent(safe)}`;
}

/** Resolves an ephemeral RAM-only inline P2P image ID into its hardened local endpoint URL. */
export function resolveRoomInlineMediaUrl(
	inlineMediaId?: string | null,
): string | null {
	if (!inlineMediaId) return null;
	const trimmed = inlineMediaId.trim();
	if (!/^[A-Za-z0-9._-]{4,64}$/.test(trimmed)) return null;
	return `${getApiUrl()}/rooms/media/inline/${encodeURIComponent(trimmed)}`;
}

const MAX_INLINE_IMAGE_BYTES = 310 * 1024; // Safety margin below Rust's 320 KiB hard cap

function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
}

/**
 * Safely prepares a local PC image/GIF file for P2P chat:
 * - Blocks SVG / non-image files immediately
 * - Animated GIFs <= 310 KB: verifies GIF87a/GIF89a header and sends raw bytes
 * - Static PNG/JPEG/WebP (or oversized GIF): re-encodes through `<canvas>` (max 720px,
 *   WebP/JPEG) which strips all EXIF/metadata/polyglots and compresses cleanly under 310 KB.
 */
export async function encodeLocalImageFileForRoom(file: File): Promise<string> {
	const mime = (file.type || "").toLowerCase();
	if (
		!mime.startsWith("image/") ||
		mime.includes("svg") ||
		file.name.toLowerCase().endsWith(".svg")
	) {
		throw new Error("Apenas imagens PNG, JPEG, WebP ou GIF são permitidas.");
	}
	if (file.size > 15 * 1024 * 1024) {
		throw new Error("Arquivo muito grande (máx. 15 MB).");
	}

	// Preserve small animated GIFs directly after verifying magic header
	if (mime === "image/gif" && file.size <= MAX_INLINE_IMAGE_BYTES) {
		const buf = new Uint8Array(await file.arrayBuffer());
		const isGif =
			buf.length >= 6 &&
			buf[0] === 0x47 &&
			buf[1] === 0x49 &&
			buf[2] === 0x46 &&
			buf[3] === 0x38 &&
			(buf[4] === 0x37 || buf[4] === 0x39) &&
			buf[5] === 0x61;
		if (!isGif) {
			throw new Error("Assinatura GIF inválida.");
		}
		return bytesToBase64(buf);
	}

	// Re-encode through canvas (strips EXIF, scripts, polyglots and shrinks to fit P2P packet)
	const bitmapUrl = URL.createObjectURL(file);
	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.onload = () => resolve(el);
			el.onerror = () => reject(new Error("Não foi possível ler a imagem."));
			el.src = bitmapUrl;
		});

		const maxDim = 720;
		const scale = Math.min(
			1,
			maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
		);
		const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
		const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas indisponível.");
		ctx.drawImage(img, 0, 0, width, height);

		for (const quality of [0.84, 0.72, 0.58, 0.44]) {
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, "image/webp", quality),
			);
			const chosen =
				blob && blob.type === "image/webp"
					? blob
					: await new Promise<Blob | null>((resolve) =>
							canvas.toBlob(resolve, "image/jpeg", quality),
						);
			if (chosen && chosen.size <= MAX_INLINE_IMAGE_BYTES) {
				const bytes = new Uint8Array(await chosen.arrayBuffer());
				return bytesToBase64(bytes);
			}
		}
		throw new Error(
			"Não foi possível comprimir a imagem abaixo de 310 KB. Tente uma imagem menor.",
		);
	} finally {
		URL.revokeObjectURL(bitmapUrl);
	}
}

/** Ensures avatar/poster URLs rendered in the client come only from safe HTTPS or local Waluna paths. */
export function resolveSafeRoomAvatarUrl(raw?: string | null): string | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!trimmed || trimmed.length > 512) return null;
	if (trimmed.startsWith("waluna://avatar/")) {
		const rest = trimmed.slice("waluna://avatar/".length);
		if (
			!rest ||
			rest.includes("..") ||
			rest.includes("//") ||
			!/^[A-Za-z0-9._/-]+$/.test(rest)
		) {
			return null;
		}
		return `${getApiUrl()}/profiles/avatars/${rest}`;
	}
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== "https:") return null;
		if (parsed.username || parsed.password) return null;
		return `${getApiUrl()}/images/proxy?url=${encodeURIComponent(parsed.toString())}`;
	} catch {
		return null;
	}
}

async function parseJson<T>(res: Response): Promise<T> {
	const body = (await res.json()) as T & { ok?: boolean; error?: string };
	if (!res.ok || body?.ok === false) {
		throw new Error(body?.error || `HTTP ${res.status}`);
	}
	return body;
}

export async function createRoomApi(): Promise<RoomSnapshot> {
	const res = await rustFetch(`${getApiUrl()}/rooms/create`, {
		method: "POST",
	});
	const body = await parseJson<RoomMutationResponse>(res);
	if (!body.data) throw new Error("Resposta inválida ao criar sala");
	return body.data;
}

export async function joinRoomApi(rawTicket: string): Promise<RoomSnapshot> {
	const ticket = extractValidRoomTicket(rawTicket);
	if (!ticket) {
		throw new Error("Código ou link waluna://room/... inválido.");
	}
	const res = await rustFetch(`${getApiUrl()}/rooms/join`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ticket }),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	if (!body.data) throw new Error("Resposta inválida ao entrar na sala");
	return body.data;
}

export async function leaveRoomApi(): Promise<void> {
	await rustFetch(`${getApiUrl()}/rooms/leave`, { method: "POST" });
}

export async function getCurrentRoomApi(): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/current`);
	if (!res.ok) return null;
	const body = (await res.json()) as {
		ok: boolean;
		active: boolean;
		data: RoomSnapshot | null;
	};
	return body.active ? body.data : null;
}

export async function sendRoomPlaybackApi(payload: {
	action: "play" | "pause" | "seek" | "change_episode" | "player_status";
	positionSec?: number;
	playbackRate?: number;
	anilistId?: number;
	episodeNumber?: number;
	animeTitle?: string;
	animePoster?: string;
	preferredSourceId?: string;
	preferredSourceName?: string;
	preferredSourceRequiresAuth?: boolean;
	magnetHash?: string;
	playerStatus?: PlayerSyncStatus;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/playback`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}

export async function sendRoomChatApi(payload: {
	text?: string;
	emote?: MascotEmoteId;
	mediaUrl?: string;
	inlineMediaB64?: string;
	replyToId?: string;
	reactionMessageId?: string;
	reactionEmoji?: string;
	reactionAction?: ChatReactionAction;
	isTyping?: boolean;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/chat`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}

export async function searchRoomGifsApi(
	query: string,
	limit = 12,
): Promise<RoomGifSearchResponse> {
	const params = new URLSearchParams();
	if (query.trim()) params.set("q", query.trim().slice(0, 64));
	params.set("limit", String(limit));
	const res = await rustFetch(
		`${getApiUrl()}/rooms/gifs/search?${params.toString()}`,
	);
	if (!res.ok) {
		return { ok: false, query, category: "happy", categories: [], items: [] };
	}
	return (await res.json()) as RoomGifSearchResponse;
}

export async function sendRoomModerationApi(payload: {
	action: ModerationAction;
	targetPeerId?: string;
	allowGuestControl?: boolean;
	locked?: boolean;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/moderation`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}

export async function sendRoomQueueApi(payload: {
	action: "add" | "remove" | "clear" | "play_next";
	itemId?: string;
	anilistId?: number;
	episodeNumber?: number;
	animeTitle?: string;
	animePoster?: string;
	preferredSourceId?: string;
	preferredSourceName?: string;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/queue`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}

export async function sendRoomPollApi(payload: {
	action: "create" | "vote" | "close";
	pollId?: string;
	question?: string;
	options?: string[];
	optionIndex?: number;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/poll`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}

export async function sendRoomFloatingReactionApi(payload: {
	kind: FloatingReactionKind;
	value: string;
}): Promise<RoomSnapshot | null> {
	const res = await rustFetch(`${getApiUrl()}/rooms/reaction`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const body = await parseJson<RoomMutationResponse>(res);
	return body.data ?? null;
}
