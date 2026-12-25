import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type LibraryStatus =
	| "watching"
	| "planned"
	| "completed"
	| "paused"
	| "dropped"
	| "favorite";

export type EditableLibraryStatus = Exclude<LibraryStatus, "favorite">;

export interface LibraryProgress {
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
	entryId?: number;
	anilistId: number;
	malId?: number;
	title: string;
	poster: string;
	coverUrl?: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	progress: LibraryProgress;
	episodesWatched?: number;
	currentEpisode?: number;
	lastPositionMs?: number;
	durationMs?: number;
	score?: number;
	rewatchCount?: number;
	notes?: string;
	startedAt?: number;
	completedAt?: number;
	status: LibraryStatus;
	favorite: boolean;
	updatedAt: number;
	createdAt: number;
}

export interface LibraryHistoryEntry {
	id: string;
	historyId?: number;
	entryId?: number;
	anilistId: number;
	malId?: number;
	title: string;
	poster: string;
	coverUrl?: string;
	banner?: string;
	episodeNumber: number;
	episodeTitle?: string;
	sourceEpisode?: string;
	currentTime: number;
	duration: number;
	positionMs?: number;
	durationMs?: number;
	progressPercent: number;
	completed?: boolean;
	sourceId?: string;
	watchedAt: number;
}

export type LibraryPageKind =
	| "continue"
	| "watching"
	| "planned"
	| "completed"
	| "paused"
	| "dropped"
	| "favorites"
	| "history"
	| "all";

export type LibrarySort = "recent" | "score" | "title" | "progress";

export interface LibraryPageCursor {
	sortValue: number;
	tieBreaker: string;
}

export interface LibraryCounts {
	continueWatching: number;
	watching: number;
	planned: number;
	completed: number;
	paused: number;
	dropped: number;
	favorites: number;
	history: number;
	total: number;
}

export interface LibraryStats {
	totalAnime: number;
	totalEpisodes: number;
	daysWatched: number;
	meanScore: number;
	scoredCount: number;
	continueWatching: number;
	watching: number;
	planned: number;
	completed: number;
	paused: number;
	dropped: number;
	favorites: number;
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
	limit: number;
	nextCursor: LibraryPageCursor | null;
}

export interface LibraryPageInput {
	kind: LibraryPageKind;
	limit?: number;
	search?: string;
	sort?: LibrarySort;
	cursor?: LibraryPageCursor | null;
}

/** @deprecated Legacy shape kept only for non-owned calendar test compatibility. */
export interface LibraryState {
	version?: number;
	activeProfileId?: string;
	anime: LibraryAnime[];
	history: LibraryHistoryEntry[];
	customLists?: unknown[];
}

export interface UpsertLibraryAnimeInput {
	anilistId: number;
	malId?: number;
	title: string;
	poster: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	status?: LibraryStatus;
	favorite?: boolean;
	score?: number;
	episodesWatched?: number;
	rewatchCount?: number;
	notes?: string;
	startedAt?: number;
	completedAt?: number;
}

export interface PatchLibraryAnimeInput {
	id: number;
	malId?: number;
	title?: string;
	poster?: string;
	banner?: string;
	totalEpisodes?: number;
	sourceId?: string;
	status?: LibraryStatus;
	favorite?: boolean;
	progress?: Partial<LibraryProgress>;
	episodesWatched?: number;
	currentEpisode?: number;
	lastPositionMs?: number;
	durationMs?: number;
	score?: number;
	rewatchCount?: number;
	notes?: string;
	startedAt?: number | null;
	completedAt?: number | null;
}

export interface SaveLibraryProgressInput {
	anilistId: number;
	malId?: number;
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
	positionMs?: number;
	durationMs?: number;
	completed?: boolean;
}

export interface ScrobbleProgressResponse {
	ok: boolean;
	scrobbled: boolean;
	episode: number;
	status: string;
	progress: number;
	entry: LibraryAnime;
	data: LibraryAnime;
}

