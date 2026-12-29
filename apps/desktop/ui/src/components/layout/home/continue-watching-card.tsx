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
			<div className="relative aspect-video overflow-hidden rounded-lg bg-zinc-900 shadow-lg ring-1 ring-white/[0.06]">
				<OptimizedImage
					src={item.banner || item.poster}
					alt={item.title}
					variant="backdrop"
					sizes="520px"
					className="absolute inset-0 size-full"
					imgClassName="opacity-95 transition duration-300 group-hover:scale-[1.03] group-hover:opacity-100"
				/>
				<div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
					<Play className="size-6 fill-current text-zinc-100" />
				</div>
				<div className="absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-100">
					{episodeNumberLabel}
				</div>
				{progress > 0 && (
					<div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
						<div
							className="h-full w-full origin-left bg-white/55 transition-transform duration-500"
							style={{
								transform: `scaleX(${Math.min(100, Math.max(0, progress)) / 100})`,
							}}
						/>
					</div>
				)}
			</div>
			<div className="px-0.5 pt-2">
				<h4 className="truncate text-[13px] font-semibold text-zinc-100 transition-colors group-hover:text-white">
					{item.title}
				</h4>
				<p
					className="mt-0.5 truncate text-[11px] text-zinc-500"
					title={episodeLabel}
				>
					{episodeLabel}
					{progress > 0 ? ` · ${Math.round(progress)}%` : ""}
				</p>
			</div>
		</>
	);

	if (!hasSource) {
		return (
			<Link
				to="/info/$id"
				params={{ id: String(item.anilistId) }}
				className="group block w-full cursor-pointer outline-none transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-zinc-100/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-lg"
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
			className="group block w-full cursor-pointer outline-none transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-zinc-100/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-lg"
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
