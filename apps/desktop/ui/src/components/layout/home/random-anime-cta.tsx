import { useNavigate } from "@tanstack/react-router";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpRight,
	Check,
	Eye,
	Grid3X3,
	HelpCircle,
	Loader2,
	RotateCcw,
	Shuffle,
	Star,
	Swords,
	TrendingUp,
	X,
} from "lucide-react";
import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
	getUiLocale,
	type TranslationKey,
	translateGenre,
	type UiLocale,
	useI18n,
} from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
	getAllTimePopularAnimeFn,
	getCatalogAnimeFn,
	getPopularThisSeasonFn,
	getTrendingNowFn,
} from "@/server/anime";
import {
	normalizeAnimeList,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";

type DiscoveryMode = "idle" | "roulette" | "duel" | "guess" | "higher" | "memory";

const ROULETTE_TOTAL = 26;
const ROULETTE_WINNER_INDEX = 20;
const ROULETTE_CARD_W = 112;
const ROULETTE_GAP = 12;
const ROULETTE_STEP = ROULETTE_CARD_W + ROULETTE_GAP;

const RECORD_KEYS = {
	guess: "waluna:minigame:guess-best",
	higher: "waluna:minigame:higher-best",
	memory: "waluna:minigame:memory-best-moves",
} as const;

const cachedPoolMap = new Map<number, UnifiedAnimeItem>();
const seenAnimeIds = new Set<number>();

const DIVERSE_SORTS: Array<{ sort: string; maxPage: number }> = [
	{ sort: "POPULARITY_DESC", maxPage: 16 },
	{ sort: "SCORE_DESC", maxPage: 12 },
	{ sort: "FAVOURITES_DESC", maxPage: 12 },
	{ sort: "TRENDING_DESC", maxPage: 5 },
	{ sort: "START_DATE_DESC", maxPage: 8 },
];

const IGNORED_GENRES = new Set(["animation", "animação", "animacao", "anime"]);

function getNormalizedScore10(item: UnifiedAnimeItem): number | null {
	const raw = Number(item.score);
	if (!Number.isFinite(raw) || raw <= 0) return null;
	// AniList returns 0..100, some enriched sources return 0..10.
	const normalized = raw <= 10 ? raw : raw / 10;
	return Math.round(normalized * 10) / 10;
}

function pickRealGenre(
	item: UnifiedAnimeItem,
	locale: UiLocale = getUiLocale(),
): string | null {
	for (const g of item.genres ?? []) {
		const trimmed = String(g || "").trim();
		if (!trimmed) continue;
		if (IGNORED_GENRES.has(trimmed.toLowerCase())) continue;
		return translateGenre(trimmed, locale);
	}
	return null;
}

function readRecord(key: string): number {
	if (typeof window === "undefined") return 0;
	try {
		const raw = Number(window.localStorage.getItem(key) || "0");
		return Number.isFinite(raw) && raw > 0 ? raw : 0;
	} catch {
		return 0;
	}
}

function writeRecord(key: string, value: number) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(key, String(value));
	} catch {
		// ignore storage failures
	}
}

function getBestPoster(item: UnifiedAnimeItem): string {
	return (
		item.artwork?.coverLarge ||
		item.coverImage ||
		item.image ||
		item.artwork?.cover ||
		""
	);
}

function shuffleArray<T>(input: T[]): T[] {
	const arr = [...input];
	for (let i = arr.length - 1; i > 0; i -= 1) {
		const j = Math.floor(Math.random() * (i + 1));
		const tmp = arr[i];
		arr[i] = arr[j];
		arr[j] = tmp;
	}
	return arr;
}

function pickDiverseBatch(
	pool: UnifiedAnimeItem[],
	count: number,
): UnifiedAnimeItem[] {
	const unseen = pool.filter((item) => !seenAnimeIds.has(item.id));
	let source = unseen.length >= count ? unseen : pool;
	if (unseen.length < count) {
		seenAnimeIds.clear();
		source = pool;
	}
	const picked = shuffleArray(source).slice(0, Math.min(count, source.length));
	for (const item of picked) seenAnimeIds.add(item.id);
	return picked;
}

async function fetchRandomCatalogBatch(): Promise<UnifiedAnimeItem[]> {
	const picks = shuffleArray(DIVERSE_SORTS).slice(0, 2);
	const requests = picks.map((cfg) => {
		const page = 1 + Math.floor(Math.random() * cfg.maxPage);
		return getCatalogAnimeFn({
			data: { sort: cfg.sort, page, perPage: 30 },
		});
	});
	const results = await Promise.allSettled(requests);
	for (const res of results) {
		if (res.status !== "fulfilled" || !res.value?.data) continue;
		const normalized = normalizeAnimeList({
			data: res.value.data,
			ok: true,
			source: res.value.source,
		});
		for (const item of normalized) {
			if (!item.id || !getBestPoster(item)) continue;
			if (!cachedPoolMap.has(item.id)) cachedPoolMap.set(item.id, item);
		}
	}
	return [...cachedPoolMap.values()];
}

