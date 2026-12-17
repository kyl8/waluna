import { queryOptions, useQuery } from "@tanstack/react-query";
import {
	getTorrentProviderConfigFn,
	type TorrentProviderConfig,
} from "@/server/torrent-providers";

export const torrentProviderConfigKey = ["torrent-provider", "config"] as const;

function torrentProviderConfigOptions() {
	return queryOptions<TorrentProviderConfig>({
		queryKey: torrentProviderConfigKey,
		queryFn: () => getTorrentProviderConfigFn(),
		staleTime: 1000 * 60 * 10,
		gcTime: 1000 * 60 * 60,
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	});
}

export function useTorrentProviderConfig() {
	return useQuery(torrentProviderConfigOptions());
}
