import { Link } from "@tanstack/react-router";
import {
	Check,
	ChevronLeft,
	ChevronRight,
	Clock3,
	RefreshCw,
} from "lucide-react";
import { memo, startTransition, useEffect, useMemo, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import {
	getCurrentAiringSeason,
	getNextAiringSeason,
	getPreviousAiringSeason,
	normalizeCalendarResponse,
	sortUpcomingReleases,
	useAiringCalendar,
} from "@/hooks/useAiringCalendar";
import { useLibraryCalendarState } from "@/hooks/useLibrary";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AiringSeason } from "@/server/anime";
import { useCalendarClock } from "../hooks/useCalendarClock";
import type {
	CalendarFilter,
	CalendarViewMode,
	EpisodeCalendarItem,
	EpisodeCalendarScope,
} from "../types/calendar.types";
import {
	buildEpisodeCalendarItems,
	filterCalendarReleases,
	formatAiringCountdown,
	formatLocalTime,
	formatMonthYearLabel,
	getAiringState,
	getDefaultMonthForSeason,
	getSeasonForMonth,
	groupEpisodeItemsByDay,
} from "../utils/calendar-utils";
import { CalendarDayHeader, CalendarMessage } from "./CalendarState";
import { EpisodeMonthCalendar } from "./EpisodeMonthCalendar";

const LOADING_EPISODES = ["one", "two", "three", "four", "five", "six"];
const INITIAL_VISIBLE_DAYS = 5;
const LOAD_MORE_DAYS = 5;

const scopes: Array<{ id: EpisodeCalendarScope; labelKey: TranslationKey }> = [
	{ id: "all", labelKey: "calendar.scope.all" },
	{ id: "my-list", labelKey: "calendar.scope.myList" },
	{ id: "watching", labelKey: "calendar.scope.watching" },
];

const temporalFilters: Array<{ id: CalendarFilter; labelKey: TranslationKey }> =
	[
		{ id: "all", labelKey: "calendar.filter.all" },
		{ id: "upcoming", labelKey: "calendar.filter.upcoming" },
		{ id: "aired", labelKey: "calendar.filter.aired" },
	];

const seasonLabelKeys: Record<AiringSeason, TranslationKey> = {
	WINTER: "calendar.season.winter",
	SPRING: "calendar.season.spring",
	SUMMER: "calendar.season.summer",
	FALL: "calendar.season.fall",
};

