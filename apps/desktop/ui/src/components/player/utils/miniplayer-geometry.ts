export interface MiniplayerPosition {
	x: number;
	y: number;
}

export interface MiniplayerSize {
	width: number;
	height: number;
}

export interface MiniplayerViewport {
	width: number;
	height: number;
	topInset?: number;
	margin?: number;
}

export const MINIPLAYER_DEFAULT_WIDTH = 340;
export const MINIPLAYER_MIN_WIDTH = 260;
export const MINIPLAYER_MAX_WIDTH = 760;
export const MINIPLAYER_CHROME_HEIGHT = 60;
export const MINIPLAYER_DRAG_THRESHOLD_PX = 5;
const MINIPLAYER_STORAGE_KEY = "waluna-miniplayer-geometry-v1";

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), Math.max(min, max));
}

export function miniplayerSizeForWidth(
	width: number,
	viewport?: MiniplayerViewport,
): MiniplayerSize {
	const margin = viewport?.margin ?? 16;
	const maxAllowedWidth = viewport
		? Math.min(MINIPLAYER_MAX_WIDTH, Math.max(MINIPLAYER_MIN_WIDTH, viewport.width - margin * 2))
		: MINIPLAYER_MAX_WIDTH;
	const safeWidth = Math.round(
		clamp(
			Number.isFinite(width) ? width : MINIPLAYER_DEFAULT_WIDTH,
			Math.min(MINIPLAYER_MIN_WIDTH, maxAllowedWidth),
			maxAllowedWidth,
		),
	);
	const videoHeight = Math.round((safeWidth * 9) / 16);
	return {
		width: safeWidth,
		height: videoHeight + MINIPLAYER_CHROME_HEIGHT,
	};
}

export function clampMiniplayerPosition(
	position: MiniplayerPosition,
	size: MiniplayerSize,
	viewport: MiniplayerViewport,
): MiniplayerPosition {
	const margin = viewport.margin ?? 12;
	const topInset = Math.max(0, viewport.topInset ?? 0);
	const minX = Math.min(margin, Math.max(0, viewport.width - size.width));
	const maxX = Math.max(minX, viewport.width - size.width - margin);
	const minY = Math.min(
		topInset + margin,
		Math.max(topInset, viewport.height - size.height),
	);
	const maxY = Math.max(minY, viewport.height - size.height - margin);
	return {
		x: Math.round(clamp(Number.isFinite(position.x) ? position.x : maxX, minX, maxX)),
		y: Math.round(clamp(Number.isFinite(position.y) ? position.y : maxY, minY, maxY)),
	};
}

export function defaultMiniplayerPosition(
	size: MiniplayerSize,
	viewport: MiniplayerViewport,
): MiniplayerPosition {
	const margin = viewport.margin ?? 20;
	return clampMiniplayerPosition(
		{
			x: viewport.width - size.width - margin,
			y: viewport.height - size.height - margin - 52,
		},
		size,
		viewport,
	);
}

export function loadStoredMiniplayerGeometry(): {
	x?: number;
	y?: number;
	width?: number;
} | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = window.localStorage.getItem(MINIPLAYER_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		return {
			x: typeof parsed.x === "number" && Number.isFinite(parsed.x) ? parsed.x : undefined,
			y: typeof parsed.y === "number" && Number.isFinite(parsed.y) ? parsed.y : undefined,
			width:
				typeof parsed.width === "number" && Number.isFinite(parsed.width)
					? parsed.width
					: undefined,
		};
	} catch {
		return null;
	}
}

export function saveStoredMiniplayerGeometry(geometry: {
	x: number;
	y: number;
	width: number;
}) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			MINIPLAYER_STORAGE_KEY,
			JSON.stringify(geometry),
		);
	} catch {
		// Ignore quota or storage restrictions.
	}
}