export type ImportMode = "merge" | "overwrite";
export type ExportFormat = "mal_xml" | "mal_xml_gz" | "anilist_json";
export type BackupInterval = "daily" | "weekly";
export type BackupFormat = "both" | "mal_xml" | "anilist_json";

export interface ImportReport {
	source: string;
	mode: ImportMode;
	imported: number;
	updated: number;
	skipped: number;
	total: number;
}

export interface AnilistUserSummary {
	id?: number | null;
	name: string;
	avatarUrl?: string | null;
	bannerUrl?: string | null;
}

export interface AnilistFacetCount {
	key: string;
	label: string;
	count: number;
}

export interface AnilistPreviewItem {
	anilistId: number;
	status: string;
	customLists: string[];
	genres: string[];
}

export interface AnilistImportPreview {
	user: AnilistUserSummary;
	totalEntries: number;
	statuses: AnilistFacetCount[];
	customLists: AnilistFacetCount[];
	genres: AnilistFacetCount[];
	items: AnilistPreviewItem[];
}

export interface ClearLibraryResult {
	deletedEntries: number;
	deletedHistory: number;
}

export interface ImportAnilistInput {
	username: string;
	mode?: ImportMode;
	statuses?: string[];
	customLists?: string[];
	genres?: string[];
}

export interface ImportFileInput {
	format?: "auto" | "mal_xml" | "anilist_json";
	mode?: ImportMode;
	contentBase64?: string;
	content?: string;
}

export interface BackupFileInfo {
	name: string;
	sizeBytes: number;
	modifiedAt: number;
}

export interface LibraryBackupConfig {
	enabled: boolean;
	interval: BackupInterval;
	format: BackupFormat;
	maxFiles: number;
	lastBackupAt: number | null;
	lastBackedUpUpdatedAt: number | null;
}

export interface BackupConfigResponse extends LibraryBackupConfig {
	backupsDir: string;
	files: BackupFileInfo[];
}

export interface UpdateBackupConfigInput {
	enabled?: boolean;
	interval?: BackupInterval;
	format?: BackupFormat;
	maxFiles?: number;
}

export interface BackupRunResult {
	ran: boolean;
	reason: string;
	files: string[];
	config: LibraryBackupConfig;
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

export const getLibraryStatsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<LibraryStats> =>
		requestJson<LibraryStats>("/library/stats"),
);

export const getLibraryCalendarStateFn = createServerFn({ method: "POST" })
	.inputValidator((releases: LibraryCalendarRelease[]) => releases)
	.handler(async ({ data }): Promise<LibraryCalendarState> => {
		const seenIds = new Set<number>();
		const uniqueReleases: LibraryCalendarRelease[] = [];
		for (const release of data) {
			if (!Number.isFinite(release.anilistId) || release.anilistId <= 0) {
				continue;
			}
			if (seenIds.has(release.anilistId)) continue;
			seenIds.add(release.anilistId);
			uniqueReleases.push(release);
			if (uniqueReleases.length >= 500) break;
		}
		return requestJson<LibraryCalendarState>("/library/calendar-state", {
			method: "POST",
			body: JSON.stringify({ releases: uniqueReleases }),
		});
	});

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
			if (data.sort) {
				query.set("sort", data.sort);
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

export const incrementLibraryEpisodeFn = createServerFn({ method: "POST" })
	.inputValidator((id: number) => id)
	.handler(
		async ({ data }): Promise<LibraryAnime> =>
			requestJson<LibraryAnime>(`/library/anime/${data}/increment`, {
				method: "POST",
			}),
	);

export const dismissContinueWatchingFn = createServerFn({ method: "POST" })
	.inputValidator((id: number) => id)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(`${getApiUrl()}/library/continue-watching/${data}`, {
			method: "DELETE",
		});
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			dismissed?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(
				payload?.error || "Failed to dismiss continue watching entry",
			);
		}
		return Boolean(payload?.dismissed);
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

