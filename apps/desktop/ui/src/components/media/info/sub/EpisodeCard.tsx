import { CalendarDays, Check, Play } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { InfoEpisode } from "../types/info.types";

interface EpisodeCardProps {
	episode?: InfoEpisode;
	getThumbnail?: (epNumber: number) => Promise<string | null>;
	onPlay?: () => void;
	highlighted?: boolean;
	watched?: boolean;
	resumePercent?: number;
	loading?: boolean;
}

const PT_SHORT_MONTHS = [
	"jan",
	"fev",
	"mar",
	"abr",
	"mai",
	"jun",
	"jul",
	"ago",
	"set",
	"out",
	"nov",
	"dez",
];

const EN_SHORT_MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

export function formatEpisodeAirDate(raw?: string, locale = "pt-BR"): string {
	const value = (raw || "").trim();
	if (!value) return "";
	const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
	if (!isoMatch) return value;

	const year = Number(isoMatch[1]);
	const month = Number(isoMatch[2]);
	const day = Number(isoMatch[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return value;

	const paddedDay = String(day).padStart(2, "0");
	if (locale.toLowerCase().startsWith("en")) {
		return `${EN_SHORT_MONTHS[month - 1]} ${paddedDay}, ${year}`;
	}
	return `${paddedDay} ${PT_SHORT_MONTHS[month - 1]} ${year}`;
}

export function formatEpisodeDuration(raw?: string): string {
	const value = (raw || "").trim();
	if (!value) return "";
	const minsOnly = value.match(/^(\d+)\s*m(?:in)?$/i);
	if (minsOnly) {
		return `${minsOnly[1]} min`;
	}
	return value;
}

export const EpisodeCard = memo(
	({
		episode,
		getThumbnail,
		onPlay,
		highlighted = false,
		watched = false,
		resumePercent = 0,
	}: EpisodeCardProps) => {
		const { t, locale } = useI18n();
		const loading = !episode;
		const [thumb, setThumb] = useState<string | null>(episode?.image || null);
		const [nearViewport, setNearViewport] = useState(Boolean(episode?.image));
		const cardRef = useRef<HTMLButtonElement>(null);
		const description = episode?.description || episode?.summary || "";

		const formattedAirDate = useMemo(
			() => formatEpisodeAirDate(episode?.airDate, locale),
			[episode?.airDate, locale],
		);
		const formattedDuration = useMemo(
			() => formatEpisodeDuration(episode?.duration),
			[episode?.duration],
		);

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
				data-watched={watched ? "true" : undefined}
				className={`waluna-overlay-font group relative flex w-full items-center gap-3.5 rounded-2xl p-3 text-left transition-[background-color,opacity,transform,box-shadow] duration-200 active:scale-[0.996] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20 sm:gap-5 sm:p-3.5 ${
					highlighted
						? "bg-white/[0.08] ring-1 ring-white/20"
						: "bg-white/[0.022] hover:bg-white/[0.058]"
				} ${watched ? "opacity-65 hover:opacity-100" : ""}`}
				onClick={onPlay}
				disabled={loading}
				aria-busy={loading || undefined}
			>
				<div className="hidden w-9 shrink-0 items-center justify-center text-lg font-semibold tabular-nums text-zinc-500/55 transition-colors duration-200 group-hover:text-zinc-200 sm:flex">
					{loading ? <Skeleton width={22} /> : episode.number}
				</div>

				<div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-xl bg-[#131317] shadow-lg shadow-black/35 sm:w-44">
					{loading ? (
						<Skeleton
							containerClassName="absolute inset-0 block leading-none"
							className="h-full rounded-xl"
						/>
					) : thumb ? (
						<OptimizedImage
							src={thumb}
							alt={episode.title}
							variant="episode"
							className="absolute inset-0 size-full"
							imgClassName="opacity-95 transition-transform duration-500 ease-out group-hover:scale-[1.045] group-hover:opacity-100"
						/>
					) : (
						<div className="flex h-full w-full items-center justify-center text-zinc-600/60">
							<Play size={22} className="fill-current" />
						</div>
					)}
					{(watched || resumePercent > 0) && (
						<div className="absolute bottom-0 left-0 h-[3px] w-full bg-white/15">
							<div
								className={
									watched
										? "h-full w-full bg-zinc-200/80"
										: "h-full bg-zinc-100 transition-[width] duration-300"
								}
								style={watched ? undefined : { width: `${resumePercent}%` }}
							/>
						</div>
					)}
					<div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
						<div className="flex size-9 scale-90 items-center justify-center rounded-full bg-zinc-100/95 text-zinc-950 shadow-xl transition-transform duration-200 group-hover:scale-100">
							<Play size={16} className="ml-0.5 fill-current" />
						</div>
					</div>
					{!loading && watched && (
						<div
							className="absolute left-2 top-2 flex size-5 items-center justify-center rounded-full bg-black/75 text-zinc-100 backdrop-blur-sm"
							title={t("infoPage.episode.watched")}
							aria-label={t("infoPage.episode.watched")}
						>
							<Check className="size-3 stroke-[2.5]" />
						</div>
					)}
					{!loading && formattedDuration && (
						<div className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-zinc-100 backdrop-blur-sm">
							{formattedDuration}
						</div>
					)}
				</div>

				<div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-0.5">
					<div className="flex flex-col justify-between gap-1.5 sm:flex-row sm:items-center sm:gap-3">
						<h3 className="truncate text-[13.5px] font-semibold tracking-[-0.015em] text-zinc-100 transition-colors group-hover:text-white sm:text-[15px]">
							{!loading && (
								<span className="mr-1.5 text-xs font-medium text-zinc-500 sm:hidden">
									{t("info.episodePrefix", { number: episode.number })}
								</span>
							)}
							{loading ? <Skeleton width="min(24rem, 65vw)" /> : episode.title}
						</h3>

						<div className="flex shrink-0 flex-wrap items-center gap-1.5">
							{!loading && watched && (
								<span className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-zinc-200">
									<Check className="size-3 stroke-[2.4]" />
									{t("infoPage.episode.watched")}
								</span>
							)}
							{!loading && !watched && resumePercent > 0 && (
								<span className="rounded-lg bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-200">
									{resumePercent}%
								</span>
							)}
							{loading ? (
								<Skeleton width={82} height={20} borderRadius={8} />
							) : formattedAirDate ? (
								<span
									className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-400 transition-colors group-hover:bg-white/[0.07] group-hover:text-zinc-200"
									title={episode?.airDate}
								>
									<CalendarDays className="size-3 text-zinc-500 transition-colors group-hover:text-zinc-400" />
									{formattedAirDate}
								</span>
							) : (
								<span className="rounded-lg bg-white/[0.035] px-2.5 py-0.5 text-[11px] font-medium text-zinc-500">
									{t("info.standardStream")}
								</span>
							)}
						</div>
					</div>
					{loading ? (
						<p className="max-w-2xl text-xs leading-relaxed">
							<Skeleton count={2} />
						</p>
					) : description ? (
						<p className="line-clamp-2 max-w-2xl text-xs leading-relaxed text-zinc-400/80">
							{description}
						</p>
					) : null}
				</div>
			</button>
		);
	},
);

EpisodeCard.displayName = "EpisodeCard";