export function EpisodeCalendar({
	season,
	year,
	viewMode,
	onSeasonChange,
}: {
	season: AiringSeason;
	year: number;
	viewMode: CalendarViewMode;
	onSeasonChange: (next: { season: AiringSeason; year: number }) => void;
}) {
	const { t, locale } = useI18n();
	const [scope, setScope] = useState<EpisodeCalendarScope>("all");
	const [temporalFilter, setTemporalFilter] = useState<CalendarFilter>("all");
	const [visibleDayCount, setVisibleDayCount] = useState(INITIAL_VISIBLE_DAYS);
	const [loadMoreNode, setLoadMoreNode] = useState<HTMLDivElement | null>(null);
	const now = useCalendarClock();
	const [calendarMonth, setCalendarMonth] = useState(() =>
		getDefaultMonthForSeason(season, year, now),
	);

	// Keep displayed month aligned if season/year changes from URL or season arrows
	useEffect(() => {
		const monthSeason = getSeasonForMonth(
			calendarMonth.year,
			calendarMonth.month,
		);
		if (monthSeason.season !== season || monthSeason.year !== year) {
			setCalendarMonth(getDefaultMonthForSeason(season, year, now));
		}
	}, [calendarMonth.month, calendarMonth.year, now, season, year]);

	// Reset progressive day window on filter/season/view change so switching Assistindo -> Todos mounts ~5 days instantly instead of 800+ DOM nodes at once
	useEffect(() => {
		setVisibleDayCount(INITIAL_VISIBLE_DAYS);
	}, [scope, temporalFilter, season, year, viewMode]);

	const calendar = useAiringCalendar({ season, year, perPage: 50 });
	const releases = useMemo(
		() => sortUpcomingReleases(normalizeCalendarResponse(calendar.data)),
		[calendar.data],
	);
	const calendarMembershipRequest = useMemo(() => {
		const seen = new Set<number>();
		const list: Array<{ anilistId: number; episodeNumber: number }> = [];
		for (const release of releases) {
			if (seen.has(release.animeId)) continue;
			seen.add(release.animeId);
			list.push({
				anilistId: release.animeId,
				episodeNumber: release.episode,
			});
		}
		return list;
	}, [releases]);
	const library = useLibraryCalendarState(calendarMembershipRequest);

	const scopeCounts = useMemo(() => {
		const myListIds = new Set(
			(library.data?.anime ?? []).map((entry) => entry.anilistId),
		);
		const watchingIds = new Set(
			(library.data?.anime ?? [])
				.filter((entry) => entry.status === "watching")
				.map((entry) => entry.anilistId),
		);
		const seasonAnimeIds = new Set(releases.map((r) => r.animeId));
		let myListCount = 0;
		let watchingCount = 0;
		for (const id of seasonAnimeIds) {
			if (myListIds.has(id)) myListCount++;
			if (watchingIds.has(id)) watchingCount++;
		}
		return { myListCount, watchingCount };
	}, [library.data?.anime, releases]);

	const filteredReleases = useMemo(
		() =>
			viewMode === "calendar"
				? releases
				: filterCalendarReleases(releases, "", temporalFilter, now, locale),
		[locale, now, releases, temporalFilter, viewMode],
	);

	const items = useMemo(
		() => buildEpisodeCalendarItems(filteredReleases, scope, library.data),
		[filteredReleases, library.data, scope],
	);
	const days = useMemo(
		() => groupEpisodeItemsByDay(items, now, locale),
		[items, locale, now],
	);
	const visibleDays = useMemo(
		() => days.slice(0, visibleDayCount),
		[days, visibleDayCount],
	);
	const hasMoreDays = days.length > visibleDayCount;

	useEffect(() => {
		if (!loadMoreNode || !hasMoreDays || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries[0]?.isIntersecting) return;
				startTransition(() => {
					setVisibleDayCount((current) => current + LOAD_MORE_DAYS);
				});
			},
			{ rootMargin: "420px 0px" },
		);
		observer.observe(loadMoreNode);
		return () => observer.disconnect();
	}, [hasMoreDays, loadMoreNode]);

	const previous = getPreviousAiringSeason(season, year);
	const next = getNextAiringSeason(season, year);
	const current = getCurrentAiringSeason(new Date(now));
	const todayDate = new Date(now);
	const isCurrentMonth =
		calendarMonth.year === todayDate.getFullYear() &&
		calendarMonth.month === todayDate.getMonth();

	function shiftCalendarMonth(delta: number) {
		const target = new Date(calendarMonth.year, calendarMonth.month + delta, 1);
		const nextYear = target.getFullYear();
		const nextMonth = target.getMonth();
		setCalendarMonth({ year: nextYear, month: nextMonth });
		const targetSeason = getSeasonForMonth(nextYear, nextMonth);
		if (targetSeason.season !== season || targetSeason.year !== year) {
			onSeasonChange(targetSeason);
		}
	}

	function jumpToTodayMonth() {
		const today = new Date(now);
		const nextYear = today.getFullYear();
		const nextMonth = today.getMonth();
		setCalendarMonth({ year: nextYear, month: nextMonth });
		const targetSeason = getSeasonForMonth(nextYear, nextMonth);
		if (targetSeason.season !== season || targetSeason.year !== year) {
			onSeasonChange(targetSeason);
		}
	}

	return (
		<section aria-label={t("calendar.episodes.sectionAria")} className="space-y-7">
			<div className="flex flex-wrap items-center gap-2.5">
				{viewMode === "calendar" ? (
					<>
						<div className="inline-flex items-center rounded-xl bg-zinc-900/55 p-1">
							<button
								type="button"
								onClick={() => shiftCalendarMonth(-1)}
								className="flex size-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
								aria-label={t("calendar.month.prevAria")}
							>
								<ChevronLeft className="size-4" aria-hidden="true" />
							</button>
							<div className="min-w-40 px-3 text-center text-sm font-medium tabular-nums text-zinc-100">
								{formatMonthYearLabel(
									calendarMonth.year,
									calendarMonth.month,
									locale,
								)}
							</div>
							<button
								type="button"
								onClick={() => shiftCalendarMonth(1)}
								className="flex size-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
								aria-label={t("calendar.month.nextAria")}
							>
								<ChevronRight className="size-4" aria-hidden="true" />
							</button>
						</div>

						{!isCurrentMonth && (
							<button
								type="button"
								onClick={jumpToTodayMonth}
								className="h-10 rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
							>
								{t("calendar.today")}
							</button>
						)}
					</>
				) : (
					<>
						<div className="inline-flex items-center rounded-xl bg-zinc-900/55 p-1">
							<button
								type="button"
								onClick={() => onSeasonChange(previous)}
								className="flex size-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
								aria-label={t("calendar.season.prevAria")}
							>
								<ChevronLeft className="size-4" aria-hidden="true" />
							</button>
							<div className="min-w-32 px-3 text-center text-sm font-medium tabular-nums text-zinc-100">
								{t(seasonLabelKeys[season])} {year}
							</div>
							<button
								type="button"
								onClick={() => onSeasonChange(next)}
								className="flex size-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
								aria-label={t("calendar.season.nextAria")}
							>
								<ChevronRight className="size-4" aria-hidden="true" />
							</button>
						</div>

						{(season !== current.season || year !== current.year) && (
							<button
								type="button"
								onClick={() => onSeasonChange(current)}
								className="h-10 rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
							>
								{t("calendar.season.current")}
							</button>
						)}

						<div className="inline-flex items-center gap-1 rounded-xl bg-zinc-900/55 p-1">
							{temporalFilters.map((filterItem) => {
								const active = temporalFilter === filterItem.id;
								return (
									<button
										key={filterItem.id}
										type="button"
										onClick={() =>
											startTransition(() => setTemporalFilter(filterItem.id))
										}
										aria-pressed={active}
										className={cn(
											"h-8 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
											active
												? "bg-zinc-800/90 text-zinc-100"
												: "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-100",
										)}
									>
										{t(filterItem.labelKey)}
									</button>
								);
							})}
						</div>
					</>
				)}

				<div className="ml-auto inline-flex items-center gap-1 rounded-xl bg-zinc-900/55 p-1">
					{scopes.map((item) => {
						const active = scope === item.id;
						const count =
							item.id === "my-list"
								? scopeCounts.myListCount
								: item.id === "watching"
									? scopeCounts.watchingCount
									: null;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => startTransition(() => setScope(item.id))}
								aria-pressed={active}
								className={cn(
									"inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
									active
										? "bg-zinc-800/90 text-zinc-100"
										: "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-100",
								)}
							>
								<span>{t(item.labelKey)}</span>
								{count !== null && count > 0 && (
									<span
										className={cn(
											"text-[11px] tabular-nums",
											active ? "text-zinc-300" : "text-zinc-500",
										)}
									>
										{count}
									</span>
								)}
							</button>
						);
					})}
				</div>
			</div>

			{calendar.isError ? (
				<CalendarMessage
					title={t("calendar.episodes.errorTitle")}
					copy={t("calendar.episodes.errorCopy")}
					action={
						<button
							type="button"
							onClick={() => calendar.refetch()}
							className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-300 px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
						>
							<RefreshCw className="size-3.5" aria-hidden="true" />
							{t("calendar.retry")}
						</button>
					}
				/>
			) : viewMode === "calendar" ? (
				<div
					key={`calendar-${calendarMonth.year}-${calendarMonth.month}-${scope}`}
					className="waluna-calendar-view-enter"
				>
					<EpisodeMonthCalendar
						year={calendarMonth.year}
						month={calendarMonth.month}
						items={items}
						now={now}
						loading={calendar.isLoading && releases.length === 0}
					/>
				</div>
			) : calendar.isLoading && releases.length === 0 ? (
				<div className="space-y-4" aria-busy="true">
					<span className="sr-only">{t("calendar.episodes.loadingSr")}</span>
					<CalendarDayHeader loading />
					<div
						className={cn(
							viewMode === "grid" ? "waluna-content-card-grid" : "space-y-2.5",
						)}
					>
						{LOADING_EPISODES.map((slot) => (
							<EpisodeCalendarCard key={slot} loading viewMode={viewMode} />
						))}
					</div>
				</div>
			) : days.length === 0 ? (
				<CalendarMessage
					title={t("calendar.episodes.emptyTitle")}
					copy={
						scope === "all"
							? t("calendar.episodes.emptyAll")
							: t("calendar.episodes.emptyLibrary")
					}
				/>
			) : (
				<div
					key={`${viewMode}-${scope}-${temporalFilter}`}
					className="waluna-calendar-view-enter space-y-10"
				>
					{visibleDays.map((day) => (
						<section key={day.key} className="space-y-4">
							<CalendarDayHeader title={day.title} />
							<div
								className={cn(
									viewMode === "grid"
										? "waluna-content-card-grid"
										: "space-y-2.5",
								)}
							>
								{day.items.map((item) => (
									<EpisodeCalendarCard
										key={item.release.id}
										item={item}
										now={now}
										viewMode={viewMode}
									/>
								))}
							</div>
						</section>
					))}

					{hasMoreDays && (
						<div ref={setLoadMoreNode} className="flex justify-center pt-2">
							<button
								type="button"
								onClick={() =>
									startTransition(() =>
										setVisibleDayCount((current) => current + LOAD_MORE_DAYS),
									)
								}
								className="inline-flex h-9 items-center rounded-xl bg-zinc-900/70 px-4 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
							>
								{t("calendar.episodes.loadMoreDays")}
							</button>
						</div>
					)}
				</div>
			)}
		</section>
	);
}

