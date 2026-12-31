import { AnimeOstTab } from "@/features/ost/components/AnimeOstTab";
import type { LibraryAnime } from "@/server/library";
import type { OstAnimeData } from "@/server/ost";
import type { InfoAnime, InfoEpisode, InfoTab } from "../types/info.types";
import { EpisodesTab } from "./EpisodesTab";
import { MoreLikeThisSection } from "./MoreLikeThisSection";
import { RelationsTab } from "./RelationsTab";

interface InfoTabPanelProps {
	activeTab: InfoTab;
	anime: InfoAnime;
	currentPage: number;
	episodes: InfoEpisode[];
	getThumbnail: (epNumber: number) => Promise<string | null>;
	itemsPerPage: string;
	libraryEntry?: LibraryAnime | null;
	loadingEpisodes: boolean;
	ostData?: OstAnimeData | null;
	selectedSeason: number;
	sortOrder: "oldest" | "newest";
	onPlay: (episode: InfoEpisode) => void;
	setCurrentPage: (page: number | ((prev: number) => number)) => void;
}

export function InfoTabPanel({
	activeTab,
	anime,
	currentPage,
	episodes,
	getThumbnail,
	itemsPerPage,
	libraryEntry,
	loadingEpisodes,
	ostData,
	selectedSeason,
	sortOrder,
	onPlay,
	setCurrentPage,
}: InfoTabPanelProps) {
	if (activeTab === "Soundtrack" && ostData && ostData.totalTracks > 0) {
		const fallbackImage =
			anime.artwork?.banner ||
			anime.bannerImage ||
			anime.artwork?.poster ||
			anime.artwork?.coverLarge ||
			anime.coverImage ||
			undefined;
		return (
			<AnimeOstTab
				animeId={anime.ids?.anilist || Number(anime.id) || 0}
				animeTitle={anime.titles?.display || anime.title}
				fallbackImage={fallbackImage}
				data={ostData}
			/>
		);
	}
	if (activeTab === "Relations") return <RelationsTab anime={anime} />;
	if (activeTab === "Recommendations")
		return <MoreLikeThisSection animeId={anime.id} />;

	return (
		<EpisodesTab
			anime={anime}
			episodes={episodes}
			loading={loadingEpisodes}
			libraryEntry={libraryEntry}
			selectedSeason={selectedSeason}
			getThumbnail={getThumbnail}
			onPlay={onPlay}
			sortOrder={sortOrder}
			itemsPerPage={itemsPerPage}
			currentPage={currentPage}
			setCurrentPage={setCurrentPage}
		/>
	);
}
