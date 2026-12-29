import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
	useLibraryAnime,
	usePatchLibraryAnime,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
import { t } from "@/lib/i18n";
import type { NormalizedAnimeCardData } from "../types/anime-card.types";
import { parseEpisodeCount } from "../utils/anime-card-utils";

export function useAnimeLibraryActions(
	normalized: NormalizedAnimeCardData,
	isVisible: boolean,
) {
	const numericAnimeId = Number(normalized.id);
	const canUseLibrary = Number.isFinite(numericAnimeId) && numericAnimeId > 0;
	const libraryAnime = useLibraryAnime(
		numericAnimeId,
		canUseLibrary && isVisible,
	);
	const upsertLibraryAnime = useUpsertLibraryAnime();
	const patchLibraryAnime = usePatchLibraryAnime();
	const isFavorite = Boolean(
		libraryAnime.data?.favorite || libraryAnime.data?.status === "favorite",
	);
	const isPlanned = libraryAnime.data?.status === "planned";
	const libraryPending =
		upsertLibraryAnime.isPending || patchLibraryAnime.isPending;

	const libraryPayload = useMemo(
		() => ({
			anilistId: numericAnimeId,
			title: normalized.title,
			poster: normalized.cover || normalized.banner || "",
			banner: normalized.banner || normalized.cover || undefined,
			totalEpisodes: parseEpisodeCount(normalized.episodesLabel),
		}),
		[
			normalized.banner,
			normalized.cover,
			normalized.episodesLabel,
			normalized.title,
			numericAnimeId,
		],
	);

	const toggleSaved = useCallback(() => {
		if (!canUseLibrary) return;
		const nextPlanned = !isPlanned;
		if (libraryAnime.data) {
			patchLibraryAnime.mutate(
				{
					id: numericAnimeId,
					status: nextPlanned
						? "planned"
						: isFavorite
							? "favorite"
							: libraryAnime.data.status === "planned"
								? "watching"
								: libraryAnime.data.status,
				},
				{
					onSuccess: () =>
						toast.success(
							nextPlanned
								? t("animeCard.addedPlanned")
								: t("animeCard.removedPlanned"),
						),
					onError: () => toast.error(t("animeCard.updateListError")),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, status: "planned" },
			{
				onSuccess: () => toast.success(t("animeCard.addedPlanned")),
				onError: () => toast.error(t("animeCard.addListError")),
			},
		);
	}, [
		canUseLibrary,
		isFavorite,
		isPlanned,
		libraryAnime.data,
		libraryPayload,
		numericAnimeId,
		patchLibraryAnime,
		upsertLibraryAnime,
	]);

	const toggleLiked = useCallback(() => {
		if (!canUseLibrary) return;
		const nextFavorite = !isFavorite;
		if (libraryAnime.data) {
			patchLibraryAnime.mutate(
				{
					id: numericAnimeId,
					favorite: nextFavorite,
					status: nextFavorite
						? "favorite"
						: isPlanned
							? "planned"
							: libraryAnime.data.status === "favorite"
								? "watching"
								: libraryAnime.data.status,
				},
				{
					onSuccess: () =>
						toast.success(
							nextFavorite
								? t("animeCard.addedFavorites")
								: t("animeCard.removedFavorites"),
						),
					onError: () => toast.error(t("animeCard.updateFavoritesError")),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, favorite: true, status: "favorite" },
			{
				onSuccess: () => toast.success(t("animeCard.addedFavorites")),
				onError: () => toast.error(t("animeCard.addedFavoritesError")),
			},
		);
	}, [
		canUseLibrary,
		isFavorite,
		isPlanned,
		libraryAnime.data,
		libraryPayload,
		numericAnimeId,
		patchLibraryAnime,
		upsertLibraryAnime,
	]);

	return {
		canUseLibrary,
		isFavorite,
		isPlanned,
		libraryPending,
		toggleLiked,
		toggleSaved,
	};
}
