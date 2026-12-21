import {
	getTopBarItemPosition,
	type TopBarItemId,
	type TopBarPreferences,
	type TopBarSlot,
} from "@/lib/settings";

export interface TopBarDragRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

export interface TopBarDropGeometry {
	barLeft: number;
	barTop: number;
	barHeight: number;
	usableLeft: number;
	usableRight: number;
	dividerLeft: number;
	dividerRight: number;
	center: number;
	leftStart: number;
	rightEnd: number;
}

export interface TopBarDropLanding {
	left: number;
	top: number;
	width: number;
	height: number;
	caretX: number;
}

export interface TopBarLayoutItem {
	id: TopBarItemId;
	width: number;
	height: number;
}

export interface TopBarItemBox extends TopBarDragRect {
	id: TopBarItemId;
}

export interface TopBarDropPlacement extends TopBarDropLanding {
	/** Normalized center to persist (`placeTopBarItemAtCenter`). */
	center: number;
}

const SLOT_GAP_PX = 12;

/**
 * Splits the usable bar (between left padding and window controls) into the
 * free-placement span. Items without an explicit position keep their slot
 * alignment; items with a free position can sit anywhere they fit.
 */
export function getTopBarDropGeometry(
	barRect: TopBarDragRect,
	controlsRect: Pick<TopBarDragRect, "left"> | null,
): TopBarDropGeometry {
	const barLeft = barRect.left;
	const usableLeft = barLeft + 8;
	const usableRight = Math.max(
		usableLeft + 1,
		(controlsRect?.left ?? barRect.right - 138) - 6,
	);
	const usableWidth = usableRight - usableLeft;
	const leftStart = barLeft + 12;
	return {
		barLeft,
		barTop: barRect.top,
		barHeight: barRect.height,
		usableLeft,
		usableRight,
		dividerLeft: usableLeft + usableWidth / 3,
		dividerRight: usableLeft + (usableWidth * 2) / 3,
		center: barLeft + barRect.width / 2,
		leftStart,
		rightEnd: Math.max(
			leftStart,
			(controlsRect?.left ?? barRect.right - 138) - 10,
		),
	};
}

/** Which visual third of the bar owns a landing box centered at `centerX`. */
export function getTopBarSlotForX(
	centerX: number,
	geometry: TopBarDropGeometry,
): TopBarSlot {
	if (centerX < geometry.dividerLeft) return "left";
	if (centerX < geometry.dividerRight) return "center";
	return "right";
}

function getTopBarPlacementSpan(geometry: TopBarDropGeometry): number {
	return Math.max(1, geometry.rightEnd - geometry.leftStart);
}

function normalizeTopBarCenter(
	centerX: number,
	geometry: TopBarDropGeometry,
): number {
	const span = getTopBarPlacementSpan(geometry);
	return Math.min(1, Math.max(0, (centerX - geometry.leftStart) / span));
}

function makeBox(
	item: TopBarLayoutItem,
	left: number,
	geometry: TopBarDropGeometry,
): TopBarItemBox {
	const top =
		geometry.barTop + Math.max(0, (geometry.barHeight - item.height) / 2);
	return {
		id: item.id,
		left,
		top,
		right: left + item.width,
		bottom: top + item.height,
		width: item.width,
		height: item.height,
	};
}

function findNearestFreeLeft(
	desiredLeft: number,
	width: number,
	placed: TopBarItemBox[],
	geometry: TopBarDropGeometry,
): number {
	const minLeft = geometry.leftStart;
	const maxLeft = Math.max(minLeft, geometry.rightEnd - width);
	const target = Math.min(maxLeft, Math.max(minLeft, desiredLeft));
	const epsilon = 0.01;
	const fitsAt = (left: number) =>
		placed.every(
			(box) =>
				left >= box.right + SLOT_GAP_PX - epsilon ||
				left + width <= box.left - SLOT_GAP_PX + epsilon,
		);

	let bestLeft = target;
	let bestDistance = Number.POSITIVE_INFINITY;
	let found = false;
	const consider = (candidate: number) => {
		const left = Math.min(maxLeft, Math.max(minLeft, candidate));
		if (!fitsAt(left)) return;
		const distance = Math.abs(left - target);
		if (
			!found ||
			distance < bestDistance - 1e-9 ||
			(Math.abs(distance - bestDistance) <= 1e-9 && left < bestLeft)
		) {
			found = true;
			bestDistance = distance;
			bestLeft = left;
		}
	};

	// Feasible positions form closed intervals whose boundaries sit exactly
	// GAP px before/after each placed widget. Checking target plus those
	// boundaries finds the nearest fit without losing touching gaps.
	consider(target);
	consider(minLeft);
	consider(maxLeft);
	for (const box of placed) {
		consider(box.right + SLOT_GAP_PX);
		consider(box.left - SLOT_GAP_PX - width);
	}
	return found ? bestLeft : target;
}