async function loadAnimePool(forceExpand = false): Promise<UnifiedAnimeItem[]> {
	if (!forceExpand && cachedPoolMap.size >= 40) {
		return [...cachedPoolMap.values()];
	}
	let list = await fetchRandomCatalogBatch();
	if (list.length < 18) {
		const [trending, season, popular] = await Promise.allSettled([
			getTrendingNowFn(),
			getPopularThisSeasonFn(),
			getAllTimePopularAnimeFn(),
		]);
		for (const result of [trending, season, popular]) {
			if (result.status !== "fulfilled" || !result.value?.data) continue;
			const normalized = normalizeAnimeList({
				data: result.value.data,
				ok: true,
				source: result.value.source,
			});
			for (const item of normalized) {
				if (!item.id || !getBestPoster(item)) continue;
				if (!cachedPoolMap.has(item.id)) cachedPoolMap.set(item.id, item);
			}
		}
		list = [...cachedPoolMap.values()];
	}
	return list;
}

function formatMeta(
	item: UnifiedAnimeItem,
	locale: UiLocale = getUiLocale(),
): string {
	const parts: string[] = [];
	if (item.year) parts.push(String(item.year));
	const score = getNormalizedScore10(item);
	if (score !== null) parts.push(score.toFixed(1));
	const genre = pickRealGenre(item, locale);
	if (genre) parts.push(genre);
	return parts.slice(0, 3).join(" · ");
}

const MODE_META: Record<
	Exclude<DiscoveryMode, "idle">,
	{
		labelKey: TranslationKey;
		subtitleKey: TranslationKey;
		icon: typeof Shuffle;
	}
> = {
	roulette: {
		labelKey: "homeUi.discover.mode.roulette.label",
		subtitleKey: "homeUi.discover.mode.roulette.subtitle",
		icon: Shuffle,
	},
	duel: {
		labelKey: "homeUi.discover.mode.duel.label",
		subtitleKey: "homeUi.discover.mode.duel.subtitle",
		icon: Swords,
	},
	guess: {
		labelKey: "homeUi.discover.mode.guess.label",
		subtitleKey: "homeUi.discover.mode.guess.subtitle",
		icon: Eye,
	},
	higher: {
		labelKey: "homeUi.discover.mode.higher.label",
		subtitleKey: "homeUi.discover.mode.higher.subtitle",
		icon: TrendingUp,
	},
	memory: {
		labelKey: "homeUi.discover.mode.memory.label",
		subtitleKey: "homeUi.discover.mode.memory.subtitle",
		icon: Grid3X3,
	},
};

