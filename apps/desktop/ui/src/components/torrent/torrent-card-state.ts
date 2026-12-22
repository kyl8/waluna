import {
	AlertCircle,
	ArrowUp,
	CheckCircle2,
	Loader2,
	Pause,
} from "lucide-react";
import type { TorrentSeedInfo } from "@/server/torrent";
import type { TorrentStateConfig } from "./torrent-card.types";

export const RECOMMENDED_SEED_RATIO = 2;

export function isTorrentPaused(torrent: TorrentSeedInfo): boolean {
	return torrent.state.toLowerCase().includes("paused");
}

export function getSeedRatio(torrent: TorrentSeedInfo): number {
	const base =
		torrent.progress_bytes > 0 ? torrent.progress_bytes : torrent.total_bytes;
	if (!base || base <= 0) return 0;
	return Math.max(0, torrent.uploaded_bytes / base);
}

export function getTorrentStateConfig(
	torrent: TorrentSeedInfo,
): TorrentStateConfig {
	if (torrent.error)
		return {
			icon: AlertCircle,
			color: "text-red-300",
			bg: "bg-red-500/12",
			label: "Erro",
			barColor: "bg-red-400/80",
			spin: false,
		};
	if (isTorrentPaused(torrent))
		return {
			icon: Pause,
			color: "text-zinc-400",
			bg: "bg-white/[0.05]",
			label: torrent.finished ? "Seed pausado" : "Pausado",
			barColor: "bg-zinc-600",
			spin: false,
		};
	if (torrent.selecting_files)
		return {
			icon: Loader2,
			color: "text-zinc-300",
			bg: "bg-white/[0.06]",
			label: "Escolher arquivo",
			barColor: "bg-zinc-500",
			spin: true,
		};
	if (torrent.is_seeding)
		return {
			icon: ArrowUp,
			color: "text-zinc-100",
			bg: "bg-white/[0.09]",
			label: "Seedando",
			barColor: "bg-zinc-200",
			spin: false,
		};
	if (torrent.finished)
		return {
			icon: CheckCircle2,
			color: "text-zinc-100",
			bg: "bg-white/[0.08]",
			label: "Concluído",
			barColor: "bg-zinc-200",
			spin: false,
		};
	return {
		icon: Loader2,
		color: "text-zinc-100",
		bg: "bg-white/[0.08]",
		label: "Baixando",
		barColor: "bg-zinc-200",
		spin: true,
	};
}
