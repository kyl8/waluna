import { Link } from "@tanstack/react-router";
import { ImageIcon, Play, Star } from "lucide-react";
import { memo } from "react";
import { normalizeScore } from "@/components/anime-card/utils/anime-card-utils";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

interface CatalogCardProps {
	anime?: UnifiedAnimeItem;
	loading?: boolean;
	priority?: boolean;
	index?: number;
	onHighlight?: (anime: UnifiedAnimeItem) => void;
}

function resolveHighResCover(anime: UnifiedAnimeItem): string {
	return (
		anime.artwork?.coverLarge ||
		anime.artwork?.poster ||
		anime.artwork?.cover ||
		anime.coverImage ||
		anime.image ||
		anime.artwork?.coverMedium ||
		""
	);
}

const POSTER_SIZES =
	"(max-width: 640px) 44vw, (max-width: 1024px) 28vw, (max-width: 1440px) 18vw, 220px";

export const CatalogCard = memo(
	({ anime, priority = false, index = 0, onHighlight }: CatalogCardProps) => {
		const { t } = useI18n();
		if (!anime) {
			return (
				<article
					className="aspect-[2/3] overflow-hidden rounded-xl bg-white/[0.03]"
					aria-busy="true"
				>
					<Skeleton
						containerClassName="block size-full leading-none"
						className="size-full rounded-none"
					/>
				</article>
			);
		}

		const cover = resolveHighResCover(anime);
		const rating = normalizeScore(anime.score);
		const year = `${anime.year ?? ""}`.match(/\d{4}/)?.[0] ?? "";
		const staggerDelay = index < 15 ? `${index * 20}ms` : undefined;

		return (
			<Link
				to="/info/$id"
				params={{ id: String(anime.id) }}
				search={{ source: "anilist" as const }}
				preload={false}
				aria-label={t("catalog.card.openAria", { title: anime.title })}
				onMouseEnter={onHighlight ? () => onHighlight(anime) : undefined}
				onFocus={onHighlight ? () => onHighlight(anime) : undefined}
				className="waluna-catalog-card group relative block aspect-[2/3] transform-gpu overflow-hidden rounded-xl bg-zinc-900/90 shadow-[0_12px_28px_rgba(0,0,0,0.45)] outline-none transition-transform duration-200 ease-out hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-zinc-300/60 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
				style={{
					animationDelay: staggerDelay,
					contentVisibility: "auto",
					containIntrinsicSize: "auto 310px",
				}}
			>
				{cover ? (
					<OptimizedImage
						src={cover}
						alt={anime.title}
						variant="poster"
						sizes={POSTER_SIZES}
						priority={priority}
						className="absolute inset-0 size-full"
						imgClassName="transition-transform duration-300 ease-out will-change-transform group-hover:scale-[1.045]"
					/>
				) : (
					<div className="flex size-full items-center justify-center text-zinc-700">
						<ImageIcon className="size-8" aria-hidden="true" />
					</div>
				)}

				{/* Clean centered hover overlay (GPU opacity + transform only) */}
				<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/60 px-3.5 text-center opacity-0 transition-opacity duration-200 ease-out group-hover:opacity-100 group-focus-visible:opacity-100">
					<div className="flex flex-col items-center translate-y-1.5 scale-95 transform-gpu transition-transform duration-200 ease-out will-change-transform group-hover:translate-y-0 group-hover:scale-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100">
						<span className="flex size-11 items-center justify-center rounded-full bg-zinc-300/95 text-zinc-950 shadow-[0_8px_24px_rgba(0,0,0,0.7)]">
							<Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
						</span>

						<h3
							className="mt-3 line-clamp-2 max-w-[18ch] text-[13px] font-semibold leading-snug text-zinc-100 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
							title={anime.title}
						>
							{anime.title}
						</h3>

						{(year || rating) && (
							<div className="mt-1 flex items-center justify-center gap-2 text-[11px] font-medium tabular-nums text-zinc-300">
								{year && <span>{year}</span>}
								{rating && (
									<span className="inline-flex items-center gap-1 text-zinc-200">
										<Star className="size-3 fill-current" aria-hidden="true" />
										{rating}
									</span>
								)}
							</div>
						)}
					</div>
				</div>
			</Link>
		);
	},
);

CatalogCard.displayName = "CatalogCard";
