import { describe, expect, it } from "vitest";
import type { RoomPeer } from "@/server/rooms";
import {
	computeRoomAutocomplete,
	parseSeekTimestamp,
	resolvePeerByArg,
} from "./room-commands";

const PEERS: RoomPeer[] = [
	{
		peerId: "peer-host",
		displayName: "kyl",
		avatarUrl: null,
		accentColor: "#ec4899",
		isHost: true,
		playerStatus: "playing",
		positionSec: 120,
		isTyping: false,
		lastSeenMs: 1000,
	},
	{
		peerId: "peer-guest-1",
		displayName: "Ana",
		avatarUrl: null,
		accentColor: "#38bdf8",
		isHost: false,
		playerStatus: "playing",
		positionSec: 120,
		isTyping: false,
		lastSeenMs: 1000,
	},
];

describe("WatchTogether slash commands & autocomplete", () => {
	it("shows host-only commands to the Host and hides them from guests", () => {
		const hostMenu = computeRoomAutocomplete("/b", PEERS, "peer-host", {
			isHost: true,
			allowGuestControl: false,
		});
		expect(hostMenu.kind).toBe("commands");
		if (hostMenu.kind === "commands") {
			expect(hostMenu.items.map((c) => c.id)).toContain("ban");
		}

		const guestBan = computeRoomAutocomplete("/b", PEERS, "peer-guest-1", {
			isHost: false,
			allowGuestControl: false,
		});
		expect(guestBan.kind).toBe("none");

		const guestAll = computeRoomAutocomplete("/", PEERS, "peer-guest-1", {
			isHost: false,
			allowGuestControl: false,
		});
		expect(guestAll.kind).toBe("commands");
		if (guestAll.kind === "commands") {
			const ids = guestAll.items.map((c) => c.id);
			expect(ids).not.toContain("ban");
			expect(ids).not.toContain("kick");
			expect(ids).not.toContain("host");
			expect(ids).not.toContain("play");
			expect(ids).toContain("ajuda");
			expect(ids).toContain("sync");
			expect(ids).toContain("convite");
		}
	});

	it("unlocks playback commands for guests when allowGuestControl is enabled", () => {
		const guestMenu = computeRoomAutocomplete("/p", PEERS, "peer-guest-1", {
			isHost: false,
			allowGuestControl: true,
		});
		expect(guestMenu.kind).toBe("commands");
		if (guestMenu.kind === "commands") {
			expect(guestMenu.items.map((c) => c.id)).toEqual([
				"prox",
				"play",
				"pause",
				"enquete",
			]);
		}
	});

	it("autocompletes non-local peers for /ban and choices for /controle", () => {
		const peerAc = computeRoomAutocomplete("/ban ", PEERS, "peer-host", {
			isHost: true,
			allowGuestControl: false,
		});
		expect(peerAc.kind).toBe("peers");
		if (peerAc.kind === "peers") {
			expect(peerAc.items.map((p) => p.displayName)).toEqual(["Ana"]);
		}

		const choiceAc = computeRoomAutocomplete("/controle o", PEERS, "peer-host", {
			isHost: true,
			allowGuestControl: false,
		});
		expect(choiceAc.kind).toBe("choices");
		if (choiceAc.kind === "choices") {
			expect(choiceAc.items).toEqual(["on", "off"]);
		}
	});

	it("parses safe seek timestamps and rejects invalid input", () => {
		expect(parseSeekTimestamp("12:30")).toBe(750);
		expect(parseSeekTimestamp("1:02:05")).toBe(3725);
		expect(parseSeekTimestamp("90s")).toBe(90);
		expect(parseSeekTimestamp("12:99")).toBeNull();
		expect(parseSeekTimestamp("javascript:alert(1)")).toBeNull();
		expect(resolvePeerByArg("@ana", PEERS, "peer-host")?.peerId).toBe(
			"peer-guest-1",
		);
		expect(resolvePeerByArg("@kyl", PEERS, "peer-host")).toBeNull();
	});
});
