import { useEffect, useMemo, useState } from "react";
import { useTorrentSearch } from "@/hooks/useTorrentSearch";
import type {
	VideoCodecFilter,
	VideoTypeFilter,
} from "../types/episode-source.types";

export function useEpisodeSourceSearch({
	animeTitle,
	animeRomajiTitle,
	episodeNumber,
}: {
	animeTitle: string;
	animeRomajiTitle?: string;
	episodeNumber: number;
}) {
	const preferredTitle = animeRomajiTitle || animeTitle;
	const cleanTitle = preferredTitle
		.replace(/[^a-zA-Z0-9 ]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	const searchTitle = cleanTitle || preferredTitle.trim();
	const [manualQuery, setManualQuery] = useState(searchTitle);
	const [activeQuery, setActiveQuery] = useState(searchTitle);
	const [episodeInput, setEpisodeInput] = useState(String(episodeNumber));
	const [videoTypeFilter, setVideoTypeFilter] =
		useState<VideoTypeFilter>("all");
	const [videoCodecFilter, setVideoCodecFilter] =
		useState<VideoCodecFilter>("all");

	useEffect(() => {
		setManualQuery(searchTitle);
		setActiveQuery(searchTitle);
		setEpisodeInput(String(episodeNumber));
		setVideoTypeFilter("all");
		setVideoCodecFilter("all");
	}, [searchTitle, episodeNumber]);

	useEffect(() => {
		const timeoutId = window.setTimeout(() => {
			const nextQuery = manualQuery.trim();
			setActiveQuery(nextQuery || searchTitle);
		}, 240);
		return () => window.clearTimeout(timeoutId);
	}, [manualQuery, searchTitle]);

	const selectedEpisode = useMemo(() => {
		const parsed = Number.parseInt(episodeInput, 10);
		return Number.isFinite(parsed) && parsed > 0 ? parsed : episodeNumber;
	}, [episodeInput, episodeNumber]);
	const providerQuery =
		`${activeQuery} ${String(selectedEpisode).padStart(2, "0")}`.trim();
	const { data, isLoading, isFetching } = useTorrentSearch({
		query: providerQuery,
		limit: 50,
		videoType:
			videoTypeFilter === "all" ? undefined : [Number(videoTypeFilter)],
		videoCodec:
			videoCodecFilter === "all" ? undefined : [Number(videoCodecFilter)],
		titleHint: cleanTitle,
		episode: selectedEpisode,
	});
	const displayResults = data?.data || [];

	return {
		manualQuery,
		episodeInput,
		videoTypeFilter,
		videoCodecFilter,
		provider: data?.provider,
		fallback: data?.fallback,
		selectedEpisode,
		displayResults,
		isLoading,
		isFetching,
		setManualQuery,
		setEpisodeInput,
		setVideoTypeFilter,
		setVideoCodecFilter,
	};
}
