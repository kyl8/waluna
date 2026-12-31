import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface OstTrack {
	kid: string;
	title: string;
	singers: string[];
	artistDisplay: string;
	songType: "OP" | "ED" | "IN" | "OST" | string;
	songOrder: number | null;
	badge: string;
	durationSec: number;
	mediafile: string;
	hardsubFile: string | null;
	hasVideo: boolean;
	mediaIsVideo: boolean;
	previewUrl?: string | null;
	version: string | null;
	cached: boolean;
	streamUrl: string;
}

export interface OstAnimeData {
	animeId: number;
	source: string;
	enabled: boolean;
	stale: boolean;
	openings: OstTrack[];
	endings: OstTrack[];
	inserts: OstTrack[];
	totalTracks: number;
}

export interface OstCacheStats {
	totalBytes: number;
	trackCount: number;
	maxMb: number;
}

export interface OstLyricSyllable {
	text: string;
	startSec: number;
	endSec: number;
}

export interface OstLyricLine {
	startSec: number;
	endSec: number;
	text: string;
	syllables: OstLyricSyllable[];
}

export interface AnimeOstParams {
	animeId: number;
	romaji?: string | null;
	english?: string | null;
	native?: string | null;
}

export const getAnimeSoundtracksFn = createServerFn({ method: "GET" })
	.inputValidator((params: AnimeOstParams) => params)
	.handler(async ({ data }): Promise<{ ok: boolean; data: OstAnimeData }> => {
		const params = new URLSearchParams();
		if (data.romaji?.trim()) params.set("romaji", data.romaji.trim());
		if (data.english?.trim()) params.set("english", data.english.trim());
		if (data.native?.trim()) params.set("native", data.native.trim());
		const qs = params.toString();
		const url = `${getApiUrl()}/api/v1/ost/anime/${encodeURIComponent(String(data.animeId))}${qs ? `?${qs}` : ""}`;
		const res = await fetch(url);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	});

export const getOstCacheStatsFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<{ ok: boolean; data: OstCacheStats }> => {
		const res = await fetch(`${getApiUrl()}/api/v1/ost/cache/stats`);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	},
);

export const clearOstCacheFn = createServerFn({ method: "POST" }).handler(
	async (): Promise<{
		ok: boolean;
		data?: { removedTracks: number; freedBytes: number };
		error?: string;
	}> => {
		const res = await fetch(`${getApiUrl()}/api/v1/ost/cache`, {
			method: "DELETE",
		});
		const payload = await res.json();
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	},
);

export const getOstLyricsFn = createServerFn({ method: "GET" })
	.inputValidator((kid: string) => kid)
	.handler(async ({ data }): Promise<{ ok: boolean; data: OstLyricLine[] }> => {
		const res = await fetch(
			`${getApiUrl()}/api/v1/ost/lyrics/${encodeURIComponent(data)}`,
		);
		if (!res.ok) return { ok: false, data: [] };
		return await res.json();
	});

export function buildOstStreamUrl(
	kid: string,
	options?: { hardsub?: boolean; raw?: boolean },
): string {
	const base = `${getApiUrl()}/api/v1/ost/stream/${encodeURIComponent(kid)}`;
	if (options?.raw) return `${base}?raw=1`;
	if (options?.hardsub) return `${base}?hardsub=1`;
	return base;
}