export const deleteLibraryHistoryEntryFn = createServerFn({ method: "POST" })
	.inputValidator((historyId: number) => historyId)
	.handler(async ({ data }): Promise<boolean> => {
		const res = await fetch(`${getApiUrl()}/library/history/${data}`, {
			method: "DELETE",
		});
		const payload = (await res.json().catch(() => null)) as {
			ok?: boolean;
			deleted?: boolean;
			error?: string;
		} | null;
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || "Failed to delete history entry");
		}
		return Boolean(payload?.deleted);
	});

export const saveLibraryProgressFn = createServerFn({ method: "POST" })
	.inputValidator((payload: SaveLibraryProgressInput) => payload)
	.handler(async ({ data }): Promise<ScrobbleProgressResponse> => {
		const res = await fetch(`${getApiUrl()}/library/progress`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(data),
		});
		const payload = (await res.json().catch(() => null)) as
			| (ScrobbleProgressResponse & { error?: string })
			| null;
		if (!res.ok || !payload || payload.ok === false) {
			throw new Error(
				payload?.error || `Progress API failed with HTTP ${res.status}`,
			);
		}
		return payload;
	});

export const previewAnilistLibraryFn = createServerFn({ method: "POST" })
	.inputValidator((username: string) => username)
	.handler(
		async ({ data }): Promise<AnilistImportPreview> =>
			requestJson<AnilistImportPreview>("/library/import/anilist/preview", {
				method: "POST",
				body: JSON.stringify({ username: data }),
			}),
	);

export const importAnilistLibraryFn = createServerFn({ method: "POST" })
	.inputValidator((payload: ImportAnilistInput) => payload)
	.handler(
		async ({ data }): Promise<ImportReport> =>
			requestJson<ImportReport>("/library/import/anilist", {
				method: "POST",
				body: JSON.stringify(data),
			}),
	);

export const clearLibraryFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<ClearLibraryResult> =>
		requestJson<ClearLibraryResult>("/library/clear", {
			method: "DELETE",
		}),
);

export const importLibraryFileFn = createServerFn({ method: "POST" })
	.inputValidator((payload: ImportFileInput) => payload)
	.handler(
		async ({ data }): Promise<ImportReport> =>
			requestJson<ImportReport>("/library/import/file", {
				method: "POST",
				body: JSON.stringify(data),
			}),
	);

export const getLibraryBackupConfigFn = createServerFn({
	method: "GET",
}).handler(
	async (): Promise<BackupConfigResponse> =>
		requestJson<BackupConfigResponse>("/library/backup/config"),
);

export const updateLibraryBackupConfigFn = createServerFn({ method: "POST" })
	.inputValidator((payload: UpdateBackupConfigInput) => payload)
	.handler(
		async ({ data }): Promise<BackupConfigResponse> =>
			requestJson<BackupConfigResponse>("/library/backup/config", {
				method: "PUT",
				body: JSON.stringify(data),
			}),
	);

export const runLibraryBackupFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<BackupRunResult> =>
		requestJson<BackupRunResult>("/library/backup/run", {
			method: "POST",
		}),
);

/**
 * Uses direct browser HTTP fetch (bypassing Tauri UTF-8 JSON IPC) so binary
 * `.xml.gz` downloads never fail UTF-8 decoding.
 */
export async function downloadLibraryExport(
	format: ExportFormat,
): Promise<string> {
	const res = await window.fetch(
		`${getApiUrl()}/library/export?format=${encodeURIComponent(format)}`,
	);
	if (!res.ok) {
		throw new Error(`Falha ao exportar biblioteca (HTTP ${res.status})`);
	}
	const disposition = res.headers.get("content-disposition") || "";
	const match = /filename="([^"]+)"/i.exec(disposition);
	const ext =
		format === "mal_xml"
			? "xml"
			: format === "mal_xml_gz"
				? "xml.gz"
				: "json";
	const filename = match?.[1] || `waluna_export.${ext}`;
	const blob = await res.blob();
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	return filename;
}
