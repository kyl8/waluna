import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { ErrorView as ErrorComponent } from "@/components/layout/error";
import { NotFound } from "@/components/layout/notfound";
import { EpisodesTab } from "@/components/media/info/sub/EpisodesTab";
import { InfoHero } from "@/components/media/info/sub/InfoHero";
import { InfoTabs } from "@/components/media/info/sub/InfoTabs";
import { getContentSource } from "@/content-sources/contentSourceRegistry";
import {
	resolveExternalDetails,
	resolveExternalEpisodes,
} from "@/content-sources/resolve";
import { animeSoundtracksQueryOptions } from "@/hooks/useOst";
import { t, useI18n } from "@/lib/i18n";
import { parseOptionalStringWithFallback } from "@/lib/search-params";
import { getSettings } from "@/lib/settings";
import {
	type AnimeDetailsResponse,
	type AnimeEpisodesResponse,
	getAnimeDetailsFn,
} from "@/server/anime";
import { normalizeAnimeData } from "@/server/anime-adapter";
import type { OstAnimeData } from "@/server/ost";

const AnimeDetails = lazy(() =>
	import("@/components/media/info").then((module) => ({
		default: module.AnimeDetails,
	})),
);

function validateAnimeSearch(search: Record<string, unknown>): {
	source?: string;
} {
	return {
		source: parseOptionalStringWithFallback(search.source, "anilist"),
	};
}

export const Route = createFileRoute("/info/$id")({
	validateSearch: validateAnimeSearch,

	loaderDeps: ({ search }) => ({ source: search.source }),
	loader: async ({ params, deps, context }) => {
		const source = deps.source || "anilist";
		if (source !== "anilist" && (await getContentSource(source))) {
			const external = await resolveExternalDetails(source, params.id);
			return { ...external, ostData: null as OstAnimeData | null };
		}

		const response = await fetchAnimeDetailsWithRetry(params.id, source);
		const typedResponse = response as AnimeDetailsResponse | null;

		if (!typedResponse?.data) {
			throw new Error(t("infoPage.loadError", { id: params.id }));
		}

		let ostData: OstAnimeData | null = null;
		if (getSettings().ost.enableOstPlayer) {
			const normalized = normalizeAnimeData(typedResponse);
			const ostAnimeId = normalized.ids?.anilist || Number(normalized.id) || 0;
			const romaji =
				normalized.titles?.romaji || normalized.romajiTitle || normalized.title;
			const english = normalized.titles?.english;
			const native = normalized.titles?.native;
			if (ostAnimeId > 0 && (romaji || english || native)) {
				ostData = await Promise.race<OstAnimeData | null>([
					context.queryClient
						.ensureQueryData(
							animeSoundtracksQueryOptions(
								{ animeId: ostAnimeId, romaji, english, native },
								true,
							),
						)
						.catch(() => null),
					new Promise<null>((resolve) => {
						setTimeout(() => resolve(null), 2500);
					}),
				]);
			}
		}

		return {
			details: typedResponse,
			episodes: undefined,
			contentInfo: undefined,
			ostData,
		};
	},
	staleTime: 1000 * 60 * 15,
	component: InfoPage,
	notFoundComponent: NotFound,
	errorComponent: ErrorComponent,
	pendingComponent: InfoRouteSkeleton,
});

async function fetchAnimeDetailsWithRetry(id: string, source: string) {
	const attempts = 3;
	for (let attempt = 1; attempt <= attempts; attempt += 1) {
		const response = await getAnimeDetailsFn({
			data: {
				id,
				source,
			},
		});
		if (response?.data) return response;
		if (attempt < attempts) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	return null;
}

function InfoPage() {
	const loaderData = Route.useLoaderData();
	const apiResponse = loaderData.details;
	const search = Route.useSearch();
	const { id } = Route.useParams();
	const source = search.source || "anilist";
	const contentInfo = loaderData.contentInfo;
	const externalEpisodes = useQuery<AnimeEpisodesResponse>({
		queryKey: ["content-source", source, "episodes", id],
		queryFn: () =>
			contentInfo
				? resolveExternalEpisodes(source, contentInfo)
				: Promise.resolve({ ok: true, count: 0, data: [] }),
		enabled: source !== "anilist" && Boolean(contentInfo),
		staleTime: 1000 * 60 * 15,
		gcTime: 1000 * 60 * 60,
		retry: 1,
	});
	const apiEpisodes = loaderData.episodes || externalEpisodes.data;
	const apiEpisodesLoading = source !== "anilist" && externalEpisodes.isLoading;

	return (
		<Suspense fallback={<InfoRouteSkeleton />}>
			<AnimeDetails
				id={id}
				key={`${id}-${search.source}`}
				apiResponse={apiResponse}
				apiEpisodes={apiEpisodes}
				apiEpisodesLoading={apiEpisodesLoading}
				initialOstData={loaderData.ostData}
			/>
		</Suspense>
	);
}

function InfoRouteSkeleton() {
	const { t: translate } = useI18n();
	return (
		<output
			className="relative block min-h-dvh overflow-hidden bg-background text-foreground"
			aria-busy="true"
		>
			<span className="sr-only">{translate("infoPage.loadingDetails")}</span>
			<InfoHero loading />
			<div className="waluna-page-gutter relative z-20 mx-auto mt-4 w-full max-w-[1800px]">
				<InfoTabs loading />
				<EpisodesTab loading />
			</div>
		</output>
	);
}