export function RandomAnimeCta() {
	const { t } = useI18n();
	const navigate = useNavigate();
	const [mode, setMode] = useState<DiscoveryMode>("idle");
	const [loading, setLoading] = useState(false);
	// Keep the pool inside a ref so expanding it in the background NEVER
	// triggers a re-render/reset of an active mini-game round!
	const poolRef = useRef<UnifiedAnimeItem[]>([...cachedPoolMap.values()]);
	const expandingRef = useRef(false);

	const openAnime = useCallback(
		(item: UnifiedAnimeItem) => {
			void navigate({
				to: "/info/$id",
				params: { id: String(item.id) },
				search: { source: item.sourceType || "anilist" },
			});
		},
		[navigate],
	);

	const expandPoolSilently = useCallback(async () => {
		if (expandingRef.current) return;
		expandingRef.current = true;
		try {
			const expanded = await loadAnimePool(true);
			if (expanded.length > 0) poolRef.current = expanded;
		} catch {
			// keep existing pool
		} finally {
			expandingRef.current = false;
		}
	}, []);

	const enterMode = async (next: DiscoveryMode) => {
		if (next === "idle" || next === mode) {
			setMode("idle");
			return;
		}
		if (poolRef.current.length < 12) {
			setLoading(true);
			try {
				const loaded = await loadAnimePool(false);
				if (loaded.length < 6) {
					toast.error(t("homeUi.discover.catalogUnavailable"));
					return;
				}
				poolRef.current = loaded;
			} catch {
				toast.error(t("homeUi.discover.loadError"));
				return;
			} finally {
				setLoading(false);
			}
		} else if (poolRef.current.length < 180) {
			void expandPoolSilently();
		}
		setMode(next);
	};

	const modeIds: Array<Exclude<DiscoveryMode, "idle">> = [
		"roulette",
		"duel",
		"guess",
		"higher",
		"memory",
	];

	return (
		<section
			aria-label={t("homeUi.discover.sectionAria")}
			style={{ overflowAnchor: "none" }}
			className="flex w-full flex-col items-center justify-center px-5 pb-12 pt-12 text-center"
		>
			<div className="mb-10 h-px w-full max-w-[560px] bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />

			<h3 className="text-lg font-semibold tracking-tight text-zinc-100 sm:text-xl">
				{t("homeUi.discover.heading")}
			</h3>

			<div className="mt-5 flex flex-wrap items-center justify-center gap-2">
				{modeIds.map((id) => {
					const { labelKey, icon: Icon } = MODE_META[id];
					const isHighlighted =
						mode === "idle" ? id === "roulette" : mode === id;
					return (
						<button
							key={id}
							type="button"
							disabled={loading}
							onClick={() => void enterMode(id)}
							className={cn(
								"inline-flex h-9 transform-gpu items-center justify-center gap-2 rounded-xl px-4 text-xs transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96] disabled:opacity-60",
								isHighlighted
									? "bg-zinc-200 font-semibold text-zinc-950 hover:bg-zinc-100"
									: "bg-white/[0.05] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-zinc-100",
							)}
						>
							{loading && id === "roulette" && mode === "idle" ? (
								<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
							) : (
								<Icon className="size-3.5" aria-hidden="true" />
							)}
							<span>{t(labelKey)}</span>
						</button>
					);
				})}
			</div>

			{mode !== "idle" && poolRef.current.length >= 6 && (
				<div
					key={mode}
					className="waluna-panel-enter mt-6 w-full max-w-[680px] overflow-hidden rounded-2xl bg-[#0e0e11] p-5 sm:p-6"
				>
					<div className="mb-5 flex items-center justify-between gap-3">
						<div className="text-left">
							<p className="text-xs font-semibold text-zinc-100">
								{t(MODE_META[mode].labelKey)}
							</p>
							<p className="text-[11px] text-zinc-500">
								{t(MODE_META[mode].subtitleKey)}
							</p>
						</div>
						<button
							type="button"
							aria-label={t("common.close")}
							onClick={() => setMode("idle")}
							className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100"
						>
							<X className="size-3.5" />
						</button>
					</div>

					{mode === "roulette" && (
						<RouletteGame poolRef={poolRef} onOpen={openAnime} />
					)}
					{mode === "duel" && <DuelGame poolRef={poolRef} onOpen={openAnime} />}
					{mode === "guess" && (
						<GuessGame poolRef={poolRef} onOpen={openAnime} />
					)}
					{mode === "higher" && (
						<HigherLowerGame poolRef={poolRef} onOpen={openAnime} />
					)}
					{mode === "memory" && (
						<MemoryGame poolRef={poolRef} onOpen={openAnime} />
					)}
				</div>
			)}
		</section>
	);
}

interface GameProps {
	poolRef: MutableRefObject<UnifiedAnimeItem[]>;
	onOpen: (item: UnifiedAnimeItem) => void;
}

