import { createServerFn } from "./client-fn";
import type { JsonObject } from "./json";
import type { SourceSettingSchema } from "./marketplace";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type SerializableRecord = JsonObject;

type SourceType =
	| "anime"
	| "torrent"
	| "streaming"
	| "catalog"
	| "subtitles"
	| "debrid";
type SourceStatus = "active" | "inactive" | "error" | "maintenance";

export interface SourceInfo {
	id: string;
	name: string;
	description: string;
	source_type: SourceType;
	content_type: string | null;
	status: SourceStatus;
	enabled: boolean;
	priority: number;
	has_dubbed_filtering?: boolean;
	has_images?: boolean;
	content_source?: boolean;
	auth_session_source?: string;
	endpoints: string[];
	icon_url: string | null;
	country: string | null;
	language: string[];
	version?: string;
	runtime?: string;
	file?: string;
	has_auth?: boolean;
	auth?: SourceAuthConfig | null;
	matching?: SourceMatchingConfig;
	settings?: SourceSettingSchema[];
	log_count?: number;
}

interface SourceAuthConfig {
	type: "none" | "cookie" | "oauth" | "browser" | "jwt" | "custom";
	loginUrl?: string;
	renewUrl?: string;
	testUrl?: string;
}

interface SourceCandidateRequirements {
	isDirectory?: boolean;
	idPattern?: string;
}

interface SourceMatchingConfig {
	requiresManualSelection?: boolean;
	candidateIdFields?: string[];
	candidateRequirements?: SourceCandidateRequirements;
}

export interface SourceAuthStatus {
	provider?: string | null;
	sourceId: string;
	sourceName: string;
	profileId: string;
	authSessionSource?: string;
	hasAuth: boolean;
	authType: string;
	status: "public" | "connected" | "disconnected";
	connected: boolean;
	expiresAt?: number;
	lastSuccessfulRequest?: number;
	renewFailures: number;
	loginUrl?: string;
	renewUrl?: string;
	testUrl?: string;
}

export interface SourceSessionInput {
	profileId?: string;
	sourceId?: string;
	cookies?: SerializableRecord[];
	rawCookie?: string;
	accessToken?: string;
	refreshToken?: string;
	headers?: Record<string, string>;
	expiresAt?: number;
	metadata?: {
		createdAt?: number;
		updatedAt?: number;
		lastRenewAttempt?: number;
		renewFailures?: number;
		lastSuccessfulRequest?: number;
	};
}

export interface SourceCandidate {
	id?: string;
	title: string;
	anime_title?: string;
	url?: string;
	href?: string;
	path?: string;
	isDirectory?: boolean;
	poster?: string;
	img_src?: string;
	dubbed?: boolean;
	matchType?: string;
	score?: number;
	raw?: SerializableRecord;
}

export interface SourceMatch {
	sourceId: string;
	anilistId: number;
	sourceAnimeId: string;
	sourceTitle?: string;
	matchedTitle?: string;
	confidence?: number;
	verified?: boolean;
	chosenBy?: "user" | "auto" | "imported" | string;
	sourcePayload?: SerializableRecord | null;
	createdAt?: number;
	updatedAt?: number;
}

export interface BrowserAuthStart {
	sourceId: string;
	profileId: string;
	loginUrl: string;
	port: number;
	startedAt: number;
	message: string;
}

export interface BrowserAuthCapture {
	sourceId: string;
	profileId: string;
	cookieCount: number;
	domain: string;
	saved: SourceSessionInput;
}

export interface SourceListResponse {
	ok: boolean;
	count: number;
	statistics: SerializableRecord;
	data: SourceInfo[];
}

export interface UnifiedSearchResponse {
	ok: boolean;
	query: string;
	available_sources: string[];
	sources_queried: string[];
	limit: number;
	results: Record<
		string,
		{
			status: string;
			latency_ms: number;
			count: number;
			data: SerializableRecord[];
			error?: string;
		}
	>;
}

async function sourceRequest(path: string | URL, method = "GET", body?: unknown, failure?: string) {
	const response = await fetch(typeof path === "string" ? `${getApiUrl()}/sources${path}` : path.toString(), {
		method,
		...(body === undefined ? {} : {
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		}),
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const data = await response.json();
	if (failure && data?.ok === false) throw new Error(data.error || failure);
	return data;
}

const sourcePath = (id: string, suffix = "") => `/${encodeURIComponent(id)}${suffix}`;

export const listSourcesFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<SourceListResponse> => {
		try {
			return await sourceRequest("");
		} catch (err) {
			console.error("Error listSourcesFn:", err);
			return { ok: false, count: 0, statistics: {}, data: [] };
		}
	},
);

export const reloadSourcesFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{ ok: boolean; count: number; data: SourceInfo[] }> => {
		try {
			return await sourceRequest("/reload", "POST");
		} catch (err) {
			console.error("Error reloadSourcesFn:", err);
			return { ok: false, count: 0, data: [] };
		}
	},
);

