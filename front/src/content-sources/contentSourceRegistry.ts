import type { JsonObject } from "@/server/json";
import {
	getContentSourceEpisodesFn,
	getContentSourceInfoFn,
	listSourcesFn,
	type SourceInfo,
	searchContentSourceFn,
} from "@/server/sources";
import type { ContentSource, EpisodePayload, InfoPayload } from "./types";

let registryPromise: Promise<ContentSource[]> | null = null;

function record(value: unknown): Record<string, unknown> {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)
		: {};
}

function providerRecord(value: unknown): Record<string, unknown> {
	const wrapped = record(value);
	const nested = record(wrapped.raw);
	return Object.keys(nested).length > 0 ? { ...wrapped, ...nested } : wrapped;
}

function text(value: unknown) {
	return typeof value === "string" && value.trim() ? value : undefined;
}

function remoteSource(source: SourceInfo): ContentSource {
	return {
		id: source.id,
		name: source.name,
		enabled: source.enabled,
		types: ["cartoon", "serie", "movie", "episode"],
		async search(query, ctx) {
			const response = (await searchContentSourceFn({
				data: {
					sourceId: source.id,
					query,
					limit: 20,
				},
			})) as { ok?: boolean; data?: unknown[]; error?: string };
			if (!response.ok)
				throw new Error(response.error || `${source.name} search failed`);
			return (response.data || []).map((value, index) => {
				const item = record(value);
				const raw = providerRecord(item.raw);
				const tmdb = record(raw.tmdbSearch);
				const externalId =
					text(item.id) || text(item.url) || `${query}-${index}`;
				return ctx.normalize.searchResult({
					id: `${source.id}:${encodeURIComponent(externalId)}`,
					externalId,
					title: text(item.title) || externalId,
					originalTitle: text(tmdb.original_name),
					type: text(raw.contentType) === "movie" ? "movie" : "cartoon",
					poster: text(item.poster),
					banner: text(tmdb.backdrop_path)
						? `https://image.tmdb.org/t/p/original${tmdb.backdrop_path}`
						: undefined,
					description: text(tmdb.overview),
					year: typeof item.year === "number" ? item.year : undefined,
					sourceId: source.id,
					sourceName: source.name,
					isExternal: true,
					url: text(item.url),
					raw: raw as JsonObject,
				});
			});
		},
		async getInfo(result) {
			const response = (await getContentSourceInfoFn({
				data: {
					sourceId: source.id,
					result: result as unknown as Record<string, unknown>,
				},
			})) as { ok?: boolean; data?: InfoPayload; error?: string };
			if (!response.ok || !response.data)
				throw new Error(response.error || `${source.name} info failed`);
			return response.data;
		},
		async getEpisodes(info, ctx) {
			const response = (await getContentSourceEpisodesFn({
				data: {
					sourceId: source.id,
					info: info as unknown as Record<string, unknown>,
				},
			})) as { ok?: boolean; episodes?: unknown[]; error?: string };
			if (!response.ok)
				throw new Error(response.error || `${source.name} episodes failed`);
			return (response.episodes || []).map((value, index): EpisodePayload => {
				const episode = record(value);
				const raw = providerRecord(episode.raw);
				const tmdb = record(raw.tmdb);
				const number = Number(episode.number ?? index + 1);
				const id = text(episode.id) || `${info.id}:${number}`;
				return ctx.normalize.episode({
					id,
					externalId: id,
					number,
					seasonNumber: Number(episode.season || raw.seasonNumber || 1),
					title: text(episode.title),
					description: text(episode.description) || text(tmdb.overview),
					thumbnail: text(episode.poster) || text(tmdb.still_path),
					duration:
						typeof tmdb.runtime === "number" ? `${tmdb.runtime}m` : undefined,
					airDate: text(episode.airDate),
					sourceId: source.id,
					raw: raw as JsonObject,
				});
			});
		},
	};
}

export async function getExternalContentSources() {
	registryPromise ??= listSourcesFn().then((response) =>
		(response.data || [])
			.filter((source) => source.enabled && source.content_source)
			.map(remoteSource),
	);
	return registryPromise;
}

export async function getContentSource(id: string) {
	return (await getExternalContentSources()).find((source) => source.id === id);
}
