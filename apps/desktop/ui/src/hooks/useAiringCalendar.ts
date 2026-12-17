import { queryOptions, useQuery } from "@tanstack/react-query";
import {
	type AiringCalendarResponse,
	type AiringRelease,
	type AiringSeason,
	getAiringCalendarFn,
} from "@/server/anime";

const CALENDAR_STALE_TIME = 1000 * 60 * 15;
const CALENDAR_GC_TIME = 1000 * 60 * 60;

export const AIRING_SEASONS = [
	"WINTER",
	"SPRING",
	"SUMMER",
	"FALL",
] as const satisfies readonly AiringSeason[];

export const AIRING_SEASON_LABELS: Record<AiringSeason, string> = {
	WINTER: "Winter",
	SPRING: "Spring",
	SUMMER: "Summer",
	FALL: "Fall",
};

function airingCalendarOptions({
	season,
	year,
	page = 1,
	perPage = 50,
}: {
	season?: AiringSeason;
	year?: number;
	page?: number;
	perPage?: number;
}) {
	return queryOptions({
		queryKey: [
			"anime",
			"calendar",
			season || "current",
			year || "current",
			page,
			perPage,
		],
		queryFn: () =>
			getAiringCalendarFn({
				data: {
					season,
					year,
					page,
					perPage,
				},
			}),
		staleTime: CALENDAR_STALE_TIME,
		gcTime: CALENDAR_GC_TIME,
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	});
}

export function useAiringCalendar(params: {
	season?: AiringSeason;
	year?: number;
	page?: number;
	perPage?: number;
}) {
	return useQuery(airingCalendarOptions(params));
}

export function getCurrentAiringSeason(date = new Date()): {
	season: AiringSeason;
	year: number;
} {
	const month = date.getMonth() + 1;
	if (month <= 3) return { season: "WINTER", year: date.getFullYear() };
	if (month <= 6) return { season: "SPRING", year: date.getFullYear() };
	if (month <= 9) return { season: "SUMMER", year: date.getFullYear() };
	return { season: "FALL", year: date.getFullYear() };
}

export function getNextAiringSeason(season: AiringSeason, year: number) {
	const index = AIRING_SEASONS.indexOf(season);
	const nextIndex = (index + 1) % AIRING_SEASONS.length;
	return {
		season: AIRING_SEASONS[nextIndex],
		year: nextIndex === 0 ? year + 1 : year,
	};
}

export function getPreviousAiringSeason(season: AiringSeason, year: number) {
	const index = AIRING_SEASONS.indexOf(season);
	const previousIndex =
		(index - 1 + AIRING_SEASONS.length) % AIRING_SEASONS.length;
	return {
		season: AIRING_SEASONS[previousIndex],
		year: previousIndex === AIRING_SEASONS.length - 1 ? year - 1 : year,
	};
}

export function sortUpcomingReleases(releases: AiringRelease[]) {
	const nowSeconds = Date.now() / 1000;
	return [...releases].sort((a, b) => {
		const aFuture = a.airingAt >= nowSeconds ? 0 : 1;
		const bFuture = b.airingAt >= nowSeconds ? 0 : 1;
		if (aFuture !== bFuture) return aFuture - bFuture;
		return a.airingAt - b.airingAt;
	});
}

export function normalizeCalendarResponse(
	response: AiringCalendarResponse | null | undefined,
) {
	return response?.ok ? response.data || [] : [];
}