/**
 * Deterministic top-bar layout. Anchored items keep slot alignment; free
 * items stay where they fit near their stored normalized center without
 * overlapping other widgets.
 */
export function layoutTopBarItems(
	topBar: TopBarPreferences,
	items: TopBarLayoutItem[],
	geometry: TopBarDropGeometry,
): TopBarItemBox[] {
	const byId = new Map(items.map((item) => [item.id, item]));
	const ordered: TopBarLayoutItem[] = [];
	for (const id of topBar.itemOrder) {
		const item = byId.get(id);
		if (!item) continue;
		ordered.push(item);
		byId.delete(id);
	}
	for (const item of byId.values()) ordered.push(item);

	const isFree = (id: TopBarItemId) => {
		const value = topBar.itemPositions[id];
		return typeof value === "number" && Number.isFinite(value);
	};

	const anchored: Record<TopBarSlot, TopBarLayoutItem[]> = {
		left: [],
		center: [],
		right: [],
	};
	for (const item of ordered) {
		if (isFree(item.id)) continue;
		anchored[getTopBarItemPosition(topBar, item.id)].push(item);
	}

	const widths = (list: TopBarLayoutItem[]) =>
		list.reduce((sum, item) => sum + item.width, 0) +
		Math.max(0, list.length - 1) * SLOT_GAP_PX;
	const cursors: Record<TopBarSlot, number> = {
		left: geometry.leftStart,
		center: geometry.center - widths(anchored.center) / 2,
		right: geometry.rightEnd - widths(anchored.right),
	};

	const boxes = new Map<TopBarItemId, TopBarItemBox>();
	const placed: TopBarItemBox[] = [];
	for (const item of ordered) {
		if (isFree(item.id)) continue;
		const slot = getTopBarItemPosition(topBar, item.id);
		const box = makeBox(item, cursors[slot], geometry);
		cursors[slot] += item.width + SLOT_GAP_PX;
		boxes.set(item.id, box);
		placed.push(box);
	}

	const span = getTopBarPlacementSpan(geometry);
	for (const item of ordered) {
		if (!isFree(item.id)) continue;
		const fraction = topBar.itemPositions[item.id] ?? 0.5;
		const center =
			geometry.leftStart + Math.min(1, Math.max(0, fraction)) * span;
		const desiredLeft = center - item.width / 2;
		const left = findNearestFreeLeft(desiredLeft, item.width, placed, geometry);
		const box = makeBox(item, left, geometry);
		boxes.set(item.id, box);
		placed.push(box);
	}

	return ordered.map(
		(item) => boxes.get(item.id) ?? makeBox(item, geometry.leftStart, geometry),
	);
}

/**
 * Current visible boxes of every other item, normalized as centers so a drop
 * can pin them in place and guarantee the dragged widget lands exactly where
 * the placeholder previewed it.
 */
export function getTopBarDropPinnedPositions(
	topBar: TopBarPreferences,
	itemId: TopBarItemId,
	items: TopBarLayoutItem[],
	geometry: TopBarDropGeometry,
): Partial<Record<TopBarItemId, number>> {
	const pinned: Partial<Record<TopBarItemId, number>> = {};
	for (const box of layoutTopBarItems(topBar, items, geometry)) {
		if (box.id === itemId) continue;
		pinned[box.id] = normalizeTopBarCenter(box.left + box.width / 2, geometry);
	}
	return pinned;
}

/**
 * Resolves where the dragged widget lands for the ghost's current left edge.
 * Every other widget keeps its live bar position, so the nearest free gap is
 * stable, deterministic, and matches the committed layout.
 */
export function resolveTopBarDropPlacement(
	topBar: TopBarPreferences,
	itemId: TopBarItemId,
	items: TopBarLayoutItem[],
	geometry: TopBarDropGeometry,
	desiredLeft: number,
): TopBarDropPlacement {
	const item = items.find((candidate) => candidate.id === itemId);
	if (!item) {
		return {
			left: geometry.leftStart,
			top: geometry.barTop,
			width: 0,
			height: 0,
			caretX: geometry.leftStart,
			center: 0.5,
		};
	}
	const obstacles = layoutTopBarItems(topBar, items, geometry).filter(
		(box) => box.id !== itemId,
	);
	const left = findNearestFreeLeft(
		desiredLeft,
		item.width,
		obstacles,
		geometry,
	);
	const box = makeBox(item, left, geometry);
	return {
		left: box.left,
		top: box.top,
		width: box.width,
		height: box.height,
		caretX: box.left,
		center: normalizeTopBarCenter(box.left + box.width / 2, geometry),
	};
}