export const enableSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		return sourceRequest(sourcePath(id, "/enable"), "POST");
	});

export const disableSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		return sourceRequest(sourcePath(id, "/disable"), "POST");
	});

export const deleteSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		return sourceRequest(sourcePath(id), "DELETE");
	});

export const unifiedSearchFn = createServerFn({ method: "GET" })
	.inputValidator(
		(params: { q: string; sources?: string; limit?: number }) => params,
	)
	.handler(async ({ data }): Promise<UnifiedSearchResponse> => {
		try {
			const url = new URL(`${getApiUrl()}/sources/search`);
			url.searchParams.append("q", data.q);
			if (data.sources) url.searchParams.append("sources", data.sources);
			if (data.limit) url.searchParams.append("limit", String(data.limit));

			return await sourceRequest(url);
		} catch (err) {
			console.error("Error unifiedSearchFn:", err);
			return {
				ok: false,
				query: data.q,
				available_sources: [],
				sources_queried: [],
				limit: 10,
				results: {},
			};
		}
	});

type ContentSourceCall = {
	sourceId: string;
};

export const searchContentSourceFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: ContentSourceCall & { query: string; limit?: number }) => params,
	)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data.sourceId, "/search"), "POST", {
			query: data.query,
			limit: data.limit ?? 20,
		});
	});

export const getContentSourceInfoFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: ContentSourceCall & { result: Record<string, unknown> }) => params,
	)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data.sourceId, "/info"), "POST", {
			result: data.result,
		});
	});

export const getContentSourceEpisodesFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: ContentSourceCall & { info: Record<string, unknown> }) => params,
	)
	.handler(async ({ data }) => {
		const info = data.info;
		return sourceRequest(sourcePath(data.sourceId, "/episodes"), "POST", {
			anime: info.raw || info,
			animeTitle: info.title,
			aliases: info.searchAliases || [],
		});
	});

export const listSourceAuthFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<{
		ok: boolean;
		count: number;
		data: SourceAuthStatus[];
	}> => {
		return sourceRequest("/auth");
	},
);

export const saveSourceSessionFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { sourceId: string; session: SourceSessionInput }) => payload,
	)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data.sourceId, "/auth/session"), "POST", {
			profileId: data.session.profileId || "",
			sourceId: data.sourceId,
			cookies: data.session.cookies || [],
			rawCookie: data.session.rawCookie,
			accessToken: data.session.accessToken,
			refreshToken: data.session.refreshToken,
			headers: data.session.headers,
			expiresAt: data.session.expiresAt,
			metadata: {
				createdAt: Date.now(),
				updatedAt: Date.now(),
				renewFailures: 0,
				...(data.session.metadata || {}),
			},
		}, "Failed to save source session");
	});

export const removeSourceSessionFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data, "/auth/session"), "DELETE", undefined, "Failed to remove source session");
	});

export const testSourceAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data, "/auth/test"), "POST", undefined, "Source auth test failed");
	});

export const startSourceBrowserAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(
		async ({ data }): Promise<{ ok: boolean; data: BrowserAuthStart }> => {
			return sourceRequest(sourcePath(data, "/auth/browser/start"), "POST", undefined, "Failed to start browser auth");
		},
	);

export const captureSourceBrowserAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(
		async ({ data }): Promise<{ ok: boolean; data: BrowserAuthCapture }> => {
			return sourceRequest(sourcePath(data, "/auth/browser/capture"), "POST", undefined, "Failed to capture browser session");
		},
	);

export const searchSourceCandidatesFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: {
			sourceId: string;
			query: string;
			limit?: number;
			context?: SerializableRecord;
		}) => params,
	)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; data: SourceCandidate[]; error?: string }> => {
			return sourceRequest(sourcePath(data.sourceId, "/candidates"), "POST", {
				query: data.query,
				limit: data.limit ?? 50,
				context: data.context || {},
			});
		},
	);

