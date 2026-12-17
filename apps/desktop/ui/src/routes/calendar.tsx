import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { DesktopCalendarScreen } from "@/features/calendar/components/DesktopCalendarScreen";
import {
	type CalendarTab,
	type CalendarViewMode,
	calendarTabValues,
	calendarViewModeValues,
} from "@/features/calendar/types/calendar.types";
import {
	AIRING_SEASONS,
	getCurrentAiringSeason,
} from "@/hooks/useAiringCalendar";
import {
	parseEnum,
	parseOptionalEnumWithFallback,
	parseOptionalIntInRange,
} from "@/lib/search-params";

type AiringSeason = (typeof AIRING_SEASONS)[number];

type CalendarSearch = {
	season?: AiringSeason;
	year?: number;
	tab?: CalendarTab;
	view?: CalendarViewMode;
};

function validateCalendarSearch(
	search: Record<string, unknown>,
): CalendarSearch {
	return {
		season: parseEnum(search.season, AIRING_SEASONS),
		year: parseOptionalIntInRange(search.year, 2000, 2100),
		tab: parseOptionalEnumWithFallback(
			search.tab,
			calendarTabValues,
			"episodes",
		),
		view: parseOptionalEnumWithFallback(
			search.view,
			calendarViewModeValues,
			"grid",
		),
	};
}

export const Route = createFileRoute("/calendar")({
	validateSearch: validateCalendarSearch,
	component: CalendarRoute,
});

function CalendarRoute() {
	const navigate = useNavigate({ from: Route.fullPath });
	const search = Route.useSearch();
	const fallback = getCurrentAiringSeason();

	return (
		<DesktopCalendarScreen
			activeTab={(search.tab || "episodes") as CalendarTab}
			onSeasonChange={(next) =>
				navigate({
					search: (previous) => ({ ...previous, ...next }),
					replace: true,
				})
			}
			onTabChange={(tab) =>
				navigate({
					search: (previous) => ({
						...previous,
						tab,
						view:
							tab === "releases" && previous.view === "calendar"
								? "grid"
								: previous.view,
					}),
					replace: true,
				})
			}
			onViewModeChange={(view) =>
				navigate({
					search: (previous) => ({
						...previous,
						view,
						tab: view === "calendar" ? "episodes" : previous.tab,
					}),
					replace: true,
				})
			}
			season={search.season || fallback.season}
			viewMode={(search.view || "grid") as CalendarViewMode}
			year={search.year || fallback.year}
		/>
	);
}
