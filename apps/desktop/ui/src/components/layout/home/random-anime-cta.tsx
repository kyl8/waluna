import { useNavigate } from "@tanstack/react-router";
import {
	ArrowDown,
	ArrowUp,
	ArrowUpRight,
	Eye,
	Grid3X3,
	HelpCircle,
	Loader2,
	RotateCcw,
	Shuffle,
	Swords,
	TrendingUp,
	X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
	getAllTimePopularAnimeFn,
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

let cachedPool: UnifiedAnimeItem[] | null = null;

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

async function loadAnimePool(): Promise<UnifiedAnimeItem[]> {
	if (cachedPool && cachedPool.length >= 16) return cachedPool;
	const [trending, season, popular] = await Promise.allSettled([
		getTrendingNowFn(),
		getPopularThisSeasonFn(),
		getAllTimePopularAnimeFn(),
	]);
	const map = new Map<number, UnifiedAnimeItem>();
	for (const result of [trending, season, popular]) {
		if (result.status !== "fulfilled" || !result.value?.data) continue;
		const normalized = normalizeAnimeList({
			data: result.value.data,
			ok: true,
			source: result.value.source,
		});
		for (const item of normalized) {
			if (!item.id || !getBestPoster(item)) continue;
			if (!map.has(item.id)) map.set(item.id, item);
		}
	}
	const list = [...map.values()];
	if (list.length > 0) cachedPool = list;
	return list;
}

function formatMeta(item: UnifiedAnimeItem): string {
	const parts: string[] = [];
	if (item.year) parts.push(String(item.year));
	if (item.score > 0) parts.push(`${Math.round(item.score)}%`);
	if (item.genres?.[0]) parts.push(item.genres[0]);
	return parts.slice(0, 3).join(" · ");
}

const MODE_LABELS: Record<Exclude<DiscoveryMode, "idle">, string> = {
	roulette: "Roleta",
	duel: "Duelo 1v1",
	guess: "Adivinhe a capa",
	higher: "Maior ou menor",
	memory: "Memória",
};

export function RandomAnimeCta() {
	const navigate = useNavigate();
	const [mode, setMode] = useState<DiscoveryMode>("idle");
	const [loading, setLoading] = useState(false);
	const [pool, setPool] = useState<UnifiedAnimeItem[]>(() => cachedPool ?? []);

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

	const ensurePool = useCallback(async (): Promise<UnifiedAnimeItem[] | null> => {
		if (pool.length >= 8) return pool;
		setLoading(true);
		try {
			const loaded = await loadAnimePool();
			if (loaded.length < 6) {
				toast.error("Catálogo indisponível no momento.");
				return null;
			}
			setPool(loaded);
			return loaded;
		} catch {
			toast.error("Não foi possível carregar animes agora.");
			return null;
		} finally {
			setLoading(false);
		}
	}, [pool]);

	const enterMode = async (next: DiscoveryMode) => {
		if (next === "idle" || next === mode) {
			setMode("idle");
			return;
		}
		const loaded = await ensurePool();
		if (loaded) setMode(next);
	};

	const buttons: Array<{
		id: Exclude<DiscoveryMode, "idle">;
		label: string;
		icon: typeof Shuffle;
		primary?: boolean;
	}> = [
		{ id: "roulette", label: "Sortear", icon: Shuffle, primary: true },
		{ id: "duel", label: "Duelo", icon: Swords },
		{ id: "guess", label: "Capa", icon: Eye },
		{ id: "higher", label: "Nota", icon: TrendingUp },
		{ id: "memory", label: "Memória", icon: Grid3X3 },
	];

	return (
		<section
			aria-label="Descobrir anime"
			className="flex w-full flex-col items-center justify-center px-5 pb-12 pt-12 text-center"
		>
			<div className="mb-10 h-px w-full max-w-[560px] bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />

			<h3 className="text-lg font-semibold tracking-tight text-zinc-100 sm:text-xl">
				Não sabe o que ver?
			</h3>

			<div className="mt-5 flex flex-wrap items-center justify-center gap-2">
				{buttons.map(({ id, label, icon: Icon, primary }) => {
					const active = mode === id;
					return (
						<button
							key={id}
							type="button"
							disabled={loading}
							onClick={() => void enterMode(id)}
							className={cn(
								"inline-flex h-9 transform-gpu items-center justify-center gap-2 rounded-xl px-4 text-xs transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96] disabled:opacity-60",
								primary
									? "bg-zinc-300 font-semibold text-zinc-950 hover:bg-zinc-200"
									: active
										? "bg-white/[0.14] font-semibold text-zinc-100"
										: "bg-white/[0.05] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-zinc-100",
							)}
						>
							{loading && primary && mode === "idle" ? (
								<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
							) : (
								<Icon className="size-3.5" aria-hidden="true" />
							)}
							<span>{label}</span>
						</button>
					);
				})}
			</div>

			{mode !== "idle" && pool.length >= 6 && (
				<div className="mt-6 w-full max-w-[780px] overflow-hidden rounded-2xl bg-[#101013] p-5 sm:p-6">
					<div className="mb-5 flex items-center justify-between gap-2">
						<span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500">
							{MODE_LABELS[mode]}
						</span>
						<button
							type="button"
							aria-label="Fechar"
							onClick={() => setMode("idle")}
							className="inline-flex size-7 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100"
						>
							<X className="size-3.5" />
						</button>
					</div>

					{mode === "roulette" && (
						<RouletteGame pool={pool} onOpen={openAnime} />
					)}
					{mode === "duel" && <DuelGame pool={pool} onOpen={openAnime} />}
					{mode === "guess" && <GuessGame pool={pool} onOpen={openAnime} />}
					{mode === "higher" && (
						<HigherLowerGame pool={pool} onOpen={openAnime} />
					)}
					{mode === "memory" && <MemoryGame pool={pool} onOpen={openAnime} />}
				</div>
			)}
		</section>
	);
}

function RouletteGame({
	pool,
	onOpen,
}: {
	pool: UnifiedAnimeItem[];
	onOpen: (item: UnifiedAnimeItem) => void;
}) {
	const [strip, setStrip] = useState<UnifiedAnimeItem[]>([]);
	const [offsetPx, setOffsetPx] = useState(0);
	const [spinning, setSpinning] = useState(false);
	const [winner, setWinner] = useState<UnifiedAnimeItem | null>(null);
	const [spinId, setSpinId] = useState(0);
	const timerRef = useRef<number | null>(null);

	const spin = useCallback(() => {
		if (pool.length === 0) return;
		if (timerRef.current !== null) window.clearTimeout(timerRef.current);

		const shuffled = shuffleArray(pool);
		const items: UnifiedAnimeItem[] = [];
		for (let i = 0; i < ROULETTE_TOTAL; i += 1) {
			items.push(shuffled[i % shuffled.length]);
		}
		const chosen = items[ROULETTE_WINNER_INDEX];
		const jitter = Math.floor((Math.random() - 0.5) * 24);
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
	}, [pool]);

	useEffect(() => {
		spin();
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, [spin]);

	return (
		<div className="flex flex-col items-center gap-5">
			<div className="relative h-[168px] w-full overflow-hidden rounded-xl bg-black/50">
				<div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-20 bg-gradient-to-r from-[#101013] to-transparent" />
				<div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-20 bg-gradient-to-l from-[#101013] to-transparent" />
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
									winner && !isWinner ? "opacity-30" : "opacity-100",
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

			<div className="flex min-h-[44px] flex-col items-center justify-center gap-1">
				{winner ? (
					<>
						<p className="max-w-md truncate text-sm font-semibold text-zinc-100">
							{winner.title}
						</p>
						<p className="text-[11px] text-zinc-500">{formatMeta(winner)}</p>
					</>
				) : (
					<p className="text-xs text-zinc-500">Sorteando…</p>
				)}
			</div>

			<div className="flex flex-wrap items-center justify-center gap-2">
				{winner && (
					<button
						type="button"
						onClick={() => onOpen(winner)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.96]"
					>
						<span>Abrir</span>
						<ArrowUpRight className="size-3.5" />
					</button>
				)}
				<button
					type="button"
					onClick={spin}
					className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
				>
					<RotateCcw className="size-3.5" />
					<span>Girar de novo</span>
				</button>
			</div>
		</div>
	);
}

function DuelGame({
	pool,
	onOpen,
}: {
	pool: UnifiedAnimeItem[];
	onOpen: (item: UnifiedAnimeItem) => void;
}) {
	const [totalRounds, setTotalRounds] = useState<4 | 8>(4);
	const [queue, setQueue] = useState<UnifiedAnimeItem[]>([]);
	const [left, setLeft] = useState<UnifiedAnimeItem | null>(null);
	const [right, setRight] = useState<UnifiedAnimeItem | null>(null);
	const [round, setRound] = useState(1);
	const [champion, setChampion] = useState<UnifiedAnimeItem | null>(null);

	const maxRounds = Math.min(totalRounds, Math.max(1, pool.length - 1));

	const restart = useCallback(
		(roundsOverride?: 4 | 8) => {
			if (roundsOverride) setTotalRounds(roundsOverride);
			const shuffled = shuffleArray(pool);
			setLeft(shuffled[0] ?? null);
			setRight(shuffled[1] ?? null);
			setQueue(shuffled.slice(2));
			setRound(1);
			setChampion(null);
		},
		[pool],
	);

	useEffect(() => {
		restart();
	}, [restart]);

	const pick = (chosen: UnifiedAnimeItem) => {
		if (round >= maxRounds || queue.length === 0) {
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
				<p className="text-[11px] uppercase tracking-[0.14em] text-zinc-500">
					Campeão
				</p>
				<div className="w-[152px] overflow-hidden rounded-xl bg-zinc-900">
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
						{formatMeta(champion)}
					</p>
				</div>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => onOpen(champion)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.96]"
					>
						<span>Abrir</span>
						<ArrowUpRight className="size-3.5" />
					</button>
					<button
						type="button"
						onClick={() => restart()}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
					>
						<RotateCcw className="size-3.5" />
						<span>Novo duelo</span>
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
					Rodada {round}/{maxRounds}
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
			<div className="grid w-full max-w-[460px] grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5">
				<DuelCard item={left} onPick={() => pick(left)} />
				<span className="text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
					vs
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
			className="group flex flex-col items-center gap-2 text-center focus-visible:outline-none"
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
			<p className="line-clamp-2 max-w-full text-xs font-medium text-zinc-200 transition-colors group-hover:text-white">
				{item.title}
			</p>
		</button>
	);
}

function GuessGame({
	pool,
	onOpen,
}: {
	pool: UnifiedAnimeItem[];
	onOpen: (item: UnifiedAnimeItem) => void;
}) {
	const [answer, setAnswer] = useState<UnifiedAnimeItem | null>(null);
	const [options, setOptions] = useState<UnifiedAnimeItem[]>([]);
	const [wrongIds, setWrongIds] = useState<number[]>([]);
	const [revealed, setRevealed] = useState(false);
	const [showHint, setShowHint] = useState(false);
	const [streak, setStreak] = useState(0);
	const [best, setBest] = useState(() => readRecord(RECORD_KEYS.guess));

	const nextRound = useCallback(() => {
		const shuffled = shuffleArray(pool);
		const picked = shuffled.slice(0, Math.min(4, shuffled.length));
		const target = picked[Math.floor(Math.random() * picked.length)] ?? null;
		setAnswer(target);
		setOptions(picked);
		setWrongIds([]);
		setRevealed(false);
		setShowHint(false);
	}, [pool]);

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

	const hintText = [answer.year || null, answer.genres?.[0] || null]
		.filter(Boolean)
		.join(" · ");

	return (
		<div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:justify-center sm:gap-7">
			<div className="relative w-[156px] shrink-0 overflow-hidden rounded-xl bg-zinc-900">
				<img
					src={getBestPoster(answer)}
					alt="Capa misteriosa"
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
							? formatMeta(answer) || "Revelado"
							: showHint && hintText
								? hintText
								: "Qual é o anime?"}
					</span>
					<span className="shrink-0 tabular-nums text-zinc-400">
						{streak} · rec {best}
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
									"w-full truncate rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition-[background-color,color,opacity,transform] duration-150 active:scale-[0.98]",
									isCorrect
										? "bg-zinc-200 font-semibold text-zinc-950"
										: isWrong
											? "bg-white/[0.02] text-zinc-600 line-through opacity-50"
											: "bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white",
								)}
							>
								{opt.title}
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
							<span>Dica</span>
						</button>
					)}
					{revealed && (
						<>
							<button
								type="button"
								onClick={() => onOpen(answer)}
								className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.96]"
							>
								<span>Abrir</span>
								<ArrowUpRight className="size-3.5" />
							</button>
							<button
								type="button"
								onClick={nextRound}
								className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] px-3 text-xs font-medium text-zinc-200 transition-[background-color,transform] duration-150 hover:bg-white/[0.11] active:scale-[0.96]"
							>
								<RotateCcw className="size-3.5" />
								<span>Próximo</span>
							</button>
						</>
					)}
				</div>
			</div>
		</div>
	);
}

