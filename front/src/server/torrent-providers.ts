import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export type TorrentProviderId = "nekobt" | "nyaa";

interface TorrentProviderCapabilities {
	torrentDetails: boolean;
	detailedMetadata: boolean;
	screenshots: boolean;
	mediainfo: boolean;
	structuredQuality: boolean;
	health: boolean;
}

interface TorrentMetadataValue {
	id: number;
	name: string;
}

export interface TorrentResult {
	provider: TorrentProviderId;
	id: string | null;
	title: string;
	autoTitle: string | null;
	magnet: string;
	infohash: string | null;
	link: string | null;
	sizeBytes: number | null;
	sizeLabel: string | null;
	uploadedAt: number | null;
	seeders: number;
	leechers: number;
	completed: number;
	category: number | null;
	mediaId: string | null;
	mediaEpisodeIds: string[];
	quality: {
		videoType: TorrentMetadataValue | null;
		videoCodec: TorrentMetadataValue | null;
		audioLanguages: string[];
		subtitleLanguages: string[];
		fansubLanguages: string[];
		forcedSubtitleLanguages: string[];
		hardsub: boolean | null;
	};
	release: {
		batch: boolean | null;
		level: number | null;
		originalTranslation: boolean | null;
		machineTranslation: boolean | null;
		uploader: {
			id: string;
			username: string | null;
			displayName: string | null;
			pictureHash: string | null;
		} | null;
		groups: Array<{
			id: string;
			name: string | null;
			displayName: string | null;
			tag: string | null;
		}>;
	};
	health: number | null;
	activity: number | null;
	description: string | null;
	files: Array<{
		index: number;
		path: string;
		name: string;
		length: number;
		offset: number | null;
	}> | null;
	mediainfo: string | null;
	hasMediainfo: boolean | null;
	screenshots: string[];
	animetosho: unknown | null;
	upgradedTo: string | null;
	origin: { importedFromNyaa: number | null; nyaaUploadedAt: number | null };
	fallbackMetadata?: {
		name: string | null;
		quality: string | null;
		source: string | null;
		codecs: string[];
		audio: string[];
		episode: number | null;
		season: number | null;
		uploader: string;
		batch: boolean;
	} | null;
	capabilities: TorrentProviderCapabilities;
}

export interface TorrentSearchInput {
	query: string;
	limit?: number;
	offset?: number;
	sortBy?: "best" | "latest" | "seeders";
	levels?: number[];
	videoType?: number[];
	videoCodec?: number[];
	audioLang?: string[];
	fansubLang?: string[];
	subLang?: string[];
	hardsub?: boolean;
	batch?: boolean;
	groupId?: string[];
	uploaderId?: string[];
	titleHint?: string;
	episode?: number;
}

export interface TorrentSearchResponse {
	ok: boolean;
	query: string;
	requestedProvider: TorrentProviderId;
	provider: TorrentProviderId;
	count: number;
	data: TorrentResult[];
	more: boolean;
	fallback: {
		used: boolean;
		provider: TorrentProviderId | null;
		reason: string | null;
	};
}

export interface TorrentProviderConfig {
	provider: TorrentProviderId;
	fallback: { provider: "nyaa"; enabled: boolean };
	nekobt: { apiKeyConfigured: boolean };
	capabilities: Record<TorrentProviderId, TorrentProviderCapabilities>;
}

export interface NekoBtMediaEpisode {
	id: string;
	title: string | null;
	season: number | null;
	episode: number | null;
	absolute: number | null;
	overview: string | null;
	runtime: number | null;
	airDateUtc: string | null;
	tvdbId: number | null;
}

export interface NekoBtMedia {
	id: string;
	title: string;
	year: number | null;
	genres: string[];
	overview: string | null;
	status: string | null;
	bannerUrl: string | null;
	runtime: number | null;
	tvdbId: number | null;
	tmdbId: number | null;
	imdbId: string | null;
	alternateTitles: string[];
	notes: string | null;
	episodes: NekoBtMediaEpisode[];
}

export interface NekoBtReleasesResponse {
	ok: true;
	provider: "nekobt";
	count: number;
	data: TorrentResult[];
	media: Record<string, NekoBtMedia>;
	more: boolean;
	offset: number;
}

function appendList(
	params: URLSearchParams,
	key: string,
	value?: Array<string | number>,
) {
	if (value?.length) params.set(key, value.join(","));
}