function RouletteGame({ poolRef, onOpen }: GameProps) {
	const { t, locale } = useI18n();
	const [strip, setStrip] = useState<UnifiedAnimeItem[]>([]);
	const [offsetPx, setOffsetPx] = useState(0);
	const [spinning, setSpinning] = useState(false);
	const [winner, setWinner] = useState<UnifiedAnimeItem | null>(null);
	const [spinId, setSpinId] = useState(0);
	const timerRef = useRef<number | null>(null);

	const spin = useCallback(() => {
		const pool = poolRef.current;
		if (pool.length === 0) return;
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);

		const batch = pickDiverseBatch(pool, ROULETTE_TOTAL);
		const items: UnifiedAnimeItem[] = [];
		for (let i = 0; i < ROULETTE_TOTAL; i += 1) {
			items.push(batch[i % batch.length]);
		}
		const chosen = items[ROULETTE_WINNER_INDEX];
		const jitter = Math.floor((Math.random() - 0.5) * 20);
		const target =
			ROULETTE_WINNER_INDEX * ROULETTE_STEP + ROULETTE_CARD_W / 2 + jitter;

		setWinner(null);
		setSpinning(false);
		setStrip(items);
		setOffsetPx(0);
		setSpinId((v) => v + 1);

		window.requestAnimationFrame(() => {
			window.requestAnimationFrame(() => {
				setSpinning(true);
				setOffsetPx(target);
			});
		});

		timerRef.current = window.setTimeout(() => {
			setWinner(chosen);
			timerRef.current = null;
		}, 2400);
	}, [poolRef]);

	useEffect(() => {
		spin();
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, [spin]);

	return (
		<div className="flex flex-col items-center gap-5">
			<div className="relative h-[168px] w-full overflow-hidden rounded-xl bg-black/45">
				<div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-[#0e0e11] to-transparent" />
				<div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-[#0e0e11] to-transparent" />
				<div className="pointer-events-none absolute inset-y-2 left-1/2 z-20 w-[2px] -translate-x-1/2 rounded-full bg-zinc-200/80" />

				<div
					key={spinId}
					className="absolute left-1/2 top-2.5 flex items-center"
					style={{
						gap: `${ROULETTE_GAP}px`,
						transform: `translate3d(-${offsetPx}px, 0, 0)`,
						transition: spinning
							? "transform 2.35s cubic-bezier(0.14, 0.86, 0.18, 1)"
							: "none",
						willChange: "transform",
					}}
				>
					{strip.map((item, idx) => {
						const isWinner =
							winner && idx === ROULETTE_WINNER_INDEX && winner.id === item.id;
						return (
							<div
								key={`${item.id}-${idx}`}
								className={cn(
									"relative shrink-0 overflow-hidden rounded-lg bg-zinc-900 transition-opacity duration-250",
									winner && !isWinner ? "opacity-25" : "opacity-100",
								)}
								style={{ width: ROULETTE_CARD_W, height: 148 }}
							>
								<img
									src={getBestPoster(item)}
									alt={item.title}
									draggable={false}
									decoding="async"
									className="h-full w-full object-cover"
								/>
							</div>
						);
					})}
				</div>
			</div>

			<div className="flex min-h-[42px] flex-col items-center justify-center gap-0.5">
				{winner ? (
					<>
						<p className="max-w-md truncate text-sm font-semibold text-zinc-100">
							{winner.title}
						</p>
						<p className="text-[11px] text-zinc-500">
							{formatMeta(winner, locale)}
						</p>
					</>
				) : (
					<p className="text-xs text-zinc-500">
						{t("homeUi.discover.roulette.spinning")}
					</p>
				)}
			</div>

			<div className="flex items-center justify-center gap-2">
				{winner && (
					<button
						type="button"
						onClick={() => onOpen(winner)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96]"
					>
						<span>{t("common.open")}</span>
						<ArrowUpRight className="size-3.5" />
					</button>
				)}
				<button
					type="button"
					onClick={spin}
					className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
				>
					<RotateCcw className="size-3.5" />
					<span>{t("homeUi.discover.roulette.spinAgain")}</span>
				</button>
			</div>
		</div>
	);
}

function DuelGame({ poolRef, onOpen }: GameProps) {
	const { t, locale } = useI18n();
	const [totalRounds, setTotalRounds] = useState<4 | 8>(4);
	const [queue, setQueue] = useState<UnifiedAnimeItem[]>([]);
	const [left, setLeft] = useState<UnifiedAnimeItem | null>(null);
	const [right, setRight] = useState<UnifiedAnimeItem | null>(null);
	const [round, setRound] = useState(1);
	const [champion, setChampion] = useState<UnifiedAnimeItem | null>(null);

	const restart = useCallback(
		(rounds: 4 | 8) => {
			const pool = poolRef.current;
			setTotalRounds(rounds);
			const picked = pickDiverseBatch(pool, Math.min(rounds + 1, pool.length));
			setLeft(picked[0] ?? null);
			setRight(picked[1] ?? null);
			setQueue(picked.slice(2));
			setRound(1);
			setChampion(null);
		},
		[poolRef],
	);

	// Initialize strictly once on mount so background pool updates never reset a match.
	useEffect(() => {
		restart(4);
	}, [restart]);

	const maxRounds = Math.min(totalRounds, Math.max(1, round + queue.length));

	const pick = (chosen: UnifiedAnimeItem) => {
		if (queue.length === 0 || round >= totalRounds) {
			setChampion(chosen);
			return;
		}
		const [nextChallenger, ...rest] = queue;
		setLeft(chosen);
		setRight(nextChallenger);
		setQueue(rest);
		setRound((r) => r + 1);
	};

	if (champion) {
		return (
			<div className="flex flex-col items-center gap-4">
				<span className="rounded-full bg-white/[0.06] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400">
					{t("homeUi.discover.duel.champion")}
				</span>
				<div className="w-[164px] overflow-hidden rounded-xl bg-zinc-900">
					<img
						src={getBestPoster(champion)}
						alt={champion.title}
						decoding="async"
						className="aspect-[2/3] w-full object-cover"
					/>
				</div>
				<div>
					<p className="text-sm font-semibold text-zinc-100">
						{champion.title}
					</p>
					<p className="mt-0.5 text-[11px] text-zinc-500">
						{formatMeta(champion, locale)}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => onOpen(champion)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96]"
					>
						<span>{t("common.open")}</span>
						<ArrowUpRight className="size-3.5" />
					</button>
					<button
						type="button"
						onClick={() => restart(totalRounds)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
					>
						<RotateCcw className="size-3.5" />
						<span>{t("homeUi.discover.duel.newDuel")}</span>
					</button>
				</div>
			</div>
		);
	}

	if (!left || !right) return null;

	return (
		<div className="flex flex-col items-center gap-4">
			<div className="flex items-center gap-3 text-xs text-zinc-400">
				<span className="tabular-nums">
					{t("homeUi.discover.duel.round", { round, total: maxRounds })}
				</span>
				<span className="h-3 w-px bg-white/[0.1]" />
				<div className="inline-flex rounded-lg bg-white/[0.04] p-0.5 text-[11px]">
					{([4, 8] as const).map((n) => (
						<button
							key={n}
							type="button"
							onClick={() => restart(n)}
							className={cn(
								"rounded-md px-2 py-0.5 transition-colors",
								totalRounds === n
									? "bg-white/[0.12] text-zinc-100"
									: "text-zinc-500 hover:text-zinc-200",
							)}
						>
							{n}
						</button>
					))}
				</div>
			</div>
			<div className="grid w-full max-w-[460px] grid-cols-[1fr_auto_1fr] items-start gap-3 sm:gap-5">
				<DuelCard item={left} onPick={() => pick(left)} />
				<span className="mt-28 text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
					{t("homeUi.discover.vs")}
				</span>
				<DuelCard item={right} onPick={() => pick(right)} />
			</div>
		</div>
	);
}

function DuelCard({
	item,
	onPick,
}: {
	item: UnifiedAnimeItem;
	onPick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onPick}
			className="group flex flex-col items-center gap-2.5 text-center focus-visible:outline-none"
		>
			<div className="w-full overflow-hidden rounded-xl bg-zinc-900 transition-transform duration-200 ease-out group-hover:-translate-y-1 group-hover:scale-[1.02] group-active:scale-[0.97]">
				<img
					src={getBestPoster(item)}
					alt={item.title}
					draggable={false}
					decoding="async"
					className="aspect-[2/3] w-full object-cover"
				/>
			</div>
			<p className="line-clamp-2 min-h-[2.25rem] max-w-full text-xs font-medium text-zinc-200 transition-colors group-hover:text-white">
				{item.title}
			</p>
		</button>
	);
}

function GuessGame({ poolRef, onOpen }: GameProps) {
	const { t, locale } = useI18n();
	const [answer, setAnswer] = useState<UnifiedAnimeItem | null>(null);
	const [options, setOptions] = useState<UnifiedAnimeItem[]>([]);
	const [wrongIds, setWrongIds] = useState<number[]>([]);
	const [selectedCorrect, setSelectedCorrect] = useState(false);
	const [revealed, setRevealed] = useState(false);
	const [showHint, setShowHint] = useState(false);
	const [streak, setStreak] = useState(0);
	const [best, setBest] = useState(() => readRecord(RECORD_KEYS.guess));

	const nextRound = useCallback(() => {
		const pool = poolRef.current;
		const picked = pickDiverseBatch(pool, Math.min(4, pool.length));
		const target = picked[Math.floor(Math.random() * picked.length)] ?? null;
		setAnswer(target);
		setOptions(picked);
		setWrongIds([]);
		setSelectedCorrect(false);
		setRevealed(false);
		setShowHint(false);
	}, [poolRef]);

	useEffect(() => {
		nextRound();
	}, [nextRound]);

	if (!answer) return null;

	const blurClass = revealed
		? "blur-0 scale-100"
		: wrongIds.length === 0
			? "blur-[18px] scale-110"
			: wrongIds.length === 1
				? "blur-[10px] scale-105"
				: "blur-[5px] scale-[1.02]";

	const handleGuess = (item: UnifiedAnimeItem) => {
		if (revealed || wrongIds.includes(item.id)) return;
		if (item.id === answer.id) {
			setSelectedCorrect(true);
			setRevealed(true);
			setStreak((s) => {
				const next = s + 1;
				if (next > best) {
					setBest(next);
					writeRecord(RECORD_KEYS.guess, next);
				}
				return next;
			});
			return;
		}
		const nextWrong = [...wrongIds, item.id];
		setWrongIds(nextWrong);
		setStreak(0);
		if (nextWrong.length >= options.length - 1) setRevealed(true);
	};

	const hintText = [answer.year || null, pickRealGenre(answer, locale)]
		.filter(Boolean)
		.join(" · ");

	return (
		<div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-center sm:gap-7">
			<div className="relative w-[164px] shrink-0 overflow-hidden rounded-xl bg-zinc-900">
				<img
					src={getBestPoster(answer)}
					alt={t("homeUi.discover.guess.mysteryAlt")}
					draggable={false}
					decoding="async"
					className={cn(
						"aspect-[2/3] w-full transform-gpu object-cover transition-[filter,transform] duration-300 ease-out",
						blurClass,
					)}
				/>
			</div>

			<div className="flex w-full max-w-[310px] flex-col gap-2.5 text-left">
				<div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500">
					<span className="truncate">
						{revealed
							? formatMeta(answer, locale) ||
								t("homeUi.discover.guess.revealed")
							: showHint && hintText
								? hintText
								: t("homeUi.discover.guess.prompt")}
					</span>
					<span className="shrink-0 tabular-nums text-zinc-400">
						{t("homeUi.discover.guess.streakBest", { streak, best })}
					</span>
				</div>

				<div className="flex flex-col gap-1.5">
					{options.map((opt) => {
						const isWrong = wrongIds.includes(opt.id);
						const isCorrect = revealed && opt.id === answer.id;
						return (
							<button
								key={opt.id}
								type="button"
								disabled={revealed || isWrong}
								onClick={() => handleGuess(opt)}
								className={cn(
									"flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition-[background-color,color,opacity,transform] duration-150 active:scale-[0.98]",
									isCorrect
										? "bg-zinc-200 font-semibold text-zinc-950"
										: isWrong
											? "bg-white/[0.02] text-zinc-600 line-through opacity-50"
											: "bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white",
								)}
							>
								<span className="truncate">{opt.title}</span>
								{isCorrect && selectedCorrect && (
									<Check className="size-3.5 shrink-0" />
								)}
								{isWrong && <X className="size-3.5 shrink-0" />}
							</button>
						);
					})}
				</div>

				<div className="mt-1 flex items-center gap-2">
					{!revealed && hintText && !showHint && (
						<button
							type="button"
							onClick={() => setShowHint(true)}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.05] px-3 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100"
						>
							<HelpCircle className="size-3" />
							<span>{t("homeUi.discover.guess.hint")}</span>
						</button>
					)}
					{revealed && (
						<>
							<button
								type="button"
								onClick={() => onOpen(answer)}
								className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-200 px-3 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96]"
							>
								<span>{t("common.open")}</span>
								<ArrowUpRight className="size-3.5" />
							</button>
							<button
								type="button"
								onClick={nextRound}
								className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
							>
								<RotateCcw className="size-3.5" />
								<span>{t("homeUi.discover.guess.next")}</span>
							</button>
						</>
					)}
				</div>
			</div>
		</div>
	);
}

