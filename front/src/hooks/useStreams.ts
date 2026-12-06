import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
	getSourceEpisodesFn,
	resolveAnimeStreamFn,
	type SourceEpisodeItem,
	type SourceEpisodesResponse,
} from "@/server/streams";
import { isDesktopRuntime } from "@/server/utils";

function stableArrayKey(values?: string[]) {
	return (values ?? []).filter(Boolean).join("\u0001");
}

function stableEpisodeKey(episode?: SourceEpisodeItem | null) {
	if (!episode) return null;
	return [
		episode.id ?? "",
		episode.url ?? "",
		episode.path ?? "",
		episode.number ?? "",
		episode.title ?? "",
	].join("\u0001");
}

function stableAnimeKey(anime?: Record<string, unknown>) {
	if (!anime) return null;
	const id = anime.id ?? anime.anilistId ?? anime.malId ?? anime.title;
	return id ? String(id) : JSON.stringify(anime);
}

export function useResolveAnimeStream(
	source?: string,
	animeTitle?: string,
	episodeNumber?: number,
	aliases?: string[],
	audioPreference: "sub" | "dub" | "auto" = "auto",
	episode?: SourceEpisodeItem | null,
	anilistId?: number,
) {
	const directPlayback = isDesktopRuntime();
	const aliasesKey = stableArrayKey(aliases);
	const episodeKey = stableEpisodeKey(episode);
	// When a concrete source episode is already selected, keep the query key
	// independent of late-arriving anime metadata (title/aliases) so resolving
	// canonical details does not mint a second proxy token and restart libmpv.
	const titleIdentity = episodeKey ? "" : (animeTitle ?? "");
	const aliasesIdentity = episodeKey ? "" : aliasesKey;
	const correlationSeed = [
		source ?? "",
		titleIdentity,
		episodeNumber ?? "",
		episodeKey ?? "",
		audioPreference,
		anilistId ?? "",
	].join("\u0001");
	const correlationId = useMemo(
		() =>
			`play_${correlationSeed.length}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
		[correlationSeed],
	);

	const query = useQuery({
		queryKey: [
			"resolve-stream",
			source,
			titleIdentity,
			episodeNumber,
			aliasesIdentity,
			audioPreference,
			episodeKey,
			anilistId,
			directPlayback,
		],
		queryFn: () =>
			resolveAnimeStreamFn({
				data: {
					source: source ?? "",
					animeTitle: animeTitle ?? "",
					episodeNumber: episodeNumber ?? episode?.number ?? 1,
					aliases,
					audioPreference,
					episode,
					anilistId,
					correlationId,
					directPlayback,
				},
			}),
		enabled: !!source && !!animeTitle && (!!episodeNumber || !!episode),
		// Keep the resolved stream stable for the whole playback session. Each resolve
		// mints a NEW server-side proxy token (and a new streamData.url); if the query
		// refetches mid-playback (window refocus, remount) the video src reloads AND
		// the subtitle track URL — built from the previous token — 404s, since the
		// octopus already fetched the old token. The server proxy token lives 6h, so a
		// 30-min client cache is safe and well within TTL. The queryKey still changes
		// per episode/source, so switching episodes re-resolves as expected.
		staleTime: 1000 * 60 * 30,
		gcTime: 1000 * 60 * 60,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
		refetchOnMount: false,
		retry: false,
	});

	return { ...query, correlationId };
}

export function useSourceEpisodes(
	source?: string,
	animeTitle?: string,
	aliases?: string[],
	enabled = true,
	audioPreference: "sub" | "dub" | "auto" = "auto",
	anime?: Record<string, unknown>,
	anilistId?: number,
) {
	const aliasesKey = stableArrayKey(aliases);
	const animeKey = stableAnimeKey(anime);

	return useQuery<SourceEpisodesResponse>({
		queryKey: [
			"source-episodes",
			source,
			animeTitle,
			aliasesKey,
			audioPreference,
			animeKey,
			anilistId,
		],
		queryFn: () =>
			getSourceEpisodesFn({
				data: {
					source: source ?? "",
					animeTitle: animeTitle ?? "",
					aliases,
					audioPreference,
					anime,
					anilistId,
				},
			}),
		enabled: enabled && !!source && !!animeTitle,
		staleTime: 1000 * 60 * 15,
		retry: false,
	});
}
