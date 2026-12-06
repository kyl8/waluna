import { useMemo } from "react";
import type { InfoEpisode } from "../types/info.types";
import { EmptyState } from "./EmptyState";
import { EpisodeCard } from "./EpisodeCard";
import { EpisodePagination } from "./EpisodePagination";

interface LoadedEpisodesTabProps {
	loading: boolean;
	episodes: InfoEpisode[];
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

export function EpisodesTab(props: EpisodesTabProps) {
	const loading = props.loading === true;
	const loadedProps = "episodes" in props ? props : undefined;
	const episodes = loadedProps?.episodes || [];
	const selectedSeason = loadedProps?.selectedSeason || 1;
	const sortOrder = loadedProps?.sortOrder || "oldest";
	const itemsPerPage = loadedProps?.itemsPerPage || "24";
	const currentPage = loadedProps?.currentPage || 1;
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
	const perPageNum = Number.parseInt(itemsPerPage, 10);
	const totalPages = Math.ceil(processedEpisodes.length / perPageNum);
	const paginatedEpisodes = processedEpisodes.slice(
		(currentPage - 1) * perPageNum,
		currentPage * perPageNum,
	);

	if (loading) {
		return (
			<div
				className="mx-auto w-full max-w-5xl animate-in fade-in slide-in-from-bottom-2 space-y-4 duration-300"
				aria-busy="true"
			>
				{LOADING_EPISODES.map((slot) => (
					<EpisodeCard key={slot} loading />
				))}
			</div>
		);
	}

	if (episodes.length === 0) {
		return (
			<div className="mx-auto w-full max-w-5xl">
				<EmptyState type="Episodes" />
			</div>
		);
	}

	return (
		<div className="mx-auto w-full max-w-5xl animate-in fade-in slide-in-from-bottom-2 space-y-8 duration-300">
			<div className="space-y-4">
				{paginatedEpisodes.map((episode) => (
					<EpisodeCard
						key={episode.id}
						episode={episode}
						getThumbnail={loadedProps?.getThumbnail}
						onPlay={() => loadedProps?.onPlay(episode)}
					/>
				))}
			</div>
			<EpisodePagination
				currentPage={currentPage}
				totalPages={totalPages}
				onPageChange={loadedProps?.setCurrentPage || (() => {})}
			/>
		</div>
	);
}