function HigherLowerGame({
	pool,
	onOpen,
}: {
	pool: UnifiedAnimeItem[];
	onOpen: (item: UnifiedAnimeItem) => void;
}) {
	const scoredPool = pool.filter((item) => item.score > 0);
	const [left, setLeft] = useState<UnifiedAnimeItem | null>(null);
	const [right, setRight] = useState<UnifiedAnimeItem | null>(null);
	const [state, setState] = useState<"playing" | "correct" | "wrong">("playing");
	const [streak, setStreak] = useState(0);
	const [best, setBest] = useState(() => readRecord(RECORD_KEYS.higher));

	const pickNext = useCallback(
		(base?: UnifiedAnimeItem) => {
			if (scoredPool.length < 2) return;
			const first =
				base ?? scoredPool[Math.floor(Math.random() * scoredPool.length)];
			const candidates = scoredPool.filter((i) => i.id !== first.id);
			const second = candidates[Math.floor(Math.random() * candidates.length)];
			setLeft(first);
			setRight(second);
			setState("playing");
		},
		[scoredPool],
	);

	useEffect(() => {
		pickNext();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [pool]);

	if (!left || !right) {
		return (
			<p className="py-6 text-xs text-zinc-500">
				Sem notas suficientes no momento.
			</p>
		);
	}

	const guess = (dir: "higher" | "lower") => {
		if (state !== "playing") return;
		const ok =
			dir === "higher" ? right.score >= left.score : right.score <= left.score;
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
			<div className="text-xs text-zinc-400 tabular-nums">
				Sequência <span className="font-semibold text-zinc-100">{streak}</span>{" "}
				· recorde {best}
			</div>

			<div className="grid w-full max-w-[520px] grid-cols-[1fr_auto_1fr] items-start gap-4">
				<div className="flex flex-col items-center gap-2">
					<button
						type="button"
						onClick={() => onOpen(left)}
						className="w-full overflow-hidden rounded-xl bg-zinc-900"
					>
						<img
							src={getBestPoster(left)}
							alt={left.title}
							decoding="async"
							className="aspect-[2/3] w-full object-cover"
						/>
					</button>
					<p className="line-clamp-1 max-w-full text-xs font-medium text-zinc-200">
						{left.title}
					</p>
					<span className="rounded-lg bg-white/[0.06] px-2.5 py-1 font-mono text-sm font-semibold tabular-nums text-zinc-100">
						{Math.round(left.score)}%
					</span>
				</div>

				<span className="self-center text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
					vs
				</span>

				<div className="flex flex-col items-center gap-2">
					<button
						type="button"
						onClick={() => onOpen(right)}
						className="w-full overflow-hidden rounded-xl bg-zinc-900"
					>
						<img
							src={getBestPoster(right)}
							alt={right.title}
							decoding="async"
							className="aspect-[2/3] w-full object-cover"
						/>
					</button>
					<p className="line-clamp-1 max-w-full text-xs font-medium text-zinc-200">
						{right.title}
					</p>
					{state === "playing" ? (
						<div className="flex w-full items-center gap-1.5">
							<button
								type="button"
								onClick={() => guess("higher")}
								className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-zinc-300 text-[11px] font-semibold text-zinc-950 transition-[background-color,transform] hover:bg-zinc-200 active:scale-[0.96]"
							>
								<ArrowUp className="size-3" />
								<span>Maior</span>
							</button>
							<button
								type="button"
								onClick={() => guess("lower")}
								className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-white/[0.07] text-[11px] font-medium text-zinc-200 transition-[background-color,transform] hover:bg-white/[0.12] active:scale-[0.96]"
							>
								<ArrowDown className="size-3" />
								<span>Menor</span>
							</button>
						</div>
					) : (
						<span
							className={cn(
								"rounded-lg px-2.5 py-1 font-mono text-sm font-semibold tabular-nums",
								state === "correct"
									? "bg-zinc-200 text-zinc-950"
									: "bg-white/[0.06] text-zinc-400",
							)}
						>
							{Math.round(right.score)}%
						</span>
					)}
				</div>
			</div>

			{state !== "playing" && (
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => pickNext(state === "correct" ? right : undefined)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] hover:bg-zinc-200 active:scale-[0.96]"
					>
						<RotateCcw className="size-3.5" />
						<span>{state === "correct" ? "Continuar" : "Tentar de novo"}</span>
					</button>
					<button
						type="button"
						onClick={() => onOpen(right)}
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 hover:bg-white/[0.11]"
					>
						<span>Abrir</span>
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

function MemoryGame({
	pool,
	onOpen,
}: {
	pool: UnifiedAnimeItem[];
	onOpen: (item: UnifiedAnimeItem) => void;
}) {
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
		const chosen = shuffleArray(pool).slice(0, 6);
		const deck: MemoryTile[] = shuffleArray([
			...chosen.map((item) => ({ uid: `${item.id}-a`, item })),
			...chosen.map((item) => ({ uid: `${item.id}-b`, item })),
		]);
		setTiles(deck);
		setFlipped([]);
		setMatchedIds([]);
		setMoves(0);
		setLocked(false);
	}, [pool]);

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
				<span>Jogadas {moves}</span>
				<span className="h-3 w-px bg-white/[0.1]" />
				<span>
					Pares {matchedIds.length}/{tiles.length / 2}
				</span>
				{bestMoves > 0 && (
					<>
						<span className="h-3 w-px bg-white/[0.1]" />
						<span>Recorde {bestMoves}</span>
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
							aria-label={isOpen ? tile.item.title : "Carta virada"}
							className={cn(
								"relative aspect-[2/3] overflow-hidden rounded-xl bg-white/[0.05] transition-[transform,opacity] duration-200 ease-out active:scale-[0.95]",
								isMatched && "opacity-80",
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
									className="absolute inset-0 flex items-center justify-center bg-[#16161a] text-xs font-semibold text-zinc-600 transition-colors hover:bg-[#1c1c21] hover:text-zinc-400"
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
						className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
					>
						<RotateCcw className="size-3.5" />
						<span>Jogar de novo</span>
					</button>
					{tiles[0] && (
						<button
							type="button"
							onClick={() => onOpen(tiles[0].item)}
							className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 hover:bg-white/[0.11]"
						>
							<span>Abrir anime</span>
							<ArrowUpRight className="size-3.5" />
						</button>
					)}
				</div>
			)}
		</div>
	);
}
