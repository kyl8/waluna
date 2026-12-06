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
	loadingEpisodes: boolean;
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
	loadingEpisodes,
	selectedSeason,
	sortOrder,
	onPlay,
	setCurrentPage,
}: InfoTabPanelProps) {
	if (activeTab === "Relations") return <RelationsTab anime={anime} />;
	if (activeTab === "Recommendations")
		return <MoreLikeThisSection animeId={anime.id} />;

	return (
		<EpisodesTab
			episodes={episodes}
			loading={loadingEpisodes}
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
