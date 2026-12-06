import { useMemo } from "react";

interface UseWatchSourceInfoArgs {
	anime?: { id?: string | number; title?: string; romajiTitle?: string } | null;
	id: string;
	isTorrent: boolean;
	searchAnimeId?: string;
	searchAnimeTitle?: string;
	searchAnimeRomajiTitle?: string;
	torrentTitle?: string;
}

export function useWatchSourceInfo({
	anime,
	id,
	isTorrent,
	searchAnimeId,
	searchAnimeTitle,
	searchAnimeRomajiTitle,
	torrentTitle,
}: UseWatchSourceInfoArgs) {
	const sourceAnimeTitle = useMemo(
		() =>
			anime?.title ||
			searchAnimeTitle ||
			searchAnimeRomajiTitle ||
			torrentTitle,
		[anime?.title, searchAnimeRomajiTitle, searchAnimeTitle, torrentTitle],
	);
	const sourceAnimeRomajiTitle = useMemo(
		() =>
			anime?.romajiTitle ||
			searchAnimeRomajiTitle ||
			searchAnimeTitle ||
			sourceAnimeTitle,
		[
			anime?.romajiTitle,
			searchAnimeRomajiTitle,
			searchAnimeTitle,
			sourceAnimeTitle,
		],
	);
	const sourceAnimeId = useMemo(
		() => searchAnimeId || (!isTorrent ? String(anime?.id || id) : ""),
		[anime?.id, id, isTorrent, searchAnimeId],
	);
	const numericSourceAnimeId = Number(sourceAnimeId);

	return {
		canOpenTorrentPicker:
			isTorrent && Boolean(sourceAnimeId && sourceAnimeTitle),
		canUseResumeLibrary:
			Number.isFinite(numericSourceAnimeId) && numericSourceAnimeId > 0,
		numericSourceAnimeId,
		sourceAnimeId,
		sourceAnimeRomajiTitle,
		sourceAnimeTitle,
	};
}
