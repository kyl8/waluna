import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { getExternalContentSources } from "@/content-sources/contentSourceRegistry";
import { contentSourceContext } from "@/content-sources/context";
import { saveExternalResult } from "@/content-sources/navigation";
import type { SearchResult } from "@/content-sources/types";
import { getSettings } from "@/lib/settings";
import type { Anime, AnimeListResponse } from "@/server/anime";
import { searchAnimeFn } from "@/server/search";

const pendingSearches = new Map<string, Promise<AnimeListResponse>>();

const NSFW_RATINGS = new Set(["Rx", "R+", "R - 17+", "Rx - Hentai"]);

function filterNsfw(animes: Anime[]): Anime[] {
	return animes.filter((a) => {
		if (a.isAdult === true) return false;
		if (a.rating && NSFW_RATINGS.has(a.rating)) return false;
		return true;
	});
}

export function groupByType(animes: Anime[]): Record<string, Anime[]> {
	const groups: Record<string, Anime[]> = {};
	for (const anime of animes) {
		const type = anime.type || anime.format || "Other";
		if (!groups[type]) groups[type] = [];
		groups[type].push(anime);
	}
	return groups;
}

export function getPoster(anime: Anime): string {
	if (anime.coverImage?.large) return anime.coverImage.large;
	if (anime.artwork?.cover) return anime.artwork.cover;
	if (anime.artwork?.coverLarge) return anime.artwork.coverLarge;
	if (anime.coverImage?.extraLarge) return anime.coverImage.extraLarge;
	if (anime.artwork?.poster) return anime.artwork.poster;
	if (anime.artwork?.coverMedium) return anime.artwork.coverMedium;
	if (anime.coverImage?.medium) return anime.coverImage.medium;
	if (anime.artwork?.coverSmall) return anime.artwork.coverSmall;
	return "";
}

export function getGenres(anime: Anime): string[] {
	if (!anime.genres) return [];
	return anime.genres
		.map((genre: string | { name?: string } | null | undefined) =>
			typeof genre === "string" ? genre : genre?.name,
		)
		.filter((genre): genre is string => Boolean(genre))
		.slice(0, 3);
}

export interface AnimeSearchState {
	query: string;
	setQuery: (q: string) => void;
	results: Anime[];
	externalResults: SearchResult[];
	source: string;
	isLoading: boolean;
	externalLoading: boolean;
	hasSearched: boolean;
	inputRef: React.RefObject<HTMLInputElement | null>;
	handleSelect: (anime: Anime) => void;
	handleExternalSelect: (result: SearchResult) => void;
	clearQuery: () => void;
}

export function useAnimeSearch(
	open: boolean,
	onOpenChange: (v: boolean) => void,
): AnimeSearchState {
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [results, setResults] = useState<Anime[]>([]);
	const [externalResults, setExternalResults] = useState<SearchResult[]>([]);
	const [source, setSource] = useState<string>("tmdb");
	const [isLoading, setIsLoading] = useState(false);
	const [externalLoading, setExternalLoading] = useState(false);
	const [hasSearched, setHasSearched] = useState(false);
	const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const searchIdRef = useRef(0);
	const inputRef = useRef<HTMLInputElement>(null);

	const settingsRef = useRef(getSettings());
	useEffect(() => {
		if (open) settingsRef.current = getSettings();
	}, [open]);

	const doSearch = useCallback(async (term: string) => {
		const trimmed = term.trim();
		const searchId = ++searchIdRef.current;
		if (trimmed.length < 2) {
			setResults([]);
			setExternalResults([]);
			setHasSearched(false);
			setIsLoading(false);
			setExternalLoading(false);
			return;
		}

		setIsLoading(true);
		setHasSearched(true);

		setExternalLoading(true);
		void getExternalContentSources()
			.then(async (sources) => {
				const enabled = sources.filter((item) => item.enabled);
				const settled = await Promise.allSettled(
					enabled.map((item) => item.search(trimmed, contentSourceContext)),
				);
				if (searchId !== searchIdRef.current) return;
				const found: SearchResult[] = [];
				settled.forEach((entry, index) => {
					if (entry.status === "fulfilled") found.push(...entry.value);
					else
						contentSourceContext.logger.error(
							`[content-source:${enabled[index]?.id}] search failed`,
							entry.reason,
						);
				});
				setExternalResults(found);
			})
			.catch((error) =>
				contentSourceContext.logger.error(
					"[content-sources] registry failed",
					error,
				),
			)
			.finally(() => {
				if (searchId === searchIdRef.current) setExternalLoading(false);
			});

		try {
			const { hideAdultContent } = settingsRef.current.content;
			const searchKey = `search_${trimmed.toLowerCase()}_catalog`;
			let apiPromise = pendingSearches.get(searchKey);

			if (!apiPromise) {
				apiPromise = searchAnimeFn({
					data: { name: trimmed, locale: "pt-BR" },
				});
				pendingSearches.set(searchKey, apiPromise);
			}

			let response: AnimeListResponse;
			try {
				response = await apiPromise;
			} finally {
				if (pendingSearches.get(searchKey) === apiPromise) {
					pendingSearches.delete(searchKey);
				}
			}
			if (searchId !== searchIdRef.current) return;

			if (response.ok && response.data) {
				let data = response.data;
				if (hideAdultContent) data = filterNsfw(data);
				setResults(data);
				setSource(response.source?.primary || "tmdb");
			} else {
				setResults([]);
			}
		} catch {
			if (searchId === searchIdRef.current) setResults([]);
		} finally {
			if (searchId === searchIdRef.current) setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		if (debounceRef.current) clearTimeout(debounceRef.current);

		if (!query.trim()) {
			searchIdRef.current += 1;
			setResults([]);
			setExternalResults([]);
			setHasSearched(false);
			setIsLoading(false);
			setExternalLoading(false);
			return;
		}

		debounceRef.current = setTimeout(() => doSearch(query), 400);

		return () => {
			if (debounceRef.current) clearTimeout(debounceRef.current);
		};
	}, [query, doSearch]);

	useEffect(() => {
		if (!open) {
			searchIdRef.current += 1;
			setQuery("");
			setResults([]);
			setExternalResults([]);
			setHasSearched(false);
			setIsLoading(false);
			setExternalLoading(false);
		}
	}, [open]);

	const handleSelect = useCallback(
		(anime: Anime) => {
			navigate({
				to: "/info/$id",
				params: { id: String(anime.id) },
				// TMDB catalog entries already carry the canonical AniList ID. Omitting
				// the query keeps the built-in detail flow separate from plugin sources.
				search: source === "anilist" ? { source: "anilist" } : {},
			});
			onOpenChange(false);
		},
		[navigate, source, onOpenChange],
	);
	const handleExternalSelect = useCallback(
		(result: SearchResult) => {
			saveExternalResult(result);
			navigate({
				to: "/info/$id",
				params: { id: result.id },
				search: { source: result.sourceId },
			});
			onOpenChange(false);
		},
		[navigate, onOpenChange],
	);

	const clearQuery = useCallback(() => {
		searchIdRef.current += 1;
		setQuery("");
		setResults([]);
		setExternalResults([]);
		setHasSearched(false);
		setIsLoading(false);
		setExternalLoading(false);
		inputRef.current?.focus();
	}, []);

	return {
		query,
		setQuery,
		results,
		externalResults,
		source,
		isLoading,
		externalLoading,
		hasSearched,
		inputRef,
		handleSelect,
		handleExternalSelect,
		clearQuery,
	};
}
