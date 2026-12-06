import { Link } from "@tanstack/react-router";
import { ImageIcon, Star } from "lucide-react";
import { memo } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { UnifiedAnimeItem } from "@/server/anime-adapter";

interface CatalogCardProps {
	anime?: UnifiedAnimeItem;
	loading?: boolean;
}

function scoreLabel(score: number): string | null {
	if (!score || score <= 0) return null;
	const normalized = score > 10 ? score : score * 10;
	return `${Math.round(normalized)}%`;
}

export const CatalogCard = memo(({ anime }: CatalogCardProps) => {
	if (!anime) {
		return (
			<article
				className="aspect-[2/3] overflow-hidden rounded-xl bg-zinc-900"
				aria-busy="true"
			>
				<Skeleton
					containerClassName="block size-full leading-none"
					className="size-full rounded-none"
				/>
			</article>
		);
	}

	const cover =
		anime.artwork?.coverLarge ||
		anime.artwork?.coverMedium ||
		anime.image ||
		anime.coverImage ||
		"";
	const score = scoreLabel(anime.score);

	return (
		<Link
			to="/info/$id"
			params={{ id: String(anime.id) }}
			search={{ source: "anilist" as const }}
			preload={false}
			aria-label={`Abrir ${anime.title}`}
			className="group relative block aspect-[2/3] overflow-hidden rounded-xl bg-zinc-900 outline-none ring-offset-background transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-2xl focus-visible:ring-2 focus-visible:ring-zinc-100/70 focus-visible:ring-offset-2"
			style={{ contentVisibility: "auto", containIntrinsicSize: "auto 360px" }}
		>
			{cover ? (
				<OptimizedImage
					src={cover}
					alt={anime.title}
					variant="poster"
					className="absolute inset-0 size-full"
					imgClassName="transition-transform duration-300 group-hover:scale-[1.025]"
				/>
			) : (
				<div className="flex size-full items-center justify-center text-zinc-700">
					<ImageIcon className="size-8" aria-hidden="true" />
				</div>
			)}

			<div className="pointer-events-none absolute inset-x-0 bottom-0 flex translate-y-2 items-end justify-between gap-3 bg-gradient-to-t from-black via-black/75 to-transparent px-3 pb-3 pt-16 opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
				<h3
					className="line-clamp-2 min-w-0 text-sm font-semibold leading-5 text-white drop-shadow-md"
					title={anime.title}
				>
					{anime.title}
				</h3>
				{score && (
					<span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-amber-300 drop-shadow-md">
						<Star className="size-3 fill-current" aria-hidden="true" />
						{score}
					</span>
				)}
			</div>
		</Link>
	);
});

CatalogCard.displayName = "CatalogCard";
