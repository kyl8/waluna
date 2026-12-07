export const PREVIEW_OPEN_DELAY = 360;
export const PREVIEW_CLOSE_DELAY = 240;
export const PREVIEW_EXIT_DELAY = 180;
const PREVIEW_VIEWPORT_MARGIN = 16;
const PREVIEW_MAX_WIDTH = 276;
const PREVIEW_BODY_HEIGHT = 120;

export function getPreviewPosition(anchor: HTMLElement) {
	const rect = anchor.getBoundingClientRect();
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;
	const margin = PREVIEW_VIEWPORT_MARGIN;
	const width = Math.min(PREVIEW_MAX_WIDTH, viewportWidth - margin * 2);
	const estimatedHeight = Math.round((width * 9) / 16) + PREVIEW_BODY_HEIGHT;

	// Center vertically near the anchor
	let top = rect.top + rect.height / 2 - estimatedHeight / 2;
	top = Math.max(
		margin,
		Math.min(top, viewportHeight - estimatedHeight - margin),
	);

	const gap = 8;
	const right = rect.right + gap;
	const left = rect.left - gap - width;
	const centered = Math.max(
		margin,
		Math.min(
			rect.left + (rect.width - width) / 2,
			viewportWidth - width - margin,
		),
	);

	return {
		top,
		left:
			right + width <= viewportWidth - margin
				? right
				: left >= margin
					? left
					: centered,
		width,
	};
}
