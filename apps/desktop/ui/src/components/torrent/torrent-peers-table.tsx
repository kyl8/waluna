import { Globe, Loader2, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTorrentPeers } from "@/hooks/useTorrent";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { TorrentSeedInfo } from "@/server/torrent";
import { getTorrentKey } from "./torrent-workspace-utils";

const geoCache = new Map<string, string | null>();
const geoInFlight = new Map<string, Promise<string | null>>();
const regionNamesCache = new Map<string, Intl.DisplayNames | null>();

function getRegionNames(locale: string): Intl.DisplayNames | null {
	if (regionNamesCache.has(locale)) {
		return regionNamesCache.get(locale) ?? null;
	}
	let instance: Intl.DisplayNames | null = null;
	if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
		try {
			instance = new Intl.DisplayNames([locale], { type: "region" });
		} catch {
			instance = null;
		}
	}
	regionNamesCache.set(locale, instance);
	return instance;
}

function extractRawIp(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.startsWith("[")) {
		const end = trimmed.indexOf("]");
		if (end > 1) return trimmed.slice(1, end);
	}
	const colonCount = (trimmed.match(/:/g) ?? []).length;
	if (colonCount === 1) {
		return trimmed.split(":")[0] ?? trimmed;
	}
	return trimmed;
}

function isPrivateIp(ip: string): boolean {
	if (!ip) return true;
	if (
		ip === "::1" ||
		ip.startsWith("127.") ||
		ip.startsWith("10.") ||
		ip.startsWith("192.168.") ||
		ip.startsWith("169.254.") ||
		ip.toLowerCase().startsWith("fe80:") ||
		ip.toLowerCase().startsWith("fc") ||
		ip.toLowerCase().startsWith("fd")
	) {
		return true;
	}
	const m = /^172\.(\d+)\./.exec(ip);
	if (m) {
		const second = Number(m[1]);
		if (second >= 16 && second <= 31) return true;
	}
	return false;
}

async function resolveCountryCode(ip: string): Promise<string | null> {
	if (geoCache.has(ip)) return geoCache.get(ip) ?? null;
	if (isPrivateIp(ip)) {
		geoCache.set(ip, "LAN");
		return "LAN";
	}
	const existing = geoInFlight.get(ip);
	if (existing) return existing;

	const req = fetch(`https://api.country.is/${encodeURIComponent(ip)}`, {
		signal: AbortSignal.timeout(4000),
	})
		.then(async (res) => {
			if (!res.ok) return null;
			const json = (await res.json()) as { country?: string };
			const code =
				typeof json?.country === "string" && /^[A-Za-z]{2}$/.test(json.country)
					? json.country.toUpperCase()
					: null;
			geoCache.set(ip, code);
			return code;
		})
		.catch(() => {
			geoCache.set(ip, null);
			return null;
		})
		.finally(() => {
			geoInFlight.delete(ip);
		});

	geoInFlight.set(ip, req);
	return req;
}

function usePeerCountries(rawIps: string[]): Record<string, string | null> {
	const uniqueIps = useMemo(() => {
		const set = new Set<string>();
		for (const raw of rawIps) {
			const ip = extractRawIp(raw);
			if (ip) set.add(ip);
		}
		return [...set];
	}, [rawIps]);

	const ipsKey = uniqueIps.join("|");
	const [, setTick] = useState(0);

	useEffect(() => {
		if (!ipsKey) return;
		const list = ipsKey.split("|").filter(Boolean);
		const missing = list.filter((ip) => !geoCache.has(ip));
		if (missing.length === 0) return;

		let active = true;
		const queue = [...missing];
		const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
			while (queue.length > 0 && active) {
				const ip = queue.shift();
				if (!ip) break;
				await resolveCountryCode(ip);
				if (active) setTick((t) => t + 1);
			}
		});
		void Promise.all(workers);
		return () => {
			active = false;
		};
	}, [ipsKey]);

	const map: Record<string, string | null> = {};
	for (const ip of uniqueIps) {
		map[ip] = geoCache.get(ip) ?? null;
	}
	return map;
}

function PeerFlag({ code }: { code: string | null | undefined }) {
	const { t, locale } = useI18n();
	const [broken, setBroken] = useState(false);

	if (!code) {
		return (
			<span
				aria-hidden="true"
				className="inline-flex h-3 w-4 shrink-0 items-center justify-center rounded-[2px] bg-white/[0.06] text-zinc-600"
			>
				<Globe className="size-2.5" />
			</span>
		);
	}

	if (code === "LAN") {
		return (
			<span
				title={t("torrentUi.peers.localNetwork")}
				className="inline-flex h-3.5 shrink-0 items-center rounded bg-white/[0.08] px-1 font-mono text-[8.5px] font-semibold text-zinc-400"
			>
				LAN
			</span>
		);
	}

	const label = (() => {
		try {
			return getRegionNames(locale)?.of(code) || code;
		} catch {
			return code;
		}
	})();

	if (broken) {
		return (
			<span
				title={label}
				className="inline-flex h-3.5 shrink-0 items-center rounded bg-white/[0.08] px-1 font-mono text-[8.5px] font-semibold text-zinc-400"
			>
				{code}
			</span>
		);
	}

	return (
		<img
			src={`https://flagcdn.com/w20/${code.toLowerCase()}.png`}
			srcSet={`https://flagcdn.com/w40/${code.toLowerCase()}.png 2x`}
			alt={label}
			title={label}
			width={16}
			height={12}
			loading="lazy"
			decoding="async"
			onError={() => setBroken(true)}
			className="h-3 w-4 shrink-0 rounded-[2px] object-cover opacity-90"
		/>
	);
}

