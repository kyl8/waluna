import { Link } from "@tanstack/react-router";
import {
	ChevronDown,
	ChevronUp,
	Download,
	Filter,
	Info,
	Loader2,
	Play,
	Radio,
	RefreshCw,
	Search,
	X,
} from "lucide-react";
import {
	lazy,
	memo,
	type ReactNode,
	Suspense,
	startTransition,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { FilePickerView } from "@/components/media/episode-source-modal/sub/FilePickerView";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { ContentViewMode } from "@/components/ui/view-mode-toggle";
import { useLibraryAllEntries } from "@/hooks/useLibrary";
import { useStartDownload } from "@/hooks/useTorrent";
import { useTorrentPlayback } from "@/hooks/useTorrentPlayback";
import { useTorrentProviderConfig } from "@/hooks/useTorrentProviderConfig";
import {
	getUiLocale,
	type TranslationKey,
	t as translate,
	type UiLocale,
	useI18n,
} from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentResult } from "@/server/torrent-providers";
import {
	useNekoBtReleases,
	useTorrentReleaseDetails,
} from "../hooks/useNekoBtReleases";
import type {
	CalendarReleaseGroup,
	EpisodeCalendarScope,
	ReleaseCalendarFilters,
} from "../types/calendar.types";
import {
	filterReleaseGroupsByLibrary,
	formatBytes,
	formatLocalDateTime,
	formatReleaseEpisode,
	getReleaseGroupName,
	getReleaseLanguageCodes,
	getSingleReleaseEpisode,
	groupCalendarReleases,
	groupReleaseGroupsByDay,
} from "../utils/calendar-utils";
import { CalendarDayHeader, CalendarMessage } from "./CalendarState";
import {
	emptyReleaseFilters,
	type ReleaseFilterOptions,
	ReleaseFiltersDialog,
} from "./ReleaseFiltersDialog";

const ReleaseMarkdown = lazy(() => import("./ReleaseMarkdown"));
const LOADING_RELEASES = [
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
];

const releaseScopes: Array<{
	id: EpisodeCalendarScope;
	labelKey: TranslationKey;
}> = [
	{ id: "all", labelKey: "calendar.scope.all" },
	{ id: "my-list", labelKey: "calendar.scope.myList" },
	{ id: "watching", labelKey: "calendar.scope.watching" },
];

