import type { CSSProperties } from "react";

export interface ProfileMediaFraming {
	/** Horizontal focal point in [0, 100], 50 = centered */
	x: number;
	/** Vertical focal point in [0, 100], 50 = centered */
	y: number;
	/** Zoom multiplier in [1, 3], 1 = cover fit */
	zoom: number;
	flipX: boolean;
	flipY: boolean;
}

export const DEFAULT_MEDIA_FRAMING: ProfileMediaFraming = {
	x: 50,
	y: 50,
	zoom: 1,
	flipX: false,
	flipY: false,
};

const HASH_PREFIX = "#wf=";

function clamp(value: number, min: number, max: number): number {
	if (!Number.isFinite(value)) return min;
	return Math.max(min, Math.min(max, value));
}

function round(value: number, digits: number): number {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
}

export function isDefaultMediaFraming(framing: ProfileMediaFraming): boolean {
	return (
		Math.abs(framing.x - 50) < 0.05 &&
		Math.abs(framing.y - 50) < 0.05 &&
		Math.abs(framing.zoom - 1) < 0.005 &&
		!framing.flipX &&
		!framing.flipY
	);
}

export function parseProfileMediaFraming(raw?: string | null): {
	url: string;
	framing: ProfileMediaFraming;
	hasFraming: boolean;
} {
	if (!raw) {
		return { url: "", framing: { ...DEFAULT_MEDIA_FRAMING }, hasFraming: false };
	}

	const hashIndex = raw.indexOf(HASH_PREFIX);
	if (hashIndex === -1) {
		return {
			url: raw,
			framing: { ...DEFAULT_MEDIA_FRAMING },
			hasFraming: false,
		};
	}

	const url = raw.slice(0, hashIndex);
	const payload = raw.slice(hashIndex + HASH_PREFIX.length);
	const parts = payload.split(",");
	const x = clamp(Number(parts[0] ?? 50), 0, 100);
	const y = clamp(Number(parts[1] ?? 50), 0, 100);
	const zoom = clamp(Number(parts[2] ?? 1), 1, 3);
	const flipX = parts[3] === "1";
	const flipY = parts[4] === "1";

	const framing: ProfileMediaFraming = {
		x: Number.isFinite(x) ? x : 50,
		y: Number.isFinite(y) ? y : 50,
		zoom: Number.isFinite(zoom) ? zoom : 1,
		flipX,
		flipY,
	};

	return {
		url,
		framing,
		hasFraming: !isDefaultMediaFraming(framing),
	};
}

export function serializeProfileMediaFraming(
	rawUrl: string,
	framing: ProfileMediaFraming,
): string {
	const { url } = parseProfileMediaFraming(rawUrl);
	if (!url) return "";

	const normalized: ProfileMediaFraming = {
		x: round(clamp(framing.x, 0, 100), 2),
		y: round(clamp(framing.y, 0, 100), 2),
		zoom: round(clamp(framing.zoom, 1, 3), 3),
		flipX: Boolean(framing.flipX),
		flipY: Boolean(framing.flipY),
	};

	if (isDefaultMediaFraming(normalized)) {
		return url;
	}

	return `${url}${HASH_PREFIX}${normalized.x},${normalized.y},${normalized.zoom},${normalized.flipX ? 1 : 0},${normalized.flipY ? 1 : 0}`;
}

/**
 * Produces CSS styles for an `object-cover` `<img>` that match the
 * non-destructive editor viewport 1:1 with zero black edge gaps for any
 * `x in [0, 100]`, `y in [0, 100]`, `zoom >= 1`, and flips.
 */
export function getProfileMediaImageStyle(
	framing: ProfileMediaFraming,
): CSSProperties {
	const x = clamp(framing.x, 0, 100);
	const y = clamp(framing.y, 0, 100);
	const zoom = clamp(framing.zoom, 1, 3);
	const sx = framing.flipX ? -1 : 1;
	const sy = framing.flipY ? -1 : 1;

	const objX = framing.flipX ? 100 - x : x;
	const objY = framing.flipY ? 100 - y : y;

	const style: CSSProperties = {
		objectPosition: `${objX}% ${objY}%`,
	};

	const needsTransform = zoom > 1.001 || framing.flipX || framing.flipY;
	if (needsTransform) {
		const tx = (50 - x) * (zoom - 1);
		const ty = (50 - y) * (zoom - 1);
		style.transformOrigin = "50% 50%";
		style.transform = `translate3d(${tx}%, ${ty}%, 0) scale(${zoom * sx}, ${zoom * sy})`;
	}

	return style;
}
