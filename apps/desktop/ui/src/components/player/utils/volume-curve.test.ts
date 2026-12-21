import { describe, expect, it } from "vitest";
import { audioVolumeToSlider, sliderToAudioVolume } from "./volume-curve";

describe("volume-curve", () => {
	it("preserves exact endpoints 0 and 1 in both exponential and linear modes", () => {
		expect(sliderToAudioVolume(0, true)).toBe(0);
		expect(sliderToAudioVolume(1, true)).toBe(1);
		expect(audioVolumeToSlider(0, true)).toBe(0);
		expect(audioVolumeToSlider(1, true)).toBe(1);
		expect(sliderToAudioVolume(0, false)).toBe(0);
		expect(sliderToAudioVolume(1, false)).toBe(1);
		expect(sliderToAudioVolume(-0.2, true)).toBe(0);
		expect(sliderToAudioVolume(1.5, true)).toBe(1);
	});

	it("gives fine-grained low-end precision when exponential is enabled", () => {
		const at10 = sliderToAudioVolume(0.1, true);
		const at30 = sliderToAudioVolume(0.3, true);
		const at50 = sliderToAudioVolume(0.5, true);

		expect(at10).toBeGreaterThan(0);
		expect(at10).toBeLessThan(0.01);
		expect(at30).toBeLessThan(0.06);
		expect(at50).toBeLessThan(0.2);
		expect(at10).toBeLessThan(at30);
		expect(at30).toBeLessThan(at50);
	});

	it("round-trips slider -> audio -> slider accurately for exponential and linear curves", () => {
		for (const sample of [0, 0.05, 0.15, 0.3, 0.5, 0.75, 0.92, 1]) {
			const expAudio = sliderToAudioVolume(sample, true);
			expect(audioVolumeToSlider(expAudio, true)).toBeCloseTo(sample, 6);

			const linAudio = sliderToAudioVolume(sample, false);
			expect(linAudio).toBeCloseTo(sample, 6);
			expect(audioVolumeToSlider(linAudio, false)).toBeCloseTo(sample, 6);
		}
	});
});
