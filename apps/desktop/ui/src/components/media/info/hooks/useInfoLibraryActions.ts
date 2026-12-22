import { toast } from "sonner";
import {
	useLibraryAnime,
	usePatchLibraryAnime,
	useUpsertLibraryAnime,
} from "@/hooks/useLibrary";
import type { InfoAnime } from "../types/info.types";

export function useInfoLibraryActions(anime: InfoAnime, totalEpisodes: number) {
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
					onSuccess: () => toast.success("Adicionado aos favoritos"),
					onError: () =>
						toast.error("Não foi possível adicionar aos favoritos"),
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
							? "Adicionado aos favoritos"
							: "Removido dos favoritos",
					),
				onError: () => toast.error("Não foi possível atualizar favoritos"),
			},
		);
	};

	const addToPlanned = () => {
		if (!Number.isFinite(numericAnimeId)) return;
		if (isPlanned) {
			toast.message("Já está nos planejados");
			return;
		}
		if (libraryAnime.data) {
			patchLibraryAnime.mutate(
				{ id: numericAnimeId, status: "planned" },
				{
					onSuccess: () => toast.success("Adicionado à lista planejada"),
					onError: () => toast.error("Não foi possível atualizar a lista"),
				},
			);
			return;
		}
		upsertLibraryAnime.mutate(
			{ ...libraryPayload, status: "planned" },
			{
				onSuccess: () => toast.success("Adicionado à lista planejada"),
				onError: () => toast.error("Não foi possível adicionar à lista"),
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