export const getSourceMatchFn = createServerFn({ method: "GET" })
	.inputValidator((params: { sourceId: string; anilistId: number }) => params)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; data: SourceMatch | null; error?: string }> => {
			return sourceRequest(sourcePath(data.sourceId, `/matches/${encodeURIComponent(String(data.anilistId))}`));
		},
	);

export const saveSourceMatchFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: {
			sourceId: string;
			anilistId: number;
			sourceAnimeId: string;
			sourceTitle?: string;
			matchedTitle?: string;
			sourcePayload?: SerializableRecord;
		}) => params,
	)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; data: SourceMatch; error?: string }> => {
			return sourceRequest(sourcePath(data.sourceId, "/matches"), "POST", {
				anilistId: data.anilistId,
				sourceAnimeId: data.sourceAnimeId,
				sourceTitle: data.sourceTitle,
				matchedTitle: data.matchedTitle,
				sourcePayload: data.sourcePayload,
			}, "Failed to save source match");
		},
	);

export const removeSourceMatchFn = createServerFn({ method: "POST" })
	.inputValidator((params: { sourceId: string; anilistId: number }) => params)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data.sourceId, `/matches/${encodeURIComponent(String(data.anilistId))}`), "DELETE");
	});

export const clearSourceMatchesFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data, "/matches"), "DELETE");
	});

export const clearSourceCacheFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		return sourceRequest(sourcePath(data, "/cache"), "DELETE");
	});

export interface SourceFileEntry {
	path: string;
	size: number;
	hasDraft: boolean;
	isEntry: boolean;
}

export interface SourceCodeResponse {
	ok: boolean;
	error?: string;
	sourceId: string;
	sourceName: string;
	version: string;
	entry: string;
	file: string;
	draftFileName: string;
	installedCode: string;
	draftCode?: string | null;
	hasDraft: boolean;
	files: SourceFileEntry[];
}

export interface SourceDraftSaveResponse {
	ok: boolean;
	error?: string;
	sourceId?: string;
	file?: string;
	draftFileName?: string;
}

export interface SourceCodeApplyResponse {
	ok: boolean;
	error?: string;
	sourceId?: string;
	file?: string;
	reloaded?: boolean;
	source?: SourceInfo | null;
	reloadError?: string | null;
}

export const getSourceCodeFn = createServerFn({ method: "GET" })
	.inputValidator((params: string | { id: string; file?: string }) => params)
	.handler(async ({ data }): Promise<SourceCodeResponse> => {
		const id = typeof data === "string" ? data : data.id;
		const file = typeof data === "string" ? undefined : data.file;
		const query = file ? `?file=${encodeURIComponent(file)}` : "";
		return sourceRequest(sourcePath(id, `/code${query}`), "GET");
	});

export const saveSourceCodeDraftFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { id: string; code: string; file?: string }) => params,
	)
	.handler(async ({ data }): Promise<SourceDraftSaveResponse> => {
		const res = await fetch(
			`${getApiUrl()}/sources${sourcePath(data.id, "/code/draft")}`,
			{
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					code: data.code,
					...(data.file ? { file: data.file } : {}),
				}),
			},
		);
		if (!res.ok && res.status !== 400) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} saving source draft`);
		}
		return (await res.json()) as SourceDraftSaveResponse;
	});

export const discardSourceCodeDraftFn = createServerFn({ method: "POST" })
	.inputValidator((params: string | { id: string; file?: string }) => params)
	.handler(async ({ data }): Promise<{ ok: boolean; removed?: boolean }> => {
		const id = typeof data === "string" ? data : data.id;
		const file = typeof data === "string" ? undefined : data.file;
		const query = file ? `?file=${encodeURIComponent(file)}` : "";
		const res = await fetch(
			`${getApiUrl()}/sources${sourcePath(id, `/code/draft${query}`)}`,
			{ method: "DELETE" },
		);
		if (!res.ok) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} discarding source draft`);
		}
		return (await res.json()) as { ok: boolean; removed?: boolean };
	});

export const applySourceCodeFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: { id: string; code: string; file?: string; confirm: boolean }) =>
			params,
	)
	.handler(async ({ data }): Promise<SourceCodeApplyResponse> => {
		const res = await fetch(
			`${getApiUrl()}/sources${sourcePath(data.id, "/code/apply")}`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					code: data.code,
					confirm: data.confirm,
					...(data.file ? { file: data.file } : {}),
				}),
			},
		);
		if (!res.ok && res.status !== 400) {
			res.body?.cancel();
			throw new Error(`HTTP ${res.status} applying source code`);
		}
		return (await res.json()) as SourceCodeApplyResponse;
	});
