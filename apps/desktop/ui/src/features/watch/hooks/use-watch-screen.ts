import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { Episode } from "@/components/player/player-types";
import { resolveNextEpisode } from "@/components/player/utils/next-episode";
import { resolveClearLogo } from "@/lib/artwork";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { getSettings } from "@/lib/settings";
import { usePlayerSession } from "../context/player-session-store";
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
	const { t } = useI18n();
	const navigate = useNavigate();
	const playerSession = usePlayerSession();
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
		sourceEpisode: media.resolvedSourceEpisodeId || search.sourceEpisode,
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
		const nextSearch: WatchSearch = {
			...search,
			ep: episode.number,
			sourceEpisode: nextSourceEpisode,
		};
		if (playerSession && playerSession.mode !== "full") {
			playerSession.updateSessionSearch(nextSearch);
			return;
		}
		playerSession?.updateSessionSearch(nextSearch);
		navigate({
			to: "/watch/$id",
			params: { id: routeId },
			search: nextSearch as never,
			replace: true,
		});
	};
	const openNextEpisode = () => {
		const resolved = resolveNextEpisode(
			media.playerEpisodes,
			media.playerEpisodeIndex,
			{ skipFillers: getSettings().playback.skipFillers },
		);
		if (resolved) openEpisodeSource(resolved.episode);
	};
	const title = media.isTorrent
		? source.sourceAnimeTitle || search.name || t("watch.unknownAnime")
		: media.anime?.title ||
			search.animeTitle ||
			search.name ||
			t("watch.unknownAnime");
	const subtitle = getWatchSubtitle(search, media, t);
	const logo = resolveClearLogo(media.anime?.artwork?.logo, media.anime?.logo);

	return {
		...media,
		...source,
		...resume,
		episodePickerTarget,
		closeEpisodePicker: () => setEpisodePickerTarget(null),
		goBack: () => {
			playerSession?.closeSession({ navigateAway: false });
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
		logo,
	};
}

function getWatchSubtitle(
	search: WatchSearch,
	media: ReturnType<typeof useWatchMediaData>,
	t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
) {
	if (media.isTorrent && media.currentEpData) {
		const title = getLibraryEpisodeTitle(
			media.currentEpData.title,
			media.currentEpData.number,
		);
		return title
			? t("watch.subtitleWithTitle", {
					number: media.currentEpData.number,
					title,
				})
			: t("player.episodes.episodeNumber", {
					number: media.currentEpData.number,
				});
	}
	if (media.isTorrent) {
		return media.torrentSeason
			? `${media.torrentSeason} - ${media.torrentEpisodeTitle}`
			: media.torrentEpisodeTitle;
	}
	const episodeNumber = search.ep || 1;
	const title = getLibraryEpisodeTitle(media.currentEpTitle, episodeNumber);
	return title
		? t("watch.subtitleWithTitle", { number: episodeNumber, title })
		: t("player.episodes.episodeNumber", { number: episodeNumber });
}
