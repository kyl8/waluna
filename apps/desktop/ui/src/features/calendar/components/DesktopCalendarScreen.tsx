import type { ContentViewMode } from "@/components/ui/view-mode-toggle";
import type { AiringSeason } from "@/server/anime";
import type { CalendarTab } from "../types/calendar.types";
import { CalendarTabs } from "./CalendarTabs";
import { EpisodeCalendar } from "./EpisodeCalendar";
import { ReleaseCalendar } from "./ReleaseCalendar";

export function DesktopCalendarScreen({
	activeTab,
	viewMode,
	season,
	year,
	onTabChange,
	onViewModeChange,
	onSeasonChange,
}: {
	activeTab: CalendarTab;
	viewMode: ContentViewMode;
	season: AiringSeason;
	year: number;
	onTabChange: (tab: CalendarTab) => void;
	onViewModeChange: (view: ContentViewMode) => void;
	onSeasonChange: (next: { season: AiringSeason; year: number }) => void;
}) {
	return (
		<div className="min-h-dvh bg-zinc-950 pb-12 text-zinc-100">
			<header className="waluna-page-gutter mx-auto max-w-[1920px] pb-5 pt-8 sm:pb-6 sm:pt-10">
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<h1 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
						Calendário
					</h1>
					<CalendarTabs
						activeTab={activeTab}
						viewMode={viewMode}
						onTabChange={onTabChange}
						onViewModeChange={onViewModeChange}
					/>
				</div>
			</header>

			<main className="waluna-page-gutter mx-auto max-w-[1920px]">
				<div key={activeTab} className="library-reveal">
					{activeTab === "episodes" ? (
						<EpisodeCalendar
							season={season}
							year={year}
							viewMode={viewMode}
							onSeasonChange={onSeasonChange}
						/>
					) : (
						<ReleaseCalendar viewMode={viewMode} />
					)}
				</div>
			</main>
		</div>
	);
}
