import { createServerFn } from "./client-fn";
import type { SerializableRecord } from "./sources";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface SourceEpisodeItem {
	id?: string | number;
	number: number;
	title: string;
	url?: string;
	path?: string;
	poster?: string;
	description?: string;
	duration?: string;
	airDate?: string;
	season?: number;
	isDirectory?: boolean;
	raw?: SerializableRecord;
}

export interface SourceEpisodesResponse {
	ok: boolean;
	source: string;
	animeTitle: string;
	count: number;
	episodes: SourceEpisodeItem[];
	error?: string;
	code?: string;
}

export interface ResolveAnimeStreamResponse {
	ok: boolean;
	url?: string;
	streamType?: string;
	qualities?: Record<string, string>;
	streams?: SourceStreamItem[];
	subtitles?: SourceSubtitleItem[];
	error?: string;
	code?: string;
}

interface SourceSubtitleItem {
	id?: string;
	url?: string;
	src?: string;
	label?: string;
	language?: string;
	lang?: string;
	title?: string;
}

interface SourceStreamItem {
	id?: string;
	url: string;
	streamType?: string;
	quality?: string;
	resolution?: string;
	title?: string;
	subtitles?: SourceSubtitleItem[];
}

type AudioPreference = "sub" | "dub" | "auto";

const SOURCE_EPISODES_TIMEOUT_MS = 30_000;
const SOURCE_STREAM_TIMEOUT_MS = 45_000;

function timeoutSignal(timeoutMs: number): AbortSignal | undefined {
	if (typeof AbortSignal === "undefined") return undefined;
	const abortSignal = AbortSignal as typeof AbortSignal & {
		timeout?: (milliseconds: number) => AbortSignal;
	};
	if (typeof abortSignal.timeout === "function")
		return abortSignal.timeout(timeoutMs);
	const controller = new AbortController();
	setTimeout(() => controller.abort(), timeoutMs);
	return controller.signal;
}

function timeoutAwareMessage(err: unknown, fallback: string): string {
	if (
		err instanceof Error &&
		(err.name === "AbortError" || err.name === "TimeoutError")
	) {
		return "Tempo esgotado. Verifique se o Waluna Desktop continua aberto e tente novamente.";
	}
	return err instanceof Error ? err.message : fallback;
}

function sourceContext(
	animeTitle: string,
	aliases: string[],
	episodeNumber?: number | string,
	audioPreference: AudioPreference = "auto",
	anilistId?: number,
) {
	const titles = [animeTitle, ...aliases].filter(Boolean);
	return {
		titles: [...new Set(titles)],
		aliases: [...new Set(aliases.filter(Boolean))],
		episode: episodeNumber === undefined ? undefined : Number(episodeNumber),
		audioPreference,
		anilistId: anilistId || undefined,
	};
}

export const getSourceEpisodesFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: {
			source: string;
			animeTitle: string;
			aliases?: string[];
			audioPreference?: AudioPreference;
			anime?: Record<string, unknown>;
			anilistId?: number;
		}) => params,
	)
	.handler(async ({ data }): Promise<SourceEpisodesResponse> => {
		const {
			source,
			animeTitle,
			aliases = [],
			audioPreference = "auto",
			anime,
			anilistId,
		} = data;

		try {
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(source)}/episodes`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					signal: timeoutSignal(SOURCE_EPISODES_TIMEOUT_MS),
					body: JSON.stringify({
						animeTitle,
						anime,
						aliases,
						context: {
							...sourceContext(
								animeTitle,
								aliases,
								undefined,
								audioPreference,
								anilistId,
							),
							extra: { browseMode: true },
						},
					}),
				},
			);

			const payload = (await res
				.json()
				.catch(() => null)) as SourceEpisodesResponse | null;
			if (!res.ok) {
				return payload && typeof payload === "object"
					? {
							...payload,
							ok: false,
							source: payload.source || source,
							animeTitle: payload.animeTitle || animeTitle,
							count: payload.count ?? 0,
							episodes: Array.isArray(payload.episodes) ? payload.episodes : [],
							error: payload.error || `HTTP ${res.status}`,
						}
					: {
							ok: false,
							source,
							animeTitle,
							count: 0,
							episodes: [],
							error: `HTTP ${res.status}`,
						};
			}
			return (
				payload ?? {
					ok: false,
					source,
					animeTitle,
					count: 0,
					episodes: [],
					error: "Resposta vazia da source",
				}
			);
		} catch (err: unknown) {
			const message = timeoutAwareMessage(
				err,
				"Não foi possível carregar episódios. Verifique se o Waluna Desktop continua aberto e tente novamente.",
			);
			console.error("Erro getSourceEpisodesFn:", err);
			return {
				ok: false,
				source,
				animeTitle,
				count: 0,
				episodes: [],
				error: message,
			};
		}
	});

export const resolveAnimeStreamFn = createServerFn({ method: "POST" })
	.inputValidator(
		(params: {
			source: string;
			animeTitle: string;
			episodeNumber: number | string;
			aliases?: string[];
			audioPreference?: AudioPreference;
			episode?: SourceEpisodeItem | null;
			anilistId?: number;
			correlationId?: string;
			directPlayback?: boolean;
		}) => params,
	)
	.handler(async ({ data }): Promise<ResolveAnimeStreamResponse> => {
		const {
			source,
			animeTitle,
			episodeNumber,
			aliases = [],
			audioPreference = "auto",
			episode,
			anilistId,
			correlationId,
			directPlayback,
		} = data;

		try {
			const res = await fetch(
				`${getApiUrl()}/sources/${encodeURIComponent(source)}/streams`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					signal: timeoutSignal(SOURCE_STREAM_TIMEOUT_MS),
					body: JSON.stringify({
						animeTitle,
						episodeNumber: Number(episodeNumber),
						episode,
						aliases,
						audioPreference,
						correlationId,
						directPlayback,
						context: sourceContext(
							animeTitle,
							aliases,
							episodeNumber,
							audioPreference,
							anilistId,
						),
					}),
				},
			);

			const payload = (await res
				.json()
				.catch(() => null)) as ResolveAnimeStreamResponse | null;
			if (!res.ok) {
				return payload && typeof payload === "object"
					? {
							...payload,
							ok: false,
							error: payload.error || `HTTP ${res.status}`,
						}
					: { ok: false, error: `HTTP ${res.status}` };
			}
			return payload ?? { ok: false, error: "Resposta vazia da source" };
		} catch (err: unknown) {
			const message = timeoutAwareMessage(
				err,
				"Não foi possível resolver este episódio no Waluna Desktop.",
			);
			console.error("Error resolveAnimeStreamFn:", err);
			return { ok: false, error: message };
		}
	});
