import { HardDrive, Loader2, Music, Pause, Play } from "lucide-react";
import { useMemo, useState } from "react";
import { useOstPlayer } from "@/features/ost/context/ost-player-context";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { OstAnimeData, OstTrack } from "@/server/ost";
import { getApiUrl } from "@/server/utils";

interface AnimeOstTabProps {
	animeId: number;
	animeTitle: string;
	fallbackImage?: string;
	data: OstAnimeData;
}

function formatDuration(sec: number): string {
	if (!Number.isFinite(sec) || sec <= 0) return "--:--";
	const total = Math.round(sec);
	const mins = Math.floor(total / 60);
	const rem = total % 60;
	return `${mins}:${rem.toString().padStart(2, "0")}`;
}

export function resolveOstThumbUrl(
	previewUrl?: string | null,
	fallbackImage?: string | null,
): string | null {
	const raw = previewUrl?.trim() || fallbackImage?.trim();
	if (!raw) return null;
	if (raw.startsWith("http://") || raw.startsWith("https://")) {
		return `${getApiUrl()}/images/proxy?url=${encodeURIComponent(raw)}`;
	}
	return raw;
}

function TrackThumbnail({
	previewUrl,
	fallbackImage,
	title,
	isCurrent,
	isPlaying,
	isLoading,
}: {
	previewUrl?: string | null;
	fallbackImage?: string | null;
	title: string;
	isCurrent: boolean;
	isPlaying: boolean;
	isLoading: boolean;
}) {
	const [previewFailed, setPreviewFailed] = useState(false);
	const [fallbackFailed, setFallbackFailed] = useState(false);

	const src =
		!previewFailed && previewUrl
			? resolveOstThumbUrl(previewUrl, null)
			: !fallbackFailed && fallbackImage
				? resolveOstThumbUrl(null, fallbackImage)
				: null;

	return (
		<div className="relative h-[50px] w-[88px] shrink-0 overflow-hidden rounded-lg bg-white/[0.03] ring-1 ring-white/[0.06]">
			{src ? (
				<img
					src={src}
					alt={title}
					loading="lazy"
					decoding="async"
					onError={() => {
						if (!previewFailed && previewUrl) {
							setPreviewFailed(true);
						} else {
							setFallbackFailed(true);
						}
					}}
					className={cn(
						"h-full w-full object-cover transition-[transform,filter] duration-300 ease-out group-hover:scale-[1.04]",
						isCurrent
							? "brightness-[0.58]"
							: "brightness-[0.88] group-hover:brightness-[0.58]",
					)}
				/>
			) : (
				<div className="flex h-full w-full items-center justify-center bg-white/[0.025] text-zinc-600">
					<Music className="size-4" aria-hidden="true" />
				</div>
			)}

			<div
				className={cn(
					"absolute inset-0 flex items-center justify-center transition-opacity duration-150",
					isCurrent || isLoading
						? "bg-black/25 opacity-100"
						: "bg-black/30 opacity-0 group-hover:opacity-100",
				)}
			>
				{isLoading ? (
					<Loader2 className="size-4 animate-spin text-white" />
				) : isPlaying ? (
					<>
						<span
							aria-hidden="true"
							className="flex h-3.5 items-end gap-[2.5px] group-hover:hidden"
						>
							<span className="waluna-ost-eq-bar h-full w-[2px] rounded-full bg-white" />
							<span className="waluna-ost-eq-bar waluna-ost-eq-bar-2 h-full w-[2px] rounded-full bg-white" />
							<span className="waluna-ost-eq-bar waluna-ost-eq-bar-3 h-full w-[2px] rounded-full bg-white" />
						</span>
						<Pause
							className="hidden size-4 fill-current text-white group-hover:block"
							aria-hidden="true"
						/>
					</>
				) : (
					<Play
						className="size-4 translate-x-[0.5px] fill-current text-white drop-shadow"
						aria-hidden="true"
					/>
				)}
			</div>
		</div>
	);
}

