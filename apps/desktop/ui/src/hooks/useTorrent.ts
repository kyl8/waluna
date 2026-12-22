import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { walunaSocket } from "@/lib/waluna-socket";
import {
	getSeedListFn,
	getTorrentDetailsFn,
	getTorrentFilesFn,
	getTorrentPeersFn,
	listActiveDownloadsFn,
	pauseTorrentFn,
	resumeTorrentFn,
	type SeedListResponse,
	startDownloadFn,
	stopDownloadFn,
	type TorrentFilesResponse,
	type TorrentPeersResponse,
	updateOnlyFilesFn,
} from "@/server/torrent";

export function useSeedList() {
	return useQuery<SeedListResponse>({
		queryKey: ["torrent", "seed-list"],
		queryFn: () => getSeedListFn(),
		staleTime: 0,
		refetchInterval: 1500,
		refetchIntervalInBackground: false,
	});
}

export function useActiveDownloads() {
	return useQuery({
		queryKey: ["torrent", "downloads"],
		queryFn: () => listActiveDownloadsFn(),
		refetchInterval: () =>
			walunaSocket.getStatus() === "connected" ? false : 2000,
	});
}

export function useTorrentFiles(id: string | null) {
	return useQuery<TorrentFilesResponse>({
		queryKey: ["torrent", "files", id],
		queryFn: () => getTorrentFilesFn({ data: id ?? "" }),
		enabled: !!id,
		refetchInterval: (query) => {
			const data = query.state.data as TorrentFilesResponse | undefined;
			return data?.ok !== false && data?.pending === true ? 2000 : false;
		},
		staleTime: 0,
	});
}

export function useTorrentDetails(id: string | null) {
	return useQuery({
		queryKey: ["torrent", "details", id],
		queryFn: () => getTorrentDetailsFn({ data: id ?? "" }),
		enabled: !!id,
		refetchInterval: (query) => {
			const data = query.state.data as
				| { ok?: boolean; pending?: boolean }
				| undefined;
			return data?.ok !== false && data?.pending === true ? 1500 : false;
		},
		staleTime: 0,
	});
}

export function useTorrentPeers(id: string | null) {
	return useQuery<TorrentPeersResponse>({
		queryKey: ["torrent", "peers", id],
		queryFn: () => getTorrentPeersFn({ data: id ?? "" }),
		enabled: !!id,
		staleTime: 0,
		refetchInterval: 2000,
		refetchIntervalInBackground: false,
	});
}

export function useStartDownload() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (
			data:
				| { magnet: string; selectFiles?: boolean; operationId?: string }
				| string,
		) => {
			if (typeof data === "string") {
				return startDownloadFn({ data: { magnet: data } });
			}
			return startDownloadFn({ data });
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["torrent"] });
		},
	});
}

export function usePauseDownload() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (id: string) => pauseTorrentFn({ data: id }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["torrent"] });
		},
	});
}

export function useResumeDownload() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (id: string) => resumeTorrentFn({ data: id }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["torrent"] });
		},
	});
}

export function useDeleteDownload() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (id: string) => stopDownloadFn({ data: { id, trash: true } }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["torrent"] });
		},
	});
}

export function useUpdateOnlyTorrentFiles() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({
			id,
			onlyFiles,
			operationId,
		}: {
			id: string;
			onlyFiles: number[];
			operationId?: string;
		}) => updateOnlyFilesFn({ data: { id, onlyFiles, operationId } }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["torrent"] });
		},
	});
}
