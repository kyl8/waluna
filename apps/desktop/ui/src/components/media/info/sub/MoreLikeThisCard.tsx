import { Link } from "@tanstack/react-router";
import { ImageIcon, Play, Star } from "lucide-react";
import { memo } from "react";
import { normalizeScore } from "@/components/anime-card/utils/anime-card-utils";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { MoreLikeThisItem } from "@/hooks/useMoreLikeThis";
import { useI18n } from "@/lib/i18n";

const POSTER_SIZES =
	"(max-width: 640px) 44vw, (max-width: 1024px) 24vw, (max-width: 1440px) 16vw, 200px";

export const MoreLikeThisCard = memo(function MoreLikeThisCard({
	item,
	fluid = false,
	index = 0,
}: {
	item?: MoreLikeThisItem;
	loading?: boolean;
	fluid?: boolean;
	index?: number;
}) {
	const { t, translateAnimeFormat } = useI18n();
	const loading = !item;
	const widthClass = fluid ? "w-full" : "w-36 flex-none snap-start sm:w-40";

	if (loading) {
		return (
			<article
				className={`${widthClass} aspect-[2/3] overflow-hidden rounded-xl bg-white/[0.03]`}
				aria-busy="true"
			>
				<Skeleton
					containerClassName="block size-full leading-none"
					className="size-full rounded-none"
				/>
			</article>
		);
	}

	const title = item.titles?.display || item.title;
	const poster =
		item.artwork?.coverLarge ||
		item.artwork?.poster ||
		item.artwork?.cover ||
		item.coverImage ||
		item.image ||
		item.artwork?.banner ||
		item.banner;
	const year = `${item.year ?? ""}`.match(/\d{4}/)?.[0] ?? "";
	const rawFormat = item.format || item.type;
	const format = rawFormat
		? translateAnimeFormat(rawFormat)
		: item.formatLabel || "";
	const rating = normalizeScore(item.score);
	const staggerDelay = index < 18 ? `${index * 18}ms` : undefined;

	return (
		<article
			className={`waluna-catalog-card group ${widthClass}`}
			style={{ animationDelay: staggerDelay }}
		>
			<Link
				to="/info/$id"
				params={{ id: String(item.id) }}
				preload={false}
				aria-label={t("infoPage.openTitle", { title })}
				className="relative block aspect-[2/3] w-full transform-gpu overflow-hidden rounded-xl bg-[#111114] shadow-[0_12px_28px_rgba(0,0,0,0.45)] outline-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-zinc-300/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09090b]"
			>
				{poster ? (
					<OptimizedImage
						src={poster}
						alt={title}
						variant="poster"
						sizes={POSTER_SIZES}
						priority={index < 12}
						className="absolute inset-0 size-full"
						imgClassName="object-cover transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform group-hover:scale-[1.045]"
					/>
				) : (
					<div className="flex size-full items-center justify-center text-zinc-700">
						<ImageIcon className="size-7" aria-hidden="true" />
					</div>
				)}

				<div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/65 px-3 text-center opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100 group-focus-visible:opacity-100">
					<div className="flex translate-y-1.5 scale-95 transform-gpu flex-col items-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform group-hover:translate-y-0 group-hover:scale-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100">
						<span className="flex size-10 items-center justify-center rounded-full bg-zinc-200 text-zinc-950 shadow-[0_8px_24px_rgba(0,0,0,0.75)]">
							<Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
						</span>

						<h5
							className="mt-3 line-clamp-2 max-w-[18ch] text-[13px] font-semibold leading-snug text-zinc-100 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
							title={title}
						>
							{title}
						</h5>

						{(year || format || rating) && (
							<div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium tabular-nums text-zinc-300">
								{year && <span>{year}</span>}
								{year && format && <span className="text-zinc-500">·</span>}
								{format && <span>{format}</span>}
								{(year || format) && rating && (
									<span className="text-zinc-500">·</span>
								)}
								{rating && (
									<span className="inline-flex items-center gap-0.5 text-zinc-100">
										<Star className="size-2.5 fill-current" aria-hidden="true" />
										{rating}
									</span>
								)}
							</div>
						)}
					</div>
				</div>
			</Link>
		</article>
	);
});

MoreLikeThisCard.displayName = "MoreLikeThisCard";
