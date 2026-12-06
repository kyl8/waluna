import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl, getClientApiUrl } from "./utils";

interface TorrentStats {
	total_uploaded_bytes: number;
	total_downloaded_bytes: number;
	total_upload_speed_mbps: number;
	total_download_speed_mbps: number;
	total_peers_connected: number;
	total_peers_seen: number;
	total_peers_queued: number;
	total_peers_dead: number;
}

interface ConnectivityInfo {
	ipv4: string | null;
	ipv6: string | null;
	has_dht?: boolean;
	has_pex?: boolean;
	has_lpd?: boolean;
	upnp_enabled?: boolean;
	tcp_listen_port?: number | null;
}

export interface TorrentSeedInfo {
	id: number;
	download_id: string;
	name: string;
	state: string;
	progress: number;
	progress_bytes: number;
	total_bytes: number;
	uploaded_bytes: number;
	download_speed_mbps: number;
	upload_speed_mbps: number;
	peers_connected: number;
	peers_seen: number;
	peers_queued: number;
	peers_dead: number;
	finished: boolean;
	is_seeding: boolean;
	eta: string | null;
	error: string | null;
}

interface TorrentInfo extends TorrentSeedInfo {
	downloaded?: number;
	total?: number;
	status?: string;
	download_speed?: number;
	upload_speed?: number;
	uploaded_total?: number;
	peers?: number;
	estimated_seeders?: number;
	estimated_leechers?: number;
	age_secs?: number;
}

export interface TorrentFileInfo {
	name: string;
	path: string;
	size: number;
	index: number;
}

export interface TorrentFilesResponse {
	ok: boolean;
	download_id: string;
	pending?: boolean;
	files: TorrentFileInfo[];
	recommended_file?: TorrentFileInfo | null;
	count: number;
	error?: string;
}

export interface SeedListResponse {
	ok: boolean;
	torrents: TorrentInfo[];
	count: number;
	seeding: number;
	downloading: number;
	stats: TorrentStats;
	connectivity: ConnectivityInfo;
}

export interface TorrentPeersResponse {
	ok: boolean;
	peers: TorrentPeerInfo[];
}

interface TorrentPeerInfo {
	ip: string;
	peer_ip: string;
	is_live: boolean;
	state: string;
	downloaded_bytes: number;
	uploaded_bytes: number;
	connection_time_ms: number;
	errors: number;
}

export interface StartDownloadResponse {
	ok?: boolean;
	download_id?: string;
	id?: string;
	error?: string;
}

