import { ChevronLeft, Expand, List, SkipForward } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface EmbedPlayerControlsProps {
	title: string;
	logo?: string;
	episodeTitle: string;
	sourceLabel: string;
	hasEpisodes: boolean;
	showEpisodes: boolean;
	hasNext: boolean;
	onBack?: () => void;
	onToggleEpisodes: () => void;
	onNextEpisode?: () => void;
	onFullscreen: () => void;
}

export function EmbedPlayerControls({
	title,
	logo,
	episodeTitle,
	sourceLabel,
	hasEpisodes,
	showEpisodes,
	hasNext,
	onBack,
	onToggleEpisodes,
	onNextEpisode,
	onFullscreen,
}: EmbedPlayerControlsProps) {
	const { t } = useI18n();
	return (
		<div className="pointer-events-none absolute inset-x-0 top-0 z-40 flex items-start justify-between gap-4 bg-gradient-to-b from-black/75 via-black/25 to-transparent p-4 opacity-0 transition-opacity duration-200 group-hover/embed:pointer-events-auto group-hover/embed:opacity-100">
			<div className="flex min-w-0 items-center gap-3">
				{onBack && (
					<button
						type="button"
						onClick={onBack}
						className="shrink-0 rounded-full p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white active:scale-95"
						aria-label={t("player.controls.back")}
					>
						<ChevronLeft size={22} />
					</button>
				)}
				<div className="min-w-0">
					<p className="truncate text-[11px] font-black uppercase tracking-[0.28em] text-white/45">
						{t("watch.embed.badge", { source: sourceLabel })}
					</p>
					{logo ? (
						<OptimizedImage
							src={logo}
							alt={title}
							variant="logo"
							priority
							placeholder="none"
							className="h-8 w-[min(220px,50vw)] bg-transparent"
							imgClassName="object-contain object-left drop-shadow"
							fallback={
								<h2 className="truncate text-lg font-black leading-tight text-white">
									{title}
								</h2>
							}
						/>
					) : (
						<h2 className="truncate text-lg font-black leading-tight text-white">
							{title}
						</h2>
					)}
					{episodeTitle && (
						<p className="truncate text-sm font-medium text-white/65">
							{episodeTitle}
						</p>
					)}
				</div>
			</div>

			<div className="flex shrink-0 items-center gap-2">
				{hasEpisodes && (
					<button
						type="button"
						onClick={onToggleEpisodes}
						className={cn(
							"rounded-lg p-2 transition active:scale-95",
							showEpisodes
								? "bg-white/15 text-white"
								: "text-white/70 hover:bg-white/10 hover:text-white",
						)}
						aria-label={t("player.episodes.listAria")}
					>
						<List size={20} />
					</button>
				)}
				{hasNext && (
					<button
						type="button"
						onClick={onNextEpisode}
						className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white active:scale-95"
						aria-label={t("player.controls.nextEpisode")}
					>
						<SkipForward size={20} />
					</button>
				)}
				<button
					type="button"
					onClick={onFullscreen}
					className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white active:scale-95"
					aria-label={t("player.controls.fullscreen")}
				>
					<Expand size={20} />
				</button>
			</div>
		</div>
	);
}
