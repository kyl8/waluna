import { OptimizedImage } from "@/components/ui/optimized-image";

export function AnimePoster({
	cover,
	title,
	rank,
	eager = false,
}: {
	cover: string;
	title: string;
	rank?: number;
	eager?: boolean;
}) {
	return (
		<div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl bg-zinc-900">
			<OptimizedImage
				src={cover}
				alt={title}
				variant="poster"
				loading={eager ? "eager" : "lazy"}
				className="absolute inset-0 size-full"
				imgClassName="motion-safe:transition-transform motion-safe:duration-[400ms] motion-safe:ease-in-out motion-safe:group-hover/poster:scale-[1.06] motion-safe:group-aria-expanded/poster:scale-[1.06]"
				fallback={
					<div className="grid size-full place-items-center px-3 text-center text-xs font-medium text-muted-foreground">
						<span className="line-clamp-3 wrap-anywhere">{title}</span>
					</div>
				}
			/>
			{rank !== undefined && rank > 0 && (
				<div className="absolute left-2 top-2 rounded-[4px] border border-zinc-800 bg-zinc-950/85 px-2 py-1 text-[10px] font-black text-emerald-300">
					#{rank}
				</div>
			)}
		</div>
	);
}
