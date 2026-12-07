import { Link } from "@tanstack/react-router";
import {
	Check,
	ChevronLeft,
	ChevronRight,
	Clock3,
	RefreshCw,
} from "lucide-react";
import { memo, useMemo, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { ContentViewMode } from "@/components/ui/view-mode-toggle";
import {
	AIRING_SEASON_LABELS,
	getCurrentAiringSeason,
	getNextAiringSeason,
	getPreviousAiringSeason,
	normalizeCalendarResponse,
	sortUpcomingReleases,
	useAiringCalendar,
} from "@/hooks/useAiringCalendar";
import { useLibraryCalendarState } from "@/hooks/useLibrary";
import { cn } from "@/lib/utils";
import type { AiringSeason } from "@/server/anime";
import { useCalendarClock } from "../hooks/useCalendarClock";
import type {
	EpisodeCalendarItem,
	EpisodeCalendarScope,
} from "../types/calendar.types";
import {
	buildEpisodeCalendarItems,
	formatAiringCountdown,
	formatLocalCalendarDate,
	formatLocalTime,
	getAiringState,
	groupEpisodeItemsByDay,
} from "../utils/calendar-utils";
import { CalendarDayHeader, CalendarMessage } from "./CalendarState";

const LOADING_EPISODES = ["one", "two", "three", "four", "five", "six"];

const scopes: Array<{ id: EpisodeCalendarScope; label: string }> = [
	{ id: "all", label: "Todos" },
	{ id: "my-list", label: "Minha lista" },
	{ id: "watching", label: "Assistindo" },
];

export function EpisodeCalendar({
	season,
	year,
	viewMode,
	onSeasonChange,
}: {
	season: AiringSeason;
	year: number;
	viewMode: ContentViewMode;
	onSeasonChange: (next: { season: AiringSeason; year: number }) => void;
}) {
	const [scope, setScope] = useState<EpisodeCalendarScope>("all");
	const now = useCalendarClock();
	const calendar = useAiringCalendar({ season, year, perPage: 50 });
	const releases = useMemo(
		() => sortUpcomingReleases(normalizeCalendarResponse(calendar.data)),
		[calendar.data],
	);
	const calendarMembershipRequest = useMemo(
		() =>
			releases.map((release) => ({
				anilistId: release.animeId,
				episodeNumber: release.episode,
			})),
		[releases],
	);
	const library = useLibraryCalendarState(calendarMembershipRequest);
	const items = useMemo(
		() => buildEpisodeCalendarItems(releases, scope, library.data),
		[library.data, releases, scope],
	);
	const days = useMemo(() => groupEpisodeItemsByDay(items, now), [items, now]);
	const previous = getPreviousAiringSeason(season, year);
	const next = getNextAiringSeason(season, year);
	const current = getCurrentAiringSeason();

	return (
		<section aria-label="Calendário de episódios" className="space-y-8">
			<div className="flex flex-wrap items-center gap-2.5">
				<div className="inline-flex items-center rounded-lg bg-zinc-900/70 p-1">
					<button
						type="button"
						onClick={() => onSeasonChange(previous)}
						className="flex size-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
						aria-label="Season anterior"
					>
						<ChevronLeft className="size-4" aria-hidden="true" />
					</button>
					<div className="min-w-32 px-3 text-center text-sm font-medium tabular-nums text-zinc-100">
						{AIRING_SEASON_LABELS[season]} {year}
					</div>
					<button
						type="button"
						onClick={() => onSeasonChange(next)}
						className="flex size-8 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
						aria-label="Próxima season"
					>
						<ChevronRight className="size-4" aria-hidden="true" />
					</button>
				</div>

				{(season !== current.season || year !== current.year) && (
					<button
						type="button"
						onClick={() => onSeasonChange(current)}
						className="h-10 rounded-lg px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
					>
						Season atual
					</button>
				)}

				<div className="ml-auto inline-flex items-center gap-1 rounded-lg bg-zinc-900/70 p-1">
					{scopes.map((item) => {
						const active = scope === item.id;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => setScope(item.id)}
								aria-pressed={active}
								className={cn(
									"h-8 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
									active
										? "bg-zinc-800 text-zinc-100"
										: "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-100",
								)}
							>
								{item.label}
							</button>
						);
					})}
				</div>
			</div>

			{calendar.isLoading && releases.length === 0 ? (
				<div className="space-y-4" aria-busy="true">
					<span className="sr-only">Carregando episódios</span>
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
			) : calendar.isError ? (
				<CalendarMessage
					title="AniList indisponível"
					copy="Não foi possível carregar o calendário de episódios."
					action={
						<button
							type="button"
							onClick={() => calendar.refetch()}
							className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-100 px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-white"
						>
							<RefreshCw className="size-3.5" aria-hidden="true" />
							Tentar novamente
						</button>
					}
				/>
			) : days.length === 0 ? (
				<CalendarMessage
					title="Nenhum episódio"
					copy={
						scope === "all"
							? "Não há exibições nesta season."
							: "Nenhum anime da sua biblioteca corresponde a este filtro."
					}
				/>
			) : (
				<div className="space-y-10">
					{days.map((day) => {
						const timestamp = day.items[0]?.release.airingAt * 1000;
						return (
							<section key={day.key} className="space-y-4">
								<CalendarDayHeader
									title={day.title}
									subtitle={
										Number.isFinite(timestamp)
											? formatLocalCalendarDate(timestamp)
											: undefined
									}
									countLabel={`${day.items.length} ${day.items.length === 1 ? "episódio" : "episódios"}`}
								/>
								<div
									className={cn(
										viewMode === "grid"
											? "waluna-content-card-grid"
											: "space-y-2.5",
									)}
								>
									{day.items.map((item, index) => (
										<EpisodeCalendarCard
											key={item.release.id}
											item={item}
											index={index}
											now={now}
											viewMode={viewMode}
										/>
									))}
								</div>
							</section>
						);
					})}
				</div>
			)}
		</section>
	);
}

