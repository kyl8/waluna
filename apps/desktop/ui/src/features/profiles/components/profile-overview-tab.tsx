import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	Calendar,
	Clock,
	Flame,
	GripVertical,
	Loader2,
	Play,
	Plus,
	Search,
	Star,
	Tv,
	X,
} from "lucide-react";
import {
	type CSSProperties,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
	OptimizedImage,
	toWalunaImageUrl,
} from "@/components/ui/optimized-image";
import { t as translate, type UiLocale, useI18n } from "@/lib/i18n";
import {
	useProfileStats,
	useProfileTimeline,
	useUpdateProfile,
} from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { Anime, AnimeDetailsResponse } from "@/server/anime";
import type {
	ProfileHeatmapDay,
	UserProfile,
} from "@/server/profiles";
import { searchAnimeFn } from "@/server/search";
import {
	favoriteDetailsQueryKey,
	favoriteFromAnime,
	favoriteFromLibraryItem,
	type ProfileFavoriteItem,
	useResolvedProfileFavorites,
} from "../hooks/use-profile-favorites";
import {
	ProfileHighlightPreview,
	type ProfileHighlightSelection,
	useProfileHighlightPreview,
} from "./profile-highlight-preview";

function getPeriodLabel(period: string, locale: UiLocale): string {
	switch (period) {
		case "dawn":
			return translate("profileOverview.period.dawn", undefined, locale);
		case "morning":
			return translate("profileOverview.period.morning", undefined, locale);
		case "afternoon":
			return translate("profileOverview.period.afternoon", undefined, locale);
		default:
			return translate("profileOverview.period.night", undefined, locale);
	}
}

function getShortMonthLabel(monthIdx: number, locale: UiLocale): string {
	const safeIdx = Math.max(0, Math.min(11, monthIdx));
	try {
		return new Intl.DateTimeFormat(locale, {
			month: "short",
			timeZone: "UTC",
		})
			.format(new Date(Date.UTC(2024, safeIdx, 1)))
			.replace(/\.$/, "");
	} catch {
		return String(safeIdx + 1).padStart(2, "0");
	}
}

function formatDateKeyLocalized(dateKey: string, locale: UiLocale): string {
	const parsed = parseDateKey(dateKey);
	if (!parsed) return dateKey;
	try {
		return new Intl.DateTimeFormat(locale, {
			day: "2-digit",
			month: "2-digit",
			year: "numeric",
			timeZone: "UTC",
		}).format(parsed);
	} catch {
		return dateKey;
	}
}

const EMPTY_FAVORITES: string[] = [];

type FavoritePickerItem = ProfileFavoriteItem & {
	origin: "library" | "catalog";
	anime?: Anime;
};

type MonthActivityDay = {
	date: string;
	day: number;
	count: number;
};

type FavoriteDragVisual = {
	id: string;
	index: number;
	width: number;
	height: number;
	x: number;
	y: number;
	targetIndex: number;
};

type FavoriteCardRect = {
	index: number;
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
	centerX: number;
	centerY: number;
};

type FavoriteDragOp = {
	id: string;
	index: number;
	pointerId: number;
	active: boolean;
	rects: FavoriteCardRect[];
	width: number;
	height: number;
	offsetX: number;
	offsetY: number;
	targetIndex: number;
	pendingX: number;
	pendingY: number;
};

const FAVORITE_DRAG_ACTIVATION_PX = 5;
const PICKER_EXIT_MS = 180;

function findFavoriteTargetIndex(
	rects: FavoriteCardRect[],
	x: number,
	y: number,
	fallback: number,
) {
	let best = fallback;
	let bestDistance = Number.POSITIVE_INFINITY;
	for (const rect of rects) {
		const dx = x - rect.centerX;
		const dy = y - rect.centerY;
		const distance = dx * dx + dy * dy;
		if (distance < bestDistance) {
			bestDistance = distance;
			best = rect.index;
		}
	}
	return best;
}

function formatHeatmapTooltip(
	day: ProfileHeatmapDay,
	locale: UiLocale,
): string {
	const parts = day.date.split("-");
	const monthIdx = Math.max(0, Math.min(11, Number(parts[1] || 1) - 1));
	const dd = parts[2] || "01";
	return translate(
		"profileOverview.heatmapTooltip",
		{
			day: dd,
			month: getShortMonthLabel(monthIdx, locale),
			count: day.count,
		},
		locale,
	);
}

function sameIds(a: string[], b: string[]) {
	return a.length === b.length && a.every((value, index) => value === b[index]);
}

function heatmapLevel(count: number, maxCount: number) {
	if (count <= 0) return 0;
	const ratio = count / Math.max(1, maxCount);
	if (ratio <= 0.25) return 1;
	if (ratio <= 0.5) return 2;
	if (ratio <= 0.75) return 3;
	return 4;
}

function heatmapColor(level: number, accent: string) {
	switch (level) {
		case 1:
			return `color-mix(in oklab, ${accent} 28%, #18181b)`;
		case 2:
			return `color-mix(in oklab, ${accent} 50%, #18181b)`;
		case 3:
			return `color-mix(in oklab, ${accent} 74%, #09090b)`;
		case 4:
			return `color-mix(in oklab, ${accent} 92%, #000)`;
		default:
			return "rgba(255,255,255,0.06)";
	}
}

function parseDateKey(date: string): Date | null {
	const [year, month, day] = date.split("-").map(Number);
	if (!year || !month || !day) return null;
	return new Date(Date.UTC(year, month - 1, day));
}

function formatDateKeyUTC(date: Date) {
	return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function todayDateKey() {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function coverSrc(url?: string) {
	return url ? toWalunaImageUrl(url) : undefined;
}

function FavoriteCardTitle({ title }: { title: string }) {
	return (
		<p className="line-clamp-3 max-w-full text-balance text-center text-[11px] font-semibold leading-snug text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]">
			{title}
		</p>
	);
}

function FavoriteCardLogo({ item }: { item: ProfileFavoriteItem }) {
	const logo = item.logo?.trim();
	return (
		<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
			<div
				aria-hidden="true"
				className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.5)_0%,rgba(0,0,0,0.16)_42%,transparent_70%)]"
			/>
			{logo ? (
				<OptimizedImage
					src={logo}
					alt={item.title}
					variant="logo"
					priority
					placeholder="none"
					className="relative flex h-[36%] w-[84%] items-center justify-center overflow-visible bg-transparent"
					imgClassName="object-contain object-center drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]"
					fallback={<FavoriteCardTitle title={item.title} />}
				/>
			) : (
				<FavoriteCardTitle title={item.title} />
			)}
		</div>
	);
}

