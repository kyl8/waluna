import type { QueryClient } from "@tanstack/react-query";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import { resolveClearLogo } from "@/lib/artwork";
import type { AnimeDetailsResponse } from "@/server/anime";

export const LIBRARY_LOGO_WINDOW_SIZE = 18;
export const LIBRARY_LOGO_SLIDE_MARGIN = 3;
const MAX_PINNED_LOGOS = 20;

interface CachedLogoEntry {
	src: string;
	objectUrl: string | null;
	remoteUrl: string;
	img: HTMLImageElement | null;
}

const logoCache = new Map<string, CachedLogoEntry>();
const inflightPreloads = new Map<string, AbortController>();

function releaseEntry(entry: CachedLogoEntry | undefined) {
	if (!entry) return;
	if (entry.objectUrl && typeof URL !== "undefined") {
		URL.revokeObjectURL(entry.objectUrl);
	}
	if (entry.img) {
		entry.img.src = "";
		entry.img = null;
	}
}

function evictEntry(id: string) {
	const existing = logoCache.get(id);
	if (existing) {
		releaseEntry(existing);
		logoCache.delete(id);
	}
	const inflight = inflightPreloads.get(id);
	if (inflight) {
		inflight.abort();
		inflightPreloads.delete(id);
	}
}

function enforceHardCap(protectedIds?: Set<string>) {
	if (logoCache.size <= MAX_PINNED_LOGOS) return;
	for (const key of Array.from(logoCache.keys())) {
		if (logoCache.size <= MAX_PINNED_LOGOS) break;
		if (protectedIds?.has(key)) continue;
		evictEntry(key);
	}
}