const EpisodeCalendarCard = memo(function EpisodeCalendarCard({
	item,
	index = 0,
	now = 0,
	viewMode,
	loading = false,
}: {
	item?: EpisodeCalendarItem;
	index?: number;
	now?: number;
	viewMode: ContentViewMode;
	loading?: boolean;
}) {
	if (loading || !item) {
		if (viewMode === "grid") {
			return (
				<article
					className="flex h-full flex-col overflow-hidden rounded-xl border border-zinc-900/80 bg-zinc-950"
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
					<div className="hidden flex-col justify-center gap-1.5 border-l border-zinc-900 px-5 text-xs sm:flex">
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
		? "Assistido"
		: state === "aired"
			? "Já lançado"
			: state === "today"
				? "Hoje"
				: null;
	const meta = [
		release.format,
		release.duration ? `${release.duration} min` : null,
	].filter(Boolean);
	const localTime = formatLocalTime(release.airingAt * 1000);
	const countdown = formatAiringCountdown(release.airingAt, now);

	if (viewMode === "grid") {
		return (
			<Link
				to="/info/$id"
				params={{ id: String(release.animeId) }}
				search={{ source: "anilist" }}
				className="library-stagger-item group flex h-full flex-col overflow-hidden rounded-xl border border-zinc-900/80 bg-zinc-950 text-zinc-100 transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-zinc-800 hover:bg-zinc-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
				style={{ animationDelay: `${Math.min(index, 10) * 35}ms` }}
			>
				<div className="relative isolate aspect-[2/3] overflow-hidden bg-zinc-900">
					<OptimizedImage
						src={image}
						alt={release.displayTitle}
						variant="poster"
						className="size-full"
						imgClassName="transform-gpu scale-[1.01] opacity-90 transition duration-300 group-hover:scale-[1.04] group-hover:opacity-100"
					/>
					<div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-zinc-950/75 via-zinc-950/20 to-transparent" />
					<div className="absolute left-2 top-2 rounded-md bg-zinc-950/90 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-100">
						EP {release.episode}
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
		<article
			className="library-stagger-item group overflow-hidden rounded-xl border border-transparent bg-zinc-900/35 transition-[border-color,background-color] duration-200 hover:border-zinc-800/80 hover:bg-zinc-900/65"
			style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
		>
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
						imgClassName="opacity-90 transition duration-300 group-hover:scale-[1.03] group-hover:opacity-100"
					/>
					<div className="absolute left-1.5 top-1.5 rounded bg-zinc-950/90 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-100">
						EP {release.episode}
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
						{[`Episódio ${release.episode}`, ...meta].join(" · ")}
					</p>
				</div>
				<div className="flex flex-col items-end justify-center border-l border-zinc-900 px-5 py-3 text-right">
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
					? "bg-emerald-950/95 text-emerald-300"
					: state === "today"
						? "bg-red-950/95 text-red-200"
						: "bg-zinc-950/90 text-zinc-300",
			)}
		>
			{watched ? (
				<Check className="size-2.5" aria-hidden="true" />
			) : (
				<span
					className={cn(
						"size-1.5 rounded-full",
						state === "today" ? "bg-red-400" : "bg-zinc-500",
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
			? "text-red-300"
			: state === "aired"
				? "text-zinc-400"
				: "text-zinc-300",
	);
}
