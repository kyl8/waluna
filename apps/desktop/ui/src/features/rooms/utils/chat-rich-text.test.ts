import { describe, expect, it } from "vitest";
import type { RoomPeer } from "@/server/rooms";
import {
	messageMentionsLocalPeer,
	parseRichChatTokens,
} from "./chat-rich-text";

const PEERS: RoomPeer[] = [
	{
		peerId: "p1",
		displayName: "kyl",
		avatarUrl: null,
		accentColor: "#ec4899",
		isHost: true,
		playerStatus: "playing",
		positionSec: 120,
		isTyping: false,
		lastSeenMs: 1,
	},
];

describe("chat rich text parser", () => {
	it("parses spoilers, clickable timestamps, and peer mentions safely", () => {
		const tokens = parseRichChatTokens(
			"@kyl olha em 12:30 ||a cena do final|| insana!",
			PEERS,
			"p1",
		);
		expect(tokens).toEqual([
			{
				kind: "mention",
				displayName: "kyl",
				accentColor: "#ec4899",
				isLocal: true,
			},
			{ kind: "text", text: " olha em " },
			{ kind: "timestamp", label: "12:30", seconds: 750 },
			{ kind: "text", text: " " },
			{ kind: "spoiler", text: "a cena do final" },
			{ kind: "text", text: " insana!" },
		]);
	});

	it("detects mentions for the local peer case-insensitively", () => {
		expect(messageMentionsLocalPeer("ei @KYL pausa ai", "kyl")).toBe(true);
		expect(messageMentionsLocalPeer("ei @kyl8", "kyl")).toBe(false);
	});
});
