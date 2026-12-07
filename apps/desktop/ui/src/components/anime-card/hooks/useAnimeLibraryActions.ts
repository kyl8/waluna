import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import {
	useLibraryAnime,
	usePatchLibraryAnime,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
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
								? "Adicionado aos planejados"
								: "Removido dos planejados",
						),
					onError: () => toast.error("Não foi possível atualizar a lista"),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, status: "planned" },
			{
				onSuccess: () => toast.success("Adicionado aos planejados"),
				onError: () => toast.error("Não foi possível adicionar à lista"),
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
								? "Adicionado aos favoritos"
								: "Removido dos favoritos",
						),
					onError: () => toast.error("Não foi possível atualizar favoritos"),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, favorite: true, status: "favorite" },
			{
				onSuccess: () => toast.success("Adicionado aos favoritos"),
				onError: () => toast.error("Não foi possível adicionar aos favoritos"),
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
