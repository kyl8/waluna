import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SourceMatch } from "@/server/sources";
import { SavedSourceMatchBar } from "./SavedSourceMatchBar";

export function StreamingEpisodeToolbar({
	folderCount,
	episodeCount,
	savedMatch,
	seasons = [],
	selectedSeason = 0,
	onSelectSeason,
	onChangeMatch,
	onRemoveMatch,
}: {
	folderCount: number;
	episodeCount: number;
	savedMatch?: SourceMatch | null;
	seasons?: number[];
	selectedSeason?: number;
	onSelectSeason?: (season: number) => void;
	onChangeMatch: () => void;
	onRemoveMatch: () => void;
}) {
	const { t } = useI18n();
	const summary = [
		folderCount > 0
			? folderCount === 1
				? t("streamingModal.toolbar.folderOne", { count: folderCount })
				: t("streamingModal.toolbar.folderOther", { count: folderCount })
			: null,
		episodeCount > 0
			? episodeCount === 1
				? t("streamingModal.toolbar.episodeOne", { count: episodeCount })
				: t("streamingModal.toolbar.episodeOther", { count: episodeCount })
			: null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<div className="flex shrink-0 flex-col gap-2 pb-2">
			{savedMatch ? (
				<SavedSourceMatchBar
					match={savedMatch}
					summary={summary || undefined}
					onChange={onChangeMatch}
					onRemove={onRemoveMatch}
				/>
			) : summary ? (
				<div className="flex h-9 items-center px-1">
					<p className="text-xs font-medium text-zinc-500">{summary}</p>
				</div>
			) : null}

			{seasons.length > 1 && onSelectSeason && (
				<div
					role="tablist"
					aria-label={t("streamingModal.seasonsAria")}
					className="flex flex-wrap items-center gap-1"
				>
					{seasons.map((season) => {
						const active = season === selectedSeason;
						return (
							<button
								key={season}
								type="button"
								role="tab"
								aria-selected={active}
								onClick={() => onSelectSeason(season)}
								className={cn(
									"h-7 rounded-md px-2.5 text-xs font-medium transition-[color,background-color] duration-150",
									active
										? "bg-white/[0.1] text-white"
										: "text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200",
								)}
							>
								{t("streamingModal.seasonNumber", { season })}
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}

export function DirectoryBackButton({
	title,
	onClick,
}: {
	title: string;
	onClick: () => void;
}) {
	const { t } = useI18n();
	return (
		<div className="mb-2 flex shrink-0 items-center gap-2">
			<Button
				type="button"
				variant="ghost"
				size="sm"
				onClick={onClick}
				className="h-8 shrink-0 gap-1 rounded-lg bg-white/[0.05] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.09]"
			>
				<ChevronLeft aria-hidden="true" className="size-3.5" />
				{t("streamingModal.foldersBack")}
			</Button>
			<span className="min-w-0 truncate text-xs text-zinc-400" title={title}>
				{title}
			</span>
		</div>
	);
}
