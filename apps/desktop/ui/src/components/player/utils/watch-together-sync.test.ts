import { describe, expect, it } from "vitest";
import type { RoomPeer, RoomPlaybackState } from "@/server/rooms";
import {
	BUFFERING_BARRIER_TIMEOUT_MS,
	computeExpectedPositionSec,
	computePlaybackCorrection,
	DRIFT_NUDGE_FAST_RATE,
	DRIFT_NUDGE_SLOW_RATE,
	evaluateBufferingBarrier,
} from "./watch-together-sync";

function makeSync(overrides: Partial<RoomPlaybackState> = {}): RoomPlaybackState {
	return {
		isPlaying: true,
		positionSec: 120,
		playbackRate: 1.0,
		sentAtMs: 1_000_000,
		seq: 5,
		senderPeerId: "host_peer",
		...overrides,
	};
}

describe("watch-together-sync", () => {
	it("projects expected position forward by elapsed transit time while playing", () => {
		const expected = computeExpectedPositionSec(
			makeSync({ positionSec: 100, playbackRate: 1.0, sentAtMs: 1_000_000 }),
			1_000_500,
		);
		expect(expected).toBeCloseTo(100.5, 4);

		const pausedExpected = computeExpectedPositionSec(
			makeSync({ isPlaying: false, positionSec: 100, sentAtMs: 1_000_000 }),
			1_005_000,
		);
		expect(pausedExpected).toBe(100);
	});

	it("returns noop when |drift| < 0.5s and resets nudged rate back to 1.0x", () => {
		const decision = computePlaybackCorrection({
			sync: makeSync({ positionSec: 120, sentAtMs: 1_000_000 }),
			currentPosSec: 119.7,
			currentPaused: false,
			currentRate: 1.05,
			localPeerId: "guest_peer",
			lastAppliedSeqByPeer: {},
			nowMs: 1_000_000,
		});

		expect(decision.kind).toBe("noop");
		if (decision.kind === "noop") {
			expect(Math.abs(decision.driftSec)).toBeLessThan(0.5);
			expect(decision.targetRate).toBe(1.0);
			expect(decision.needsRateReset).toBe(true);
		}
	});

	it("nudges speed to 1.05x when behind by 0.5s..2.0s and 0.95x when ahead by 0.5s..2.0s", () => {
		const behind = computePlaybackCorrection({
			sync: makeSync({ positionSec: 121.2, sentAtMs: 1_000_000 }),
			currentPosSec: 120.0,
			currentPaused: false,
			currentRate: 1.0,
			localPeerId: "guest_peer",
			lastAppliedSeqByPeer: {},
			nowMs: 1_000_000,
		});
		expect(behind.kind).toBe("nudge");
		if (behind.kind === "nudge") {
			expect(behind.targetRate).toBe(DRIFT_NUDGE_FAST_RATE);
		}

		const ahead = computePlaybackCorrection({
			sync: makeSync({ positionSec: 118.6, sentAtMs: 1_000_000 }),
			currentPosSec: 120.0,
			currentPaused: false,
			currentRate: 1.0,
			localPeerId: "guest_peer",
			lastAppliedSeqByPeer: {},
			nowMs: 1_000_000,
		});
		expect(ahead.kind).toBe("nudge");
		if (ahead.kind === "nudge") {
			expect(ahead.targetRate).toBe(DRIFT_NUDGE_SLOW_RATE);
		}
	});

	it("triggers direct seek when |drift| > 2.0s", () => {
		const decision = computePlaybackCorrection({
			sync: makeSync({ positionSec: 130.0, sentAtMs: 1_000_000 }),
			currentPosSec: 120.0,
			currentPaused: false,
			currentRate: 1.0,
			localPeerId: "guest_peer",
			lastAppliedSeqByPeer: {},
			nowMs: 1_000_500,
		});

		expect(decision.kind).toBe("seek");
		if (decision.kind === "seek") {
			expect(decision.expectedPosSec).toBeCloseTo(130.5, 4);
			expect(decision.targetRate).toBe(1.0);
		}
	});

	it("ignores self echoes and stale sequence numbers", () => {
		const echo = computePlaybackCorrection({
			sync: makeSync({ senderPeerId: "local_me" }),
			currentPosSec: 10,
			currentPaused: false,
			currentRate: 1.0,
			localPeerId: "local_me",
			lastAppliedSeqByPeer: {},
			nowMs: 1_000_000,
		});
		expect(echo.kind).toBe("ignore");

		const stale = computePlaybackCorrection({
			sync: makeSync({ seq: 5, senderPeerId: "host_peer" }),
			currentPosSec: 10,
			currentPaused: false,
			currentRate: 1.0,
			localPeerId: "guest_peer",
			lastAppliedSeqByPeer: { host_peer: 5 },
			nowMs: 1_000_000,
		});
		expect(stale.kind).toBe("ignore");
	});

	it("evaluates buffering barrier readiness and 5s timeout", () => {
		const peers: RoomPeer[] = [
			{
				peerId: "host",
				displayName: "Host",
				avatarUrl: null,
				accentColor: "#ffffff",
				isHost: true,
				playerStatus: "ready",
				positionSec: 0,
				isTyping: false,
				lastSeenMs: 0,
			},
			{
				peerId: "guest",
				displayName: "Guest",
				avatarUrl: null,
				accentColor: "#aaaaaa",
				isHost: false,
				playerStatus: "loading",
				positionSec: 0,
				isTyping: false,
				lastSeenMs: 0,
			},
		];

		const waiting = evaluateBufferingBarrier(peers, 10_000, 12_000);
		expect(waiting.allReady).toBe(false);
		expect(waiting.canResume).toBe(false);
		expect(waiting.loadingPeers).toHaveLength(1);

		const timedOut = evaluateBufferingBarrier(
			peers,
			10_000,
			10_000 + BUFFERING_BARRIER_TIMEOUT_MS,
		);
		expect(timedOut.timedOut).toBe(true);
		expect(timedOut.canResume).toBe(true);
	});
});
