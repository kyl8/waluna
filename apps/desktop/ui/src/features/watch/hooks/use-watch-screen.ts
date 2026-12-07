import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Episode } from "@/components/player/player-types";
import type { WatchSearch } from "../types/watch-types";
import { getLibraryEpisodeTitle } from "../utils/watch-progress-utils";
import { useWatchMediaData } from "./use-watch-media-data";
import { useWatchResume } from "./use-watch-resume";
import { useWatchSourceInfo } from "./use-watch-source-info";

interface UseWatchScreenArgs {
	routeId: string;
	search: WatchSearch;
}

export function useWatchScreen({ routeId, search }: UseWatchScreenArgs) {
	const navigate = useNavigate();
	const [episodePickerTarget, setEpisodePickerTarget] =
		useState<Episode | null>(null);
	const media = useWatchMediaData({
		routeId,
		type: search.type,
		name: search.name,
		fileName: search.fileName,
		streamMode: search.streamMode,
		animeId: search.animeId,
		animeTitle: search.animeTitle,
		animeRomajiTitle: search.animeRomajiTitle,
		aliases: search.aliases,
		source: search.source,
		sourceEpisode: search.sourceEpisode,
		infoSource: search.infoSource,
		ep: search.ep,
		fileIndex: search.fileIndex,
		operationId: search.operationId,
	});
	const source = useWatchSourceInfo({
		anime: media.anime,
		id: routeId,
		isTorrent: media.isTorrent,
		searchAnimeId: search.animeId,
		searchAnimeRomajiTitle: search.animeRomajiTitle,
		searchAnimeTitle: search.animeTitle,
		torrentTitle: media.torrentTitle,
	});
	const resume = useWatchResume({
		anime: media.anime,
		canUseResumeLibrary: source.canUseResumeLibrary,
		currentEpisodeNumber: media.currentEpisodeNumber,
		currentEpData: media.currentEpData,
		currentEpTitle: media.currentEpTitle,
		durationOverride: media.durationOverride,
		playerEpisodesCount: media.playerEpisodes.length,
		sourceAnimeId: source.sourceAnimeId,
		sourceAnimeTitle: source.sourceAnimeTitle,
		sourceId: search.source,
		sourceEpisode: search.sourceEpisode,
	});

	const openEpisodeSource = (episode: Episode) => {
		if (source.canOpenTorrentPicker) {
			setEpisodePickerTarget(episode);
			return;
		}
		let nextSourceEpisode: string | undefined;
		if (episode.sourceEpisode) {
			nextSourceEpisode = JSON.stringify(episode.sourceEpisode);
		} else if (search.sourceEpisode) {
			try {
				const parsed = JSON.parse(search.sourceEpisode) as {
					isDirectory?: boolean;
					parentPath?: string;
					path?: string;
				};
				if (parsed.isDirectory || parsed.parentPath) {
					nextSourceEpisode = JSON.stringify({
						id: parsed.parentPath || parsed.path || "",
						path: parsed.parentPath || parsed.path,
						isDirectory: true,
					});
				}
			} catch {
				nextSourceEpisode = undefined;
			}
		}
		navigate({
			search: {
				...search,
				ep: episode.number,
				sourceEpisode: nextSourceEpisode,
			} as never,
		});
	};
	const openNextEpisode = () => {
		const nextEp = media.playerEpisodes[media.playerEpisodeIndex + 1];
		if (nextEp) openEpisodeSource(nextEp);
	};
	const title = media.isTorrent
		? source.sourceAnimeTitle || search.name || "Unknown Anime"
		: media.anime?.title || search.animeTitle || search.name || "Unknown Anime";
	const subtitle = getWatchSubtitle(search, media);

	return {
		...media,
		...source,
		...resume,
		episodePickerTarget,
		closeEpisodePicker: () => setEpisodePickerTarget(null),
		goBack: () => {
			const infoId = search.animeId || (!media.isTorrent ? routeId : "");
			if (infoId) {
				navigate({
					to: "/info/$id",
					params: { id: String(infoId) },
					search: { source: search.infoSource || "anilist" } as never,
					replace: true,
				});
				return;
			}
			navigate({ to: "/" });
		},
		openEpisodeSource,
		openNextEpisode,
		search,
		subtitle,
		title,
	};
}

function getWatchSubtitle(
	search: WatchSearch,
	media: ReturnType<typeof useWatchMediaData>,
) {
	if (media.isTorrent && media.currentEpData) {
		const title = getLibraryEpisodeTitle(
			media.currentEpData.title,
			media.currentEpData.number,
		);
		return title
			? `Episódio ${media.currentEpData.number} • ${title}`
			: `Episódio ${media.currentEpData.number}`;
	}
	if (media.isTorrent) {
		return media.torrentSeason
			? `${media.torrentSeason} - ${media.torrentEpisodeTitle}`
			: media.torrentEpisodeTitle;
	}
	const episodeNumber = search.ep || 1;
	const title = getLibraryEpisodeTitle(media.currentEpTitle, episodeNumber);
	return title
		? `Episódio ${episodeNumber} • ${title}`
		: `Episódio ${episodeNumber}`;
}
