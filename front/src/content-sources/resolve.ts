import type {
	AnimeDetailsResponse,
	AnimeEpisodesResponse,
} from "@/server/anime";
import type { JsonObject } from "@/server/json";
import { getContentSource } from "./contentSourceRegistry";
import { contentSourceContext } from "./context";
import { loadExternalResult } from "./navigation";
import type { EpisodePayload, InfoPayload } from "./types";

export interface ExternalDetailsData {
	details: AnimeDetailsResponse;
	contentInfo: InfoPayload;
	episodes?: AnimeEpisodesResponse;
}

export async function resolveExternalDetails(
	sourceId: string,
	id: string,
): Promise<ExternalDetailsData> {
	const source = await getContentSource(sourceId);
	if (!source) throw new Error(`Source externa '${sourceId}' nao encontrada.`);
	const result = loadExternalResult(sourceId, id);
	if (!result)
		throw new Error("Resultado externo expirou. Pesquise novamente.");

	const info = await source.getInfo(result, contentSourceContext);
	return { details: toDetailsResponse(sourceId, info), contentInfo: info };
}

export async function resolveExternalEpisodes(
	sourceId: string,
	info: InfoPayload,
): Promise<AnimeEpisodesResponse> {
	const source = await getContentSource(sourceId);
	if (!source) throw new Error(`Source externa '${sourceId}' nao encontrada.`);
	const episodes = source.getEpisodes
		? await source.getEpisodes(info, contentSourceContext)
		: [];
	return {
		ok: true,
		count: episodes.length,
		data: episodes.map(toEpisode),
	};
}

function toDetailsResponse(
	sourceId: string,
	info: InfoPayload,
): AnimeDetailsResponse {
	return {
		ok: true,
		source: { primary: sourceId, strategy: "detail" },
		data: {
			id: info.id,
			title: info.title,
			title_english: info.originalTitle,
			title_synonyms: info.searchAliases,
			titles: { display: info.title, romaji: info.originalTitle },
			coverImage: { large: info.poster },
			bannerImage: info.banner,
			logo: info.logo,
			artwork: { poster: info.poster, banner: info.banner, logo: info.logo },
			description: info.description,
			synopsis: info.description,
			year: info.year,
			status: info.status,
			type: info.type,
			format: info.type,
			episodes: info.episodesCount,
			duration: info.duration,
			seasonOptions: info.seasons,
			genres: info.genres,
			studios: info.studios?.map((name) => ({ name })),
			producers: info.producers?.map((name) => ({ name })),
			characters: {
				edges: (info.cast || []).map((person, index) => ({
					role: person.role || "Cast",
					node: {
						id: person.id || index + 1,
						name: { full: person.name },
						image: { large: person.image || "" },
					},
				})),
			},
			staff: {
				edges: (info.staff || []).map((person, index) => ({
					role: person.role || "Crew",
					node: {
						id: person.id || index + 1,
						name: { full: person.name },
						image: { large: person.image || "" },
					},
				})),
			},
			countryOfOrigin: info.country,
			source: sourceId,
			mappings: { themoviedb_id: tmdbIdOf(info.raw) },
			externalSourcePayload:
				info.raw && typeof info.raw === "object" && !Array.isArray(info.raw)
					? (info.raw as JsonObject)
					: undefined,
		},
	};
}

function tmdbIdOf(raw: unknown) {
	if (!raw || typeof raw !== "object") return undefined;
	const tmdb = (raw as Record<string, unknown>).tmdb;
	if (!tmdb || typeof tmdb !== "object") return undefined;
	const id = (tmdb as Record<string, unknown>).id;
	return typeof id === "number" ? `tv/${id}` : undefined;
}

function toEpisode(ep: EpisodePayload) {
	return {
		id: ep.id,
		uid: ep.externalId || ep.id,
		externalId: ep.externalId,
		absoluteNumber: ep.number,
		number: ep.number,
		season: ep.seasonNumber || 1,
		seasonNumber: ep.seasonNumber || 1,
		title: ep.title || `Episodio ${ep.number}`,
		overview: ep.description || "",
		image: ep.thumbnail || "",
		airDate: ep.airDate || "",
		runtime: Number.parseInt(ep.duration || "0", 10) || 0,
		isAired: true,
		raw: ep.raw,
	};
}
