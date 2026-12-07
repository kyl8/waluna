import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

type LibraryStatus =
	| "watching"
	| "planned"
	| "completed"
	| "paused"
	| "dropped"
	| "favorite";

interface LibraryProgress {
	watchedEpisodes: number[];
	currentEpisode?: number;
	episodeTitle?: string;
	sourceEpisode?: string;
	currentTime?: number;
	duration?: number;
	completed: boolean;
	started: boolean;
}

export interface LibraryAnime {
	anilistId: number;
	title: string;
	poster: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	progress: LibraryProgress;
	status: LibraryStatus;
	favorite: boolean;
	updatedAt: number;
	createdAt: number;
}

export interface LibraryHistoryEntry {
	id: string;
	anilistId: number;
	title: string;
	poster: string;
	banner?: string;
	episodeNumber: number;
	episodeTitle?: string;
	sourceEpisode?: string;
	currentTime: number;
	duration: number;
	progressPercent: number;
	sourceId?: string;
	watchedAt: number;
}

export type LibraryPageKind = "favorites" | "planned" | "history";

export interface LibraryPageCursor {
	sortValue: number;
	tieBreaker: string;
}

export interface LibraryCounts {
	favorites: number;
	planned: number;
	history: number;
}

export interface LibraryCalendarState {
	anime: LibraryAnime[];
	history: Array<{
		anilistId: number;
		episodeNumber: number;
	}>;
}

export interface LibraryCalendarRelease {
	anilistId: number;
	episodeNumber: number;
}

export interface LibraryPage<T> {
	kind: LibraryPageKind;
	items: T[];
	total: number | null;
	offset: number;
	limit: number;
	nextCursor: LibraryPageCursor | null;
}

export interface LibraryPageInput {
	kind: LibraryPageKind;
	offset?: number;
	limit?: number;
	search?: string;
	cursor?: LibraryPageCursor | null;
}

export interface LibraryState {
	version: number;
	activeProfileId: string;
	anime: LibraryAnime[];
	history: LibraryHistoryEntry[];
	customLists: Array<{
		id: string;
		name: string;
		anilistIds: number[];
		createdAt: number;
		updatedAt: number;
	}>;
}

export interface UpsertLibraryAnimeInput {
	anilistId: number;
	title: string;
	poster: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	status?: LibraryStatus;
	favorite?: boolean;
}

export interface PatchLibraryAnimeInput {
	id: number;
	title?: string;
	poster?: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	status?: LibraryStatus;
	favorite?: boolean;
	progress?: Partial<LibraryProgress>;
}

export interface SaveLibraryProgressInput {
	anilistId: number;
	title: string;
	poster: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	sourceEpisode?: string;
	episodeNumber: number;
	episodeTitle?: string;
	currentTime?: number;
	duration?: number;
	completed?: boolean;
}

interface ApiResponse<T> {
	ok: boolean;
	data: T;
	error?: string;
}

async function requestJson<T>(
	endpoint: string,
	init?: RequestInit,
): Promise<T> {
	const res = await fetch(`${getApiUrl()}${endpoint}`, {
		...init,
		headers: {
			"content-type": "application/json",
			...(init?.headers || {}),
		},
	});

	const payload = (await res.json().catch(() => null)) as ApiResponse<T> | null;
	if (!res.ok || payload?.ok === false) {
		throw new Error(
			payload?.error || `Library API failed with HTTP ${res.status}`,
		);
	}
	return payload?.data as T;
}

export const getContinueWatchingFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<LibraryAnime[]> =>
		requestJson<LibraryAnime[]>("/library/continue-watching"),
);

export const getLibraryCountsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<LibraryCounts> =>
		requestJson<LibraryCounts>("/library/counts"),
);

export const getLibraryCalendarStateFn = createServerFn({ method: "POST" })
	.inputValidator((releases: LibraryCalendarRelease[]) => releases)
	.handler(
		async ({ data }): Promise<LibraryCalendarState> =>
			requestJson<LibraryCalendarState>("/library/calendar-state", {
				method: "POST",
				body: JSON.stringify({ releases: data.slice(0, 200) }),
			}),
	);

export const getLibraryPageFn = createServerFn({ method: "GET" })
	.inputValidator((input: LibraryPageInput) => input)
	.handler(
		async ({
			data,
		}): Promise<LibraryPage<LibraryAnime | LibraryHistoryEntry>> => {
			const query = new URLSearchParams({
				kind: data.kind,
				limit: String(Math.max(1, data.limit ?? 80)),
			});
			if (data.offset !== undefined) {
				query.set("offset", String(Math.max(0, data.offset)));
			}
			if (data.cursor) {
				query.set("cursorSort", String(data.cursor.sortValue));
				query.set("cursorId", data.cursor.tieBreaker);
			}
			if (data.search?.trim()) query.set("search", data.search.trim());
			return requestJson<LibraryPage<LibraryAnime | LibraryHistoryEntry>>(
				`/library/page?${query}`,
			);
		},
	);

export const getLibraryAnimeFn = createServerFn({ method: "GET" })
	.inputValidator((id: number) => id)
	.handler(async ({ data }): Promise<LibraryAnime | null> => {
		try {
			return await requestJson<LibraryAnime>(`/library/anime/${data}`);
		} catch {
			return null;
		}
	});

export const upsertLibraryAnimeFn = createServerFn({ method: "POST" })
	.inputValidator((payload: UpsertLibraryAnimeInput) => payload)
	.handler(
		async ({ data }): Promise<LibraryAnime> =>
			requestJson<LibraryAnime>("/library/anime", {
				method: "POST",
				body: JSON.stringify(data),
			}),
	);

export const patchLibraryAnimeFn = createServerFn({ method: "POST" })
	.inputValidator((payload: PatchLibraryAnimeInput) => payload)
	.handler(async ({ data }): Promise<LibraryAnime> => {
		const { id, ...patch } = data;
		return requestJson<LibraryAnime>(`/library/anime/${id}`, {
			method: "PATCH",
			body: JSON.stringify(patch),
		});
	});

export const deleteLibraryAnimeFn = createServerFn({ method: "POST" })
	.inputValidator((id: number) => id)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(`${getApiUrl()}/library/anime/${data}`, {
			method: "DELETE",
		});
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Failed to delete library anime");
		}
		return Boolean(payload?.deleted);
	});

export const saveLibraryProgressFn = createServerFn({ method: "POST" })
	.inputValidator((payload: SaveLibraryProgressInput) => payload)
	.handler(
		async ({ data }): Promise<LibraryAnime> =>
			requestJson<LibraryAnime>("/library/progress", {
				method: "POST",
				body: JSON.stringify(data),
			}),
	);
