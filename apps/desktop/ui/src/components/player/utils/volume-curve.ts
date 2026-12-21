const VOLUME_CURVE_EXPONENT = 2.5;

function clampUnit(value: number): number {
	if (!Number.isFinite(value)) return 0;
	if (value <= 0) return 0;
	if (value >= 1) return 1;
	return value;
}

/**
 * Maps a UI slider position (`0..1`) to audio gain (`0..1`).
 * With `exponential = true`, low slider positions (`0.01..0.30`) provide
 * fine perceptual volume control while preserving exact `0 -> 0` and `1 -> 1`.
 */
export function sliderToAudioVolume(
	slider: number,
	exponential: boolean,
): number {
	const clamped = clampUnit(slider);
	if (clamped === 0 || clamped === 1) return clamped;
	return exponential ? clamped ** VOLUME_CURVE_EXPONENT : clamped;
}

/**
 * Inverse of `sliderToAudioVolume`: maps actual player audio volume (`0..1`)
 * back to the visual slider position (`0..1`).
 */
export function audioVolumeToSlider(
	volume: number,
	exponential: boolean,
): number {
	const clamped = clampUnit(volume);
	if (clamped === 0 || clamped === 1) return clamped;
	return exponential ? clamped ** (1 / VOLUME_CURVE_EXPONENT) : clamped;
}
