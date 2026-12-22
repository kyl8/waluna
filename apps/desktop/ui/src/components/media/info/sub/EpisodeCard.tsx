import { Play } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { InfoEpisode } from "../types/info.types";

interface EpisodeCardProps {
	episode?: InfoEpisode;
	getThumbnail?: (epNumber: number) => Promise<string | null>;
	onPlay?: () => void;
	highlighted?: boolean;
	loading?: boolean;
}

export const EpisodeCard = memo(
	({ episode, getThumbnail, onPlay, highlighted = false }: EpisodeCardProps) => {
		const { t } = useI18n();
		const loading = !episode;
		const [thumb, setThumb] = useState<string | null>(episode?.image || null);
		const [nearViewport, setNearViewport] = useState(Boolean(episode?.image));
		const cardRef = useRef<HTMLButtonElement>(null);
		const description = episode?.description || episode?.summary || "";

		useEffect(() => {
			if (loading || nearViewport) return;
			const node = cardRef.current;
			if (!node || typeof IntersectionObserver === "undefined") {
				setNearViewport(true);
				return;
			}
			const observer = new IntersectionObserver(
				([entry]) => {
					if (!entry?.isIntersecting) return;
					setNearViewport(true);
					observer.disconnect();
				},
				{ rootMargin: "240px" },
			);
			observer.observe(node);
			return () => observer.disconnect();
		}, [loading, nearViewport]);

		useEffect(() => {
			if (!episode || !getThumbnail || !nearViewport) return;
			let active = true;
			let objectUrl: string | null = null;
			const loadThumb = async () => {
				if (episode.image?.startsWith("http")) {
					if (active) setThumb(episode.image);
					return;
				}
				const blobUrl = await getThumbnail(episode.number);
				if (!active) {
					if (blobUrl?.startsWith("blob:")) URL.revokeObjectURL(blobUrl);
					return;
				}
				if (blobUrl) {
					objectUrl = blobUrl.startsWith("blob:") ? blobUrl : null;
					setThumb(blobUrl);
				}
			};
			void loadThumb();
			return () => {
				active = false;
				if (objectUrl?.startsWith("blob:")) URL.revokeObjectURL(objectUrl);
			};
		}, [episode, getThumbnail, nearViewport]);

		return (
			<button
				ref={cardRef}
				type="button"
				data-episode-number={episode?.number}
				className={`flex w-full items-start gap-4 rounded-xl border p-4 text-left transition-[background-color,border-color,box-shadow] group hover:border-white/5 hover:bg-white/[0.03] sm:gap-8 ${
					highlighted
						? "border-white/25 bg-white/[0.06] ring-1 ring-white/20"
						: "border-transparent"
				}`}
				onClick={onPlay}
				disabled={loading}
				aria-busy={loading || undefined}
			>
				<div className="hidden sm:flex items-center justify-center w-12 text-3xl font-black text-muted-foreground/20 group-hover:text-primary/40 transition-colors">
					{loading ? <Skeleton width={24} /> : episode.number}
				</div>
				<div className="relative flex-shrink-0 w-32 sm:w-44 aspect-video rounded-lg overflow-hidden bg-muted shadow-md">
					{loading ? (
						<Skeleton
							containerClassName="absolute inset-0 block leading-none"
							className="h-full rounded-lg"
						/>
					) : thumb ? (
						<OptimizedImage
							src={thumb}
							alt={episode.title}
							variant="episode"
							className="absolute inset-0 size-full"
							imgClassName="transition-transform duration-700 group-hover:scale-110 opacity-90 group-hover:opacity-100"
						/>
					) : (
						<div className="w-full h-full flex items-center justify-center text-muted-foreground/30">
							<Play size={24} className="fill-current" />
						</div>
					)}
					<div className="absolute bottom-0 left-0 w-full h-1 bg-white/10">
						<div className="h-full w-[15%] origin-left scale-x-0 bg-primary/40 transition-transform duration-1000 group-hover:scale-x-100" />
					</div>
					<div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
						<div className="flex h-10 w-10 scale-90 items-center justify-center rounded-full bg-zinc-300 text-zinc-950 shadow-2xl transition-transform group-hover:scale-100">
							<Play size={18} className="ml-0.5 fill-current" />
						</div>
					</div>
					{!loading && episode.duration && (
						<div className="absolute bottom-2 right-2 bg-black/90 backdrop-blur-md text-white text-[10px] font-bold px-1.5 py-0.5 rounded tracking-wider uppercase">
							{episode.duration}
						</div>
					)}
				</div>
				<div className="flex-1 min-w-0 py-0.5">
					<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
						<h3 className="text-xs sm:text-sm font-bold text-foreground/90 group-hover:text-white transition-colors truncate">
							{!loading && (
								<span className="sm:hidden mr-2 text-muted-foreground/50">
									{t("info.episodePrefix", { number: episode.number })}
								</span>
							)}
							{loading ? <Skeleton width="min(24rem, 65vw)" /> : episode.title}
						</h3>
						<span className="hidden sm:block text-[10px] font-black uppercase tracking-widest text-muted-foreground/40">
							{loading ? (
								<Skeleton width={88} />
							) : (
								episode.airDate || t("info.standardStream")
							)}
						</span>
					</div>
					{loading ? (
						<p className="text-[11px] sm:text-xs leading-relaxed max-w-2xl">
							<Skeleton count={2} />
						</p>
					) : description ? (
						<p className="text-[11px] sm:text-xs text-muted-foreground/60 leading-relaxed line-clamp-2 max-w-2xl">
							{description}
						</p>
					) : null}
				</div>
			</button>
		);
	},
);

EpisodeCard.displayName = "EpisodeCard";
