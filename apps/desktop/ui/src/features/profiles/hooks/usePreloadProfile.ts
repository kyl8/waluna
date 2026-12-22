import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { preloadOptimizedImage } from "@/components/ui/optimized-image";
import {
	isProfileAvatarLoaded,
	markProfileAvatarLoaded,
	resolveProfileMediaUrl,
} from "@/features/profiles/components/profile-avatar-view";
import {
	FAVORITE_DETAILS_LOCALE,
	favoriteDetailsQueryKey,
} from "@/features/profiles/hooks/use-profile-favorites";
import {
	profileKeys,
	profilesQueryOptions,
} from "@/hooks/useProfiles";
import { resolveClearLogo } from "@/lib/artwork";
import { getAnimeDetailsFn } from "@/server/anime";
import {
	getProfileAnilistSyncFn,
	getProfilePacksStatusFn,
	getProfileStatsFn,
	getProfileTimelineFn,
	listProfileAvatarsFn,
	listProfileBannersFn,
	type UserProfile,
} from "@/server/profiles";

const PROFILE_CACHE_STALE_MS = 1000 * 60 * 5;
const loadedBannerUrls = new Set<string>();
const inflightPreloads = new Set<string>();

export function isProfileBannerLoaded(url?: string | null): boolean {
	return Boolean(url && loadedBannerUrls.has(url));
}

export function markProfileBannerLoaded(url?: string | null) {
	if (!url) return;
	loadedBannerUrls.add(url);
}

export function preloadRawImage(
	url?: string | null,
	onLoaded?: (src: string) => void,
): Promise<void> {
	if (typeof window === "undefined" || !url) return Promise.resolve();
	if (inflightPreloads.has(url)) return Promise.resolve();
	if (loadedBannerUrls.has(url) || isProfileAvatarLoaded(url)) {
		onLoaded?.(url);
		return Promise.resolve();
	}

	inflightPreloads.add(url);
	return new Promise((resolve) => {
		const img = new Image();
		img.decoding = "async";
		const finish = (ok: boolean) => {
			inflightPreloads.delete(url);
			if (ok) onLoaded?.(url);
			resolve();
		};
		img.onload = () => {
			if (typeof img.decode === "function") {
				void img
					.decode()
					.catch(() => undefined)
					.finally(() => finish(true));
			} else {
				finish(true);
			}
		};
		img.onerror = () => finish(false);
		img.src = url;
	});
}

export function prefetchProfileChunk() {
	void import(
		"@/features/profiles/components/profile-experience"
	).catch(() => undefined);
}