function decodeImage(src: string): Promise<HTMLImageElement | null> {
	if (!src || typeof Image === "undefined") return Promise.resolve(null);
	return new Promise((resolve) => {
		const img = new Image();
		img.decoding = "async";
		img.onload = () => {
			if (typeof img.decode === "function") {
				void img
					.decode()
					.catch(() => {})
					.finally(() => resolve(img));
			} else {
				resolve(img);
			}
		};
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

async function downloadAndDecodeLogo(
	remoteUrl: string,
	signal: AbortSignal,
): Promise<CachedLogoEntry | null> {
	let objectUrl: string | null = null;
	if (typeof window !== "undefined" && typeof URL !== "undefined") {
		try {
			const res = await window.fetch(remoteUrl, {
				mode: "cors",
				credentials: "omit",
				signal,
			});
			if (res.ok) {
				const blob = await res.blob();
				if (signal.aborted) return null;
				if (blob.size > 0) {
					objectUrl = URL.createObjectURL(blob);
				}
			}
		} catch {
			if (signal.aborted) return null;
			// Fallback to direct pinned HTMLImageElement when host disallows CORS fetch.
		}
	}

	if (signal.aborted) {
		if (objectUrl && typeof URL !== "undefined") {
			URL.revokeObjectURL(objectUrl);
		}
		return null;
	}

	const src = objectUrl || remoteUrl;
	const img = await decodeImage(src);
	if (signal.aborted) {
		if (objectUrl && typeof URL !== "undefined") {
			URL.revokeObjectURL(objectUrl);
		}
		if (img) img.src = "";
		return null;
	}

	return {
		src,
		objectUrl,
		remoteUrl,
		img,
	};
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

export function getCachedAnimeLogo(animeId: string | number): string {
	const key = String(animeId ?? "").trim();
	if (!key) return "";
	const entry = logoCache.get(key);
	if (!entry) return "";
	// Refresh LRU position on read
	logoCache.delete(key);
	logoCache.set(key, entry);
	return entry.src;
}

export function cacheAnimeLogo(animeId: string | number, url: string) {
	const key = String(animeId ?? "").trim();
	if (!key || !url) return;
	const existing = logoCache.get(key);
	if (existing && (existing.remoteUrl === url || existing.src === url)) {
		return;
	}
	if (existing) {
		releaseEntry(existing);
	}
	logoCache.set(key, {
		src: url,
		objectUrl: null,
		remoteUrl: url,
		img: null,
	});
	enforceHardCap(new Set([key]));
	const controller = new AbortController();
	inflightPreloads.set(key, controller);
	void downloadAndDecodeLogo(url, controller.signal)
		.then((entry) => {
			if (!entry || controller.signal.aborted) return;
			const prev = logoCache.get(key);
			if (prev) releaseEntry(prev);
			logoCache.set(key, entry);
			enforceHardCap(new Set([key]));
		})
		.finally(() => {
			if (inflightPreloads.get(key) === controller) {
				inflightPreloads.delete(key);
			}
		});
}

export async function prefetchAnimeLogo(
	queryClient: QueryClient,
	anilistId: string | number,
	allowedIds?: Set<string>,
): Promise<void> {
	const id = String(anilistId ?? "").trim();
	if (!id) return;
	if (allowedIds && !allowedIds.has(id)) return;

	const existing = logoCache.get(id);
	if (existing?.img) return;
	if (inflightPreloads.has(id)) return;

	const controller = new AbortController();
	inflightPreloads.set(id, controller);

	try {
		const options = animeDetailsOptions(id, "anilist");
		const cachedDetails = queryClient.getQueryData<AnimeDetailsResponse>(
			options.queryKey,
		);
		const details =
			cachedDetails ?? (await queryClient.ensureQueryData(options));
		if (controller.signal.aborted) return;
		if (allowedIds && !allowedIds.has(id)) return;

		const remoteUrl = extractLogoFromDetails(details, id);
		if (!remoteUrl) return;

		const entry = await downloadAndDecodeLogo(remoteUrl, controller.signal);
		if (!entry || controller.signal.aborted) {
			releaseEntry(entry ?? undefined);
			return;
		}
		if (allowedIds && !allowedIds.has(id)) {
			releaseEntry(entry);
			return;
		}

		const prev = logoCache.get(id);
		if (prev) releaseEntry(prev);
		logoCache.set(id, entry);
		enforceHardCap(allowedIds);
	} catch {
		// Preloading is best-effort; modal falls back cleanly to anime title.
	} finally {
		if (inflightPreloads.get(id) === controller) {
			inflightPreloads.delete(id);
		}
	}
}

/**
 * Keeps ONLY the active sliding window of anime logos decoded in RAM (blob URLs
 * + pinned Image elements) and immediately evicts/revokes anything outside it.
 */
export function syncLibraryLogoWindow(
	queryClient: QueryClient,
	windowIds: Array<string | number>,
	concurrency = 4,
): () => void {
	const normalized = Array.from(
		new Set(
			windowIds
				.map((id) => String(id ?? "").trim())
				.filter(Boolean)
				.slice(0, LIBRARY_LOGO_WINDOW_SIZE),
		),
	);
	const allowedSet = new Set(normalized);

	// Evict anything outside the current sliding window right away
	for (const cachedId of Array.from(logoCache.keys())) {
		if (!allowedSet.has(cachedId)) {
			evictEntry(cachedId);
		}
	}
	for (const [inflightId, ctrl] of Array.from(inflightPreloads.entries())) {
		if (!allowedSet.has(inflightId)) {
			ctrl.abort();
			inflightPreloads.delete(inflightId);
		}
	}

	const pendingIds = normalized.filter((id) => !logoCache.get(id)?.img);
	if (pendingIds.length === 0) return () => {};

	let cancelled = false;
	let cursor = 0;

	const workerCount = Math.min(concurrency, pendingIds.length);
	for (let i = 0; i < workerCount; i += 1) {
		void (async () => {
			while (!cancelled && cursor < pendingIds.length) {
				const nextId = pendingIds[cursor];
				cursor += 1;
				if (!nextId) break;
				await prefetchAnimeLogo(queryClient, nextId, allowedSet);
			}
		})();
	}

	return () => {
		cancelled = true;
	};
}

/**
 * Releases every blob URL, aborts pending downloads, and drops all pinned
 * Image references when leaving the Library screen.
 */
export function clearLibraryLogoCache() {
	for (const ctrl of inflightPreloads.values()) {
		ctrl.abort();
	}
	inflightPreloads.clear();
	for (const entry of logoCache.values()) {
		releaseEntry(entry);
	}
	logoCache.clear();
}
