import { useEffect, useMemo, useState } from "react";
import { requestPauseOstPlayer } from "@/features/ost/context/ost-player-context";
import { useAnimeDetails } from "@/hooks/useAnimeDetails";
import { useAnimeEpisodes } from "@/hooks/useAnimeEpisodes";
import { useAnimeSoundtracks } from "@/hooks/useOst";
import { useActiveProfile } from "@/hooks/useProfiles";
import { useI18n } from "@/lib/i18n";
import {
	hasLocalizedAnimeMetadata,
	normalizeAnimeData,
	normalizeEpisodes,
} from "@/server/anime-adapter";
import { rustFetch as fetch, getApiUrl } from "@/server/utils";
import { useInfoLibraryActions } from "./hooks/useInfoLibraryActions";
import { useInfoSettings } from "./hooks/useInfoSettings";
import { InfoHero } from "./sub/InfoHero";
import { InfoModals } from "./sub/InfoModals";
import { InfoTabPanel } from "./sub/InfoTabPanel";
import { InfoTabs } from "./sub/InfoTabs";
import type {
	AnimeDetailsProps,
	InfoEpisode,
	InfoTab,
} from "./types/info.types";
import { extractYouTubeId, heroImageOf } from "./utils/info-utils";
export function AnimeDetails({
	id,
	apiResponse,
	apiEpisodes,
	apiEpisodesLoading = false,
	initialOstData = null,
}: AnimeDetailsProps) {
	const { source } = useMemo(
		() => ({ source: apiResponse?.source?.primary || "anilist" }),
		[apiResponse],
	);
	const isExternal = source !== "anilist";
	const { data: activeProfile } = useActiveProfile();
	const { t, locale: uiLocale } = useI18n();
	const locale = uiLocale || activeProfile?.preferences.language || "pt-BR";
	const initialDetails = useMemo(() => {
		if (isExternal) return apiResponse;
		return hasLocalizedAnimeMetadata(normalizeAnimeData(apiResponse), locale)
			? apiResponse
			: undefined;
	}, [apiResponse, isExternal, locale]);
	const details = useAnimeDetails(
		id,
		source,
		initialDetails,
		!isExternal,
		locale,
	);
	const anime = useMemo(
		() => normalizeAnimeData(details.data || apiResponse),
		[details.data, apiResponse],
	);
	const {
		data: episodesData,
		isLoading: loadingEpisodes,
		getThumbnail,
	} = useAnimeEpisodes(anime.id, source, !isExternal);
	const episodes = normalizeEpisodes(apiEpisodes || episodesData);
	const episodesLoading = isExternal ? apiEpisodesLoading : loadingEpisodes;
	const settings = useInfoSettings();
	const ostAnimeId = anime.ids?.anilist || Number(anime.id) || 0;
	const { data: queriedOstData } = useAnimeSoundtracks(
		{
			animeId: ostAnimeId,
			romaji: anime.titles?.romaji || anime.romajiTitle || anime.title,
			english: anime.titles?.english,
			native: anime.titles?.native,
		},
		settings.ost.enableOstPlayer && ostAnimeId > 0,
	);
	const ostData = queriedOstData ?? initialOstData;
	const showSoundtrackTab = Boolean(
		settings.ost.enableOstPlayer &&
			ostData?.enabled &&
			(ostData.totalTracks ?? 0) > 0,
	);
	const library = useInfoLibraryActions(anime, episodes.length);
	const [activeTab, setActiveTab] = useState<InfoTab>("Episodes");

	useEffect(() => {
		if (activeTab === "Soundtrack" && !showSoundtrackTab) {
			setActiveTab("Episodes");
		}
	}, [activeTab, showSoundtrackTab]);
	const [selectedEpisode, setSelectedEpisode] = useState<InfoEpisode | null>(
		null,
	);
	const [streamingEpisode, setStreamingEpisode] = useState<InfoEpisode | null>(
		null,
	);
	const [synopsisModalOpen, setSynopsisModalOpen] = useState(false);
	const [sortOrder, setSortOrder] = useState<"oldest" | "newest">("oldest");
	const useSeasonGrouping = useMemo(() => {
		if (anime.seasonOptions.length > 1) return true;
		const seenBySeason = new Map<number, Set<number>>();
		for (const ep of episodes) {
			const season = Number(ep.seasonNumber || 1);
			let bucket = seenBySeason.get(season);
			if (!bucket) {
				bucket = new Set();
				seenBySeason.set(season, bucket);
			}
			bucket.add(ep.number);
		}
		if (seenBySeason.size <= 1) return false;
		// Only group into seasons when episode numbers actually reset across seasons
		// (real multi-season shows). Continuous numbering (e.g. 1..500) is a single anime.
		const allNumbers = new Set<number>();
		for (const bucket of seenBySeason.values()) {
			for (const num of bucket) {
				if (allNumbers.has(num)) return true;
				allNumbers.add(num);
			}
		}
		return false;
	}, [anime.seasonOptions.length, episodes]);
	const seasons = useMemo(
		() =>
			useSeasonGrouping
				? [
						...new Set(
							episodes.map((episode) => Number(episode.seasonNumber || 1)),
						),
					].sort((a, b) => a - b)
				: [1],
		[episodes, useSeasonGrouping],
	);
	const [selectedSeason, setSelectedSeason] = useState(1);
	const seasonOptions = useMemo(
		() =>
			seasons.map((number) => ({
				number,
				name:
					anime.seasonOptions.find((season) => season.number === number)
						?.name || t("infoPage.seasonNumber", { number }),
			})),
		[anime.seasonOptions, seasons, t],
	);
	const [currentPage, setCurrentPage] = useState(1);
	const youtubeId =
		anime.trailer?.site === "youtube"
			? anime.trailer.id
			: anime.trailerUrl
				? extractYouTubeId(anime.trailerUrl)
				: null;
	const trailerPreviewsEnabled = settings.playback.trailerPreviews;
	const heroBackgroundImage = heroImageOf(anime);
	const pluginAnime = useMemo(
		() => ({
			title: anime.titles?.display || anime.title,
			romajiTitle: anime.titles?.romaji || anime.romajiTitle,
			englishTitle: anime.titles?.english,
			anilistId: anime.ids?.anilist || anime.id,
			coverImage:
				anime.artwork?.poster ||
				anime.artwork?.coverLarge ||
				anime.artwork?.cover ||
				anime.coverImage,
			bannerImage: anime.artwork?.banner || anime.bannerImage,
			format: anime.format,
			totalEpisodes: anime.episodes,
			trailerUrl: youtubeId
				? `https://www.youtube.com/watch?v=${youtubeId}`
				: anime.trailerUrl,
		}),
		[
			anime.artwork?.banner,
			anime.artwork?.cover,
			anime.artwork?.coverLarge,
			anime.artwork?.poster,
			anime.bannerImage,
			anime.coverImage,
			anime.episodes,
			anime.format,
			anime.id,
			anime.ids?.anilist,
			anime.romajiTitle,
			anime.title,
			anime.titles?.display,
			anime.titles?.english,
			anime.titles?.romaji,
			anime.trailerUrl,
			youtubeId,
		],
	);

	useEffect(() => {
		if (seasons.length > 0 && !seasons.includes(selectedSeason)) {
			setSelectedSeason(seasons[0]);
		}
	}, [seasons, selectedSeason]);

	useEffect(() => {
		if (!pluginAnime.title) return;

		const body = {
			type: "page:changed",
			page: {
				route: `/info/${id}`,
				search: source ? `?source=${source}` : undefined,
				title: t("infoPage.readingAnimeContext", { title: pluginAnime.title }),
				idle: false,
				watching: false,
				changedAt: Date.now(),
			},
			anime: pluginAnime,
			playback: null,
			episode: null,
			stream: null,
		};

		fetch(`${getApiUrl()}/plugins/context/update`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			keepalive: true,
		})
			.then((response) => response.body?.cancel())
			.catch(() => {});
	}, [id, pluginAnime, source, t]);

	const itemsPerPage = "24";
	const openEpisode = (episode: InfoEpisode) => {
		requestPauseOstPlayer();
		if (settings.content.enableStreaming) setStreamingEpisode(episode);
		else setSelectedEpisode(episode);
	};
	const playFirstEpisode = () => {
		if (episodes.length > 0) openEpisode(episodes[0]);
	};
	const toggleSort = () => {
		setSortOrder((prev) => (prev === "oldest" ? "newest" : "oldest"));
		setCurrentPage(1);
	};

	return (
		<>
			<div className="bg-background text-foreground font-sans transition-colors duration-300 pb-8">
				<InfoHero
					anime={anime}
					canPlay={episodes.length > 0}
					episodeCount={episodes.length}
					heroBackgroundImage={heroBackgroundImage}
					trailerId={youtubeId || undefined}
					trailerPreviewsEnabled={trailerPreviewsEnabled}
					isFavorite={library.isFavorite}
					isPlanned={library.isPlanned}
					libraryPending={library.libraryPending}
					onAddToPlanned={library.addToPlanned}
					onOpenSynopsis={() => setSynopsisModalOpen(true)}
					onPlay={playFirstEpisode}
					onToggleFavorite={library.toggleFavorite}
				/>
				<div className="waluna-page-gutter relative z-20 mx-auto mt-4 w-full max-w-[1800px]">
					<InfoTabs
						activeTab={activeTab}
						showSoundtrack={showSoundtrackTab}
						episodeCount={episodes.length}
						loadingEpisodes={episodesLoading}
						seasonOptions={seasonOptions}
						selectedSeason={selectedSeason}
						sortOrder={sortOrder}
						onSeasonChange={(season) => {
							setSelectedSeason(season);
							setCurrentPage(1);
						}}
						onSortToggle={toggleSort}
						onTabChange={setActiveTab}
					/>
					<InfoTabPanel
						activeTab={activeTab}
						anime={anime}
						currentPage={currentPage}
						episodes={episodes}
						getThumbnail={getThumbnail}
						itemsPerPage={itemsPerPage}
						libraryEntry={library.libraryEntry}
						loadingEpisodes={episodesLoading}
						ostData={ostData}
						selectedSeason={selectedSeason}
						sortOrder={sortOrder}
						onPlay={openEpisode}
						setCurrentPage={setCurrentPage}
					/>
				</div>
			</div>
			<InfoModals
				anime={anime}
				heroBackgroundImage={heroBackgroundImage}
				infoSource={source}
				selectedEpisode={selectedEpisode}
				streamingEpisode={streamingEpisode}
				synopsisModalOpen={synopsisModalOpen}
				onSelectedEpisodeChange={setSelectedEpisode}
				onStreamingEpisodeChange={setStreamingEpisode}
				onSynopsisOpenChange={setSynopsisModalOpen}
			/>
		</>
	);
}