function FlameStreakIcon({
	className,
	lit = false,
}: {
	className?: string;
	lit?: boolean;
}) {
	const rawId = useId();
	const gradientId = `waluna-flame-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
	if (!lit) {
		return (
			<svg
				viewBox="0 0 24 24"
				fill="none"
				aria-hidden="true"
				className={cn("text-zinc-600", className)}
			>
				<path
					d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
					stroke="currentColor"
					strokeWidth="1.5"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			</svg>
		);
	}
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			aria-hidden="true"
			className={cn(
				"drop-shadow-[0_0_7px_rgba(251,146,60,0.75)] drop-shadow-[0_0_14px_rgba(249,115,22,0.35)]",
				className,
			)}
		>
			<defs>
				<linearGradient
					id={gradientId}
					x1="12"
					y1="2"
					x2="12"
					y2="22"
					gradientUnits="userSpaceOnUse"
				>
					<stop offset="0%" stopColor="#fef3c7" />
					<stop offset="38%" stopColor="#fbbf24" />
					<stop offset="72%" stopColor="#fb923c" />
					<stop offset="100%" stopColor="#e11d48" />
				</linearGradient>
			</defs>
			<path
				d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
				fill={`url(#${gradientId})`}
				stroke={`url(#${gradientId})`}
				strokeWidth="1.25"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

export function ProfileOverviewTab({ profile }: { profile: UserProfile }) {
	const { t, locale, translateGenre } = useI18n();
	const statsQuery = useProfileStats(profile.id);
	const [selectedDate, setSelectedDate] = useState<string | undefined>();
	const timelineQuery = useProfileTimeline(profile.id, selectedDate, 30);
	const updateProfile = useUpdateProfile();
	const queryClient = useQueryClient();

	const serverFavoriteIds = profile.topFavorites ?? EMPTY_FAVORITES;
	const [favoriteIds, setFavoriteIds] = useState<string[]>(serverFavoriteIds);

	useEffect(() => {
		setFavoriteIds((prev) =>
			sameIds(prev, serverFavoriteIds) ? prev : serverFavoriteIds,
		);
	}, [serverFavoriteIds]);

	const { items: topFavorites, libraryItems } =
		useResolvedProfileFavorites(favoriteIds);

	const [pickerOpen, setPickerOpen] = useState(false);
	const [pickerClosing, setPickerClosing] = useState(false);
	const [pickerSearch, setPickerSearch] = useState("");
	const [debouncedPickerSearch, setDebouncedPickerSearch] = useState("");
	const pickerCloseTimerRef = useRef<number | null>(null);
	const [favoriteDrag, setFavoriteDrag] = useState<FavoriteDragVisual | null>(
		null,
	);
	const favoriteGridRef = useRef<HTMLDivElement | null>(null);
	const favoriteCardRefs = useRef<Array<HTMLDivElement | null>>([]);
	const favoriteGhostRef = useRef<HTMLDivElement | null>(null);
	const favoriteGhostPositionRef = useRef<{ x: number; y: number } | null>(
		null,
	);
	const favoriteDragRef = useRef<FavoriteDragOp | null>(null);
	const favoriteDragCleanupRef = useRef<(() => void) | null>(null);
	const suppressFavoriteClickRef = useRef(false);
	const [hoveredDay, setHoveredDay] = useState<ProfileHeatmapDay | null>(null);
	const highlightPreview = useProfileHighlightPreview();

	const openPicker = () => {
		if (pickerCloseTimerRef.current !== null) {
			window.clearTimeout(pickerCloseTimerRef.current);
			pickerCloseTimerRef.current = null;
		}
		setPickerClosing(false);
		setPickerOpen(true);
	};

	const closePicker = useCallback(() => {
		if (!pickerOpen || pickerClosing) return;
		const reduceMotion =
			typeof window !== "undefined" &&
			(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
				document.documentElement.getAttribute("data-waluna-animations") ===
					"off");
		if (reduceMotion) {
			setPickerOpen(false);
			setPickerClosing(false);
			return;
		}
		setPickerClosing(true);
		pickerCloseTimerRef.current = window.setTimeout(() => {
			pickerCloseTimerRef.current = null;
			setPickerOpen(false);
			setPickerClosing(false);
		}, PICKER_EXIT_MS);
	}, [pickerOpen, pickerClosing]);

	useEffect(() => {
		if (!pickerOpen) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") closePicker();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [pickerOpen, closePicker]);

	useEffect(
		() => () => {
			favoriteDragCleanupRef.current?.();
			favoriteDragCleanupRef.current = null;
			favoriteDragRef.current = null;
			suppressFavoriteClickRef.current = false;
			if (pickerCloseTimerRef.current !== null) {
				window.clearTimeout(pickerCloseTimerRef.current);
				pickerCloseTimerRef.current = null;
			}
		},
		[],
	);

	useEffect(() => {
		if (!pickerOpen) {
			setPickerSearch("");
			setDebouncedPickerSearch("");
			return;
		}
		const trimmed = pickerSearch.trim();
		const timer = window.setTimeout(() => {
			setDebouncedPickerSearch(trimmed);
		}, 260);
		return () => window.clearTimeout(timer);
	}, [pickerOpen, pickerSearch]);

	const remoteSearchQuery = useQuery({
		queryKey: ["profile", "favorite-search", locale, debouncedPickerSearch],
		queryFn: () =>
			searchAnimeFn({
				data: {
					name: debouncedPickerSearch,
					source: "anilist",
					locale,
				},
			}),
		enabled: pickerOpen && debouncedPickerSearch.length >= 2,
		staleTime: 1000 * 60 * 5,
		gcTime: 1000 * 60 * 10,
	});

	const stats = statsQuery.data;
	const accent = profile.accentColor || "oklch(0.72 0.14 252)";
	const filteredTopGenres = useMemo(() => {
		const raw = stats?.topGenres ?? [];
		return raw.filter((g) => {
			const normalized = g.genre.trim().toLowerCase();
			return (
				normalized !== "animation" &&
				normalized !== "animação" &&
				normalized !== "animacao" &&
				normalized !== "anime"
			);
		});
	}, [stats?.topGenres]);

	const saveFavorites = (nextIds: string[]) => {
		const next = nextIds.slice(0, 5);
		setFavoriteIds(next);
		updateProfile.mutate(
			{ id: profile.id, topFavorites: next },
			{
				onError: (err) => {
					setFavoriteIds(profile.topFavorites ?? EMPTY_FAVORITES);
					toast.error(String(err));
				},
			},
		);
	};

	const beginFavoriteDrag = (
		event: ReactPointerEvent<HTMLDivElement>,
		id: string,
		index: number,
	) => {
		if (event.button !== 0 || favoriteDragRef.current) return;
		if ((event.target as Element | null)?.closest?.("button")) return;
		const card = event.currentTarget;
		const cardRect = card.getBoundingClientRect();
		if (cardRect.width <= 0 || cardRect.height <= 0) return;

		const rects: FavoriteCardRect[] = [];
		favoriteCardRefs.current.forEach((node, cardIndex) => {
			if (!node) return;
			const rect = node.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			rects.push({
				index: cardIndex,
				left: rect.left,
				top: rect.top,
				right: rect.right,
				bottom: rect.bottom,
				width: rect.width,
				height: rect.height,
				centerX: rect.left + rect.width / 2,
				centerY: rect.top + rect.height / 2,
			});
		});
		if (rects.length <= 1) return;

		const pointerId = event.pointerId;
		const startX = event.clientX;
		const startY = event.clientY;
		const op: FavoriteDragOp = {
			id,
			index,
			pointerId,
			active: false,
			rects,
			width: cardRect.width,
			height: cardRect.height,
			offsetX: event.clientX - cardRect.left,
			offsetY: event.clientY - cardRect.top,
			targetIndex: index,
			pendingX: event.clientX,
			pendingY: event.clientY,
		};
		favoriteDragRef.current = op;

		let rafId: number | null = null;
		let lastTargetIndex = index;

		const removeListeners = () => {
			window.removeEventListener("pointermove", onMove, true);
			window.removeEventListener("pointerup", onUp, true);
			window.removeEventListener("pointercancel", onCancel, true);
			window.removeEventListener("blur", onBlur);
		};
		const captureNode = favoriteGridRef.current ?? card;
		const releaseCapture = () => {
			try {
				if (captureNode.hasPointerCapture?.(pointerId)) {
					captureNode.releasePointerCapture(pointerId);
				}
			} catch {
				// Ignore release failures after unmount.
			}
		};
		const abort = () => {
			removeListeners();
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
			releaseCapture();
			favoriteDragRef.current = null;
			favoriteDragCleanupRef.current = null;
		};
		favoriteDragCleanupRef.current = abort;
		const finish = (resetClickSuppression = false) => {
			abort();
			if (resetClickSuppression) suppressFavoriteClickRef.current = false;
			favoriteGhostPositionRef.current = null;
			setFavoriteDrag(null);
		};

		const applyPendingMove = () => {
			rafId = null;
			const current = favoriteDragRef.current;
			if (!current || !current.active) return;
			const x = current.pendingX - current.offsetX;
			const y = current.pendingY - current.offsetY;
			favoriteGhostPositionRef.current = { x, y };
			const ghost = favoriteGhostRef.current;
			if (ghost) ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`;
			const target = findFavoriteTargetIndex(
				current.rects,
				x + current.width / 2,
				y + current.height / 2,
				lastTargetIndex,
			);
			if (target !== lastTargetIndex) {
				lastTargetIndex = target;
				current.targetIndex = target;
				setFavoriteDrag((prev) =>
					prev ? { ...prev, targetIndex: target } : prev,
				);
			}
		};

		const onMove = (moveEvent: PointerEvent) => {
			const current = favoriteDragRef.current;
			if (!current || current.pointerId !== pointerId) return;
			if (!current.active) {
				if (moveEvent.pointerType === "mouse" && moveEvent.buttons === 0) {
					finish(true);
					return;
				}
				const dx = moveEvent.clientX - startX;
				const dy = moveEvent.clientY - startY;
				if (Math.hypot(dx, dy) < FAVORITE_DRAG_ACTIVATION_PX) return;
				current.active = true;
				suppressFavoriteClickRef.current = true;
				try {
					captureNode.setPointerCapture?.(pointerId);
				} catch {
					// Pointer capture is best-effort.
				}
				const x = moveEvent.clientX - current.offsetX;
				const y = moveEvent.clientY - current.offsetY;
				favoriteGhostPositionRef.current = { x, y };
				const target = findFavoriteTargetIndex(
					current.rects,
					x + current.width / 2,
					y + current.height / 2,
					current.index,
				);
				lastTargetIndex = target;
				current.targetIndex = target;
				setFavoriteDrag({
					id: current.id,
					index: current.index,
					width: current.width,
					height: current.height,
					x,
					y,
					targetIndex: target,
				});
			}
			if (moveEvent.cancelable) moveEvent.preventDefault();
			current.pendingX = moveEvent.clientX;
			current.pendingY = moveEvent.clientY;
			if (rafId === null) rafId = requestAnimationFrame(applyPendingMove);
		};

		const onUp = (upEvent: PointerEvent) => {
			const current = favoriteDragRef.current;
			if (!current || current.pointerId !== pointerId) return;
			if (!current.active) {
				finish();
				return;
			}
			const x = upEvent.clientX - current.offsetX;
			const y = upEvent.clientY - current.offsetY;
			const target = findFavoriteTargetIndex(
				current.rects,
				x + current.width / 2,
				y + current.height / 2,
				lastTargetIndex,
			);
			const from = current.index;
			finish();
			if (target !== from) {
				const ids = [...favoriteIds];
				const [moved] = ids.splice(from, 1);
				if (moved) {
					ids.splice(target, 0, moved);
					saveFavorites(ids);
				}
			}
			window.setTimeout(() => {
				suppressFavoriteClickRef.current = false;
			}, 80);
		};

		const onCancel = (cancelEvent: PointerEvent) => {
			const current = favoriteDragRef.current;
			if (!current || current.pointerId !== cancelEvent.pointerId) return;
			finish(true);
		};
		const onBlur = () => finish(true);

		window.addEventListener("pointermove", onMove, true);
		window.addEventListener("pointerup", onUp, true);
		window.addEventListener("pointercancel", onCancel, true);
		window.addEventListener("blur", onBlur);
	};

	const libraryCandidates = useMemo<FavoritePickerItem[]>(() => {
		const q = pickerSearch.trim().toLowerCase();
		const existing = new Set(favoriteIds);
		return libraryItems
			.map((item) => ({
				...favoriteFromLibraryItem(item),
				origin: "library" as const,
			}))
			.filter((item) => {
				if (!item.id || existing.has(item.id)) return false;
				return !q || item.title.toLowerCase().includes(q);
			})
			.slice(0, 30);
	}, [favoriteIds, libraryItems, pickerSearch]);

	const remoteCandidates = useMemo<FavoritePickerItem[]>(() => {
		if (debouncedPickerSearch.length < 2) return [];
		const existing = new Set(favoriteIds);
		const shownLibrary = new Set(libraryCandidates.map((item) => item.id));
		const seen = new Set<string>();
		const items: FavoritePickerItem[] = [];
		for (const anime of remoteSearchQuery.data?.data ?? []) {
			if (anime.isAdult) continue;
			const favorite = favoriteFromAnime(anime, undefined, locale);
			if (
				!favorite.id ||
				existing.has(favorite.id) ||
				shownLibrary.has(favorite.id) ||
				seen.has(favorite.id)
			) {
				continue;
			}
			seen.add(favorite.id);
			items.push({ ...favorite, origin: "catalog", anime });
			if (items.length >= 24) break;
		}
		return items;
	}, [
		debouncedPickerSearch,
		favoriteIds,
		libraryCandidates,
		locale,
		remoteSearchQuery.data,
	]);

	const handlePickFavorite = (item: FavoritePickerItem) => {
		if (favoriteIds.length >= 5 || favoriteIds.includes(item.id)) return;
		if (item.anime) {
			const queryKey = favoriteDetailsQueryKey(item.id, locale);
			const existing =
				queryClient.getQueryData<AnimeDetailsResponse | null>(queryKey);
			if (!existing?.data) {
				queryClient.setQueryData(
					queryKey,
					{
						data: item.anime,
						ok: true,
						source: { primary: "anilist", strategy: "search" },
					},
					// Search results lack enrichment (clear logo/artwork). Keep the
					// optimistic cover/title, but mark it stale so the full details
					// query runs immediately and fills in the logo.
					{ updatedAt: 0 },
				);
			}
		}
		const next = [...favoriteIds, item.id];
		saveFavorites(next);
		closePicker();
	};

	const hoursWatched =
		Math.round(((stats?.totalWatchMinutes ?? 0) / 60) * 10) / 10;
	const maxScoreBucket = Math.max(
		1,
		...(stats?.scoreDistribution.map((bucket) => bucket.count) ?? [1]),
	);
	const maxGenreCount = Math.max(
		1,
		...(filteredTopGenres.map((genre) => genre.count) ?? [1]),
	);

	const heatmapDays = useMemo(() => stats?.heatmap ?? [], [stats?.heatmap]);
	const todayKey = useMemo(() => todayDateKey(), []);

	const maxDayCount = useMemo(
		() => Math.max(1, ...heatmapDays.map((day) => day.count)),
		[heatmapDays],
	);

	const sixMonthActivity = useMemo(() => {
		const empty = {
			weeks: [] as (MonthActivityDay | null)[][],
			episodes: 0,
			activeDays: 0,
		};
		if (heatmapDays.length === 0) return empty;
		const sorted = [...heatmapDays].sort((a, b) =>
			a.date.localeCompare(b.date),
		);
		const latestDate = sorted[sorted.length - 1]?.date ?? todayKey;
		const endDate = parseDateKey(latestDate > todayKey ? latestDate : todayKey);
		if (!endDate) return empty;
		const startDate = new Date(
			Date.UTC(
				endDate.getUTCFullYear(),
				endDate.getUTCMonth() - 6,
				endDate.getUTCDate(),
			),
		);
		const counts = new Map(sorted.map((day) => [day.date, day.count]));
		const cells: (MonthActivityDay | null)[] = Array.from(
			{ length: startDate.getUTCDay() },
			() => null,
		);
		let episodes = 0;
		let activeDays = 0;
		const cursor = new Date(startDate);
		while (cursor <= endDate) {
			const date = formatDateKeyUTC(cursor);
			const count = counts.get(date) ?? 0;
			episodes += count;
			if (count > 0) activeDays += 1;
			cells.push({ date, day: cursor.getUTCDate(), count });
			cursor.setUTCDate(cursor.getUTCDate() + 1);
		}
		while (cells.length % 7 !== 0) cells.push(null);
		const weeks: (MonthActivityDay | null)[][] = [];
		for (let index = 0; index < cells.length; index += 7) {
			weeks.push(cells.slice(index, index + 7));
		}
		return { weeks, episodes, activeDays };
	}, [heatmapDays, todayKey]);

	const tod = stats?.timeOfDayDistribution;
	const todTotal = Math.max(
		1,
		(tod?.dawn ?? 0) +
			(tod?.morning ?? 0) +
			(tod?.afternoon ?? 0) +
			(tod?.night ?? 0),
	);

	const pickerQuery = pickerSearch.trim();
	const isRemoteLoading =
		remoteSearchQuery.isFetching || remoteSearchQuery.isLoading;
	const hasPickerResults =
		libraryCandidates.length > 0 || remoteCandidates.length > 0;
	const pickerHint = !pickerQuery
		? libraryCandidates.length === 0
			? t("profileOverview.pickerEmptyLibrary")
			: null
		: pickerQuery.length < 2 && libraryCandidates.length === 0
			? t("profileOverview.pickerMinChars")
			: null;

	const numberFormatter = useMemo(
		() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
		[locale],
	);
	const intFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale]);
	const formattedSelectedDate = selectedDate
		? formatDateKeyLocalized(selectedDate, locale)
		: undefined;

	return (
		<div className="space-y-5">
			{/* KPI Strip */}
			<section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
				{[
					{
						id: "hours",
						label: t("profileOverview.kpiHours"),
						value: t("profileOverview.hoursValue", {
							hours: numberFormatter.format(hoursWatched),
						}),
						icon: Clock,
					},
					{
						id: "episodes",
						label: t("profileOverview.kpiEpisodes"),
						value: intFormatter.format(stats?.episodesWatched ?? 0),
						icon: Play,
					},
					{
						id: "completed",
						label: t("profileOverview.kpiCompleted"),
						value: intFormatter.format(stats?.completedAnimeCount ?? 0),
						icon: Tv,
					},
					{
						id: "streak",
						label: t("profileOverview.kpiStreak"),
						value: t("profileOverview.daysShort", {
							days: stats?.currentStreakDays ?? 0,
						}),
						icon: Flame,
						streak: true,
					},
				].map((kpi, idx) => {
					const Icon = kpi.icon;
					return (
						<div
							key={kpi.id}
							style={{ "--profile-stagger": `${idx * 35}ms` } as CSSProperties}
							className="waluna-profile-card flex min-h-[104px] min-w-0 transform-gpu flex-col items-center justify-center gap-2 rounded-2xl bg-white/[0.025] p-4 text-center transition-transform duration-150 hover:-translate-y-0.5"
						>
							{kpi.streak ? (
								<>
									<span className="truncate text-[11px] font-medium text-zinc-500">
										{kpi.label}
									</span>
									<div className="flex items-center justify-center gap-1.5">
										<FlameStreakIcon
											lit={(stats?.currentStreakDays ?? 0) >= 1}
											className="size-5 shrink-0"
										/>
										<p className="truncate text-xl font-bold tabular-nums text-zinc-100 sm:text-2xl">
											{kpi.value}
										</p>
									</div>
									{(stats?.longestStreakDays ?? 0) > 0 && (
										<span className="truncate text-[10px] tabular-nums text-zinc-500">
											{t("profileOverview.kpiBestStreak", {
												days: stats?.longestStreakDays ?? 0,
											})}
										</span>
									)}
								</>
							) : (
								<>
									<div className="flex items-center justify-center gap-1.5 text-zinc-500">
										<span className="truncate text-[11px] font-medium">
											{kpi.label}
										</span>
										<Icon className="size-3.5 shrink-0" />
									</div>
									<p className="truncate text-xl font-bold tabular-nums text-zinc-100 sm:text-2xl">
										{kpi.value}
									</p>
								</>
							)}
						</div>
					);
				})}
			</section>

			{/* Top 5 Favorites */}
			<section
				style={{ "--profile-stagger": "120ms" } as CSSProperties}
				className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5"
			>
				<div className="mb-4 flex items-start justify-between gap-3">
					<div>
						<h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
							{t("profileOverview.top5Title")}
						</h3>
						{topFavorites.length > 1 && (
							<p className="mt-1 text-[11px] text-zinc-500">
								{t("profileOverview.dragToReorder")}
							</p>
						)}
					</div>
					{favoriteIds.length < 5 && (
						<button
							type="button"
							onClick={openPicker}
							className="inline-flex h-8 shrink-0 transform-gpu items-center gap-1.5 rounded-lg bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.1] active:scale-[0.97]"
						>
							<Plus className="size-3.5" />
							<span>{t("profileOverview.addFavorite")}</span>
						</button>
					)}
				</div>

				{topFavorites.length === 0 ? (
					<div className="flex flex-col items-center justify-center rounded-xl bg-zinc-950/60 py-9 text-center">
						<button
							type="button"
							onClick={openPicker}
							className="inline-flex h-9 transform-gpu items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.97]"
						>
							<Search className="size-3.5" />
							<span>{t("profileOverview.searchAnime")}</span>
						</button>
					</div>
				) : (
					<div
						ref={favoriteGridRef}
						className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5"
						onClickCapture={(event) => {
							if (suppressFavoriteClickRef.current) {
								event.preventDefault();
								event.stopPropagation();
							}
						}}
					>
						{topFavorites.map((item, idx) => {
							const src = coverSrc(item.coverUrl);
							const isDragging = favoriteDrag?.index === idx;
							const isDropTarget =
								favoriteDrag?.targetIndex === idx &&
								favoriteDrag.index !== idx;
							return (
								<div
									key={item.id}
									ref={(node) => {
										favoriteCardRefs.current[idx] = node;
									}}
									data-favorite-dragging={isDragging ? "true" : undefined}
									onPointerDown={(event) =>
										beginFavoriteDrag(event, item.id, idx)
									}
									onDragStart={(event) => event.preventDefault()}
									className={cn(
										"group relative transform-gpu cursor-grab touch-none overflow-hidden rounded-xl bg-zinc-950 transition-[transform,opacity,box-shadow] duration-200 select-none hover:-translate-y-1 active:cursor-grabbing",
										isDragging &&
											"pointer-events-none scale-95 opacity-25 outline outline-1 outline-dashed outline-white/20",
										isDropTarget &&
											"ring-2 ring-zinc-100/80 ring-offset-2 ring-offset-zinc-950",
									)}
								>
									<Link
										to="/info/$id"
										params={{ id: item.id }}
										search={{ source: "anilist" as const }}
										draggable={false}
										className="relative block aspect-[2/3] w-full overflow-hidden bg-zinc-900"
									>
										{src ? (
											<img
												src={src}
												alt={item.title}
												loading="eager"
												decoding="async"
												draggable={false}
												className="pointer-events-none size-full transform-gpu object-cover transition-transform duration-300 group-hover:scale-[1.04]"
											/>
										) : (
											<div className="flex size-full items-center justify-center text-xs text-zinc-600">
												#{idx + 1}
											</div>
										)}
										<FavoriteCardLogo item={item} />
									</Link>

									<span className="pointer-events-none absolute left-2 top-2 inline-flex size-6 items-center justify-center rounded-md bg-black/75 text-[11px] font-bold tabular-nums text-zinc-100">
										{idx + 1}
									</span>

									<div className="absolute right-1.5 top-1.5 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
										<span
											className="flex size-6 cursor-grab items-center justify-center rounded-md bg-black/75 text-zinc-300"
											title={t("profileOverview.dragHandleTitle")}
										>
											<GripVertical className="size-3.5" />
										</span>
										<button
											type="button"
											aria-label={t("profileOverview.removeFavoriteAria", {
												title: item.title,
											})}
											onClick={() =>
												saveFavorites(
													favoriteIds.filter((fid) => fid !== item.id),
												)
											}
											className="flex size-6 items-center justify-center rounded-md bg-black/75 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
										>
											<X className="size-3.5" />
										</button>
									</div>
								</div>
							);
						})}
					</div>
				)}
			</section>

			{/* 6-Month Activity Heatmap */}
			<section
				style={{ "--profile-stagger": "160ms" } as CSSProperties}
				className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5"
			>
				<div className="mb-4 flex flex-col items-center gap-1.5 text-center">
					<div className="flex items-center gap-2">
						<Calendar className="size-3.5 text-zinc-500" />
						<h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
							{t("profileOverview.activityTitle")}
						</h3>
					</div>
					<div className="flex min-h-5 items-center justify-center text-[11px] text-zinc-400">
						{hoveredDay ? (
							<span className="font-medium text-zinc-200 tabular-nums">
								{formatHeatmapTooltip(hoveredDay, locale)}
							</span>
						) : selectedDate ? (
							<button
								type="button"
								onClick={() => setSelectedDate(undefined)}
								className="inline-flex items-center gap-1 rounded-md bg-white/[0.07] px-2 py-0.5 text-zinc-200 hover:bg-white/[0.12]"
							>
								<span>{formattedSelectedDate}</span>
								<X className="size-3" />
							</button>
						) : (
							<span className="tabular-nums text-zinc-500">
								{sixMonthActivity.episodes === 1
									? t("profileOverview.activityEpisodesOne")
									: t("profileOverview.activityEpisodesMany", {
											count: sixMonthActivity.episodes,
										})}{" "}
								·{" "}
								{sixMonthActivity.activeDays === 1
									? t("profileOverview.activityDaysOne")
									: t("profileOverview.activityDaysMany", {
											count: sixMonthActivity.activeDays,
										})}
							</span>
						)}
					</div>
				</div>

				<div
					className="profile-scrollbar overflow-x-auto px-1 pb-2"
					style={{ contain: "layout style" }}
				>
					<div className="mx-auto w-max">
						<div className="flex gap-[3px]">
							{sixMonthActivity.weeks.map((week, wIdx) => {
								const monthStart = week.find(
									(day) => day && day.date.endsWith("-01"),
								);
								const firstDay = week.find(Boolean);
								const labelDay =
									monthStart ?? (wIdx === 0 ? firstDay : undefined);
								const monthLabel = labelDay
									? getShortMonthLabel(
											Number(labelDay.date.slice(5, 7)) - 1,
											locale,
										)
									: null;
								return (
									<div key={wIdx} className="flex flex-col gap-[3px]">
										<span className="h-3 whitespace-nowrap text-[9px] font-medium text-zinc-500">
											{monthLabel ?? ""}
										</span>
										{week.map((day, dIdx) => {
											if (!day) {
												return (
													<span
														key={`empty-${wIdx}-${dIdx}`}
														className="size-4 rounded-[3px] opacity-0"
													/>
												);
											}
											const level = heatmapLevel(day.count, maxDayCount);
											const isSelected = selectedDate === day.date;
											const tooltip = formatHeatmapTooltip(day, locale);
											return (
												<button
													key={day.date}
													type="button"
													onMouseEnter={() => setHoveredDay(day)}
													onMouseLeave={() => setHoveredDay(null)}
													onFocus={() => setHoveredDay(day)}
													onBlur={() => setHoveredDay(null)}
													onClick={() =>
														setSelectedDate((prev) =>
															prev === day.date ? undefined : day.date,
														)
													}
													aria-label={tooltip}
													title={tooltip}
													className={cn(
														"size-4 rounded-[3px] transition-transform duration-100 hover:scale-110",
														isSelected &&
															"ring-1 ring-zinc-100 ring-offset-1 ring-offset-zinc-950",
													)}
													style={{
														backgroundColor: heatmapColor(level, accent),
													}}
												/>
											);
										})}
									</div>
								);
							})}
						</div>
					</div>
				</div>

				<div className="mt-3 flex items-center justify-center gap-1.5 text-[10px] text-zinc-500">
					<span>{t("profileOverview.heatmapLess")}</span>
					{[0, 1, 2, 3, 4].map((level) => (
						<span
							key={level}
							className="size-2.5 rounded-[3px]"
							style={{
								backgroundColor: heatmapColor(level, accent),
							}}
						/>
					))}
					<span>{t("profileOverview.heatmapMore")}</span>
				</div>
			</section>

			{/* Charts Row */}
			<section
				style={{ "--profile-stagger": "200ms" } as CSSProperties}
				className="waluna-profile-card grid items-stretch gap-4 md:grid-cols-3"
			>
				<div className="flex h-full flex-col rounded-2xl bg-white/[0.025] p-5">
					<h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
						{t("profileOverview.genresTitle")}
					</h3>
					{!filteredTopGenres.length ? (
						<p className="flex flex-1 items-center justify-center text-xs text-zinc-600">
							—
						</p>
					) : (
						<div className="flex flex-1 flex-col justify-center gap-1">
							{filteredTopGenres.slice(0, 6).map((genre) => {
								const translatedGenre = translateGenre(genre.genre);
								const selection: ProfileHighlightSelection = {
									key: genre.genre,
									label: translatedGenre,
									emptyLabel: t("profileOverview.emptyGenre"),
									items: genre.highlights ?? [],
								};
								return (
									<button
										key={genre.genre}
										type="button"
										onMouseEnter={(event) =>
											highlightPreview.openPreview(selection, event.currentTarget)
										}
										onMouseLeave={highlightPreview.scheduleClose}
										onFocus={(event) =>
											highlightPreview.openPreview(
												selection,
												event.currentTarget,
												true,
											)
										}
										onBlur={highlightPreview.scheduleClose}
										onClick={(event) =>
											highlightPreview.openPreview(
												selection,
												event.currentTarget,
												true,
											)
										}
										className="group block w-full rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-white/[0.04] focus-visible:ring-1 focus-visible:ring-white/20"
									>
										<div className="flex justify-between gap-2 text-xs">
											<span className="truncate text-zinc-200">
												{translatedGenre}
											</span>
											<span className="tabular-nums text-zinc-500">
												{genre.count}
											</span>
										</div>
										<div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
											<div
												className="h-full w-full origin-left transform-gpu rounded-full"
												style={{
													transform: `scaleX(${Math.max(0.08, genre.count / maxGenreCount)})`,
													backgroundColor: accent,
													opacity: 0.8,
												}}
											/>
										</div>
									</button>
								);
							})}
						</div>
					)}
				</div>

				<div className="flex h-full min-h-0 flex-col rounded-2xl bg-white/[0.025] p-5">
					<h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
						{t("profileOverview.scoresTitle")}
					</h3>
					<div className="flex min-h-36 flex-1 items-stretch gap-1.5 pt-1">
						{(stats?.scoreDistribution ?? []).map((bucket) => {
							const pct =
								bucket.count === 0
									? 4
									: Math.max(
											12,
											Math.round((bucket.count / maxScoreBucket) * 100),
										);
							const selection: ProfileHighlightSelection = {
								key: String(bucket.score),
								label: t("profileOverview.scoreLabel", { score: bucket.score }),
								emptyLabel: t("profileOverview.emptyScore"),
								items: bucket.highlights ?? [],
							};
							return (
								<button
									key={bucket.score}
									type="button"
									onMouseEnter={(event) =>
										highlightPreview.openPreview(selection, event.currentTarget)
									}
									onMouseLeave={highlightPreview.scheduleClose}
									onFocus={(event) =>
										highlightPreview.openPreview(
											selection,
											event.currentTarget,
											true,
										)
									}
									onBlur={highlightPreview.scheduleClose}
									onClick={(event) =>
										highlightPreview.openPreview(
											selection,
											event.currentTarget,
											true,
										)
									}
									className="group flex min-h-0 flex-1 flex-col items-center justify-end gap-1.5 rounded-lg px-0.5 outline-none transition-colors hover:bg-white/[0.04] focus-visible:ring-1 focus-visible:ring-white/20"
									title={t("profileOverview.scoreTooltip", {
										score: bucket.score,
										count: bucket.count,
									})}
								>
									<span className="text-[10px] tabular-nums text-zinc-500">
										{bucket.count > 0 ? bucket.count : ""}
									</span>
									<div className="flex min-h-0 w-full flex-1 items-end">
										<div
											className="h-full w-full origin-bottom transform-gpu rounded-t-md transition-opacity duration-150 group-hover:opacity-100"
											style={{
												transform: `scaleY(${Math.max(0.04, pct / 100)})`,
												backgroundColor:
													bucket.count > 0 ? accent : "rgba(255,255,255,0.06)",
												opacity: bucket.count > 0 ? 0.8 : 1,
											}}
										/>
									</div>
									<span className="text-[10px] font-medium tabular-nums text-zinc-500">
										{bucket.score}
									</span>
								</button>
							);
						})}
					</div>
				</div>

				<div className="flex h-full min-h-0 flex-col rounded-2xl bg-white/[0.025] p-5">
					<div className="mb-2 flex items-center justify-between gap-2">
						<h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
							{t("profileOverview.timeOfDayTitle")}
						</h3>
						<span className="text-[11px] font-medium text-zinc-300">
							{getPeriodLabel(tod?.favoritePeriod || "night", locale)}
						</span>
					</div>
					<div className="flex flex-1 flex-col justify-center gap-0.5">
						{(
							[
								{
									key: "dawn",
									label: t("profileOverview.period.dawn"),
									value: tod?.dawn ?? 0,
								},
								{
									key: "morning",
									label: t("profileOverview.period.morning"),
									value: tod?.morning ?? 0,
								},
								{
									key: "afternoon",
									label: t("profileOverview.period.afternoon"),
									value: tod?.afternoon ?? 0,
								},
								{
									key: "night",
									label: t("profileOverview.period.night"),
									value: tod?.night ?? 0,
								},
							] as const
						).map((row) => {
							const selection: ProfileHighlightSelection = {
								key: row.key,
								label: row.label,
								emptyLabel: t("profileOverview.emptyTimeOfDay"),
								items: tod?.highlights?.[row.key] ?? [],
							};
							return (
								<button
									key={row.key}
									type="button"
									onMouseEnter={(event) =>
										highlightPreview.openPreview(selection, event.currentTarget)
									}
									onMouseLeave={highlightPreview.scheduleClose}
									onFocus={(event) =>
										highlightPreview.openPreview(
											selection,
											event.currentTarget,
											true,
										)
									}
									onBlur={highlightPreview.scheduleClose}
									onClick={(event) =>
										highlightPreview.openPreview(
											selection,
											event.currentTarget,
											true,
										)
									}
									className="flex flex-1 flex-col justify-center rounded-lg px-1.5 py-1 text-left outline-none transition-colors hover:bg-white/[0.04] focus-visible:ring-1 focus-visible:ring-white/20"
								>
									<div className="flex justify-between gap-2 text-xs">
										<span className="text-zinc-300">{row.label}</span>
										<span className="tabular-nums text-zinc-500">
											{row.value}
										</span>
									</div>
									<div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
										<div
											className="h-full w-full origin-left transform-gpu rounded-full transition-opacity duration-150"
											style={{
												transform: `scaleX(${row.value > 0 ? Math.max(0.08, row.value / todTotal) : 0})`,
												backgroundColor: accent,
												opacity: tod?.favoritePeriod === row.key ? 0.9 : 0.45,
											}}
										/>
									</div>
								</button>
							);
						})}
					</div>
				</div>
			</section>

			{/* Recent Activity */}
			{(timelineQuery.data?.length ?? 0) > 0 && (
				<section
					style={{ "--profile-stagger": "240ms" } as CSSProperties}
					className="waluna-profile-card rounded-2xl bg-white/[0.025] p-5"
				>
					<div className="mb-3 flex items-center justify-between">
						<h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
							{selectedDate
								? t("profileOverview.activityForDate", {
										date: formattedSelectedDate ?? selectedDate,
									})
								: t("profileOverview.recentTitle")}
						</h3>
						{selectedDate && (
							<button
								type="button"
								onClick={() => setSelectedDate(undefined)}
								className="text-xs text-zinc-400 hover:text-zinc-100"
							>
								{t("common.clear")}
							</button>
						)}
					</div>
					<div className="space-y-1.5">
						{(timelineQuery.data ?? []).slice(0, 10).map((ev) => {
							const src = coverSrc(ev.coverUrl);
							return (
								<Link
									key={ev.id}
									to="/info/$id"
									params={{ id: ev.animeId }}
									search={{ source: "anilist" as const }}
									className="flex items-center gap-3 rounded-xl bg-zinc-950/60 p-2.5 transition-colors hover:bg-white/[0.05]"
								>
									{src ? (
										<img
											src={src}
											alt=""
											decoding="async"
											className="h-11 w-8 shrink-0 rounded-md object-cover"
										/>
									) : (
										<div className="h-11 w-8 shrink-0 rounded-md bg-zinc-900" />
									)}
									<div className="min-w-0 flex-1">
										<p className="truncate text-xs font-semibold text-zinc-100">
											{ev.title}
										</p>
										<p className="mt-0.5 truncate text-[11px] text-zinc-500">
											{ev.kind === "episode" &&
												t("profileOverview.eventEpisode", {
													episode: ev.episode ?? "",
												})}
											{ev.kind === "completed" &&
												t("profileOverview.eventCompleted")}
											{ev.kind === "review" &&
												t("profileOverview.eventReview", {
													score: ev.score ?? "",
												})}
										</p>
									</div>
									<div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-zinc-500">
										{ev.score ? (
											<span className="inline-flex items-center gap-0.5 text-zinc-300">
												<Star className="size-3 fill-current" />
												{ev.score}
											</span>
										) : null}
										<span>{formatDateKeyLocalized(ev.date, locale)}</span>
									</div>
								</Link>
							);
						})}
					</div>
				</section>
			)}

			{favoriteDrag &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						ref={favoriteGhostRef}
						aria-hidden="true"
						data-favorite-drag-ghost="true"
						className="pointer-events-none fixed left-0 top-0 z-[9999] transform-gpu scale-[1.03] cursor-grabbing overflow-hidden rounded-xl bg-zinc-950 shadow-[0_24px_48px_-12px_rgba(0,0,0,0.85)] ring-1 ring-white/20 select-none [backface-visibility:hidden] [&_*]:pointer-events-none"
						style={{
							width: favoriteDrag.width,
							height: favoriteDrag.height,
							transform: `translate3d(${favoriteGhostPositionRef.current?.x ?? favoriteDrag.x}px, ${favoriteGhostPositionRef.current?.y ?? favoriteDrag.y}px, 0)`,
							willChange: "transform",
						}}
					>
						{(() => {
							const dragged = topFavorites[favoriteDrag.index];
							const src = coverSrc(dragged?.coverUrl);
							return (
								<>
									<div className="size-full overflow-hidden bg-zinc-900">
										{src ? (
											<img
												src={src}
												alt=""
												draggable={false}
												className="size-full object-cover"
											/>
										) : (
											<div className="flex size-full items-center justify-center text-xs text-zinc-600">
												#{favoriteDrag.index + 1}
											</div>
										)}
									</div>
									{dragged ? <FavoriteCardLogo item={dragged} /> : null}
								</>
							);
						})()}
					</div>,
					document.body,
				)}

			<ProfileHighlightPreview
				preview={highlightPreview.preview}
				visible={highlightPreview.visible}
				position={highlightPreview.position}
				previewRef={highlightPreview.previewRef}
				accent={accent}
				onKeepOpen={highlightPreview.keepOpen}
				onLeave={highlightPreview.scheduleClose}
			/>

			{/* Top 5 Picker Modal (Portaled with Waluna scrollbar) */}
			{pickerOpen &&
				typeof document !== "undefined" &&
				createPortal(
					<div
						data-state={pickerClosing ? "closing" : "open"}
						className="waluna-favorite-picker-backdrop fixed inset-0 z-[220] flex items-center justify-center bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
						onClick={closePicker}
					>
						<div
							onClick={(e) => e.stopPropagation()}
							className="waluna-favorite-picker-modal flex max-h-[calc(100dvh-5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-zinc-950 p-5 shadow-2xl ring-1 ring-white/[0.06]"
						>
							<div className="waluna-favorite-picker-reveal relative mb-3 flex items-center justify-center">
								<h4 className="text-center text-sm font-semibold text-zinc-100">
									{t("profileOverview.top5Title")}
								</h4>
								<button
									type="button"
									onClick={closePicker}
									className="absolute right-0 top-0 rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-100"
									aria-label={t("common.close")}
								>
									<X className="size-4" />
								</button>
							</div>
							<div className="waluna-favorite-picker-reveal relative mb-3">
								<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
								<input
									type="text"
									value={pickerSearch}
									onChange={(e) => setPickerSearch(e.target.value)}
									placeholder={t("profileOverview.pickerPlaceholder")}
									autoFocus
									className="h-9 w-full rounded-lg bg-zinc-900/80 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none transition-shadow focus-visible:ring-1 focus-visible:ring-white/15"
								/>
							</div>
							<div className="waluna-favorite-picker-reveal profile-scrollbar flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1.5">
								{libraryCandidates.length > 0 && (
									<div className="space-y-1.5">
										<p className="px-1 text-center text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
											{t("profileOverview.inLibrary")}
										</p>
										{libraryCandidates.map((item) => {
											const src = coverSrc(item.coverUrl);
											return (
												<button
													key={`library-${item.id}`}
													type="button"
													onClick={() => handlePickFavorite(item)}
													className="flex w-full transform-gpu items-center gap-3 rounded-xl bg-white/[0.025] p-2 text-left outline-none transition-[background-color,transform] duration-150 hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:ring-1 focus-visible:ring-white/15 active:scale-[0.995]"
												>
													{src ? (
														<img
															src={src}
															alt=""
															loading="lazy"
															className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/[0.06]"
														/>
													) : (
														<div className="h-14 w-10 shrink-0 rounded-lg bg-zinc-900 ring-1 ring-white/[0.06]" />
													)}
													<span className="truncate text-xs font-medium text-zinc-200">
														{item.title}
													</span>
												</button>
											);
										})}
									</div>
								)}

								{remoteCandidates.length > 0 && (
									<div className="space-y-1.5">
										<p className="px-1 text-center text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
											{t("profileOverview.anilistCatalog")}
										</p>
										{remoteCandidates.map((item) => {
											const src = coverSrc(item.coverUrl);
											return (
												<button
													key={`catalog-${item.id}`}
													type="button"
													onClick={() => handlePickFavorite(item)}
													className="flex w-full transform-gpu items-center gap-3 rounded-xl bg-white/[0.025] p-2 text-left outline-none transition-[background-color,transform] duration-150 hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:ring-1 focus-visible:ring-white/15 active:scale-[0.995]"
												>
													{src ? (
														<img
															src={src}
															alt=""
															loading="lazy"
															className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/[0.06]"
														/>
													) : (
														<div className="h-14 w-10 shrink-0 rounded-lg bg-zinc-900 ring-1 ring-white/[0.06]" />
													)}
													<span className="truncate text-xs font-medium text-zinc-200">
														{item.title}
													</span>
												</button>
											);
										})}
									</div>
								)}

								{isRemoteLoading && pickerQuery.length >= 2 && (
									<div className="flex items-center justify-center gap-2 py-4 text-[11px] text-zinc-500">
										<Loader2 className="size-3.5 animate-spin" />
										{t("profileOverview.searchingCatalog")}
									</div>
								)}

								{!isRemoteLoading &&
									!hasPickerResults &&
									(pickerHint || (
										<p className="py-8 text-center text-xs text-zinc-500">
											{pickerQuery
												? t("profileOverview.noAnimeFound")
												: t("profileOverview.searchByNameHint")}
										</p>
									))}

								{pickerHint && hasPickerResults && (
									<p className="px-1 pb-1 text-center text-[11px] text-zinc-500">
										{pickerHint}
									</p>
								)}
							</div>
						</div>
					</div>,
					document.body,
				)}
		</div>
	);
}
