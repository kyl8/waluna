import type { JsonValue } from "@/server/json";

type ContentType = "anime" | "cartoon" | "movie" | "serie" | "episode";
interface ContentPerson {
	id?: number;
	name: string;
	role: string;
	image?: string;
}
interface ContentSeason {
	number: number;
	name: string;
	episodesCount?: number;
	poster?: string;
}
export interface SearchResult {
	id: string;
	title: string;
	originalTitle?: string;
	type: ContentType;
	poster?: string;
	banner?: string;
	logo?: string;
	description?: string;
	year?: number;
	season?: string;
	episodesCount?: number;
	genres?: string[];
	sourceId: string;
	sourceName: string;
	isExternal: boolean;
	externalId?: string;
	url?: string;
	raw?: JsonValue;
}
export interface InfoPayload extends Omit<SearchResult, "type"> {
	type: Exclude<ContentType, "episode">;
	status?: string;
	duration?: string;
	searchAliases?: string[];
	studios?: string[];
	producers?: string[];
	creators?: string[];
	networks?: string[];
	country?: string;
	cast?: ContentPerson[];
	staff?: ContentPerson[];
	seasons?: ContentSeason[];
}
export interface EpisodePayload {
	id: string;
	number: number;
	seasonNumber?: number;
	title?: string;
	description?: string;
	thumbnail?: string;
	duration?: string;
	airDate?: string;
	sourceId: string;
	externalId?: string;
	raw?: JsonValue;
}
export interface SourceContext {
	logger: Pick<Console, "info" | "warn" | "error">;
	normalize: {
		searchResult: (data: Partial<SearchResult>) => SearchResult;
		info: (data: Partial<InfoPayload>) => InfoPayload;
		episode: (data: Partial<EpisodePayload>) => EpisodePayload;
	};
}
export interface ContentSource {
	id: string;
	name: string;
	enabled: boolean;
	types: ContentType[];
	search: (query: string, ctx: SourceContext) => Promise<SearchResult[]>;
	getInfo: (result: SearchResult, ctx: SourceContext) => Promise<InfoPayload>;
	getEpisodes?: (
		info: InfoPayload,
		ctx: SourceContext,
	) => Promise<EpisodePayload[]>;
}