export const searchTorrentsFn = createServerFn({ method: "GET" })
	.inputValidator((input: TorrentSearchInput) => input)
	.handler(async ({ data }): Promise<TorrentSearchResponse> => {
		const params = new URLSearchParams({ q: data.query });
		if (data.limit) params.set("limit", String(data.limit));
		if (data.offset !== undefined) params.set("offset", String(data.offset));
		if (data.sortBy) params.set("sortBy", data.sortBy);
		appendList(params, "levels", data.levels);
		appendList(params, "videoType", data.videoType);
		appendList(params, "videoCodec", data.videoCodec);
		appendList(params, "audioLang", data.audioLang);
		appendList(params, "fansubLang", data.fansubLang);
		appendList(params, "subLang", data.subLang);
		if (data.hardsub !== undefined) params.set("hardsub", String(data.hardsub));
		if (data.batch !== undefined) params.set("batch", String(data.batch));
		appendList(params, "groupId", data.groupId);
		appendList(params, "uploaderId", data.uploaderId);
		if (data.titleHint) params.set("titleHint", data.titleHint);
		if (data.episode) params.set("episode", String(data.episode));
		const response = await fetch(`${getApiUrl()}/torrent/search?${params}`);
		const body = await response.json();
		if (!response.ok || !body.ok)
			throw new Error(body.error || `HTTP ${response.status}`);
		return body;
	});

export const getNekoBtReleasesFn = createServerFn({ method: "GET" })
	.inputValidator((input: Omit<TorrentSearchInput, "sortBy">) => input)
	.handler(async ({ data }): Promise<NekoBtReleasesResponse> => {
		const params = new URLSearchParams();
		if (data.query.trim()) params.set("q", data.query.trim());
		if (data.limit) params.set("limit", String(data.limit));
		if (data.offset !== undefined) params.set("offset", String(data.offset));
		appendList(params, "levels", data.levels);
		appendList(params, "videoType", data.videoType);
		appendList(params, "videoCodec", data.videoCodec);
		appendList(params, "audioLang", data.audioLang);
		appendList(params, "fansubLang", data.fansubLang);
		appendList(params, "subLang", data.subLang);
		appendList(params, "groupId", data.groupId);
		appendList(params, "uploaderId", data.uploaderId);
		if (data.hardsub !== undefined) params.set("hardsub", String(data.hardsub));
		if (data.batch !== undefined) params.set("batch", String(data.batch));

		const response = await fetch(`${getApiUrl()}/torrent/releases?${params}`);
		const body = await response.json();
		if (!response.ok || !body.ok)
			throw new Error(body.error || `HTTP ${response.status}`);
		return body as NekoBtReleasesResponse;
	});

export const getTorrentDetailsFn = createServerFn({ method: "GET" })
	.inputValidator(
		(input: {
			provider: TorrentProviderId;
			id: string;
			operationId?: string;
		}) => input,
	)
	.handler(async ({ data }): Promise<TorrentResult> => {
		const response = await fetch(
			`${getApiUrl()}/torrent/details/${data.provider}/${encodeURIComponent(data.id)}`,
			{
				headers: data.operationId
					? { "x-waluna-operation-id": data.operationId }
					: undefined,
			},
		);
		const body = await response.json();
		if (!response.ok || !body.ok)
			throw new Error(body.error || `HTTP ${response.status}`);
		return body.data;
	});

export const getTorrentProviderConfigFn = createServerFn({
	method: "GET",
}).handler(async (): Promise<TorrentProviderConfig> => {
	const response = await fetch(`${getApiUrl()}/torrent/provider/config`);
	const body = await response.json();
	if (!response.ok || !body.ok)
		throw new Error(body.error || `HTTP ${response.status}`);
	return body.data;
});

export const updateTorrentProviderConfigFn = createServerFn({ method: "POST" })
	.inputValidator(
		(input: {
			provider: TorrentProviderId;
			fallbackEnabled: boolean;
			apiKey?: string;
			clearApiKey?: boolean;
		}) => input,
	)
	.handler(async ({ data }): Promise<TorrentProviderConfig> => {
		const response = await fetch(`${getApiUrl()}/torrent/provider/config`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(data),
		});
		const body = await response.json();
		if (!response.ok || !body.ok)
			throw new Error(body.error || `HTTP ${response.status}`);
		return body.data;
	});

export const testNekoBtConnectionFn = createServerFn({ method: "POST" })
	.inputValidator((input: { apiKey?: string }) => input)
	.handler(
		async ({
			data,
		}): Promise<{ ok: boolean; code: string; message: string }> => {
			const response = await fetch(`${getApiUrl()}/torrent/provider/test`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(data),
			});
			const body = await response.json();
			return {
				ok: response.ok && body.ok,
				code: body.code,
				message: body.message || body.error,
			};
		},
	);
