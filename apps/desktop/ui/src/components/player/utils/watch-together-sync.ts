import type { RoomPeer, RoomPlaybackState } from "@/server/rooms";

export const DRIFT_IGNORE_THRESHOLD_SEC = 0.5;
export const DRIFT_SEEK_THRESHOLD_SEC = 2.0;
export const DRIFT_NUDGE_FAST_RATE = 1.05;
export const DRIFT_NUDGE_SLOW_RATE = 0.95;
export const BUFFERING_BARRIER_TIMEOUT_MS = 5000;

export interface PlaybackSyncInput {
	sync: RoomPlaybackState;
	currentPosSec: number;
	currentPaused: boolean;
	currentRate: number;
	localPeerId: string;
	lastAppliedSeqByPeer: Readonly<Record<string, number>>;
	nowMs?: number;
}

export type PlaybackSyncDecision =
	| { kind: "ignore" }
	| {
			kind: "noop";
			expectedPosSec: number;
			driftSec: number;
			targetPaused: boolean;
			targetRate: number;
			needsPlayStateChange: boolean;
			needsRateReset: boolean;
	  }
	| {
			kind: "nudge";
			expectedPosSec: number;
			driftSec: number;
			targetPaused: boolean;
			targetRate: number;
			needsPlayStateChange: boolean;
	  }
	| {
			kind: "seek";
			expectedPosSec: number;
			driftSec: number;
			targetPaused: boolean;
			targetRate: number;
			needsPlayStateChange: boolean;
	  };

/**
 * Projects remote playback position forward by network transit latency when playing.
 */
export function computeExpectedPositionSec(
	sync: Pick<
		RoomPlaybackState,
		"isPlaying" | "positionSec" | "playbackRate" | "sentAtMs"
	>,
	nowMs: number = Date.now(),
): number {
	const basePos = Number.isFinite(sync.positionSec)
		? Math.max(0, sync.positionSec)
		: 0;
	const rate = Number.isFinite(sync.playbackRate)
		? Math.min(4, Math.max(0.25, sync.playbackRate))
		: 1;
	if (!sync.isPlaying) return basePos;
	const elapsedSec = Math.max(0, Math.min(30, (nowMs - sync.sentAtMs) / 1000));
	return Math.max(0, basePos + elapsedSec * rate);
}

/**
 * Smooth WatchTogether drift controller:
 * - Ignores own echoes (`senderPeerId === localPeerId`) and stale/replayed `seq`
 * - `|drift| < 0.5s`: no seek/nudge (restores nominal rate if previously nudged)
 * - `0.5s <= |drift| <= 2.0s` while playing: gentle speed nudge (`1.05x` / `0.95x`) to preserve HLS/torrent buffer
 * - `|drift| > 2.0s` (or paused with `|drift| >= 0.5s`): direct seek to `expectedPosSec`
 */
export function computePlaybackCorrection(
	input: PlaybackSyncInput,
): PlaybackSyncDecision {
	const {
		sync,
		currentPosSec,
		currentPaused,
		currentRate,
		localPeerId,
		lastAppliedSeqByPeer,
		nowMs = Date.now(),
	} = input;

	if (!sync.senderPeerId || sync.senderPeerId === localPeerId) {
		return { kind: "ignore" };
	}

	const prevSeq = lastAppliedSeqByPeer[sync.senderPeerId] ?? 0;
	if (sync.seq <= prevSeq) {
		return { kind: "ignore" };
	}

	const nominalRate = Number.isFinite(sync.playbackRate)
		? Math.min(4, Math.max(0.25, sync.playbackRate))
		: 1;
	const expectedPosSec = computeExpectedPositionSec(sync, nowMs);
	const safeCurrentPos = Number.isFinite(currentPosSec)
		? Math.max(0, currentPosSec)
		: 0;
	const driftSec = expectedPosSec - safeCurrentPos;
	const absDrift = Math.abs(driftSec);
	const targetPaused = !sync.isPlaying;
	const needsPlayStateChange = currentPaused !== targetPaused;

	if (absDrift < DRIFT_IGNORE_THRESHOLD_SEC) {
		const needsRateReset = Math.abs(currentRate - nominalRate) > 0.01;
		return {
			kind: "noop",
			expectedPosSec,
			driftSec,
			targetPaused,
			targetRate: nominalRate,
			needsPlayStateChange,
			needsRateReset,
		};
	}

	if (absDrift <= DRIFT_SEEK_THRESHOLD_SEC && sync.isPlaying) {
		const nudgeFactor =
			driftSec > 0 ? DRIFT_NUDGE_FAST_RATE : DRIFT_NUDGE_SLOW_RATE;
		const targetRate = Math.round(nominalRate * nudgeFactor * 100) / 100;
		return {
			kind: "nudge",
			expectedPosSec,
			driftSec,
			targetPaused,
			targetRate,
			needsPlayStateChange,
		};
	}

	return {
		kind: "seek",
		expectedPosSec,
		driftSec,
		targetPaused,
		targetRate: nominalRate,
		needsPlayStateChange,
	};
}

export interface BufferingBarrierStatus {
	loadingPeers: RoomPeer[];
	allReady: boolean;
	timedOut: boolean;
	canResume: boolean;
	remainingMs: number;
}

/**
 * Evaluates the WatchTogether buffering barrier after episode change / large seek.
 * Synchronized play resumes automatically once all peers report ready OR after 5s timeout.
 */
export function evaluateBufferingBarrier(
	peers: readonly RoomPeer[],
	barrierStartedAtMs: number | null,
	nowMs: number = Date.now(),
): BufferingBarrierStatus {
	const loadingPeers = peers.filter((peer) => peer.playerStatus === "loading");
	const allReady = loadingPeers.length === 0;
	if (!barrierStartedAtMs) {
		return {
			loadingPeers,
			allReady,
			timedOut: false,
			canResume: allReady,
			remainingMs: 0,
		};
	}
	const elapsed = Math.max(0, nowMs - barrierStartedAtMs);
	const remainingMs = Math.max(0, BUFFERING_BARRIER_TIMEOUT_MS - elapsed);
	const timedOut = elapsed >= BUFFERING_BARRIER_TIMEOUT_MS;
	return {
		loadingPeers,
		allReady,
		timedOut,
		canResume: allReady || timedOut,
		remainingMs,
	};
}
