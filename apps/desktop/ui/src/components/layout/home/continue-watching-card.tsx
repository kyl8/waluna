import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import type { LibraryAnime } from "@/server/library";

interface ContinueWatchingCardProps {
	item: LibraryAnime;
}

export function ContinueWatchingCard({ item }: ContinueWatchingCardProps) {
	const { t } = useI18n();
	const progress = getProgressPercent(item);
	const episode = getResumeEpisodeNumber(item);
	const epFormatted = formatEpisode(episode);
	const episodeNumberLabel = t("homeUi.continueCard.epBadge", {
		ep: epFormatted,
	});
	const isNextEpisode =
		(item.lastPositionMs ?? 0) === 0 &&
		(item.episodesWatched ?? 0) > 0 &&
		episode > (item.episodesWatched ?? 0);
	const episodeTitle = isNextEpisode
		? ""
		: getUsefulEpisodeTitle(item.progress.episodeTitle, episode, item.title);
	const episodeLabel = episodeTitle
		? `${episodeNumberLabel} · ${episodeTitle}`
		: isNextEpisode
			? t("homeUi.continueCard.nextEpisode", { ep: epFormatted })
			: t("homeUi.continueCard.episode", { ep: epFormatted });

	const hasSource = Boolean(item.sourceId?.trim());
	const cardContent = (
		<>
			<div className="relative aspect-video overflow-hidden rounded-xl bg-[#0d0d10] shadow-[0_10px_28px_rgba(0,0,0,0.45)] ring-1 ring-white/[0.07] transition-[box-shadow,ring-color] duration-200 group-hover:ring-white/[0.16]">
				<OptimizedImage
					src={item.banner || item.poster}
					alt={item.title}
					variant="backdrop"
					sizes="520px"
					className="absolute inset-0 size-full"
					imgClassName="opacity-95 transition-[transform,opacity,filter] duration-300 ease-out group-hover:scale-[1.035] group-hover:opacity-100 group-hover:brightness-[0.82]"
				/>

				{/* Minimalist frosted Play icon centered on hover */}
				<div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
					<span className="inline-flex size-10 scale-90 items-center justify-center rounded-full bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-md transition-transform duration-200 ease-out group-hover:scale-100">
						<Play className="size-4 translate-x-[0.5px] fill-current" />
					</span>
				</div>

				{/* Thin white progress hairline along bottom edge */}
				{progress > 0 && (
					<div className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/15">
						<div
							className="h-full w-full origin-left bg-white/85 transition-transform duration-500"
							style={{
								transform: `scaleX(${Math.min(100, Math.max(0, progress)) / 100})`,
							}}
						/>
					</div>
				)}
			</div>

			<div className="px-0.5 pt-2">
				<h4 className="truncate text-[13px] font-medium tracking-[-0.01em] text-zinc-100 transition-colors group-hover:text-white">
					{item.title}
				</h4>
				<div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
					<p className="min-w-0 truncate" title={episodeLabel}>
						<span className="font-medium text-zinc-400">
							{episodeTitle ? episodeNumberLabel : episodeLabel}
						</span>
						{episodeTitle && <span> · {episodeTitle}</span>}
					</p>
					{progress > 0 && (
						<span className="shrink-0 font-sans text-[10.5px] font-medium tabular-nums text-zinc-500">
							{Math.round(progress)}%
						</span>
					)}
				</div>
			</div>
		</>
	);

	if (!hasSource) {
		return (
			<Link
				to="/info/$id"
				params={{ id: String(item.anilistId) }}
				className="group block w-full cursor-pointer rounded-xl outline-none transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-zinc-100/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
			>
				{cardContent}
			</Link>
		);
	}

	return (
		<Link
			to="/watch/$id"
			params={{ id: String(item.anilistId) }}
			search={{
				type: "anime",
				animeId: String(item.anilistId),
				animeTitle: item.title,
				source: item.sourceId,
				sourceEpisode: item.progress.sourceEpisode,
				ep: episode,
			}}
			className="group block w-full cursor-pointer rounded-xl outline-none transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-zinc-100/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
		>
			{cardContent}
		</Link>
	);
}

function getResumeEpisodeNumber(item: LibraryAnime) {
	const lastPos = item.lastPositionMs ?? Math.round((item.progress.currentTime ?? 0) * 1000);
	const watched = item.episodesWatched ?? item.progress.watchedEpisodes.length;
	const current = item.currentEpisode || item.progress.currentEpisode || 0;
	if (lastPos > 0 && current > 0) return current;
	if (watched > 0) {
		if (!item.totalEpisodes || watched < item.totalEpisodes) {
			return watched + 1;
		}
		return watched;
	}
	return current || 1;
}

function getProgressPercent(item: LibraryAnime) {
	const lastPos = item.lastPositionMs;
	const durMs = item.durationMs;
	if (lastPos !== undefined && durMs !== undefined && durMs > 0) {
		return Math.max(0, Math.min(100, (lastPos / durMs) * 100));
	}
	const current = Number(item.progress.currentTime ?? 0);
	const duration = Number(item.progress.duration ?? 0);
	if (!Number.isFinite(current) || !Number.isFinite(duration) || duration <= 0)
		return 0;
	return Math.max(0, Math.min(100, (current / duration) * 100));
}

function formatEpisode(value: number) {
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function getUsefulEpisodeTitle(
	title: string | undefined,
	episodeNumber: number,
	animeTitle: string,
) {
	const cleaned = title?.trim();
	if (!cleaned || !isUsefulEpisodeTitle(cleaned, episodeNumber, animeTitle))
		return "";
	return cleaned;
}

function isUsefulEpisodeTitle(
	title: string,
	episodeNumber: number,
	animeTitle: string,
) {
	if (/[\u3040-\u30ff\u3400-\u9fff]/u.test(title)) return false;
	if (/^unknown$/i.test(title)) return false;
	if (/^no title$/i.test(title)) return false;
	if (/\[[^\]]*$/u.test(title) || /\[[^\]]+\]/u.test(title)) return false;
	if (/\.(mkv|mp4|avi|webm)$/i.test(title)) return false;
	if (
		/\b(1080p|720p|480p|2160p|4k|x264|x265|hevc|bd|bluray|web-?dl|webrip)\b/i.test(
			title,
		)
	) {
		return false;
	}
	const escapedEpisode = String(episodeNumber).replace(
		/[.*+?^${}()|[\]\\]/g,
		"\\$&",
	);
	if (
		new RegExp(`^(ep\\.?|episode|epis[oó]dio)\\s*${escapedEpisode}$`, "i").test(
			title,
		)
	) {
		return false;
	}
	const normalizedEpisode = title.toLowerCase().replace(/[^a-z0-9]/g, "");
	const normalizedAnime = animeTitle.toLowerCase().replace(/[^a-z0-9]/g, "");
	if (
		normalizedAnime.length > 0 &&
		normalizedEpisode.startsWith(normalizedAnime) &&
		normalizedEpisode.length <= normalizedAnime.length + 6
	) {
		return false;
	}
	return true;
}
