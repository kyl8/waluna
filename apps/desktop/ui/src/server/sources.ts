import { createServerFn } from "./client-fn";
import type { JsonObject } from "./json";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type SerializableRecord = JsonObject;

type SourceType = "anime" | "torrent" | "streaming";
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

export const listSourcesFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<SourceListResponse> => {
		try {
			const res = await fetch(`${getApiUrl()}/sources`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error listSourcesFn:", err);
			return { ok: false, count: 0, statistics: {}, data: [] };
		}
	},
);

export const enableSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(id)}/enable`,
			{
				method: "POST",
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const disableSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(id)}/disable`,
			{
				method: "POST",
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const deleteSourceFn = createServerFn({ method: "POST" })
	.inputValidator((id: string) => id)
	.handler(async ({ data: id }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(id)}`,
			{
				method: "DELETE",
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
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

			const res = await fetch(url.toString());
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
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
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/search`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					query: data.query,
					limit: data.limit ?? 20,
				}),
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const getContentSourceInfoFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: ContentSourceCall & { result: Record<string, unknown> }) => params,
	)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/info`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					result: data.result,
				}),
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const getContentSourceEpisodesFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: ContentSourceCall & { info: Record<string, unknown> }) => params,
	)
	.handler(async ({ data }) => {
		const info = data.info;
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/episodes`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					anime: info.raw || info,
					animeTitle: info.title,
					aliases: info.searchAliases || [],
				}),
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const listSourceAuthFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<{
		ok: boolean;
		count: number;
		data: SourceAuthStatus[];
	}> => {
		const res = await fetch(`${getApiUrl()}/sources/auth`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	},
);

export const saveSourceSessionFn = createServerFn({ method: "POST" })
	.inputValidator(
		(payload: { sourceId: string; session: SourceSessionInput }) => payload,
	)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/auth/session`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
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
				}),
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const payload = await res.json();
		if (payload?.ok === false)
			throw new Error(payload.error || "Failed to save source session");
		return payload;
	});

export const removeSourceSessionFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data)}/auth/session`,
			{
				method: "DELETE",
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const payload = await res.json();
		if (payload?.ok === false)
			throw new Error(payload.error || "Failed to remove source session");
		return payload;
	});

export const testSourceAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data)}/auth/test`,
			{
				method: "POST",
			},
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const payload = await res.json();
		if (payload?.ok === false)
			throw new Error(payload.error || "Source auth test failed");
		return payload;
	});

export const startSourceBrowserAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(
		async ({ data }): Promise<{ ok: boolean; data: BrowserAuthStart }> => {
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(data)}/auth/browser/start`,
				{
					method: "POST",
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const payload = await res.json();
			if (payload?.ok === false)
				throw new Error(payload.error || "Failed to start browser auth");
			return payload;
		},
	);

export const captureSourceBrowserAuthFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(
		async ({ data }): Promise<{ ok: boolean; data: BrowserAuthCapture }> => {
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(data)}/auth/browser/capture`,
				{
					method: "POST",
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const payload = await res.json();
			if (payload?.ok === false)
				throw new Error(payload.error || "Failed to capture browser session");
			return payload;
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
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/candidates`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						query: data.query,
						limit: data.limit ?? 50,
						context: data.context || {},
					}),
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		},
	);

export const getSourceMatchFn = createServerFn({ method: "GET" })
	.inputValidator((params: { sourceId: string; anilistId: number }) => params)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; data: SourceMatch | null; error?: string }> => {
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/matches/${encodeURIComponent(String(data.anilistId))}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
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
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/matches`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						anilistId: data.anilistId,
						sourceAnimeId: data.sourceAnimeId,
						sourceTitle: data.sourceTitle,
						matchedTitle: data.matchedTitle,
						sourcePayload: data.sourcePayload,
					}),
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const payload = await res.json();
			if (payload?.ok === false)
				throw new Error(payload.error || "Failed to save source match");
			return payload;
		},
	);

export const removeSourceMatchFn = createServerFn({ method: "POST" })
	.inputValidator((params: { sourceId: string; anilistId: number }) => params)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data.sourceId)}/matches/${encodeURIComponent(String(data.anilistId))}`,
			{ method: "DELETE" },
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const clearSourceMatchesFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data)}/matches`,
			{ method: "DELETE" },
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const clearSourceCacheFn = createServerFn({ method: "POST" })
	.inputValidator((sourceId: string) => sourceId)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/sources/${encodeURIComponent(data)}/cache`,
			{ method: "DELETE" },
		);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});
