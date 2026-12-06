import { useQuery } from "@tanstack/react-query";
import {
	searchTorrentsFn,
	type TorrentSearchInput,
	type TorrentSearchResponse,
} from "@/server/torrent-providers";

export function useTorrentSearch(input: TorrentSearchInput) {
	return useQuery<TorrentSearchResponse>({
		queryKey: ["torrent-provider", "search", input],
		queryFn: () => searchTorrentsFn({ data: input }),
		enabled: input.query.trim().length >= 2,
		staleTime: 1000 * 60 * 2,
	});
}
