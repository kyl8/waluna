import { type QueryClient, queryOptions } from "@tanstack/react-query";
import {
	type ApiKeyStatus,
	getPersistedApiKeyStatus,
} from "@/config/apiKeys";
import { ostCacheStatsQueryOptions } from "@/hooks/useOst";
import { torrentProviderConfigKey } from "@/hooks/useTorrentProviderConfig";
import { getAppearancePreferences, loadSettings } from "@/lib/settings";
import { resolveCurrentAppVersion } from "@/lib/updater";
import { listCosmeticPacksFn } from "@/server/cosmetics";
import {
	getMarketplaceSettings,
	listMarketplaceRepos,
} from "@/server/marketplace";
import { type CacheInfo, getCacheInfoFn } from "@/server/settings";
import { getTorrentProviderConfigFn } from "@/server/torrent-providers";

const SETTINGS_CACHE_STALE_MS = 1000 * 60 * 2;
const SETTINGS_STATIC_STALE_MS = 1000 * 60 * 5;

export const settingsQueryKeys = {
	cacheInfo: ["settings", "cache-info"] as const,
	marketplaceSettings: ["settings", "marketplace-settings"] as const,
	marketplaceRepos: ["settings", "marketplace-repos"] as const,
	apiKeyStatus: ["settings", "api-key-status"] as const,
};

export function cacheInfoQueryOptions() {
	return queryOptions<CacheInfo | null>({
		queryKey: settingsQueryKeys.cacheInfo,
		queryFn: async () => {
			const res = await getCacheInfoFn();
			return res?.ok ? res.data : null;
		},
		staleTime: SETTINGS_CACHE_STALE_MS,
		gcTime: 1000 * 60 * 30,
	});
}

export function marketplaceSettingsQueryOptions() {
	return queryOptions({
		queryKey: settingsQueryKeys.marketplaceSettings,
		queryFn: () => getMarketplaceSettings(),
		staleTime: SETTINGS_STATIC_STALE_MS,
		gcTime: 1000 * 60 * 30,
	});
}

export function marketplaceReposQueryOptions() {
	return queryOptions({
		queryKey: settingsQueryKeys.marketplaceRepos,
		queryFn: () => listMarketplaceRepos(),
		staleTime: SETTINGS_STATIC_STALE_MS,
		gcTime: 1000 * 60 * 30,
	});
}

export function apiKeyStatusQueryOptions() {
	return queryOptions<ApiKeyStatus>({
		queryKey: settingsQueryKeys.apiKeyStatus,
		queryFn: () => getPersistedApiKeyStatus(),
		staleTime: SETTINGS_STATIC_STALE_MS,
		gcTime: 1000 * 60 * 30,
	});
}

export function prefetchSettingsChunk() {
	void import("@/routes/settings").catch(() => undefined);
}

export function prefetchCosmeticPacks(queryClient: QueryClient) {
	if (typeof window === "undefined") return;
	if (!getAppearancePreferences().profileCustomizations) return;
	void Promise.allSettled([
		queryClient.prefetchQuery({
			queryKey: ["cosmetic-packs", "decoration"],
			queryFn: () =>
				listCosmeticPacksFn({
					data: { includeDisabled: false, type: "decoration" },
				}),
			staleTime: SETTINGS_STATIC_STALE_MS,
		}),
		queryClient.prefetchQuery({
			queryKey: ["cosmetic-packs", "nameplate"],
			queryFn: () =>
				listCosmeticPacksFn({
					data: { includeDisabled: false, type: "nameplate" },
				}),
			staleTime: SETTINGS_STATIC_STALE_MS,
		}),
	]);
}

/**
 * Warms Settings route chunk, backend preferences, Storage/Cache diagnostics,
 * Marketplace security config, Torrent provider config, API key status, and
 * current updater version so opening Settings & Cache renders on frame 0.
 */
export function prefetchSettingsData(queryClient: QueryClient) {
	if (typeof window === "undefined") return;
	prefetchSettingsChunk();
	void Promise.allSettled([
		loadSettings(),
		resolveCurrentAppVersion(),
		queryClient.prefetchQuery(cacheInfoQueryOptions()),
		queryClient.prefetchQuery(ostCacheStatsQueryOptions()),
		queryClient.prefetchQuery(marketplaceSettingsQueryOptions()),
		queryClient.prefetchQuery(marketplaceReposQueryOptions()),
		queryClient.prefetchQuery({
			queryKey: torrentProviderConfigKey,
			queryFn: () => getTorrentProviderConfigFn(),
			staleTime: 1000 * 60 * 10,
		}),
		queryClient.prefetchQuery(apiKeyStatusQueryOptions()),
	]);
}