function HigherLowerGame({ poolRef, onOpen }: GameProps) {
	const { t } = useI18n();
	const [left, setLeft] = useState<UnifiedAnimeItem | null>(null);
	const [right, setRight] = useState<UnifiedAnimeItem | null>(null);
	const [state, setState] = useState<"playing" | "correct" | "wrong">("playing");
	const [streak, setStreak] = useState(0);
	const [best, setBest] = useState(() => readRecord(RECORD_KEYS.higher));

	const pickNext = useCallback(
		(base?: UnifiedAnimeItem) => {
			const scored = poolRef.current.filter(
				(item) => getNormalizedScore10(item) !== null,
			);
			if (scored.length < 2) return;
			const first = base ?? pickDiverseBatch(scored, 1)[0];
			const firstScore = getNormalizedScore10(first) ?? 0;
			const candidates = scored.filter((i) => {
				if (i.id === first.id) return false;
				const s = getNormalizedScore10(i);
				return s !== null && Math.abs(s - firstScore) >= 0.2;
			});
			const poolForSecond =
				candidates.length > 0
					? candidates
					: scored.filter((i) => i.id !== first.id);
			const second = pickDiverseBatch(poolForSecond, 1)[0];
			if (!first || !second) return;
			setLeft(first);
			setRight(second);
			setState("playing");
		},
		[poolRef],
	);

	// Initialize strictly once on mount so background pool updates never reset the round.
	useEffect(() => {
		pickNext();
	}, [pickNext]);

	if (!left || !right) {
		return (
			<p className="py-6 text-xs text-zinc-500">
				{t("homeUi.discover.higher.notEnoughScores")}
			</p>
		);
	}

	const leftScore = getNormalizedScore10(left) ?? 0;
	const rightScore = getNormalizedScore10(right) ?? 0;

	const guess = (dir: "higher" | "lower") => {
		if (state !== "playing") return;
		const ok = dir === "higher" ? rightScore >= leftScore : rightScore <= leftScore;
		if (ok) {
			setState("correct");
			setStreak((s) => {
				const next = s + 1;
				if (next > best) {
					setBest(next);
					writeRecord(RECORD_KEYS.higher, next);
				}
				return next;
			});
		} else {
			setState("wrong");
			setStreak(0);
		}
	};

	return (
		<div className="flex flex-col items-center gap-5">
			<div className="flex items-center gap-3 text-xs text-zinc-400 tabular-nums">
				<span>
					{t("homeUi.discover.higher.streakLabel")}{" "}
					<span className="font-semibold text-zinc-100">{streak}</span>
				</span>
				<span className="h-3 w-px bg-white/[0.1]" />
				<span>{t("homeUi.discover.higher.best", { best })}</span>
				{state !== "playing" && (
					<>
						<span className="h-3 w-px bg-white/[0.1]" />
						<span
							className={cn(
								"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
								state === "correct"
									? "bg-zinc-200 text-zinc-950"
									: "bg-white/[0.08] text-zinc-300",
							)}
						>
							{state === "correct" ? (
								<Check className="size-3" />
							) : (
								<X className="size-3" />
							)}
							<span>
								{state === "correct"
									? t("homeUi.discover.higher.correct")
									: t("homeUi.discover.higher.wrong")}
							</span>
						</span>
					</>
				)}
			</div>

			<div className="grid w-full max-w-[500px] grid-cols-[1fr_auto_1fr] items-start gap-4">
				<div className="flex flex-col items-center gap-2.5">
					<button
						type="button"
						onClick={() => onOpen(left)}
						className="w-full overflow-hidden rounded-xl bg-zinc-900 transition-transform duration-150 hover:scale-[1.015]"
					>
						<img
							src={getBestPoster(left)}
							alt={left.title}
							decoding="async"
							className="aspect-[2/3] w-full object-cover"
						/>
					</button>
					<p className="line-clamp-2 min-h-[2.25rem] max-w-full text-xs font-medium text-zinc-200">
						{left.title}
					</p>
					<span className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.07] px-3.5 font-mono text-sm font-semibold tabular-nums text-zinc-100">
						<Star className="size-3.5 fill-current text-zinc-300" />
						<span>{leftScore.toFixed(1)}</span>
					</span>
				</div>

				<span className="mt-28 text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
					{t("homeUi.discover.vs")}
				</span>

				<div className="flex flex-col items-center gap-2.5">
					<button
						type="button"
						onClick={() => onOpen(right)}
						className="w-full overflow-hidden rounded-xl bg-zinc-900 transition-transform duration-150 hover:scale-[1.015]"
					>
						<img
							src={getBestPoster(right)}
							alt={right.title}
							decoding="async"
							className="aspect-[2/3] w-full object-cover"
						/>
					</button>
					<p className="line-clamp-2 min-h-[2.25rem] max-w-full text-xs font-medium text-zinc-200">
						{right.title}
					</p>
					{state === "playing" ? (
						<div className="flex w-full items-center gap-1.5">
							<button
								type="button"
								onClick={() => guess("higher")}
								className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-zinc-200 text-xs font-semibold text-zinc-950 transition-[background-color,transform] hover:bg-zinc-100 active:scale-[0.96]"
							>
								<ArrowUp className="size-3.5" />
								<span>{t("homeUi.discover.higher.higher")}</span>
							</button>
							<button
								type="button"
								onClick={() => guess("lower")}
								className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-xl bg-white/[0.07] text-xs font-medium text-zinc-200 transition-[background-color,transform] hover:bg-white/[0.12] active:scale-[0.96]"
							>
								<ArrowDown className="size-3.5" />
								<span>{t("homeUi.discover.higher.lower")}</span>
							</button>
						</div>
					) : (
						<span
							className={cn(
								"inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 font-mono text-sm font-semibold tabular-nums",
								state === "correct"
									? "bg-zinc-200 text-zinc-950"
									: "bg-white/[0.06] text-zinc-400",
							)}
						>
							<Star className="size-3.5 fill-current" />
							<span>{rightScore.toFixed(1)}</span>
						</span>
					)}
				</div>
			</div>

			{state !== "playing" && (
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => pickNext(state === "correct" ? right : undefined)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] hover:bg-zinc-100 active:scale-[0.96]"
					>
						<RotateCcw className="size-3.5" />
						<span>
							{state === "correct"
								? t("homeUi.discover.higher.continue")
								: t("homeUi.discover.higher.tryAgain")}
						</span>
					</button>
					<button
						type="button"
						onClick={() => onOpen(right)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 hover:bg-white/[0.11]"
					>
						<span>{t("common.open")}</span>
						<ArrowUpRight className="size-3.5" />
					</button>
				</div>
			)}
		</div>
	);
}

