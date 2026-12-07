import { Link } from "@tanstack/react-router";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { MoreLikeThisItem } from "@/hooks/useMoreLikeThis";

export function MoreLikeThisCard({
	item,
	fluid = false,
}: {
	item?: MoreLikeThisItem;
	loading?: boolean;
	fluid?: boolean;
}) {
	const loading = !item;
	const widthClass = fluid
		? "w-full pb-2 text-center"
		: "w-36 flex-none snap-start pb-2 text-center sm:w-40";

	if (loading) {
		return (
			<article
				className={
					fluid
						? "flex w-full flex-col items-center pb-2 text-center"
						: "flex w-36 flex-none snap-start flex-col items-center pb-2 text-center sm:w-40"
				}
				aria-busy="true"
			>
				<Skeleton
					containerClassName="block w-full aspect-[2/3] leading-none"
					className="size-full rounded-xl"
				/>
				<div className="mt-3 flex w-full flex-col items-center space-y-1.5">
					<p className="w-4/5 text-sm leading-5">
						<Skeleton width="100%" />
					</p>
					<p className="w-3/5 text-xs">
						<Skeleton width="100%" />
					</p>
				</div>
			</article>
		);
	}

	const title = item.titles?.display || item.title;
	const poster =
		item.artwork?.poster ||
		item.artwork?.coverLarge ||
		item.artwork?.cover ||
		item.coverImage ||
		item.image ||
		item.artwork?.banner ||
		item.banner;
	const meta = [
		item.year && item.year !== "?" ? String(item.year) : undefined,
		item.formatLabel || item.type,
		item.score && item.score > 0
			? `${Math.round(item.score > 10 ? item.score : item.score * 10)}%`
			: undefined,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<article className={`group ${widthClass}`}>
			<Link
				to="/info/$id"
				params={{ id: String(item.id) }}
				className="flex flex-col items-center outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-xl"
			>
				<div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-zinc-900/90 shadow-md ring-1 ring-white/5 transition-[transform,box-shadow] duration-300 group-hover:-translate-y-1 group-hover:shadow-xl">
					<OptimizedImage
						src={poster}
						alt={title}
						variant="poster"
						className="absolute inset-0 size-full"
						imgClassName="object-cover opacity-90 transition duration-500 group-hover:scale-105 group-hover:opacity-100"
					/>
				</div>
				<div className="mt-3 flex w-full flex-col items-center space-y-1 px-0.5">
					<h5
						className="line-clamp-2 text-center text-sm font-semibold leading-5 text-foreground transition-colors group-hover:text-white"
						title={title}
					>
						{title}
					</h5>
					{meta && (
						<p className="line-clamp-1 text-center text-xs text-muted-foreground tabular-nums">
							{meta}
						</p>
					)}
				</div>
			</Link>
		</article>
	);
}
