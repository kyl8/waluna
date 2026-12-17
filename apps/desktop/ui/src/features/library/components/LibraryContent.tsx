import { BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";
import type {
	LibraryAnime,
	LibraryHistoryEntry,
	LibraryStats,
} from "@/server/library";
import { tabCopy } from "../constants/library.constants";
import type { LibraryTab, ViewMode } from "../types/library.types";
import { AnimeRail } from "./AnimeRail";
import { HistoryCard } from "./HistoryCard";
import { HistoryList } from "./HistoryList";
import { LibraryAnimeCard } from "./LibraryAnimeCard";

const LOADING_SLOTS = Array.from({ length: 12 }, (_, index) => index);

interface LibraryContentProps {
	activeTab: LibraryTab;
	animeItems: LibraryAnime[];
	historyItems: LibraryHistoryEntry[];
	stats?: LibraryStats;
	isLoading: boolean;
	onRemoveAnime: (item: LibraryAnime) => void;
	onRemoveHistory: (item: LibraryHistoryEntry) => void;
	onIncrement: (item: LibraryAnime) => void;
	onToggleFavorite: (item: LibraryAnime) => void;
	onEdit: (item: LibraryAnime) => void;
	onCardFocusIndex?: (index: number) => void;
	viewMode: ViewMode;
	hasMore: boolean;
	isLoadingMore: boolean;
	onLoadMore: () => void;
}

export function LibraryContent({
	activeTab,
	animeItems,
	historyItems,
	stats,
	isLoading,
	onRemoveAnime,
	onRemoveHistory,
	onIncrement,
	onToggleFavorite,
	onEdit,
	onCardFocusIndex,
	viewMode,
	hasMore,
	isLoadingMore,
	onLoadMore,
}: LibraryContentProps) {
	if (isLoading) {
		return (
			<div
				className={cn(
					activeTab === "history"
						? "space-y-2.5"
						: viewMode === "grid"
							? "waluna-content-card-grid"
							: "space-y-2.5",
				)}
				aria-busy="true"
			>
				{LOADING_SLOTS.map((slot) =>
					activeTab === "history" ? (
						<HistoryCard key={slot} loading />
					) : (
						<LibraryAnimeCard key={slot} viewMode={viewMode} loading />
					),
				)}
			</div>
		);
	}

	if (activeTab === "stats") {
		const days = stats?.daysWatched ?? 0;
		const avg =
			stats && stats.meanScore > 0 ? stats.meanScore.toFixed(1) : "—";
		return (
			<div key="stats" className="library-reveal library-delay-2">
				<div className="flex flex-col items-center justify-center rounded-xl bg-zinc-900/40 px-6 py-16 text-center">
					<div className="mb-4 flex size-11 items-center justify-center rounded-full bg-zinc-900 text-zinc-400">
						<BarChart3 className="size-5" />
					</div>
					<h3 className="text-sm font-semibold text-zinc-100">Estatísticas</h3>
					<p className="mt-1 max-w-sm text-xs text-zinc-500">
						Gráficos e análises detalhadas da sua biblioteca serão exibidos
						aqui.
					</p>
					{stats && stats.totalAnime > 0 && (
						<div className="mt-6 flex flex-wrap items-center justify-center gap-6 text-xs text-zinc-400 tabular-nums">
							<div>
								<span className="block text-base font-semibold text-zinc-100">
									{stats.totalAnime}
								</span>
								<span>obras</span>
							</div>
							<div>
								<span className="block text-base font-semibold text-zinc-100">
									{stats.totalEpisodes}
								</span>
								<span>episódios</span>
							</div>
							<div>
								<span className="block text-base font-semibold text-zinc-100">
									{days.toFixed(1)}
								</span>
								<span>dias</span>
							</div>
							<div>
								<span className="block text-base font-semibold text-zinc-100">
									{avg}
								</span>
								<span>média</span>
							</div>
						</div>
					)}
				</div>
			</div>
		);
	}

	if (activeTab === "history") {
		return (
			<div key="history" className="library-reveal library-delay-2">
				<HistoryList
					items={historyItems}
					onRemove={onRemoveHistory}
					hasMore={hasMore}
					isLoadingMore={isLoadingMore}
					onLoadMore={onLoadMore}
				/>
			</div>
		);
	}

	const copy = tabCopy[activeTab];
	return (
		<div
			key={`${activeTab}-${viewMode}`}
			className="library-reveal library-delay-2"
		>
			<AnimeRail
				items={animeItems}
				emptyTitle={copy.emptyTitle}
				emptyCopy={copy.emptyCopy}
				onRemove={onRemoveAnime}
				onIncrement={onIncrement}
				onToggleFavorite={onToggleFavorite}
				onEdit={onEdit}
				onCardFocusIndex={onCardFocusIndex}
				preferWatchLink={activeTab === "continue" || activeTab === "watching"}
				viewMode={viewMode}
				hasMore={hasMore}
				isLoadingMore={isLoadingMore}
				onLoadMore={onLoadMore}
			/>
		</div>
	);
}