export const getSeedListFn = createServerFn({ method: "GET" }).handler(
	async (): Promise<SeedListResponse> => {
		try {
			const res = await fetch(`${getApiUrl()}/torrent/seed`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error getSeedListFn:", err);
			return {
				ok: false,
				torrents: [],
				count: 0,
				seeding: 0,
				downloading: 0,
				stats: {
					total_uploaded_bytes: 0,
					total_downloaded_bytes: 0,
					total_upload_speed_mbps: 0,
					total_download_speed_mbps: 0,
					total_peers_connected: 0,
					total_peers_seen: 0,
					total_peers_queued: 0,
					total_peers_dead: 0,
				},
				connectivity: {
					ipv4: null,
					ipv6: null,
				},
			};
		}
	},
);

export const getDownloadProgressFn = createServerFn({ method: "GET" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }) => {
		try {
			const res = await fetch(
				`${getApiUrl()}/torrent/progress?id=${encodeURIComponent(id)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error getDownloadProgressFn:", err);
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Unknown error",
			};
		}
	});

export const startDownloadFn = createServerFn({ method: "POST" })
	.inputValidator(
		(data: { magnet: string; selectFiles?: boolean; operationId?: string }) =>
			data,
	)
	.handler(async ({ data }): Promise<StartDownloadResponse> => {
		try {
			const res = await fetch(`${getApiUrl()}/torrent/start`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(data.operationId
						? { "x-waluna-operation-id": data.operationId }
						: {}),
				},
				body: JSON.stringify({
					magnet: data.magnet,
					select_files: data.selectFiles ?? false,
				}),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error startDownloadFn:", err);
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Unknown error",
			};
		}
	});

export const stopDownloadFn = createServerFn({ method: "POST" })
	.inputValidator((data: { id: string; trash?: boolean }) => data)
	.handler(async ({ data }) => {
		try {
			const res = await fetch(`${getApiUrl()}/torrent/stop`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					id: data.id,
					trash: data.trash ?? false,
				}),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error stopDownloadFn:", err);
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Unknown error",
			};
		}
	});

export const listActiveDownloadsFn = createServerFn({ method: "GET" }).handler(
	async () => {
		try {
			const res = await fetch(`${getApiUrl()}/torrent/list`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error listActiveDownloadsFn:", err);
			return { ok: false, downloads: [], count: 0 };
		}
	},
);

export const getTorrentFilesFn = createServerFn({ method: "GET" })
	.inputValidator((data: string | { id: string; operationId?: string }) => data)
	.handler(async ({ data }): Promise<TorrentFilesResponse> => {
		const id = typeof data === "string" ? data : data.id;
		const operationId = typeof data === "string" ? undefined : data.operationId;
		try {
			const res = await fetch(
				`${getApiUrl()}/torrent/files/${encodeURIComponent(id)}`,
				{
					headers: operationId
						? { "x-waluna-operation-id": operationId }
						: undefined,
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error getTorrentFilesFn:", err);
			return { ok: false, download_id: id, files: [], count: 0 };
		}
	});

export const getTorrentDetailsFn = createServerFn({ method: "GET" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }) => {
		try {
			const res = await fetch(
				`${getApiUrl()}/torrent/status?id=${encodeURIComponent(id)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error getTorrentDetailsFn:", err);
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Unknown error",
			};
		}
	});

export const getTorrentPeersFn = createServerFn({ method: "GET" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }): Promise<TorrentPeersResponse> => {
		try {
			const res = await fetch(
				`${getApiUrl()}/torrent/peers/${encodeURIComponent(id)}`,
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error getTorrentPeersFn:", err);
			return { ok: false, peers: [] };
		}
	});

export const pauseTorrentFn = createServerFn({ method: "POST" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }) => {
		const res = await fetch(
			`${getApiUrl()}/torrents/${encodeURIComponent(id)}/pause`,
			{ method: "POST" },
		);
		let payload: { ok?: boolean; error?: string } = {};
		try {
			payload = await res.json();
		} catch {}
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	});

export const resumeTorrentFn = createServerFn({ method: "POST" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }) => {
		const res = await fetch(
			`${getApiUrl()}/torrents/${encodeURIComponent(id)}/start`,
			{ method: "POST" },
		);
		let payload: { ok?: boolean; error?: string } = {};
		try {
			payload = await res.json();
		} catch {}
		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}
		return payload;
	});

export const deleteFullCacheFn = createServerFn({ method: "POST" })
	.inputValidator((data: string) => data)
	.handler(async ({ data: id }) => {
		try {
			// This endpoint clears the cache for a specific torrent
			// Mapping to the delete endpoint
			const res = await fetch(
				`${getApiUrl()}/torrents/${encodeURIComponent(id)}/delete`,
				{
					method: "POST",
				},
			);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			return await res.json();
		} catch (err) {
			console.error("Error deleteFullCacheFn:", err);
			return {
				ok: false,
				error: err instanceof Error ? err.message : "Unknown error",
			};
		}
	});

export const updateOnlyFilesFn = createServerFn({ method: "POST" })
	.inputValidator(
		(data: { id: string; onlyFiles: number[]; operationId?: string }) => data,
	)
	.handler(async ({ data }) => {
		const res = await fetch(
			`${getApiUrl()}/torrents/${encodeURIComponent(data.id)}/update_only_files`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(data.operationId
						? { "x-waluna-operation-id": data.operationId }
						: {}),
				},
				body: JSON.stringify({
					only_files: data.onlyFiles,
				}),
			},
		);

		let payload: { ok?: boolean; error?: string } = {};
		try {
			payload = await res.json();
		} catch {}

		if (!res.ok || payload?.ok === false) {
			throw new Error(payload?.error || `HTTP ${res.status}`);
		}

		return payload;
	});

export function getTorrentStreamUrl(
	torrentId: string,
	fileIndex: number,
	base?: string,
): string {
	const api = base || getClientApiUrl() || getApiUrl();
	const encodedId = encodeURIComponent(torrentId);
	return `${api}/torrents/${encodedId}/stream/${fileIndex}`;
}
