import type { RoomPeer } from "@/server/rooms";
import { parseSeekTimestamp } from "./room-commands";

export type RichChatToken =
	| { kind: "text"; text: string }
	| { kind: "spoiler"; text: string }
	| { kind: "timestamp"; label: string; seconds: number }
	| { kind: "mention"; displayName: string; accentColor: string; isLocal: boolean };

/**
 * Parses plain chat text into safe React-renderable tokens (zero HTML / zero dangerouslySetInnerHTML):
 * - `||spoiler text||`
 * - clickable timestamps like `12:30` or `1:02:15`
 * - `@nick` mentions matched against current room peers
 */
export function parseRichChatTokens(
	text: string,
	peers: RoomPeer[],
	localPeerId: string,
): RichChatToken[] {
	if (!text) return [];
	const tokens: RichChatToken[] = [];
	const spoilerRe = /\|\|([^|]{1,200})\|\|/g;
	let lastIdx = 0;

	for (const match of text.matchAll(spoilerRe)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx) {
			tokens.push(
				...parseInlineTokens(text.slice(lastIdx, idx), peers, localPeerId),
			);
		}
		tokens.push({ kind: "spoiler", text: match[1] });
		lastIdx = idx + match[0].length;
	}
	if (lastIdx < text.length) {
		tokens.push(...parseInlineTokens(text.slice(lastIdx), peers, localPeerId));
	}
	return tokens;
}

function parseInlineTokens(
	segment: string,
	peers: RoomPeer[],
	localPeerId: string,
): RichChatToken[] {
	const tokens: RichChatToken[] = [];
	const inlineRe =
		/(@[A-Za-z0-9_.\-\u00C0-\u024F]{1,32})|(?<!\d)(\d{1,2}:\d{2}(?::\d{2})?)(?!\d)/g;
	let lastIdx = 0;

	for (const match of segment.matchAll(inlineRe)) {
		const idx = match.index ?? 0;
		if (idx > lastIdx) {
			tokens.push({ kind: "text", text: segment.slice(lastIdx, idx) });
		}
		const mentionRaw = match[1];
		const timeRaw = match[2];
		if (mentionRaw) {
			const needle = mentionRaw.slice(1).toLowerCase();
			const matchedPeer = peers.find(
				(p) => p.displayName.toLowerCase() === needle,
			);
			if (matchedPeer) {
				tokens.push({
					kind: "mention",
					displayName: matchedPeer.displayName,
					accentColor: /^#[0-9a-fA-F]{6}$/.test(matchedPeer.accentColor)
						? matchedPeer.accentColor
						: "#e4e4e7",
					isLocal: matchedPeer.peerId === localPeerId,
				});
			} else {
				tokens.push({ kind: "text", text: mentionRaw });
			}
		} else if (timeRaw) {
			const seconds = parseSeekTimestamp(timeRaw);
			if (seconds !== null) {
				tokens.push({ kind: "timestamp", label: timeRaw, seconds });
			} else {
				tokens.push({ kind: "text", text: timeRaw });
			}
		}
		lastIdx = idx + match[0].length;
	}

	if (lastIdx < segment.length) {
		tokens.push({ kind: "text", text: segment.slice(lastIdx) });
	}
	return tokens;
}

export function messageMentionsLocalPeer(
	text: string,
	localDisplayName: string | undefined,
): boolean {
	if (!text || !localDisplayName) return false;
	const escaped = localDisplayName
		.trim()
		.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	if (!escaped) return false;
	return new RegExp(`@${escaped}(?![A-Za-z0-9_])`, "i").test(text);
}
