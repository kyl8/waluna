import type { QueryClient } from "@tanstack/react-query";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import { resolveClearLogo } from "@/lib/artwork";
import type { AnimeDetailsResponse } from "@/server/anime";

const resolvedLogoCache = new Map<string, string>();
const decodedLogoUrls = new Set<string>();
const inflightPreloads = new Set<string>();

function decodeImageInBackground(url: string) {
	if (!url || decodedLogoUrls.has(url) || typeof Image === "undefined") return;
	decodedLogoUrls.add(url);
	const img = new Image();
	img.decoding = "async";
	img.src = url;
	if (typeof img.decode === "function") {
		void img.decode().catch(() => {
			// Browser may reject decode if aborted or SVG; cached request still helps.
		});
	}
}

export function getCachedAnimeLogo(animeId: string | number): string {
	return resolvedLogoCache.get(String(animeId)) ?? "";
}

export function cacheAnimeLogo(animeId: string | number, url: string) {
	const key = String(animeId);
	if (!key || !url) return;
	resolvedLogoCache.set(key, url);
	decodeImageInBackground(url);
}

function extractLogoFromDetails(
	details: AnimeDetailsResponse | null | undefined,
	id: string,
): string {
	const anime = details?.data;
	if (!anime) return "";
	const matches = [anime.id, anime.ids?.anilist].some(
		(candidate) => String(candidate) === id,
	);
	if (!matches) return "";
	return resolveClearLogo(anime.artwork?.logo, anime.logo);
}

export async function prefetchAnimeLogo(
	queryClient: QueryClient,
	anilistId: string | number,
): Promise<void> {
	const id = String(anilistId ?? "").trim();
	if (!id) return;

	const existingLogo = resolvedLogoCache.get(id);
	if (existingLogo) {
		decodeImageInBackground(existingLogo);
		return;
	}

	const options = animeDetailsOptions(id, "anilist");
	const cachedDetails = queryClient.getQueryData<AnimeDetailsResponse>(
		options.queryKey,
	);
	if (cachedDetails) {
		const logo = extractLogoFromDetails(cachedDetails, id);
		if (logo) cacheAnimeLogo(id, logo);
		return;
	}

	if (inflightPreloads.has(id)) return;
	inflightPreloads.add(id);
	try {
		const details = await queryClient.ensureQueryData(options);
		const logo = extractLogoFromDetails(details, id);
		if (logo) cacheAnimeLogo(id, logo);
	} catch {
		// Preloading is best-effort; modal still falls back cleanly to title text.
	} finally {
		inflightPreloads.delete(id);
	}
}

export function preloadLibraryLogos(
	queryClient: QueryClient,
	anilistIds: Array<string | number>,
	concurrency = 3,
): () => void {
	const uniqueIds = Array.from(
		new Set(
			anilistIds
				.map((id) => String(id ?? "").trim())
				.filter((id) => Boolean(id) && !resolvedLogoCache.has(id)),
		),
	);
	if (uniqueIds.length === 0) return () => {};

	let cancelled = false;
	let cursor = 0;

	const run = () => {
		if (cancelled) return;
		const workerCount = Math.min(concurrency, uniqueIds.length);
		for (let i = 0; i < workerCount; i += 1) {
			void (async () => {
				while (!cancelled && cursor < uniqueIds.length) {
					const nextId = uniqueIds[cursor];
					cursor += 1;
					if (!nextId) break;
					await prefetchAnimeLogo(queryClient, nextId);
				}
			})();
		}
	};

	const timer =
		typeof window !== "undefined" ? window.setTimeout(run, 80) : null;

	return () => {
		cancelled = true;
		if (timer !== null && typeof window !== "undefined") {
			window.clearTimeout(timer);
		}
	};
}