interface MemoryTile {
	uid: string;
	item: UnifiedAnimeItem;
}

function MemoryGame({ poolRef, onOpen }: GameProps) {
	const { t } = useI18n();
	const [tiles, setTiles] = useState<MemoryTile[]>([]);
	const [flipped, setFlipped] = useState<string[]>([]);
	const [matchedIds, setMatchedIds] = useState<number[]>([]);
	const [moves, setMoves] = useState(0);
	const [locked, setLocked] = useState(false);
	const [bestMoves, setBestMoves] = useState(() =>
		readRecord(RECORD_KEYS.memory),
	);
	const timerRef = useRef<number | null>(null);

	const restart = useCallback(() => {
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		const chosen = pickDiverseBatch(poolRef.current, 6);
		const deck: MemoryTile[] = shuffleArray([
			...chosen.map((item) => ({ uid: `${item.id}-a`, item })),
			...chosen.map((item) => ({ uid: `${item.id}-b`, item })),
		]);
		setTiles(deck);
		setFlipped([]);
		setMatchedIds([]);
		setMoves(0);
		setLocked(false);
	}, [poolRef]);

	useEffect(() => {
		restart();
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, [restart]);

	const won = tiles.length > 0 && matchedIds.length === tiles.length / 2;

	const handleFlip = (tile: MemoryTile) => {
		if (locked || flipped.includes(tile.uid) || matchedIds.includes(tile.item.id))
			return;
		const nextFlipped = [...flipped, tile.uid];
		setFlipped(nextFlipped);

		if (nextFlipped.length < 2) return;

		const nextMoves = moves + 1;
		setMoves(nextMoves);
		const first = tiles.find((t) => t.uid === nextFlipped[0]);
		if (first && first.item.id === tile.item.id) {
			const nextMatched = [...matchedIds, tile.item.id];
			setMatchedIds(nextMatched);
			setFlipped([]);
			if (nextMatched.length === tiles.length / 2) {
				if (bestMoves === 0 || nextMoves < bestMoves) {
					setBestMoves(nextMoves);
					writeRecord(RECORD_KEYS.memory, nextMoves);
				}
			}
			return;
		}

		setLocked(true);
		timerRef.current = window.setTimeout(() => {
			setFlipped([]);
			setLocked(false);
			timerRef.current = null;
		}, 650);
	};

	return (
		<div className="flex flex-col items-center gap-4">
			<div className="flex items-center gap-3 text-xs text-zinc-400 tabular-nums">
				<span>{t("homeUi.discover.memory.moves", { moves })}</span>
				<span className="h-3 w-px bg-white/[0.1]" />
				<span>
					{t("homeUi.discover.memory.pairs", {
						matched: matchedIds.length,
						total: tiles.length / 2,
					})}
				</span>
				{bestMoves > 0 && (
					<>
						<span className="h-3 w-px bg-white/[0.1]" />
						<span>{t("homeUi.discover.memory.best", { best: bestMoves })}</span>
					</>
				)}
			</div>

			<div className="grid w-full max-w-[440px] grid-cols-4 gap-2.5">
				{tiles.map((tile) => {
					const isOpen =
						flipped.includes(tile.uid) || matchedIds.includes(tile.item.id);
					const isMatched = matchedIds.includes(tile.item.id);
					return (
						<button
							key={tile.uid}
							type="button"
							onClick={() => handleFlip(tile)}
							aria-label={
								isOpen
									? tile.item.title
									: t("homeUi.discover.memory.faceDownAria")
							}
							className={cn(
								"relative aspect-[2/3] overflow-hidden rounded-xl bg-white/[0.05] transition-[transform,opacity] duration-200 ease-out active:scale-[0.95]",
								isMatched && "opacity-75",
							)}
						>
							<img
								src={getBestPoster(tile.item)}
								alt={tile.item.title}
								draggable={false}
								decoding="async"
								className={cn(
									"h-full w-full transform-gpu object-cover transition-[opacity,transform] duration-200 ease-out",
									isOpen ? "scale-100 opacity-100" : "scale-95 opacity-0",
								)}
							/>
							{!isOpen && (
								<span
									aria-hidden="true"
									className="absolute inset-0 flex items-center justify-center bg-[#151519] text-xs font-semibold text-zinc-600 transition-colors hover:bg-[#1c1c21] hover:text-zinc-400"
								>
									?
								</span>
							)}
						</button>
					);
				})}
			</div>

			{won && (
				<div className="flex flex-wrap items-center justify-center gap-2">
					<button
						type="button"
						onClick={restart}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-200 px-4 text-xs font-semibold text-zinc-950 hover:bg-zinc-100"
					>
						<RotateCcw className="size-3.5" />
						<span>{t("homeUi.discover.memory.playAgain")}</span>
					</button>
					{tiles[0] && (
						<button
							type="button"
							onClick={() => onOpen(tiles[0].item)}
							className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 hover:bg-white/[0.11]"
						>
							<span>{t("homeUi.discover.memory.openAnime")}</span>
							<ArrowUpRight className="size-3.5" />
						</button>
					)}
				</div>
			)}
		</div>
	);
}
