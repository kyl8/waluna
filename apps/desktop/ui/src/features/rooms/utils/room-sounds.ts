/**
 * Ultra-light WebAudio synthesizer for subtle WatchTogether notification chimes.
 * Zero external audio files required; respects user mute toggle cleanly.
 */
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const Ctor =
		window.AudioContext ||
		(window as unknown as { webkitAudioContext?: typeof AudioContext })
			.webkitAudioContext;
	if (!Ctor) return null;
	if (!sharedAudioCtx) {
		sharedAudioCtx = new Ctor();
	}
	if (sharedAudioCtx.state === "suspended") {
		void sharedAudioCtx.resume().catch(() => {});
	}
	return sharedAudioCtx;
}

export function playRoomChime(kind: "message" | "mention" | "join") {
	try {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = "sine";

		if (kind === "mention") {
			osc.frequency.setValueAtTime(660, now);
			osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
			gain.gain.setValueAtTime(0.0001, now);
			gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015);
			gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
		} else if (kind === "join") {
			osc.frequency.setValueAtTime(440, now);
			osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.1);
			gain.gain.setValueAtTime(0.0001, now);
			gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
		} else {
			osc.frequency.setValueAtTime(520, now);
			gain.gain.setValueAtTime(0.0001, now);
			gain.gain.exponentialRampToValueAtTime(0.03, now + 0.012);
			gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
		}

		osc.connect(gain);
		gain.connect(ctx.destination);
		osc.start(now);
		osc.stop(now + 0.25);
	} catch {
		// Audio playback may be blocked prior to user gesture; ignore safely.
	}
}
