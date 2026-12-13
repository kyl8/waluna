export interface HomeItemIdentity {
	id: string | number;
	title: string;
	titles?: {
		display?: string;
	};
}

export function normalizeHomeTitleKey(title: string) {
	return title
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9\p{L}\p{N}]+/gu, " ")
		.trim();
}

export function getHomeTitleKey(item: HomeItemIdentity) {
	return normalizeHomeTitleKey(item.titles?.display || item.title || "");
}

export function createExclusionSets(items: readonly HomeItemIdentity[]) {
	const ids = new Set<string>();
	const titles = new Set<string>();
	for (const item of items) {
		ids.add(String(item.id));
		const titleKey = getHomeTitleKey(item);
		if (titleKey) titles.add(titleKey);
	}
	return { ids, titles };
}

export function filterUniqueHomeItems<T extends HomeItemIdentity>(
	items: readonly T[],
	excludedIds: ReadonlySet<string>,
	excludedTitles: ReadonlySet<string>,
	limit: number,
): T[] {
	const localIds = new Set<string>();
	const localTitles = new Set<string>();
	const result: T[] = [];

	for (const item of items) {
		const idKey = String(item.id);
		const titleKey = getHomeTitleKey(item);
		if (excludedIds.has(idKey) || localIds.has(idKey)) continue;
		if (titleKey && (excludedTitles.has(titleKey) || localTitles.has(titleKey)))
			continue;
		localIds.add(idKey);
		if (titleKey) localTitles.add(titleKey);
		result.push(item);
		if (result.length >= limit) break;
	}

	return result;
}

export function fillGenreRow<T extends HomeItemIdentity>(
	candidates: readonly T[],
	preferred: readonly T[],
	minimum: number,
): T[] {
	if (preferred.length >= minimum) return [...preferred];
	const { ids, titles } = createExclusionSets(preferred);
	const fill = filterUniqueHomeItems(
		candidates,
		ids,
		titles,
		minimum - preferred.length,
	);
	return [...preferred, ...fill];
}
