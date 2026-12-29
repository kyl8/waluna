import { Bookmark, Check, Heart, Play } from "lucide-react";
import type { MouseEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
	AnimeCardData,
	NormalizedAnimeCardData,
} from "../types/anime-card.types";

export function PreviewActions({
	anime,
	normalized,
	canUseLibrary,
	isFavorite,
	isPlanned,
	libraryPending,
	onWatch,
	onToggleLiked,
	onToggleSaved,
}: {
	anime: AnimeCardData;
	normalized: NormalizedAnimeCardData;
	canUseLibrary: boolean;
	isFavorite: boolean;
	isPlanned: boolean;
	libraryPending: boolean;
	onWatch: (anime: AnimeCardData) => void;
	onToggleLiked: () => void;
	onToggleSaved: () => void;
}) {
	const { t } = useI18n();
	const stop = (event: MouseEvent<HTMLButtonElement>) =>
		event.stopPropagation();

	return (
		<>
			<button
				type="button"
				onClick={(event) => {
					stop(event);
					onWatch(anime);
				}}
				className="col-span-3 row-start-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 transition-[background-color,transform] hover:bg-zinc-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
				aria-label={t("animeCard.watchNowAria", { title: normalized.title })}
			>
				<Play className="size-3 fill-current" />
				<span>{t("animeCard.watch")}</span>
			</button>
			<button
				type="button"
				onClick={(event) => {
					stop(event);
					onToggleLiked();
				}}
				disabled={libraryPending || !canUseLibrary}
				className="col-start-2 row-start-1 flex size-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/70 disabled:opacity-50"
				aria-label={
					isFavorite
						? t("animeCard.removeFavoritesAria", { title: normalized.title })
						: t("animeCard.addFavoritesAria", { title: normalized.title })
				}
			>
				<Heart
					className={cn("size-3.5", isFavorite && "fill-current text-zinc-100")}
				/>
			</button>
			<button
				type="button"
				onClick={(event) => {
					stop(event);
					onToggleSaved();
				}}
				disabled={libraryPending || !canUseLibrary}
				className="col-start-3 row-start-1 flex size-7 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/70 disabled:opacity-50"
				aria-label={
					isPlanned
						? t("animeCard.removeListAria", { title: normalized.title })
						: t("animeCard.saveListAria", { title: normalized.title })
				}
			>
				{isPlanned ? (
					<Check className="size-3.5 text-zinc-100" />
				) : (
					<Bookmark className="size-3.5" />
				)}
			</button>
		</>
	);
}