const EpisodeCalendarCard = memo(function EpisodeCalendarCard({
	item,
	now = 0,
	viewMode,
	loading = false,
}: {
	item?: EpisodeCalendarItem;
	now?: number;
	viewMode: "grid" | "list";
	loading?: boolean;
}) {
	const { t, locale, translateAnimeFormat } = useI18n();
	if (loading || !item) {
		if (viewMode === "grid") {
			return (
				<article
					className="flex h-full flex-col overflow-hidden rounded-xl bg-zinc-900/35"
					aria-busy="true"
				>
					<Skeleton
						containerClassName="block aspect-[2/3] leading-none"
						className="h-full rounded-none"
					/>
					<div className="flex flex-1 flex-col p-3">
						<h3 className="min-h-10 text-sm font-medium leading-5">
							<Skeleton count={2} />
						</h3>
						<p className="mt-1 text-xs">
							<Skeleton width="62%" />
						</p>
						<div className="mt-3 flex justify-between text-xs">
							<Skeleton width={48} />
							<Skeleton width={64} />
						</div>
					</div>
				</article>
			);
		}

		return (
			<article
				className="overflow-hidden rounded-xl bg-zinc-900/35"
				aria-busy="true"
			>
				<div className="grid grid-cols-[76px_minmax(0,1fr)] sm:grid-cols-[84px_minmax(0,1fr)_176px]">
					<Skeleton
						containerClassName="block aspect-[2/3] leading-none"
						className="h-full rounded-xl"
					/>
					<div className="flex min-w-0 flex-col justify-center px-4 py-3 text-sm leading-5 sm:px-5">
						<Skeleton width="68%" />
						<Skeleton width="42%" />
					</div>
					<div className="hidden flex-col justify-center gap-1.5 px-5 text-xs sm:flex">
						<Skeleton width={64} />
						<Skeleton width={84} />
					</div>
				</div>
			</article>
		);
	}

	const { release, watched } = item;
	const state = getAiringState(release.airingAt, now);
	const image =
		release.coverImage?.extraLarge ||
		release.coverImage?.large ||
		release.coverImage?.medium ||
		release.bannerImage;
	const stateLabel = watched
		? t("calendar.state.watched")
		: state === "aired"
			? t("calendar.state.aired")
			: state === "today"
				? t("calendar.today")
				: null;
	const meta = [
		release.format ? translateAnimeFormat(release.format) : null,
		release.duration
			? t("calendar.durationMin", { minutes: release.duration })
			: null,
	].filter(Boolean);
	const localTime = formatLocalTime(release.airingAt * 1000, locale);
	const countdown = formatAiringCountdown(release.airingAt, now, locale);

	if (viewMode === "grid") {
		return (
			<Link
				to="/info/$id"
				params={{ id: String(release.animeId) }}
				search={{ source: "anilist" }}
				className="waluna-calendar-card group flex h-full flex-col overflow-hidden rounded-xl bg-zinc-900/35 text-zinc-100 hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
			>
				<div className="relative isolate aspect-[2/3] overflow-hidden bg-zinc-900">
					<OptimizedImage
						src={image}
						alt={release.displayTitle}
						variant="poster"
						className="size-full"
						imgClassName="opacity-90 transition-opacity duration-200 group-hover:opacity-100"
					/>
					<div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-zinc-950/75 via-zinc-950/20 to-transparent" />
					<div className="absolute left-2 top-2 rounded-md bg-zinc-950/85 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-100">
						{t("calendar.epBadge", { episode: release.episode })}
					</div>
					{stateLabel && (
						<div className="absolute right-2 top-2">
							<EpisodeStateBadge
								state={state}
								watched={watched}
								label={stateLabel}
							/>
						</div>
					)}
				</div>
				<div className="flex flex-1 flex-col p-3">
					<h3 className="line-clamp-2 min-h-10 text-sm font-medium leading-5 text-zinc-100 transition-colors group-hover:text-white">
						{release.displayTitle}
					</h3>
					{meta.length > 0 && (
						<p className="mt-1 line-clamp-1 text-xs text-zinc-400">
							{meta.join(" · ")}
						</p>
					)}
					<div className="mt-auto flex items-center justify-between gap-2 pt-3 text-xs tabular-nums">
						<span className="inline-flex shrink-0 items-center gap-1 font-medium text-zinc-200">
							<Clock3 className="size-3 text-zinc-500" aria-hidden="true" />
							{localTime}
						</span>
						<span className={cn("truncate", countdownClass(state))}>
							{countdown}
						</span>
					</div>
				</div>
			</Link>
		);
	}

	return (
		<article className="group overflow-hidden rounded-xl bg-zinc-900/35 transition-colors duration-150 hover:bg-zinc-900/65">
			<div className="grid grid-cols-[84px_minmax(0,1fr)_176px]">
				<Link
					to="/info/$id"
					params={{ id: String(release.animeId) }}
					search={{ source: "anilist" }}
					className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-zinc-900"
				>
					<OptimizedImage
						src={image}
						alt={release.displayTitle}
						variant="poster"
						className="size-full"
						imgClassName="opacity-90 transition-opacity duration-200 group-hover:opacity-100"
					/>
					<div className="absolute left-1.5 top-1.5 rounded bg-zinc-950/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-100">
						{t("calendar.epBadge", { episode: release.episode })}
					</div>
				</Link>
				<div className="flex min-w-0 flex-col justify-center px-4 py-3 sm:px-5">
					<Link
						to="/info/$id"
						params={{ id: String(release.animeId) }}
						search={{ source: "anilist" }}
						className="line-clamp-2 text-sm font-medium leading-5 text-zinc-100 transition-colors hover:text-white sm:text-[15px]"
					>
						{release.displayTitle}
					</Link>
					<p className="mt-1 line-clamp-1 text-xs text-zinc-400">
						{[
							t("calendar.episodeLabel", { episode: release.episode }),
							...meta,
						].join(" · ")}
					</p>
				</div>
				<div className="flex flex-col items-end justify-center px-5 py-3 text-right">
					{stateLabel && (
						<EpisodeStateBadge
							state={state}
							watched={watched}
							label={stateLabel}
						/>
					)}
					<div
						className={cn(
							"flex items-center gap-1.5 tabular-nums",
							stateLabel && "mt-2",
						)}
					>
						<Clock3 className="size-3.5 text-zinc-500" aria-hidden="true" />
						<span className="text-base font-semibold tracking-tight text-zinc-100">
							{localTime}
						</span>
					</div>
					<p className={cn("mt-1", countdownClass(state))}>{countdown}</p>
				</div>
			</div>
		</article>
	);
});

function EpisodeStateBadge({
	state,
	watched,
	label,
}: {
	state: ReturnType<typeof getAiringState>;
	watched: boolean;
	label: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold",
				watched
					? "bg-emerald-950/90 text-emerald-300"
					: state === "today"
						? "bg-zinc-300 text-zinc-950"
						: "bg-zinc-950/85 text-zinc-300",
			)}
		>
			{watched ? (
				<Check className="size-2.5" aria-hidden="true" />
			) : (
				<span
					className={cn(
						"size-1.5 rounded-full",
						state === "today" ? "bg-zinc-950" : "bg-zinc-500",
					)}
				/>
			)}
			{label}
		</span>
	);
}

function countdownClass(state: ReturnType<typeof getAiringState>) {
	return cn(
		"text-[11px] font-medium tabular-nums",
		state === "today"
			? "text-zinc-100"
			: state === "aired"
				? "text-zinc-500"
				: "text-zinc-400",
	);
}
