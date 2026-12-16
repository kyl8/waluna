import {
	AlertCircle,
	ArrowUp,
	CheckCircle2,
	Loader2,
	Pause,
} from "lucide-react";
import type { TorrentSeedInfo } from "@/server/torrent";
import type { TorrentStateConfig } from "./torrent-card.types";

export function isTorrentPaused(torrent: TorrentSeedInfo): boolean {
	return torrent.state.toLowerCase().includes("paused");
}

export function getTorrentStateConfig(
	torrent: TorrentSeedInfo,
): TorrentStateConfig {
	if (torrent.error)
		return {
			icon: AlertCircle,
			color: "text-red-300",
			bg: "border-red-400/20 bg-red-400/10",
			label: "Erro",
			barColor: "bg-zinc-100",
		};
	if (isTorrentPaused(torrent))
		return {
			icon: Pause,
			color: "text-zinc-300",
			bg: "border-zinc-700/60 bg-zinc-900",
			label: "Pausado",
			barColor: "bg-zinc-500",
		};
	if (torrent.selecting_files)
		return {
			icon: Loader2,
			color: "text-zinc-300",
			bg: "border-zinc-700/60 bg-zinc-900",
			label: "Selecionar arquivo",
			barColor: "bg-zinc-500",
		};
	if (torrent.is_seeding)
		return {
			icon: ArrowUp,
			color: "text-zinc-100",
			bg: "border-zinc-700/60 bg-zinc-800/80",
			label: "Seeding",
			barColor: "bg-zinc-100",
		};
	if (torrent.finished)
		return {
			icon: CheckCircle2,
			color: "text-zinc-100",
			bg: "border-zinc-700/60 bg-zinc-800/80",
			label: "Completo",
			barColor: "bg-zinc-100",
		};
	return {
		icon: Loader2,
		color: "text-zinc-100",
		bg: "border-zinc-700/60 bg-zinc-800/80",
		label: "Baixando",
		barColor: "bg-zinc-100",
	};
}