export function ReleaseCalendar({ viewMode }: { viewMode: ContentViewMode }) {
	const { t, locale } = useI18n();
	const [filters, setFilters] = useState<ReleaseCalendarFilters>(() =>
		emptyReleaseFilters(),
	);
	const [scope, setScope] = useState<EpisodeCalendarScope>("all");
	const [filtersOpen, setFiltersOpen] = useState(false);
	const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
	const [gridAlternativesKey, setGridAlternativesKey] = useState<string | null>(
		null,
	);
	const [detailsSelection, setDetailsSelection] =
		useState<ReleaseDetailsSelection | null>(null);
	const [searchInput, setSearchInput] = useState("");
	const searchQuery = useDebouncedValue(searchInput.trim(), 350);
	const [downloadingId, setDownloadingId] = useState<string | null>(null);
	const config = useTorrentProviderConfig();
	const enabled =
		config.data?.provider === "nekobt" &&
		config.data.nekobt.apiKeyConfigured === true;
	const libraryEntries = useLibraryAllEntries(enabled);
	const layout = useReleaseLayout(viewMode);
	const query = useNekoBtReleases({
		filters,
		enabled,
		query: searchQuery,
		initialPageSize: layout.initialRawPageSize,
		nextPageSize: layout.nextRawPageSize,
	});
	const [loadMoreNode, setLoadMoreNode] = useState<HTMLDivElement | null>(null);
	const [requestedGroupCount, setRequestedGroupCount] = useState(
		layout.initialGroupCount,
	);
	const paginationRef = useRef({
		requestedGroupCount,
		visibleGroupCount: 0,
		rowSize: layout.rowSize,
		hasNextPage: false,
		bufferedGroupCount: 0,
	});
	const seenFilterOptionsRef = useRef<{
		audioLanguages: Set<string>;
		subtitleLanguages: Set<string>;
		groups: Map<string, string>;
	}>({
		audioLanguages: new Set(),
		subtitleLanguages: new Set(),
		groups: new Map(),
	});
	const download = useStartDownload();
	const playback = useTorrentPlayback();
	const releases = useMemo(
		() => query.data?.pages.flatMap((page) => page.data) ?? [],
		[query.data],
	);
	const media = useMemo(
		() =>
			Object.assign({}, ...(query.data?.pages.map((page) => page.media) ?? [])),
		[query.data],
	);
	const allGroups = useMemo(
		() => groupCalendarReleases(releases, media),
		[media, releases],
	);
	const groups = useMemo(
		() =>
			filterReleaseGroupsByLibrary(
				allGroups,
				libraryEntries.data ?? [],
				scope,
			),
		[allGroups, libraryEntries.data, scope],
	);
	const scopeCounts = useMemo(() => {
		const entries = libraryEntries.data ?? [];
		if (entries.length === 0 || allGroups.length === 0) {
			return { myList: 0, watching: 0 };
		}
		return {
			myList: filterReleaseGroupsByLibrary(allGroups, entries, "my-list").length,
			watching: filterReleaseGroupsByLibrary(allGroups, entries, "watching")
				.length,
		};
	}, [allGroups, libraryEntries.data]);
	const isBufferingFirstPage =
		!query.isError &&
		groups.length < layout.initialGroupCount &&
		Boolean(query.hasNextPage);
	const visibleGroupCount = isBufferingFirstPage
		? 0
		: Math.min(groups.length, requestedGroupCount);
	const visibleGroups = useMemo(
		() => groups.slice(0, visibleGroupCount),
		[groups, visibleGroupCount],
	);
	const days = useMemo(
		() => groupReleaseGroupsByDay(visibleGroups, Date.now(), locale),
		[locale, visibleGroups],
	);
	const filterOptions = useMemo(
		() => mergeFilterOptions(seenFilterOptionsRef.current, releases),
		[releases],
	);
	const activeFilterCount = Object.values(filters).filter(
		(value) => value !== null,
	).length;
	const gridAlternatives = gridAlternativesKey
		? (groups.find((group) => group.key === gridAlternativesKey) ?? null)
		: null;
	const queryResetKey = `${scope}:${searchQuery}:${JSON.stringify(filters)}`;
	const hasMoreToDisplay = Boolean(
		query.hasNextPage || groups.length > visibleGroupCount,
	);
	const isFillingGroupTarget = requestedGroupCount > visibleGroupCount;

	// Only reset pagination when query/filter/scope changes — never on viewMode toggle or window resize
	const initialGroupCountRef = useRef(layout.initialGroupCount);
	initialGroupCountRef.current = layout.initialGroupCount;
	const prevResetKeyRef = useRef(queryResetKey);

	useEffect(() => {
		if (prevResetKeyRef.current === queryResetKey) return;
		prevResetKeyRef.current = queryResetKey;
		setRequestedGroupCount(initialGroupCountRef.current);
	}, [queryResetKey]);

	useEffect(() => {
		setRequestedGroupCount((current) =>
			Math.max(current, layout.initialGroupCount),
		);
	}, [layout.initialGroupCount]);

	useEffect(() => {
		if (query.isLoading || query.isError) return;
		if (groups.length >= requestedGroupCount) return;
		if (!query.hasNextPage) return;
		if (!query.isFetchingNextPage) void query.fetchNextPage();
	}, [
		groups.length,
		query.fetchNextPage,
		query.hasNextPage,
		query.isFetchingNextPage,
		query.isError,
		query.isLoading,
		requestedGroupCount,
	]);

	paginationRef.current = {
		requestedGroupCount,
		visibleGroupCount,
		rowSize: layout.rowSize,
		hasNextPage: Boolean(query.hasNextPage),
		bufferedGroupCount: groups.length,
	};

	useEffect(() => {
		if (!loadMoreNode || typeof IntersectionObserver === "undefined") {
			return;
		}

		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries[0]?.isIntersecting) return;
				const state = paginationRef.current;
				if (state.requestedGroupCount > state.visibleGroupCount) return;
				if (
					state.bufferedGroupCount <= state.visibleGroupCount &&
					!state.hasNextPage
				) {
					return;
				}
				setRequestedGroupCount(state.visibleGroupCount + state.rowSize);
			},
			{ rootMargin: "280px 0px" },
		);
		observer.observe(loadMoreNode);
		return () => observer.disconnect();
	}, [loadMoreNode]);

	async function handleDownload(
		result: TorrentResult,
		group?: CalendarReleaseGroup,
	) {
		const isMultiFile =
			result.release.batch === true || (result.files?.length ?? 0) > 1;
		if (isMultiFile) {
			setDetailsSelection(null);
			setGridAlternativesKey(null);
			void playback.startSelectiveDownload(result, {
				animeTitle: group?.media?.title || result.title,
				episode: group ? getSingleReleaseEpisode(group) : undefined,
			});
			return;
		}
		setDownloadingId(result.id ?? result.infohash ?? result.title);
		try {
			const response = await download.mutateAsync({
				magnet: result.magnet,
				selectFiles: false,
			});
			if (response.ok === false) {
				throw new Error(
					response.error || t("calendar.releases.downloadError"),
				);
			}
			toast.success(t("calendar.releases.downloadStarted"));
		} catch (error) {
			toast.error(error instanceof Error ? error.message : String(error));
		} finally {
			setDownloadingId(null);
		}
	}

	const loadingContent = (
		<div className="space-y-4" aria-busy="true">
			<span className="sr-only">{t("calendar.releases.loadingSr")}</span>
			<CalendarDayHeader loading />
			<div
				className={cn(
					viewMode === "grid" ? "calendar-release-grid" : "space-y-2.5",
				)}
				style={
					viewMode === "grid"
						? {
								gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
							}
						: undefined
				}
			>
				{LOADING_RELEASES.map((slot) => (
					<ReleaseCard key={slot} loading viewMode={viewMode} />
				))}
			</div>
		</div>
	);

	if (config.isLoading) {
		return loadingContent;
	}
	if (config.isError) {
		return (
			<CalendarMessage
				title={t("calendar.releases.configErrorTitle")}
				copy={t("calendar.releases.configErrorCopy")}
				action={
					<button
						type="button"
						onClick={() => config.refetch()}
						className="h-9 rounded-lg bg-zinc-300 px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
					>
						{t("calendar.retry")}
					</button>
				}
			/>
		);
	}
	if (!enabled) {
		return (
			<CalendarMessage
				icon={Radio}
				title={t("calendar.releases.enableTitle")}
				copy={t("calendar.releases.enableCopy")}
				action={
					<Link
						to="/settings"
						className="inline-flex h-9 items-center rounded-lg bg-zinc-300 px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
					>
						{t("calendar.releases.openSettings")}
					</Link>
				}
			/>
		);
	}

	return (
		<section
			ref={layout.containerRef}
			aria-label={t("calendar.releases.sectionAria")}
			className="space-y-7"
		>
			<div className="flex flex-wrap items-center gap-2">
				<label className="group relative min-w-[14rem] flex-1 sm:max-w-xs">
					<span className="sr-only">{t("calendar.releases.searchSr")}</span>
					<Search
						className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500 transition-colors group-focus-within:text-zinc-300"
						aria-hidden="true"
					/>
					<input
						type="search"
						value={searchInput}
						onChange={(event) => setSearchInput(event.target.value)}
						placeholder={t("calendar.releases.searchPlaceholder")}
						className="h-10 w-full rounded-xl border-0 bg-zinc-900/55 pl-9 pr-9 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 hover:bg-zinc-900/85 focus:bg-zinc-900 focus:ring-1 focus:ring-zinc-700"
					/>
					{searchInput ? (
						<button
							type="button"
							onClick={() => setSearchInput("")}
							className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
							aria-label={t("calendar.releases.clearSearchAria")}
						>
							{searchInput.trim() !== searchQuery ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<X className="size-3.5" />
							)}
						</button>
					) : null}
				</label>

				<button
					type="button"
					onClick={() => setFiltersOpen(true)}
					className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-900/55 px-3.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800/80 hover:text-zinc-100"
				>
					<Filter className="size-3.5" aria-hidden="true" />
					{t("calendar.releases.filters")}
					{activeFilterCount > 0 && (
						<span className="inline-flex size-4 items-center justify-center rounded-full bg-zinc-300 text-[10px] font-semibold tabular-nums text-zinc-950">
							{activeFilterCount}
						</span>
					)}
				</button>

				{activeFilterCount > 0 && (
					<button
						type="button"
						onClick={() => setFilters(emptyReleaseFilters())}
						className="h-10 rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
					>
						{t("common.clearFilters")}
					</button>
				)}

				<div className="ml-auto flex flex-wrap items-center gap-2">
					<div className="inline-flex items-center gap-1 rounded-xl bg-zinc-900/55 p-1">
						{releaseScopes.map((item) => {
							const active = scope === item.id;
							const count =
								item.id === "my-list"
									? scopeCounts.myList
									: item.id === "watching"
										? scopeCounts.watching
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

					<button
						type="button"
						onClick={() => query.refetch()}
						disabled={query.isFetching}
						className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100 disabled:opacity-50"
					>
						<RefreshCw
							className={cn("size-3.5", query.isFetching && "animate-spin")}
							aria-hidden="true"
						/>
						{t("calendar.releases.refresh")}
					</button>
				</div>
			</div>

			{query.isLoading ||
			(!query.isError &&
				visibleGroupCount === 0 &&
				groups.length > 0 &&
				isFillingGroupTarget) ? (
				loadingContent
			) : query.isError ? (
				<CalendarMessage
					title={t("calendar.releases.errorTitle")}
					copy={t("calendar.releases.errorCopy")}
					action={
						<button
							type="button"
							onClick={() => query.refetch()}
							className="h-9 rounded-lg bg-zinc-300 px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200"
						>
							{t("calendar.retry")}
						</button>
					}
				/>
			) : days.length === 0 ? (
				<CalendarMessage
					title={t("calendar.releases.emptyTitle")}
					copy={t("calendar.releases.emptyCopy")}
				/>
			) : (
				<div
					key={`${viewMode}-${scope}`}
					className="waluna-calendar-view-enter space-y-10"
				>
					{days.map((day) => (
						<section key={day.key} className="space-y-4">
							<CalendarDayHeader title={day.title} />
							<div
								className={cn(
									viewMode === "grid" ? "calendar-release-grid" : "space-y-2.5",
								)}
								style={
									viewMode === "grid"
										? {
												gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
											}
										: undefined
								}
							>
								{day.items.map((group) => (
									<ReleaseCard
										key={group.key}
										group={group}
										viewMode={viewMode}
										expanded={expanded.has(group.key)}
										downloadingId={downloadingId}
										startingTitle={playback.startingTitle}
										onToggle={() =>
											viewMode === "grid"
												? setGridAlternativesKey(group.key)
												: setExpanded((current) =>
														toggleSet(current, group.key),
													)
										}
										onDownload={(release) => handleDownload(release, group)}
										onDetails={(release) =>
											setDetailsSelection(
												createDetailsSelection(group, release, locale),
											)
										}
										onWatch={(release) =>
											playback.startPlayback(release, {
												animeTitle: group.media?.title || release.title,
												episode: getSingleReleaseEpisode(group),
											})
										}
									/>
								))}
							</div>
						</section>
					))}

					{hasMoreToDisplay && (
						<div ref={setLoadMoreNode} className="space-y-3 pt-1">
							{query.isFetchingNextPage || isFillingGroupTarget ? (
								<div
									className={cn(
										viewMode === "grid"
											? "calendar-release-grid"
											: "space-y-2.5",
									)}
									style={
										viewMode === "grid"
											? {
													gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
												}
											: undefined
									}
									aria-busy="true"
								>
									{Array.from(
										{
											length: Math.min(layout.rowSize, LOADING_RELEASES.length),
										},
										(_, index) => LOADING_RELEASES[index],
									).map((slot) => (
										<ReleaseCard key={slot} loading viewMode={viewMode} />
									))}
								</div>
							) : (
								<div className="flex justify-center pt-1">
									<button
										type="button"
										onClick={() =>
											setRequestedGroupCount(visibleGroupCount + layout.rowSize)
										}
										className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-900 px-4 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
									>
										{t("calendar.releases.loadMore")}
									</button>
								</div>
							)}
						</div>
					)}
				</div>
			)}

			<ReleaseFiltersDialog
				open={filtersOpen}
				filters={filters}
				options={filterOptions}
				onOpenChange={setFiltersOpen}
				onApply={setFilters}
			/>

			<ReleaseAlternativesDialog
				group={gridAlternatives}
				downloadingId={downloadingId}
				startingTitle={playback.startingTitle}
				onOpenChange={(open) => {
					if (!open) setGridAlternativesKey(null);
				}}
				onDownload={(release) =>
					handleDownload(release, gridAlternatives ?? undefined)
				}
				onDetails={(release) => {
					if (gridAlternatives) {
						setDetailsSelection(
							createDetailsSelection(gridAlternatives, release, locale),
						);
					}
				}}
				onWatch={(release) => {
					setGridAlternativesKey(null);
					void playback.startPlayback(release, {
						animeTitle: gridAlternatives?.media?.title || release.title,
						episode: gridAlternatives
							? getSingleReleaseEpisode(gridAlternatives)
							: undefined,
					});
				}}
			/>

			<ReleaseDetailsDialog
				selection={detailsSelection}
				downloadingId={downloadingId}
				startingTitle={playback.startingTitle}
				onDownload={handleDownload}
				onWatch={(release) => {
					const current = detailsSelection;
					setDetailsSelection(null);
					void playback.startPlayback(release, {
						animeTitle: current?.animeTitle || release.title,
						episode: current?.episodeNumber,
					});
				}}
				onOpenChange={(open) => {
					if (!open) setDetailsSelection(null);
				}}
			/>

			<Dialog
				open={Boolean(playback.filePickerState)}
				onOpenChange={(open) => {
					if (!open) playback.cancelFilePicker();
				}}
			>
				<DialogContent className="w-[min(94vw,54rem)] rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-[54rem]">
					<DialogHeader className="sr-only">
						<DialogTitle>{t("calendar.releases.filePickerTitle")}</DialogTitle>
						<DialogDescription>
							{t("calendar.releases.filePickerDesc")}
						</DialogDescription>
					</DialogHeader>
					{playback.filePickerState && (
						<FilePickerView
							title={playback.filePickerState.title}
							files={playback.filePickerState.files}
							preferredEpisode={playback.filePickerState.context.episode}
							mode={playback.filePickerState.mode}
							startingTitle={playback.startingTitle}
							onBack={playback.cancelFilePicker}
							onSelect={playback.selectFile}
							onDownloadFiles={playback.downloadFiles}
						/>
					)}
				</DialogContent>
			</Dialog>
		</section>
	);
}

const ReleaseCard = memo(function ReleaseCard({
	group,
	viewMode,
	expanded = false,
	downloadingId = null,
	startingTitle = null,
	onToggle = () => {},
	onDownload = () => {},
	onDetails = () => {},
	onWatch = () => {},
	loading = false,
}: {
	group?: CalendarReleaseGroup;
	viewMode: ContentViewMode;
	expanded?: boolean;
	downloadingId?: string | null;
	startingTitle?: string | null;
	onToggle?: () => void;
	onDownload?: (release: TorrentResult) => void;
	onDetails?: (release: TorrentResult) => void;
	onWatch?: (release: TorrentResult) => void;
	loading?: boolean;
}) {
	const { t, locale } = useI18n();
	if (loading || !group) {
		if (viewMode === "grid") {
			return (
				<article
					className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl bg-zinc-900/35"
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
						<p className="mt-1.5 text-xs">
							<Skeleton width="72%" />
						</p>
						<div className="mt-2 flex justify-between text-[11px]">
							<Skeleton width={48} />
							<Skeleton width={56} />
						</div>
						<div className="mt-auto grid grid-cols-2 gap-1.5 pt-3">
							<Skeleton height={34} borderRadius={8} />
							<Skeleton height={34} borderRadius={8} />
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
				<div className="grid sm:grid-cols-[96px_minmax(0,1fr)]">
					<Skeleton
						containerClassName="block aspect-[2/3] leading-none"
						className="h-full rounded-xl"
					/>
					<div className="grid min-w-0 gap-4 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_13rem]">
						<div className="flex flex-col justify-center gap-1.5">
							<Skeleton width="58%" />
							<Skeleton width="42%" />
							<Skeleton width="34%" />
						</div>
						<div className="grid grid-cols-2 content-center gap-1.5 md:border-l md:border-zinc-900 md:pl-4">
							<Skeleton height={34} borderRadius={8} />
							<Skeleton height={34} borderRadius={8} />
						</div>
					</div>
				</div>
			</article>
		);
	}

	const { primary } = group;
	const image = group.media?.bannerUrl;
	const content = (
		<ReleaseCardContent
			group={group}
			viewMode={viewMode}
			expanded={expanded}
			downloadingId={downloadingId}
			startingTitle={startingTitle}
			onToggle={onToggle}
			onDownload={onDownload}
			onDetails={onDetails}
			onWatch={onWatch}
		/>
	);

	if (viewMode === "grid") {
		const alternativeCount = group.releases.length - 1;
		return (
			<article className="waluna-calendar-card group flex h-full min-w-0 flex-col overflow-hidden rounded-xl bg-zinc-900/35 text-zinc-100 hover:bg-zinc-900/70">
				<div className="relative aspect-[2/3] overflow-hidden bg-zinc-900">
					{image ? (
						<OptimizedImage
							src={image}
							alt={group.media?.title || primary.title}
							variant="poster"
							className="size-full"
							imgClassName="opacity-90 transition-opacity duration-200 group-hover:opacity-100"
						/>
					) : (
						<div className="flex size-full items-center justify-center">
							<Radio className="size-7 text-zinc-700" aria-hidden="true" />
						</div>
					)}
					<div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-zinc-950/80 via-zinc-950/25 to-transparent" />
					<div className="absolute left-2 top-2 rounded-md bg-zinc-950/90 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-100">
						{formatReleaseEpisode(group, locale)}
					</div>
					<ReleaseInfoButton
						label={t("calendar.releases.viewDetailsAria", {
							title: group.media?.title || primary.title,
						})}
						onClick={() => onDetails(primary)}
					/>
					{alternativeCount > 0 && (
						<button
							type="button"
							onClick={onToggle}
							aria-label={t(
								alternativeCount === 1
									? "calendar.releases.altAriaOne"
									: "calendar.releases.altAriaMany",
								{ count: alternativeCount },
							)}
							title={t("calendar.releases.altTitle")}
							className="absolute right-9 top-2 z-10 inline-flex h-6 min-w-6 items-center justify-center px-1 text-[11px] font-semibold tabular-nums text-zinc-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100"
						>
							+{alternativeCount}
						</button>
					)}
				</div>
				<div className="flex flex-1 flex-col p-3">{content}</div>
			</article>
		);
	}

	return (
		<article className="group overflow-hidden rounded-xl bg-zinc-900/35 transition-colors duration-150 hover:bg-zinc-900/65">
			<div className="grid items-start sm:grid-cols-[96px_minmax(0,1fr)]">
				<div className="release-list-poster relative aspect-[2/3] w-full self-start overflow-hidden rounded-xl bg-zinc-900">
					{image ? (
						<OptimizedImage
							src={image}
							alt={group.media?.title || primary.title}
							variant="poster"
							className="size-full"
							imgClassName="opacity-90 transition-opacity duration-200 group-hover:opacity-100"
						/>
					) : (
						<div className="flex size-full items-center justify-center">
							<Radio className="size-6 text-zinc-700" aria-hidden="true" />
						</div>
					)}
					<div className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-zinc-950/75 to-transparent" />
					<ReleaseInfoButton
						label={t("calendar.releases.viewDetailsAria", {
							title: group.media?.title || primary.title,
						})}
						onClick={() => onDetails(primary)}
					/>
				</div>
				<div className="min-w-0 px-4 py-3.5 sm:px-5">{content}</div>
			</div>
		</article>
	);
});

function ReleaseCardContent({
	group,
	viewMode,
	expanded,
	downloadingId,
	startingTitle,
	onToggle,
	onDownload,
	onDetails,
	onWatch,
}: {
	group: CalendarReleaseGroup;
	viewMode: ContentViewMode;
	expanded: boolean;
	downloadingId: string | null;
	startingTitle: string | null;
	onToggle: () => void;
	onDownload: (release: TorrentResult) => void;
	onDetails: (release: TorrentResult) => void;
	onWatch: (release: TorrentResult) => void;
}) {
	const { t, locale } = useI18n();
	const { primary } = group;
	const otherReleases = group.releases.slice(1);
	return (
		<div className="flex h-full min-w-0 flex-col">
			<div
				className={cn(
					"flex flex-1 min-w-0 flex-col",
					viewMode === "list" &&
						"md:grid md:grid-cols-[minmax(0,1fr)_13rem] md:gap-5",
				)}
			>
				<div
					className={cn(
						"release-primary-metadata min-w-0",
						viewMode === "list" && (expanded ? "self-start" : "self-center"),
					)}
				>
					<h3 className="line-clamp-2 min-h-10 text-sm font-medium leading-5 text-zinc-100">
						{group.media?.title || primary.title}
					</h3>
					{viewMode === "list" && (
						<p className="mt-1 text-xs font-medium text-zinc-300">
							{formatReleaseEpisode(group, locale)}
						</p>
					)}
					<ReleaseCardMetadata release={primary} />
				</div>

				<div
					className={cn(
						"release-primary-actions mt-auto min-w-0",
						viewMode === "list" &&
							cn(
								"mt-3 border-t border-zinc-900 pt-3 md:mt-0 md:flex md:flex-col md:border-l md:border-t-0 md:border-zinc-900 md:pl-5 md:pt-0",
								expanded ? "md:justify-start" : "md:justify-center",
							),
					)}
				>
					<div
						className={cn(
							"grid grid-cols-2 gap-1.5 pt-3",
							viewMode === "list" && "pt-0",
						)}
					>
						<ActionButton
							icon={Play}
							label={t("calendar.releases.watch")}
							busy={startingTitle === primary.title}
							onClick={() => onWatch(primary)}
							primary
						/>
						<ActionButton
							icon={Download}
							label={t("calendar.releases.download")}
							busy={
								downloadingId ===
								(primary.id ?? primary.infohash ?? primary.title)
							}
							onClick={() => onDownload(primary)}
						/>
					</div>

					{viewMode === "list" && otherReleases.length > 0 ? (
						<button
							type="button"
							onClick={onToggle}
							className="mt-2.5 flex w-full items-center justify-between rounded-md py-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
						>
							<span>
								{t(
									otherReleases.length === 1
										? "calendar.releases.altExpandOne"
										: "calendar.releases.altExpandMany",
									{ count: otherReleases.length },
								)}
							</span>
							{expanded ? (
								<ChevronUp className="size-3.5" aria-hidden="true" />
							) : (
								<ChevronDown className="size-3.5" aria-hidden="true" />
							)}
						</button>
					) : null}
				</div>
			</div>

			{viewMode === "list" && expanded && otherReleases.length > 0 ? (
				<div className="release-alternatives-slot mt-3 divide-y divide-zinc-800/70 border-t border-zinc-800/70 pt-1">
					{otherReleases.map((release) => (
						<div
							key={release.id ?? release.infohash ?? release.title}
							className="grid gap-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-center"
						>
							<div className="min-w-0">
								<div className="flex items-center gap-2">
									<p className="truncate text-xs font-medium text-zinc-200">
										{getReleaseGroupName(release)}
									</p>
									<button
										type="button"
										onClick={() => onDetails(release)}
										aria-label={t("calendar.releases.viewDetailsAria", {
											title: release.title,
										})}
										title={t("calendar.releases.viewDetailsTitle")}
										className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:text-zinc-100"
									>
										<Info className="size-3.5" aria-hidden="true" />
									</button>
								</div>
								<p className="mt-0.5 truncate text-[11px] text-zinc-400">
									{formatReleaseSummaryLine(release, locale)}
								</p>
							</div>
							<div className="grid grid-cols-2 gap-1.5">
								<ActionButton
									icon={Play}
									label={t("calendar.releases.watch")}
									busy={startingTitle === release.title}
									onClick={() => onWatch(release)}
								/>
								<ActionButton
									icon={Download}
									label={t("calendar.releases.download")}
									busy={
										downloadingId ===
										(release.id ?? release.infohash ?? release.title)
									}
									onClick={() => onDownload(release)}
								/>
							</div>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
}

function formatReleaseSummaryLine(
	release: TorrentResult,
	locale: UiLocale = getUiLocale(),
): string {
	const parts = [
		release.quality.videoType?.name,
		release.quality.videoCodec?.name,
		formatBytes(release.sizeBytes, locale),
		translate(
			"calendar.releases.seedersCount",
			{ count: release.seeders },
			locale,
		),
	].filter(Boolean);
	return parts.join(" · ");
}

function ReleaseCardMetadata({ release }: { release: TorrentResult }) {
	const { locale } = useI18n();
	const techMeta = [
		getReleaseGroupName(release),
		release.quality.videoType?.name,
		release.quality.videoCodec?.name,
	].filter(Boolean);

	return (
		<div className="mt-1.5 space-y-2">
			<p
				className="truncate text-xs text-zinc-400"
				title={techMeta.join(" · ")}
			>
				{techMeta.join(" · ")}
			</p>
			<div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-zinc-400">
				<span>{formatBytes(release.sizeBytes, locale)}</span>
				<span
					className={cn(
						"inline-flex items-center gap-1.5",
						release.seeders > 0 ? "text-zinc-300" : "text-zinc-500",
					)}
				>
					<span
						className={cn(
							"size-1.5 rounded-full",
							release.seeders > 0 ? "bg-emerald-400" : "bg-zinc-600",
						)}
					/>
					{release.seeders}
				</span>
			</div>
		</div>
	);
}

function ReleaseMetadata({
	release,
	compact = false,
}: {
	release: TorrentResult;
	compact?: boolean;
}) {
	const { t, locale } = useI18n();
	const languages = getReleaseLanguageCodes(release);
	return (
		<div className={cn("flex flex-wrap gap-1.5", compact ? "mt-2" : "mt-3")}>
			<MetadataPill>{getReleaseGroupName(release)}</MetadataPill>
			{release.quality.videoType?.name && (
				<MetadataPill>{release.quality.videoType.name}</MetadataPill>
			)}
			{release.quality.videoCodec?.name && (
				<MetadataPill>{release.quality.videoCodec.name}</MetadataPill>
			)}
			<MetadataPill>{formatBytes(release.sizeBytes, locale)}</MetadataPill>
			{languages.length > 0 && (
				<MetadataPill>{languages.join(" / ").toUpperCase()}</MetadataPill>
			)}
			{!compact && (
				<>
					<MetadataPill tone={release.seeders > 0 ? "emerald" : "neutral"}>
						{t("calendar.releases.seedersCount", { count: release.seeders })}
					</MetadataPill>
					{release.health !== null && (
						<MetadataPill tone={healthTone(release.health)}>
							{t("calendar.releases.healthPercent", {
								percent: release.health,
							})}
						</MetadataPill>
					)}
					{release.uploadedAt && (
						<MetadataPill>
							{formatLocalDateTime(release.uploadedAt, locale)}
						</MetadataPill>
					)}
					{release.release.batch && (
						<MetadataPill>{t("calendar.releases.batch")}</MetadataPill>
					)}
					{release.quality.hardsub && (
						<MetadataPill tone="amber">
							{t("calendar.releases.hardsub")}
						</MetadataPill>
					)}
					{release.upgradedTo && (
						<MetadataPill tone="amber">
							{t("calendar.releases.hasUpgrade")}
						</MetadataPill>
					)}
				</>
			)}
		</div>
	);
}

type MetadataTone = "neutral" | "amber" | "emerald" | "rose";

function MetadataPill({
	children,
	tone = "neutral",
}: {
	children: ReactNode;
	tone?: MetadataTone;
}) {
	return (
		<span
			className={cn(
				"max-w-full truncate rounded-md px-2 py-1 text-[11px] font-medium leading-none tabular-nums",
				metadataToneClasses[tone],
			)}
		>
			{children}
		</span>
	);
}

const metadataToneClasses: Record<MetadataTone, string> = {
	neutral: "bg-zinc-900 text-zinc-300",
	amber: "bg-amber-500/10 text-amber-300",
	emerald: "bg-emerald-500/10 text-emerald-300",
	rose: "bg-rose-500/10 text-rose-300",
};

function healthTone(health: number): MetadataTone {
	if (health >= 75) return "emerald";
	if (health >= 45) return "amber";
	return "rose";
}

function ActionButton({
	icon: Icon,
	label,
	busy,
	onClick,
	primary = false,
}: {
	icon: typeof Play;
	label: string;
	busy: boolean;
	onClick: () => void;
	primary?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={busy}
			className={cn(
				"inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100 disabled:opacity-50",
				primary
					? "bg-zinc-800 text-zinc-100 hover:bg-zinc-300 hover:text-zinc-950"
					: "bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100",
			)}
		>
			{busy ? (
				<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
			) : (
				<Icon className="size-3.5" aria-hidden="true" />
			)}
			{label}
		</button>
	);
}

function ReleaseInfoButton({
	label,
	onClick,
}: {
	label: string;
	onClick: () => void;
}) {
	const { t } = useI18n();
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={label}
			title={t("calendar.releases.viewDetailsTitle")}
			className="absolute right-2 top-2 z-10 inline-flex size-6 items-center justify-center text-zinc-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
		>
			<Info className="size-4" aria-hidden="true" />
		</button>
	);
}

function ReleaseAlternativesDialog({
	group,
	downloadingId,
	startingTitle,
	onOpenChange,
	onDownload,
	onDetails,
	onWatch,
}: {
	group: CalendarReleaseGroup | null;
	downloadingId: string | null;
	startingTitle: string | null;
	onOpenChange: (open: boolean) => void;
	onDownload: (release: TorrentResult) => void;
	onDetails: (release: TorrentResult) => void;
	onWatch: (release: TorrentResult) => void;
}) {
	const { t, locale } = useI18n();
	const alternatives = group?.releases.slice(1) ?? [];
	const episodeLabel = group
		? formatReleaseEpisode(group, locale)
		: t("calendar.releases.releaseLabel");
	return (
		<Dialog open={Boolean(group)} onOpenChange={onOpenChange}>
			<DialogContent className="gap-0 overflow-hidden rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100 sm:max-w-2xl">
				<DialogHeader className="px-6 pb-3 pt-5 pr-12 text-left">
					<DialogTitle className="line-clamp-1 text-base font-semibold">
						{group?.media?.title ||
							group?.primary.title ||
							t("calendar.releases.otherReleases")}
					</DialogTitle>
					<DialogDescription className="text-xs text-zinc-400">
						{t("calendar.releases.chooseAlternative", {
							episode: episodeLabel,
						})}
					</DialogDescription>
				</DialogHeader>
				<div className="episode-source-scrollbar max-h-[min(65vh,34rem)] divide-y divide-white/[0.05] overflow-y-auto px-5 pb-4 pt-1">
					{alternatives.map((release) => (
						<article
							key={release.id ?? release.infohash ?? release.title}
							className="relative py-3.5 transition-colors"
						>
							<ReleaseInfoButton
								label={t("calendar.releases.viewDetailsAria", {
									title: release.title,
								})}
								onClick={() => onDetails(release)}
							/>
							<div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center">
								<div className="min-w-0 pr-8">
									<p className="truncate text-sm font-medium text-zinc-100">
										{getReleaseGroupName(release)}
									</p>
									<p className="mt-0.5 line-clamp-1 text-xs text-zinc-400">
										{release.title}
									</p>
									<ReleaseMetadata release={release} compact />
								</div>
								<div className="grid grid-cols-2 gap-1.5">
									<ActionButton
										icon={Play}
										label={t("calendar.releases.watch")}
										busy={startingTitle === release.title}
										onClick={() => onWatch(release)}
										primary
									/>
									<ActionButton
										icon={Download}
										label={t("calendar.releases.download")}
										busy={
											downloadingId ===
											(release.id ?? release.infohash ?? release.title)
										}
										onClick={() => onDownload(release)}
									/>
								</div>
							</div>
						</article>
					))}
				</div>
			</DialogContent>
		</Dialog>
	);
}

interface ReleaseDetailsSelection {
	release: TorrentResult;
	animeTitle: string;
	episodeLabel: string;
	episodeNumber?: number;
	posterUrl?: string | null;
}

function createDetailsSelection(
	group: CalendarReleaseGroup,
	release: TorrentResult,
	locale: UiLocale = getUiLocale(),
): ReleaseDetailsSelection {
	return {
		release,
		animeTitle: group.media?.title || release.autoTitle || release.title,
		episodeLabel: formatReleaseEpisode(group, locale),
		episodeNumber: getSingleReleaseEpisode(group),
		posterUrl: group.media?.bannerUrl ?? null,
	};
}

function ReleaseDetailsDialog({
	selection,
	downloadingId,
	startingTitle,
	onDownload,
	onWatch,
	onOpenChange,
}: {
	selection: ReleaseDetailsSelection | null;
	downloadingId: string | null;
	startingTitle: string | null;
	onDownload: (release: TorrentResult) => void;
	onWatch: (release: TorrentResult) => void;
	onOpenChange: (open: boolean) => void;
}) {
	const { t, locale } = useI18n();
	const details = useTorrentReleaseDetails(selection?.release ?? null);
	const release = details.data ?? selection?.release ?? null;
	const hasRichContent = Boolean(
		release &&
			(release.description ||
				release.screenshots.length > 0 ||
				(release.files && release.files.length > 0) ||
				release.mediainfo),
	);

	return (
		<Dialog open={Boolean(selection)} onOpenChange={onOpenChange}>
			<DialogContent
				className={cn(
					"gap-0 overflow-hidden rounded-2xl border-0 bg-zinc-950 p-0 text-zinc-100 shadow-2xl data-[state=closed]:zoom-out-100 data-[state=open]:zoom-in-100",
					hasRichContent
						? "w-[min(94vw,62rem)] sm:max-w-[62rem]"
						: "w-[min(94vw,44rem)] sm:max-w-[44rem]",
				)}
			>
				<DialogHeader className="px-6 pb-4 pt-5 pr-14 text-left sm:px-7">
					<div className="flex items-center gap-3.5">
						{selection?.posterUrl ? (
							<div className="relative aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
								<OptimizedImage
									src={selection.posterUrl}
									alt={selection.animeTitle}
									variant="poster"
									className="size-full"
									imgClassName="size-full object-cover"
								/>
							</div>
						) : (
							<div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900/80 text-zinc-300">
								<Info className="size-4" aria-hidden="true" />
							</div>
						)}
						<div className="min-w-0">
							<DialogTitle className="line-clamp-1 text-base font-semibold tracking-tight text-zinc-100">
								{selection?.animeTitle ||
									t("calendar.releases.detailsFallbackTitle")}
							</DialogTitle>
							<DialogDescription className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
								<span>
									{selection?.episodeLabel ||
										t("calendar.releases.releaseLabel")}
								</span>
								<span className="text-zinc-600">·</span>
								<span>nekoBT</span>
								{release?.uploadedAt && (
									<>
										<span className="text-zinc-600">·</span>
										<span className="tabular-nums">
											{formatLocalDateTime(release.uploadedAt, locale)}
										</span>
									</>
								)}
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				{release && (
					<div
						className={cn(
							"grid max-h-[min(76dvh,42rem)] min-h-0 overflow-hidden",
							hasRichContent
								? "grid-cols-1 lg:grid-cols-[21.5rem_minmax(0,1fr)]"
								: "grid-cols-1",
						)}
					>
						<div className="episode-source-scrollbar min-w-0 space-y-4 overflow-y-auto px-6 pb-6 pt-1 sm:px-7 lg:pr-5">
							{details.isLoading && (
								<div className="flex items-center gap-2 rounded-xl bg-zinc-900/55 px-3.5 py-2.5 text-xs text-zinc-400">
									<Loader2
										className="size-3.5 animate-spin"
										aria-hidden="true"
									/>
									{t("calendar.releases.loadingFullMeta")}
								</div>
							)}
							{details.isError && (
								<div className="rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
									{t("calendar.releases.detailsErrorBanner")}
								</div>
							)}

							<section className="space-y-1.5">
								<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
									{t("calendar.releases.releaseLabel")}
								</p>
								<p className="break-words rounded-xl bg-zinc-900/50 px-3.5 py-2.5 text-xs leading-5 text-zinc-200">
									{release.title}
								</p>
							</section>

							<div className="grid grid-cols-2 gap-2">
								<ActionButton
									icon={Play}
									label={t("calendar.releases.watch")}
									busy={startingTitle === release.title}
									onClick={() => onWatch(release)}
									primary
								/>
								<ActionButton
									icon={Download}
									label={t("calendar.releases.download")}
									busy={
										downloadingId ===
										(release.id ?? release.infohash ?? release.title)
									}
									onClick={() => onDownload(release)}
								/>
							</div>

							<div
								className={cn(
									"grid gap-2",
									hasRichContent ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4",
								)}
							>
								<DetailFact
									label={t("calendar.releases.fact.group")}
									value={getReleaseGroupName(release)}
								/>
								<DetailFact
									label={t("calendar.releases.fact.quality")}
									value={
										release.quality.videoType?.name ||
										t("calendar.releases.notInformedFem")
									}
								/>
								<DetailFact
									label={t("calendar.releases.fact.codec")}
									value={
										release.quality.videoCodec?.name ||
										t("calendar.releases.notInformed")
									}
								/>
								<DetailFact
									label={t("calendar.releases.fact.size")}
									value={formatBytes(release.sizeBytes, locale)}
								/>
								<DetailFact
									label={t("calendar.releases.fact.seeders")}
									value={String(release.seeders)}
									accent={release.seeders > 0}
								/>
								<DetailFact
									label={t("calendar.releases.fact.leechers")}
									value={String(release.leechers)}
								/>
								<DetailFact
									label={t("calendar.releases.fact.completed")}
									value={String(release.completed)}
								/>
								<DetailFact
									label={t("calendar.releases.fact.health")}
									value={
										release.health === null
											? t("calendar.releases.notInformed")
											: `${release.health}%`
									}
								/>
							</div>

							<ReleaseDetailLanguages release={release} />

							{(release.release.batch ||
								release.quality.hardsub ||
								release.upgradedTo ||
								Boolean(release.animetosho) ||
								release.origin.importedFromNyaa !== null) && (
								<div className="flex flex-wrap gap-1.5">
									{release.release.batch && (
										<MetadataPill>{t("calendar.releases.batch")}</MetadataPill>
									)}
									{release.quality.hardsub && (
										<MetadataPill tone="amber">
											{t("calendar.releases.hardsub")}
										</MetadataPill>
									)}
									{release.upgradedTo && (
										<MetadataPill tone="amber">
											{t("calendar.releases.hasUpdatedVersion")}
										</MetadataPill>
									)}
									{Boolean(release.animetosho) && (
										<MetadataPill>AnimeTosho</MetadataPill>
									)}
									{release.origin.importedFromNyaa !== null && (
										<MetadataPill>
											{t("calendar.releases.importedFromNyaa")}
										</MetadataPill>
									)}
								</div>
							)}
						</div>

						{hasRichContent && (
							<div className="episode-source-scrollbar min-w-0 space-y-5 overflow-y-auto px-6 pb-6 pt-1 sm:px-7 lg:border-l lg:border-white/[0.06] lg:pl-6">
								{release.description && (
									<ReleaseDetailSection
										title={t("calendar.releases.section.description")}
									>
										<Suspense
											fallback={<Skeleton height={112} borderRadius={12} />}
										>
											<ReleaseMarkdown>{release.description}</ReleaseMarkdown>
										</Suspense>
									</ReleaseDetailSection>
								)}

								{release.screenshots.length > 0 && (
									<ReleaseDetailSection
										title={t("calendar.releases.section.screenshots")}
									>
										<div className="grid gap-2 sm:grid-cols-2">
											{release.screenshots.slice(0, 4).map((screenshot) => (
												<OptimizedImage
													key={screenshot}
													src={screenshot}
													alt={t("calendar.releases.screenshotAlt")}
													variant="original"
													className="aspect-video overflow-hidden rounded-xl bg-zinc-900"
													imgClassName="size-full object-cover"
												/>
											))}
										</div>
									</ReleaseDetailSection>
								)}

								{release.files && release.files.length > 0 && (
									<ReleaseDetailSection
										title={t("calendar.releases.section.files", {
											count: release.files.length,
										})}
									>
										<div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl bg-zinc-900/40">
											{release.files.slice(0, 10).map((file) => (
												<div
													key={`${file.index}:${file.path}`}
													className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
												>
													<span
														className="min-w-0 truncate text-zinc-200"
														title={file.path}
													>
														{file.name}
													</span>
													<span className="shrink-0 tabular-nums text-zinc-400">
														{formatBytes(file.length, locale)}
													</span>
												</div>
											))}
											{release.files.length > 10 && (
												<p className="px-3.5 py-2.5 text-xs text-zinc-400">
													{t("calendar.releases.moreFiles", {
														count: release.files.length - 10,
													})}
												</p>
											)}
										</div>
									</ReleaseDetailSection>
								)}

								{release.mediainfo && (
									<ReleaseDetailSection
										title={t("calendar.releases.section.mediainfo")}
									>
										<pre className="episode-source-scrollbar overflow-x-auto whitespace-pre-wrap rounded-xl bg-zinc-900/45 p-4 font-mono text-[11px] leading-5 text-zinc-300">
											{release.mediainfo}
										</pre>
									</ReleaseDetailSection>
								)}
							</div>
						)}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

function ReleaseDetailLanguages({ release }: { release: TorrentResult }) {
	const { t } = useI18n();
	const entries = [
		[t("calendar.releases.lang.audio"), release.quality.audioLanguages],
		[t("calendar.releases.lang.subtitles"), release.quality.subtitleLanguages],
		[t("calendar.releases.lang.fansub"), release.quality.fansubLanguages],
		[
			t("calendar.releases.lang.forced"),
			release.quality.forcedSubtitleLanguages,
		],
	].filter((entry): entry is [string, string[]] => entry[1].length > 0);
	if (entries.length === 0) return null;

	return (
		<div className="grid gap-2 sm:grid-cols-2">
			{entries.map(([label, languages]) => (
				<DetailFact
					key={label}
					label={label}
					value={languages.join(" / ").toUpperCase()}
				/>
			))}
		</div>
	);
}

function DetailFact({
	label,
	value,
	accent = false,
}: {
	label: string;
	value: string;
	accent?: boolean;
}) {
	return (
		<div className="min-w-0 rounded-lg bg-zinc-900/50 px-3.5 py-2.5">
			<p className="text-[11px] font-medium text-zinc-400">{label}</p>
			<p
				className={cn(
					"mt-1 truncate text-xs font-semibold tabular-nums text-zinc-100",
					accent && "text-emerald-400",
				)}
				title={value}
			>
				{value}
			</p>
		</div>
	);
}

function ReleaseDetailSection({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section className="space-y-2.5">
			<p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
				{title}
			</p>
			{children}
		</section>
	);
}

interface ReleaseLayout {
	columns: number;
	rowSize: number;
	initialGroupCount: number;
	initialRawPageSize: number;
	nextRawPageSize: number;
}

function useReleaseLayout(viewMode: ContentViewMode) {
	const containerRef = useRef<HTMLElement | null>(null);
	const [metrics, setMetrics] = useState<ReleaseLayout>(() =>
		calculateReleaseLayout(
			viewMode,
			typeof window === "undefined" ? 1280 : window.innerWidth,
			typeof window === "undefined" ? 800 : window.innerHeight,
		),
	);

	useEffect(() => {
		const update = () => {
			const width = containerRef.current?.clientWidth || window.innerWidth;
			const next = calculateReleaseLayout(viewMode, width, window.innerHeight);
			setMetrics((current) =>
				releaseLayoutsEqual(current, next) ? current : next,
			);
		};
		update();
		const resizeObserver =
			typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
		if (containerRef.current) resizeObserver?.observe(containerRef.current);
		window.addEventListener("resize", update);
		return () => {
			resizeObserver?.disconnect();
			window.removeEventListener("resize", update);
		};
	}, [viewMode]);

	return { ...metrics, containerRef };
}

function calculateReleaseLayout(
	viewMode: ContentViewMode,
	contentWidth: number,
	viewportHeight: number,
): ReleaseLayout {
	if (viewMode === "list") {
		const rows = Math.max(
			3,
			Math.min(8, Math.ceil((viewportHeight - 210) / 190)),
		);
		return {
			columns: 1,
			rowSize: 5,
			initialGroupCount: rows,
			initialRawPageSize: Math.min(50, Math.max(16, rows * 2)),
			nextRawPageSize: 10,
		};
	}

	const columns = Math.max(
		2,
		Math.min(8, Math.floor((Math.max(440, contentWidth) + 14) / 222)),
	);
	const rows = Math.max(
		2,
		Math.min(3, Math.ceil((viewportHeight - 210) / 590)),
	);
	const initialGroupCount = columns * rows;
	return {
		columns,
		rowSize: columns,
		initialGroupCount,
		initialRawPageSize: Math.min(50, initialGroupCount * 2),
		nextRawPageSize: Math.min(24, Math.max(8, columns * 2)),
	};
}

function releaseLayoutsEqual(left: ReleaseLayout, right: ReleaseLayout) {
	return (
		left.columns === right.columns &&
		left.rowSize === right.rowSize &&
		left.initialGroupCount === right.initialGroupCount &&
		left.initialRawPageSize === right.initialRawPageSize &&
		left.nextRawPageSize === right.nextRawPageSize
	);
}

function useDebouncedValue<T>(value: T, delay: number) {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timeout = window.setTimeout(() => setDebounced(value), delay);
		return () => window.clearTimeout(timeout);
	}, [delay, value]);
	return debounced;
}

function mergeFilterOptions(
	seen: {
		audioLanguages: Set<string>;
		subtitleLanguages: Set<string>;
		groups: Map<string, string>;
	},
	releases: TorrentResult[],
): ReleaseFilterOptions {
	for (const release of releases) {
		for (const language of release.quality.audioLanguages) {
			seen.audioLanguages.add(language);
		}
		for (const language of [
			...release.quality.subtitleLanguages,
			...release.quality.fansubLanguages,
		]) {
			seen.subtitleLanguages.add(language);
		}
		for (const group of release.release.groups) {
			seen.groups.set(
				group.id,
				group.displayName || group.tag || group.name || group.id,
			);
		}
	}
	return {
		audioLanguages: Array.from(seen.audioLanguages).sort(),
		subtitleLanguages: Array.from(seen.subtitleLanguages).sort(),
		groups: Array.from(seen.groups, ([id, label]) => ({ id, label })).sort(
			(a, b) => a.label.localeCompare(b.label),
		),
	};
}

function toggleSet(current: Set<string>, value: string) {
	const next = new Set(current);
	if (next.has(value)) next.delete(value);
	else next.add(value);
	return next;
}