export function AnimeOstTab({
	animeId,
	animeTitle,
	fallbackImage,
	data,
}: AnimeOstTabProps) {
	const { t } = useI18n();
	const player = useOstPlayer();

	const fullQueue = useMemo(
		() => [...data.openings, ...data.endings, ...data.inserts],
		[data.endings, data.inserts, data.openings],
	);

	const sections = useMemo(
		() =>
			[
				{
					key: "openings",
					label: t("ost.group.openings"),
					tracks: data.openings,
				},
				{
					key: "endings",
					label: t("ost.group.endings"),
					tracks: data.endings,
				},
				{
					key: "inserts",
					label: t("ost.group.inserts"),
					tracks: data.inserts,
				},
			].filter((section) => section.tracks.length > 0),
		[data.endings, data.inserts, data.openings, t],
	);

	const handleSelect = (track: OstTrack) => {
		player?.playTrack(track, fullQueue, {
			animeId,
			animeTitle,
			fallbackImage,
		});
	};

	return (
		<section
			aria-label={t("info.tabs.soundtrack")}
			className="animate-in fade-in slide-in-from-bottom-4 mx-auto w-full max-w-3xl space-y-10 pb-28 font-sans duration-500"
		>
			{sections.map((section) => (
				<div key={section.key} className="space-y-2">
					<div className="border-b border-white/[0.05] px-2 pb-2.5">
						<h4 className="text-[11px] font-medium uppercase tracking-[0.2em] text-zinc-500">
							{section.label}
						</h4>
					</div>

					<div className="space-y-1 pt-0.5">
						{section.tracks.map((track) => {
							const isCurrent = player?.currentTrack?.kid === track.kid;
							const isPlaying = isCurrent && Boolean(player?.isPlaying);
							const isLoading = isCurrent && Boolean(player?.isLoading);

							// Only show OP 1 / ED 2 etc. when an explicit song order exists
							const orderLabel =
								track.songOrder && track.songOrder > 0 ? track.badge : null;
							const subtitleParts = [
								track.artistDisplay || t("ost.unknownArtist"),
								track.version,
							].filter(Boolean);

							return (
								<button
									key={track.kid}
									type="button"
									onClick={() => handleSelect(track)}
									className={cn(
										"group flex w-full items-center gap-4 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25",
										isCurrent
											? "bg-white/[0.055]"
											: "hover:bg-white/[0.035]",
									)}
								>
									<TrackThumbnail
										previewUrl={track.previewUrl}
										fallbackImage={fallbackImage}
										title={track.title}
										isCurrent={isCurrent}
										isPlaying={isPlaying}
										isLoading={isLoading}
									/>

									<div className="min-w-0 flex-1">
										<div className="flex items-baseline gap-2">
											<p
												className={cn(
													"truncate text-[14px] font-medium tracking-[-0.015em] transition-colors",
													isCurrent
														? "text-white"
														: "text-zinc-200 group-hover:text-white",
												)}
											>
												{track.title}
											</p>
											{orderLabel && (
												<span className="shrink-0 font-sans text-[10.5px] font-medium tracking-wide text-zinc-500 tabular-nums">
													{orderLabel}
												</span>
											)}
										</div>
										<p className="mt-0.5 truncate text-xs text-zinc-500">
											{subtitleParts.join(" · ")}
										</p>
									</div>

									<div className="flex shrink-0 items-center gap-3 pr-1">
										{track.cached && (
											<span
												title={t("ost.cachedOffline")}
												aria-label={t("ost.cachedOffline")}
												className="inline-flex items-center text-zinc-600 transition-colors group-hover:text-zinc-400"
											>
												<HardDrive className="size-3.5" aria-hidden="true" />
											</span>
										)}
										<span className="w-10 text-right font-sans text-xs font-medium tabular-nums text-zinc-500">
											{formatDuration(track.durationSec)}
										</span>
									</div>
								</button>
							);
						})}
					</div>
				</div>
			))}
		</section>
	);
}
