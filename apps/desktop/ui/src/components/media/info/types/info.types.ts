import type { AnimeDetailsResponse } from "@/server/anime";
import type {
	normalizeAnimeData,
	UnifiedEpisode,
} from "@/server/anime-adapter";

export interface AnimeDetailsProps {
	id: string;
	apiResponse: AnimeDetailsResponse;
	apiEpisodes?: import("@/server/anime").AnimeEpisodesResponse;
	apiEpisodesLoading?: boolean;
	initialOstData?: import("@/server/ost").OstAnimeData | null;
}

export type InfoAnime = ReturnType<typeof normalizeAnimeData>;
export type InfoEpisode = UnifiedEpisode;
export type InfoTab = "Episodes" | "Soundtrack" | "Relations" | "Recommendations";

export const infoTabs: InfoTab[] = ["Episodes", "Relations", "Recommendations"];
