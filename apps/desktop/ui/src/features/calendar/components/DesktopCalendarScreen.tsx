import { useI18n } from "@/lib/i18n";
import type { AiringSeason } from "@/server/anime";
import type {
	CalendarTab,
	CalendarViewMode,
} from "../types/calendar.types";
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
	viewMode: CalendarViewMode;
	season: AiringSeason;
	year: number;
	onTabChange: (tab: CalendarTab) => void;
	onViewModeChange: (view: CalendarViewMode) => void;
	onSeasonChange: (next: { season: AiringSeason; year: number }) => void;
}) {
	const { t } = useI18n();
	const releaseViewMode = viewMode === "list" ? "list" : "grid";

	return (
		<div className="min-h-[calc(100dvh-var(--waluna-nav-space,5rem))] bg-zinc-950 pb-10 text-zinc-100">
			<header className="waluna-page-gutter mx-auto max-w-[1920px] pb-5 pt-7 sm:pb-6 sm:pt-9">
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<h1 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">
						{t("calendar.title")}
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
				<div key={activeTab} className="waluna-calendar-view-enter">
					{activeTab === "episodes" ? (
						<EpisodeCalendar
							season={season}
							year={year}
							viewMode={viewMode}
							onSeasonChange={onSeasonChange}
						/>
					) : (
						<ReleaseCalendar viewMode={releaseViewMode} />
					)}
				</div>
			</main>
		</div>
	);
}
