import { CalendarDays, Star } from "lucide-react";
import { Tooltip } from "radix-ui";
import { resolveGenreIcon, selectInformativeGenres } from "@/lib/genre-icons";
import { translateGenre, useI18n } from "@/lib/i18n";
import type {
	AnimeCardData,
	NormalizedAnimeCardData,
} from "../types/anime-card.types";
import { PreviewActions } from "./PreviewActions";
import { PreviewBodyFrame } from "./PreviewBodySkeleton";

interface PreviewBodyProps {
	anime: AnimeCardData;
	normalized: NormalizedAnimeCardData;
	canUseLibrary: boolean;
	isFavorite: boolean;
	isPlanned: boolean;
	libraryPending: boolean;
	onWatch: (anime: AnimeCardData) => void;
	onToggleLiked: () => void;
	onToggleSaved: () => void;
}

export function PreviewBody({ normalized, ...actions }: PreviewBodyProps) {
	const { t, locale } = useI18n();
	const informativeGenres = selectInformativeGenres(normalized.genres, 3);
	const hasScore = Boolean(normalized.scoreLabel);
	const year = normalized.yearLabel;
	const hasGenres = informativeGenres.length > 0;

	return (
		<PreviewBodyFrame>
			<div className="waluna-overlay-font grid h-full grid-cols-[minmax(0,1fr)_auto_auto] grid-rows-[auto_1fr_auto] items-center gap-x-2 gap-y-1">
				<h3
					className="col-start-1 row-start-1 truncate text-[14px] font-semibold tracking-[-0.015em] text-zinc-50"
					title={normalized.title}
				>
					{normalized.title}
				</h3>

				<div className="col-span-3 row-start-2 flex min-h-5 items-center justify-center gap-3 text-xs font-medium tabular-nums text-zinc-400">
					{hasScore && (
						<span
							className="inline-flex shrink-0 items-center gap-1 font-semibold text-zinc-200"
							title={t("animeCard.scoreTitle", {
								score: normalized.scoreLabel,
							})}
						>
							<Star
								className="size-3 fill-amber-400 text-amber-400"
								aria-hidden="true"
							/>
							<span className="sr-only">{t("animeCard.scoreSr")} </span>
							{normalized.scoreLabel}
						</span>
					)}

					{year && (
						<span
							className="inline-flex shrink-0 items-center gap-1"
							title={t("animeCard.releaseYearTitle")}
						>
							<CalendarDays className="size-3.5" aria-hidden="true" />
							{year}
						</span>
					)}

					{hasGenres && (
						<Tooltip.Provider delayDuration={60} skipDelayDuration={120}>
							<div className="inline-flex shrink-0 items-center gap-2.5">
								{(hasScore || year) && (
									<span aria-hidden="true" className="h-3 w-px bg-zinc-700" />
								)}
								{informativeGenres.map((genre) => {
									const Icon = resolveGenreIcon(genre);
									const genreLabel = translateGenre(genre, locale);
									return (
										<Tooltip.Root key={genre}>
											<Tooltip.Trigger asChild>
												<span
													role="img"
													aria-label={genreLabel}
													className="inline-flex shrink-0 items-center text-zinc-400 hover:text-zinc-100"
												>
													<Icon className="size-3.5" aria-hidden="true" />
												</span>
											</Tooltip.Trigger>
											<Tooltip.Portal>
												<Tooltip.Content
													side="top"
													sideOffset={6}
													className="waluna-overlay-font pointer-events-none z-[10000] rounded-md bg-zinc-900/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-lg backdrop-blur-sm animate-in fade-in-0 zoom-in-95"
												>
													{genreLabel}
												</Tooltip.Content>
											</Tooltip.Portal>
										</Tooltip.Root>
									);
								})}
							</div>
						</Tooltip.Provider>
					)}
				</div>

				<PreviewActions normalized={normalized} {...actions} />
			</div>
		</PreviewBodyFrame>
	);
}
