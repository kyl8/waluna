import { toast } from "sonner";
import {
	useLibraryAnime,
	usePatchLibraryAnime,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
import { useI18n } from "@/lib/i18n";
import type { InfoAnime } from "../types/info.types";

export function useInfoLibraryActions(anime: InfoAnime, totalEpisodes: number) {
	const { t } = useI18n();
	const numericAnimeId = Number(anime.id);
	const libraryAnime = useLibraryAnime(anime.id);
	const upsertLibraryAnime = useUpsertLibraryAnime();
	const patchLibraryAnime = usePatchLibraryAnime();
	const isFavorite = Boolean(
		libraryAnime.data?.favorite || libraryAnime.data?.status === "favorite",
	);
	const isPlanned = libraryAnime.data?.status === "planned";
	const libraryPending =
		upsertLibraryAnime.isPending || patchLibraryAnime.isPending;
	const libraryPayload = {
		anilistId: numericAnimeId,
		title: anime.titles?.display || anime.title,
		poster: anime.artwork?.poster || anime.coverImage || "",
		banner: anime.artwork?.banner || anime.bannerImage || undefined,
		totalEpisodes: totalEpisodes || undefined,
	};

	const toggleFavorite = () => {
		if (!Number.isFinite(numericAnimeId)) return;
		const nextFavorite = !isFavorite;
		if (!libraryAnime.data) {
			upsertLibraryAnime.mutate(
				{ ...libraryPayload, favorite: true, status: "favorite" },
				{
					onSuccess: () => toast.success(t("infoPage.toast.addedFavorite")),
					onError: () => toast.error(t("infoPage.toast.addFavoriteError")),
				},
			);
			return;
		}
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
							? t("infoPage.toast.addedFavorite")
							: t("infoPage.toast.removedFavorite"),
					),
				onError: () => toast.error(t("infoPage.toast.updateFavoriteError")),
			},
		);
	};

	const addToPlanned = () => {
		if (!Number.isFinite(numericAnimeId)) return;
		if (isPlanned) {
			toast.message(t("infoPage.toast.alreadyPlanned"));
			return;
		}
		if (libraryAnime.data) {
			patchLibraryAnime.mutate(
				{ id: numericAnimeId, status: "planned" },
				{
					onSuccess: () => toast.success(t("infoPage.toast.addedPlanned")),
					onError: () => toast.error(t("infoPage.toast.updateListError")),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, status: "planned" },
			{
				onSuccess: () => toast.success(t("infoPage.toast.addedPlanned")),
				onError: () => toast.error(t("infoPage.toast.addListError")),
			},
		);
	};

	return {
		addToPlanned,
		isFavorite,
		isPlanned,
		libraryEntry: libraryAnime.data,
		libraryPending,
		toggleFavorite,
	};
}
