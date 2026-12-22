import { catalogGenresOptions } from "@/hooks/useCatalog";
import { CatalogFilterBar } from "../components/CatalogFilterBar";
import { CatalogGrid } from "../components/CatalogGrid";
import {
	DEFAULT_SORT,
	VALID_COUNTRIES,
	VALID_FORMATS,
	VALID_SEASONS,
	VALID_SORTS,
	VALID_SOURCES,
	VALID_STATUSES,
} from "../constants/catalog.constants";
import type {
	CatalogCountry,
	CatalogFilters,
	CatalogFormat,
	CatalogSearch,
	CatalogSeason,
	CatalogSort,
	CatalogSource,
	CatalogStatus,
} from "../types/catalog.types";

function oneOf<T extends string>(
	value: unknown,
	allowed: readonly string[],
): T | undefined {
	return typeof value === "string" && allowed.includes(value)
		? (value as T)
		: undefined;
}

function posInt(value: unknown): number | undefined {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function validateCatalogSearch(
	search: Record<string, unknown>,
): CatalogSearch {
	const yearNum = Number(search.year);
	const pageNum = Number(search.page);
	return {
		search:
			typeof search.search === "string" && search.search.trim()
				? search.search
				: undefined,
		genres:
			typeof search.genres === "string" && search.genres.trim()
				? search.genres
				: undefined,
		tags:
			typeof search.tags === "string" && search.tags.trim()
				? search.tags
				: undefined,
		year: Number.isInteger(yearNum) && yearNum > 1900 ? yearNum : undefined,
		season: oneOf<CatalogSeason>(search.season, VALID_SEASONS),
		format: oneOf<CatalogFormat>(search.format, VALID_FORMATS),
		status: oneOf<CatalogStatus>(search.status, VALID_STATUSES),
		source: oneOf<CatalogSource>(search.source, VALID_SOURCES),
		country: oneOf<CatalogCountry>(search.country, VALID_COUNTRIES),
		epMin: posInt(search.epMin),
		epMax: posInt(search.epMax),
		durMin: posInt(search.durMin),
		durMax: posInt(search.durMax),
		sort: oneOf<CatalogSort>(search.sort, VALID_SORTS),
		page: !Number.isNaN(pageNum) && pageNum > 0 ? pageNum : 1,
	};
}

/** Build the normalized filter set the feature works with. */
export function toCatalogFilters(search: CatalogSearch): CatalogFilters {
	const splitCsv = (value?: string) =>
		value
			? value
					.split(",")
					.map((v) => v.trim())
					.filter(Boolean)
			: [];
	return {
		search: search.search?.trim() || "",
		genres: splitCsv(search.genres),
		tags: splitCsv(search.tags),
		year: search.year,
		season: search.season,
		format: search.format,
		status: search.status,
		source: search.source,
		country: search.country,
		epMin: search.epMin,
		epMax: search.epMax,
		durMin: search.durMin,
		durMax: search.durMax,
		sort: search.sort || DEFAULT_SORT,
	};
}

export const catalogLoaderDeps = ({ search }: { search: CatalogSearch }) => ({
	search: search.search,
	genres: search.genres,
	tags: search.tags,
	year: search.year,
	season: search.season,
	format: search.format,
	status: search.status,
	source: search.source,
	country: search.country,
	epMin: search.epMin,
	epMax: search.epMax,
	durMin: search.durMin,
	durMax: search.durMax,
	sort: search.sort,
	page: search.page,
});

// biome-ignore lint/suspicious/noExplicitAny: TanStack loader ctx
export async function loadCatalogRoute({ context: { queryClient } }: any) {
	// Only the genre/tag collection is awaited (cached ~forever, instant). The
	// anime list is fetched client-side by `useCatalogAnime` so changing a
	// filter swaps results in place instead of blocking on the route loader.
	await queryClient.ensureQueryData(catalogGenresOptions());
	return {};
}

export function CatalogPending() {
	return (
		<output
			className="block min-h-screen bg-zinc-950 pb-24 text-zinc-100"
			aria-busy="true"
		>
			<div className="mx-auto max-w-[1080px] px-6 pt-12 sm:px-10 sm:pt-16 lg:px-14">
				<header className="flex flex-col items-center text-center">
					<h1
						style={{
							fontFamily: '"Poppins", "Segoe UI", system-ui, sans-serif',
						}}
						className="text-2xl font-semibold tracking-[-0.03em] text-white sm:text-[30px]"
					>
						O que vamos assistir?
					</h1>
					<div className="mt-5 w-full">
						<CatalogFilterBar loading />
					</div>
				</header>
				<section className="mt-10 sm:mt-12">
					<p className="mb-5 text-center text-xs font-medium tracking-wide text-zinc-500">
						Em alta agora
					</p>
					<CatalogGrid animes={[]} loading />
				</section>
			</div>
		</output>
	);
}