export function TorrentPeersTable({
	torrent,
}: {
	torrent: TorrentSeedInfo | null;
}) {
	const { t } = useI18n();
	const torrentId = torrent ? getTorrentKey(torrent) : null;
	const { data, isLoading, error } = useTorrentPeers(torrentId);
	const rows = data?.peers ?? [];
	const peerIps = useMemo(() => rows.map((p) => p.peer_ip), [rows]);
	const countries = usePeerCountries(peerIps);

	if (!torrent) {
		return <EmptyState title={t("torrentUi.empty.noSelection")} />;
	}
	if (isLoading && !rows.length) {
		return (
			<div className="flex items-center justify-center gap-2 py-16 text-xs text-zinc-500">
				<Loader2 className="size-4 animate-spin" />
				<span>{t("torrentUi.peers.loading")}</span>
			</div>
		);
	}
	if ((error || data?.ok === false) && !rows.length) {
		return <EmptyState title={t("torrentUi.peers.unavailable")} />;
	}
	if (!rows.length) {
		return <EmptyState title={t("torrentUi.peers.empty")} />;
	}

	return (
		<div className="overflow-hidden rounded-2xl bg-[#101013] p-4 sm:p-5">
			<div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-zinc-500 tabular-nums">
				<p className="truncate text-xs font-medium text-zinc-200">
					{torrent.name}
				</p>
				<div className="flex items-center gap-3">
					<span className="text-zinc-200">
						{t("torrentUi.peers.activeCount", {
							count: torrent.peers_connected,
						})}
					</span>
					<span>
						{t("torrentUi.metrics.seenCount", { count: torrent.peers_seen })}
					</span>
					<span>
						{t("torrentUi.peers.deadCount", {
							count: torrent.peers_dead ?? 0,
						})}
					</span>
					<span
						className="text-zinc-300"
						title={t("torrentUi.peers.totalUploadedTitle")}
					>
						↑ {formatBytes(torrent.uploaded_bytes)}
					</span>
				</div>
			</div>

			<div className="max-h-[480px] space-y-1 overflow-y-auto ep-scrollbar">
				{rows.map((peer, i) => {
					const rawIp = extractRawIp(peer.peer_ip);
					const country = countries[rawIp];
					return (
						<div
							key={`${peer.ip}-${i}`}
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl bg-white/[0.02] px-3.5 py-2.5 text-xs transition-colors hover:bg-white/[0.05]"
						>
							<div className="flex min-w-0 items-center gap-2.5">
								<span
									className={cn(
										"size-1.5 shrink-0 rounded-full",
										peer.is_live ? "bg-zinc-200" : "bg-zinc-600",
									)}
									title={peer.state.replace(/\(|\)/g, "")}
								/>
								<PeerFlag code={country} />
								<span className="truncate font-mono text-[11.5px] text-zinc-200">
									{peer.peer_ip}
								</span>
								<span className="hidden text-[10.5px] text-zinc-500 sm:inline">
									{peer.state.replace(/\(|\)/g, "")}
								</span>
							</div>

							<div className="flex shrink-0 items-center gap-3.5 text-[11px] tabular-nums text-zinc-400">
								<span title={t("torrentUi.peers.downloadedTitle")}>
									↓ {formatBytes(peer.downloaded_bytes)}
								</span>
								{peer.uploaded_bytes > 0 && (
									<span
										className="text-zinc-300"
										title={t("torrentUi.peers.uploadedTitle")}
									>
										↑ {formatBytes(peer.uploaded_bytes)}
									</span>
								)}
								<span className="w-10 text-right text-zinc-500">
									{(peer.connection_time_ms / 1000).toFixed(0)}s
								</span>
								{peer.errors > 0 && (
									<span className="rounded bg-red-500/12 px-1.5 py-0.5 text-[10px] text-red-300">
										{t("torrentUi.peers.errorsCount", { count: peer.errors })}
									</span>
								)}
							</div>
						</div>
					);
				})}
			</div>
		</div>
	);
}

function EmptyState({ title }: { title: string }) {
	return (
		<div className="flex flex-col items-center justify-center rounded-2xl bg-[#101013] px-6 py-16 text-center">
			<Users className="mb-2.5 size-6 text-zinc-600" />
			<p className="text-xs font-medium text-zinc-500">{title}</p>
		</div>
	);
}
