import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import type { LibraryAnime } from "@/server/library";
import type { InfoAnime, InfoEpisode } from "../types/info.types";
import { resolveUpcomingRelease } from "../utils/upcoming-release";
import { EmptyState } from "./EmptyState";
import { EpisodeCard } from "./EpisodeCard";
import { EpisodePagination } from "./EpisodePagination";

interface LoadedEpisodesTabProps {
	anime?: InfoAnime;
	loading: boolean;
	episodes: InfoEpisode[];
	libraryEntry?: LibraryAnime | null;
	selectedSeason: number;
	getThumbnail: (epNumber: number) => Promise<string | null>;
	onPlay: (ep: InfoEpisode) => void;
	sortOrder: "oldest" | "newest";
	itemsPerPage: string;
	currentPage: number;
	setCurrentPage: (page: number | ((prev: number) => number)) => void;
}

type EpisodesTabProps = LoadedEpisodesTabProps | { loading: true };

const LOADING_EPISODES = ["one", "two", "three", "four"];
const BLOCK_SIZE = 100;

export function EpisodesTab(props: EpisodesTabProps) {
	const { t, locale } = useI18n();
	const loading = props.loading === true;
	const loadedProps = "episodes" in props ? props : undefined;
	const episodes = loadedProps?.episodes || [];
	const selectedSeason = loadedProps?.selectedSeason || 1;
	const sortOrder = loadedProps?.sortOrder || "oldest";
	const itemsPerPage = loadedProps?.itemsPerPage || "24";
	const currentPage = loadedProps?.currentPage || 1;
	const setCurrentPage = loadedProps?.setCurrentPage;
	const libraryEntry = loadedProps?.libraryEntry;
	const [jumpInput, setJumpInput] = useState("");
	const [highlightedEpisode, setHighlightedEpisode] = useState<number | null>(
		null,
	);
	const listRef = useRef<HTMLDivElement>(null);

	const { watchedUpTo, currentEpisode, resumePercent } = useMemo(() => {
		if (!libraryEntry) {
			return { watchedUpTo: 0, currentEpisode: 0, resumePercent: 0 };
		}
		const explicitWatched = Math.max(
			libraryEntry.episodesWatched ?? 0,
			libraryEntry.progress?.watchedEpisodes?.length ?? 0,
		);
		const currEp = Math.max(
			0,
			Math.round(
				libraryEntry.currentEpisode ??
					libraryEntry.progress?.currentEpisode ??
					0,
			),
		);
		const impliedPrior = currEp > 1 ? currEp - 1 : 0;
		const watched = Math.max(explicitWatched, impliedPrior);
		const posMs = libraryEntry.lastPositionMs ?? 0;
		const durMs = libraryEntry.durationMs ?? 0;
		const pct =
			currEp > watched && posMs > 0 && durMs > 0
				? Math.min(99, Math.max(2, Math.round((posMs / durMs) * 100)))
				: 0;
		return { watchedUpTo: watched, currentEpisode: currEp, resumePercent: pct };
	}, [libraryEntry]);

	const useSeasonGrouping = useMemo(() => {
		const seenBySeason = new Map<number, Set<number>>();
		for (const ep of episodes) {
			const season = Number(ep.seasonNumber || 1);
			let bucket = seenBySeason.get(season);
			if (!bucket) {
				bucket = new Set();
				seenBySeason.set(season, bucket);
			}
			bucket.add(ep.number);
		}
		if (seenBySeason.size <= 1) return false;
		const allNumbers = new Set<number>();
		for (const bucket of seenBySeason.values()) {
			for (const num of bucket) {
				if (allNumbers.has(num)) return true;
				allNumbers.add(num);
			}
		}
		return false;
	}, [episodes]);

	const processedEpisodes = useMemo(() => {
		const sorted = useSeasonGrouping
			? episodes.filter(
					(episode) => Number(episode.seasonNumber || 1) === selectedSeason,
				)
			: [...episodes];
		sorted.sort((a, b) =>
			sortOrder === "newest" ? b.number - a.number : a.number - b.number,
		);
		return sorted;
	}, [episodes, useSeasonGrouping, selectedSeason, sortOrder]);

	const perPageNum = Number.parseInt(itemsPerPage, 10) || 24;
	const totalPages = Math.ceil(processedEpisodes.length / perPageNum);
	const paginatedEpisodes = processedEpisodes.slice(
		(currentPage - 1) * perPageNum,
		currentPage * perPageNum,
	);

	const rangeBlocks = useMemo(() => {
		if (processedEpisodes.length <= 60) return [];
		const numbers = processedEpisodes
			.map((ep) => ep.number)
			.filter((n) => n > 0);
		if (numbers.length === 0) return [];
		const maxEp = Math.max(...numbers);
		if (maxEp <= BLOCK_SIZE) return [];

		const blocks: Array<{ start: number; end: number; label: string }> = [];
		for (let start = 1; start <= maxEp; start += BLOCK_SIZE) {
			const end = Math.min(start + BLOCK_SIZE - 1, maxEp);
			if (processedEpisodes.some((ep) => ep.number >= start && ep.number <= end)) {
				blocks.push({ start, end, label: `${start}-${end}` });
			}
		}
		if (sortOrder === "newest") blocks.reverse();
		return blocks;
	}, [processedEpisodes, sortOrder]);

	const activeEpisodeNumber = paginatedEpisodes[0]?.number ?? null;

	const activeBlock = useMemo(() => {
		if (activeEpisodeNumber === null || rangeBlocks.length === 0) return null;
		return (
			rangeBlocks.find(
				(block) =>
					activeEpisodeNumber >= block.start &&
					activeEpisodeNumber <= block.end,
			) ?? rangeBlocks[0]
		);
	}, [activeEpisodeNumber, rangeBlocks]);

	const jumpToEpisode = useCallback(
		(targetNumber: number) => {
			if (!setCurrentPage || processedEpisodes.length === 0) return;
			let targetIdx = processedEpisodes.findIndex(
				(ep) => ep.number === targetNumber,
			);
			if (targetIdx < 0) {
				targetIdx = processedEpisodes.findIndex((ep) =>
					sortOrder === "newest"
						? ep.number <= targetNumber
						: ep.number >= targetNumber,
				);
			}
			if (targetIdx < 0) targetIdx = processedEpisodes.length - 1;
			const resolvedEpisode = processedEpisodes[targetIdx];
			const targetPage = Math.floor(targetIdx / perPageNum) + 1;
			setCurrentPage(targetPage);
			setHighlightedEpisode(resolvedEpisode?.number ?? targetNumber);
		},
		[perPageNum, processedEpisodes, setCurrentPage, sortOrder],
	);

	useEffect(() => {
		if (highlightedEpisode == null) return;
		const frame = window.requestAnimationFrame(() => {
			const card = listRef.current?.querySelector<HTMLElement>(
				`[data-episode-number="${highlightedEpisode}"]`,
			);
			card?.scrollIntoView({ behavior: "smooth", block: "center" });
		});
		const timer = window.setTimeout(() => setHighlightedEpisode(null), 2400);
		return () => {
			window.cancelAnimationFrame(frame);
			window.clearTimeout(timer);
		};
	}, [highlightedEpisode, currentPage]);

	if (loading) {
		return (
			<div
				className="waluna-overlay-font mx-auto w-full max-w-5xl animate-in fade-in slide-in-from-bottom-2 space-y-2.5 duration-300"
				aria-busy="true"
			>
				{LOADING_EPISODES.map((slot) => (
					<EpisodeCard key={slot} loading />
				))}
			</div>
		);
	}

	if (episodes.length === 0) {
		const upcoming = resolveUpcomingRelease(
			loadedProps?.anime,
			undefined,
			locale,
		);
		return (
			<div className="mx-auto w-full max-w-5xl">
				<EmptyState type="Episodes" upcoming={upcoming} />
			</div>
		);
	}

	const handleJumpSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const parsed = Number.parseInt(jumpInput.trim(), 10);
		if (!Number.isFinite(parsed) || parsed <= 0) return;
		jumpToEpisode(parsed);
		setJumpInput("");
	};

	return (
		<div className="waluna-overlay-font mx-auto w-full max-w-5xl animate-in fade-in slide-in-from-bottom-2 space-y-5 duration-300">
			{totalPages > 1 && (
				<div className="flex flex-wrap items-center justify-center gap-3">
					{rangeBlocks.length > 0 && activeBlock && (
						<Select
							value={activeBlock.label}
							onValueChange={(label) => {
								const selected = rangeBlocks.find(
									(block) => block.label === label,
								);
								if (!selected) return;
								jumpToEpisode(
									sortOrder === "newest" ? selected.end : selected.start,
								);
							}}
						>
							<SelectTrigger
								aria-label={t("info.jumpEpisodeTitle")}
								className="waluna-overlay-font h-9 min-w-[9.5rem] rounded-xl border-transparent bg-[#111113]/90 px-3.5 text-xs font-semibold text-zinc-100 shadow-none transition-colors hover:border-transparent hover:bg-[#18181b] focus-visible:border-transparent focus-visible:ring-white/15 data-[state=open]:border-transparent data-[state=open]:bg-[#18181b]"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent
								position="popper"
								align="center"
								sideOffset={6}
								className="waluna-overlay-font max-h-72 min-w-[var(--radix-select-trigger-width)] rounded-xl border-0 bg-[#111113] p-1 text-zinc-100 shadow-2xl shadow-black/70"
							>
								{rangeBlocks.map((block) => (
									<SelectItem
										key={block.label}
										value={block.label}
										className="rounded-lg py-2 text-xs font-medium tabular-nums text-zinc-300 focus:bg-white/10 focus:text-white data-[state=checked]:font-semibold data-[state=checked]:text-white"
									>
										{t("infoPage.episodesRange", { range: block.label })}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					)}

					<form
						onSubmit={handleJumpSubmit}
						className="relative flex items-center"
					>
						<input
							type="number"
							min={1}
							inputMode="numeric"
							value={jumpInput}
							onChange={(event) => setJumpInput(event.target.value)}
							placeholder={t("info.jumpEpisodePlaceholder")}
							title={t("info.jumpEpisodeTitle")}
							aria-label={t("info.jumpEpisodeAria")}
							className="h-9 w-32 rounded-xl border border-transparent bg-[#111113]/90 pl-3.5 pr-8 text-xs font-medium tabular-nums text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-[#18181b] focus:bg-[#18181b] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
						/>
						<button
							type="submit"
							aria-label={t("common.go")}
							title={t("common.go")}
							className="absolute right-1.5 flex size-6 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-100"
						>
							<ArrowRight className="size-3.5" aria-hidden="true" />
						</button>
					</form>
				</div>
			)}

			<div ref={listRef} className="space-y-2.5">
				{paginatedEpisodes.map((episode) => {
					const isWatched = episode.number > 0 && episode.number <= watchedUpTo;
					const epResumePercent =
						!isWatched && episode.number === currentEpisode ? resumePercent : 0;
					return (
						<EpisodeCard
							key={episode.id}
							episode={episode}
							watched={isWatched}
							resumePercent={epResumePercent}
							highlighted={highlightedEpisode === episode.number}
							getThumbnail={loadedProps?.getThumbnail}
							onPlay={() => loadedProps?.onPlay(episode)}
						/>
					);
				})}
			</div>
			<EpisodePagination
				currentPage={currentPage}
				totalPages={totalPages}
				onPageChange={loadedProps?.setCurrentPage || (() => {})}
			/>
		</div>
	);
}