export async function prefetchActiveProfileAssets(
	queryClient: QueryClient,
	activeProfile: UserProfile,
	allProfiles: UserProfile[] = [],
	isCancelled: () => boolean = () => false,
) {
	const avatarUrl = resolveProfileMediaUrl(activeProfile.avatar);
	const bannerUrl = resolveProfileMediaUrl(activeProfile.banner);

	// 1. Highest priority: active profile avatar + banner + other profile avatars.
	const mediaWarm: Promise<void>[] = [];
	if (avatarUrl) {
		mediaWarm.push(preloadRawImage(avatarUrl, markProfileAvatarLoaded));
	}
	if (bannerUrl) {
		mediaWarm.push(preloadRawImage(bannerUrl, markProfileBannerLoaded));
	}
	for (const p of allProfiles.slice(0, 8)) {
		if (p.id === activeProfile.id) continue;
		const src = resolveProfileMediaUrl(p.avatar);
		if (src) mediaWarm.push(preloadRawImage(src, markProfileAvatarLoaded));
	}

	// 2. Warm dashboard queries (5 min staleTime so revisiting /profiles is instant).
	const [stats, timeline] = await Promise.all([
		queryClient
			.ensureQueryData({
				queryKey: profileKeys.stats(activeProfile.id),
				queryFn: () => getProfileStatsFn({ data: activeProfile.id }),
				staleTime: PROFILE_CACHE_STALE_MS,
			})
			.catch(() => null),
		queryClient
			.ensureQueryData({
				queryKey: profileKeys.timeline(activeProfile.id),
				queryFn: () =>
					getProfileTimelineFn({ data: { id: activeProfile.id, limit: 30 } }),
				staleTime: PROFILE_CACHE_STALE_MS,
			})
			.catch(() => null),
		queryClient
			.prefetchQuery({
				queryKey: profileKeys.anilistSync(activeProfile.id),
				queryFn: () => getProfileAnilistSyncFn({ data: activeProfile.id }),
				staleTime: PROFILE_CACHE_STALE_MS,
			})
			.catch(() => undefined),
		queryClient
			.prefetchQuery({
				queryKey: profileKeys.packsStatus,
				queryFn: () => getProfilePacksStatusFn(),
				staleTime: 1000 * 30,
			})
			.catch(() => undefined),
		...mediaWarm,
	]);

	if (isCancelled()) return;

	// 3. Warm Top 5 favorites details, covers & clear logos.
	const favoriteIds = (activeProfile.topFavorites ?? []).slice(0, 5);
	const favoriteWarm = favoriteIds.map(async (id) => {
		const details = await queryClient
			.ensureQueryData({
				queryKey: favoriteDetailsQueryKey(id),
				queryFn: () =>
					getAnimeDetailsFn({
						data: {
							id,
							source: "anilist",
							locale: FAVORITE_DETAILS_LOCALE,
						},
					}),
				staleTime: 1000 * 60 * 15,
			})
			.catch(() => null);
		if (isCancelled() || !details?.data) return;
		const anime = details.data;
		const cover =
			anime.artwork?.coverLarge ||
			anime.artwork?.coverMedium ||
			anime.artwork?.cover ||
			anime.coverImage?.extraLarge ||
			anime.coverImage?.large;
		const logo = resolveClearLogo(anime.artwork?.logo, anime.logo);
		const imgTasks: Promise<unknown>[] = [];
		if (cover) imgTasks.push(preloadOptimizedImage(cover, "poster"));
		if (logo) imgTasks.push(preloadOptimizedImage(logo, "logo"));
		await Promise.all(imgTasks);
	});

	// 4. Warm timeline covers & stats hover-preview covers so hovering charts is instant.
	const highlightUrls = new Set<string>();
	for (const ev of (timeline ?? []).slice(0, 10)) {
		if (ev.coverUrl) highlightUrls.add(ev.coverUrl);
	}
	if (stats) {
		for (const g of stats.topGenres.slice(0, 6)) {
			for (const h of g.highlights ?? []) {
				if (h.coverUrl) highlightUrls.add(h.coverUrl);
			}
		}
		for (const b of stats.scoreDistribution) {
			for (const h of (b.highlights ?? []).slice(0, 3)) {
				if (h.coverUrl) highlightUrls.add(h.coverUrl);
			}
		}
		const todHighlights = stats.timeOfDayDistribution.highlights;
		if (todHighlights) {
			for (const list of [
				todHighlights.dawn,
				todHighlights.morning,
				todHighlights.afternoon,
				todHighlights.night,
			]) {
				for (const h of list.slice(0, 3)) {
					if (h.coverUrl) highlightUrls.add(h.coverUrl);
				}
			}
		}
	}
	const highlightWarm = [...highlightUrls]
		.slice(0, 40)
		.map((url) => preloadOptimizedImage(url, "poster"));

	// 5. Warm avatar & banner pack lists + first visible thumbnails in background.
	const packsWarm = Promise.all([
		queryClient
			.ensureQueryData({
				queryKey: profileKeys.avatars,
				queryFn: () => listProfileAvatarsFn(),
				staleTime: PROFILE_CACHE_STALE_MS,
			})
			.then((res) => {
				if (isCancelled() || !res?.data?.length) return;
				const firstUrls = res.data
					.slice(0, 2)
					.flatMap((g) => g.avatars.slice(0, 6))
					.map((a) => resolveProfileMediaUrl(a.id))
					.filter((u): u is string => Boolean(u));
				return Promise.all(
					firstUrls.map((u) => preloadRawImage(u, markProfileAvatarLoaded)),
				);
			})
			.catch(() => undefined),
		queryClient
			.ensureQueryData({
				queryKey: profileKeys.banners,
				queryFn: () => listProfileBannersFn(),
				staleTime: PROFILE_CACHE_STALE_MS,
			})
			.then((res) => {
				if (isCancelled() || !res?.data?.length) return;
				const firstUrls = res.data
					.slice(0, 2)
					.flatMap((g) => g.banners.slice(0, 4))
					.map((b) => resolveProfileMediaUrl(b.id))
					.filter((u): u is string => Boolean(u));
				return Promise.all(
					firstUrls.map((u) => preloadRawImage(u, markProfileBannerLoaded)),
				);
			})
			.catch(() => undefined),
	]);

	await Promise.all([...favoriteWarm, ...highlightWarm, packsWarm]);
}

/**
 * Prefetches the Profile route chunk, stats, timeline, AniList sync status,
 * chart hover-preview covers, top favorite covers/logos, avatar, banner, and
 * initial pack thumbnails immediately on startup so `/profiles` opens cleanly
 * with zero loading flash.
 */
export function usePreloadProfile() {
	const queryClient = useQueryClient();

	useEffect(() => {
		if (typeof window === "undefined") return;

		let cancelled = false;
		const run = async () => {
			prefetchProfileChunk();
			const profilesRes = await queryClient
				.ensureQueryData(profilesQueryOptions())
				.catch(() => null);
			if (cancelled || !profilesRes?.data?.length) return;

			const active =
				profilesRes.data.find((p) => p.id === profilesRes.activeProfileId) ??
				profilesRes.data[0];
			if (!active) return;

			queryClient.setQueryData(profileKeys.active, active);
			await prefetchActiveProfileAssets(
				queryClient,
				active,
				profilesRes.data,
				() => cancelled,
			);
		};

		void run();

		return () => {
			cancelled = true;
		};
	}, [queryClient]);
}
