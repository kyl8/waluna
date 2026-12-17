import type {
	LibraryAnime,
	LibraryHistoryEntry,
	LibraryStats,
} from "@/server/library";
import type { HistoryCardItem } from "../types/library.types";

export function buildUndoPayload(item: LibraryAnime | LibraryHistoryEntry) {
	return {
		anilistId: item.anilistId,
		malId: item.malId,
		title: item.title,
		poster: item.poster,
		banner: item.banner,
		totalEpisodes: "totalEpisodes" in item ? item.totalEpisodes : undefined,
		sourceId: item.sourceId,
		status: "status" in item ? item.status : ("watching" as const),
		favorite: "favorite" in item ? item.favorite : false,
		score: "score" in item ? item.score : undefined,
		episodesWatched:
			"episodesWatched" in item ? item.episodesWatched : undefined,
		rewatchCount: "rewatchCount" in item ? item.rewatchCount : undefined,
		notes: "notes" in item ? item.notes : undefined,
		startedAt: "startedAt" in item ? item.startedAt : undefined,
		completedAt: "completedAt" in item ? item.completedAt : undefined,
	};
}

export function buildWatchSearch(item: LibraryAnime | LibraryHistoryEntry) {
	return {
		type: "anime" as const,
		name: item.title,
		animeId: String(item.anilistId),
		animeTitle: item.title,
		source: item.sourceId,
		sourceEpisode:
			"sourceEpisode" in item
				? item.sourceEpisode
				: "progress" in item
					? item.progress.sourceEpisode
					: undefined,
		ep: getWatchEpisode(item),
	};
}

export function getWatchEpisode(item: LibraryAnime | LibraryHistoryEntry) {
	if ("progress" in item) {
		const lastPos =
			item.lastPositionMs ?? Math.round((item.progress.currentTime ?? 0) * 1000);
		const watched = getEpisodesWatched(item);
		const current = item.currentEpisode || item.progress.currentEpisode || 0;
		if (lastPos > 0 && current > 0) return current;
		if (watched > 0) {
			if (!item.totalEpisodes || watched < item.totalEpisodes) {
				return watched + 1;
			}
			return watched;
		}
		return current || 1;
	}
	return item.episodeNumber || 1;
}

export function getEpisodesWatched(item: LibraryAnime): number {
	if (typeof item.episodesWatched === "number" && item.episodesWatched >= 0) {
		return item.episodesWatched;
	}
	return item.progress?.watchedEpisodes?.length ?? 0;
}

export interface LibraryCardProgressInfo {
	hasActivePlayback: boolean;
	currentEpisode: number;
	episodesWatched: number;
	totalEpisodes?: number;
	episodePercent: number | null;
	compactLabel: string;
	listPrimaryLabel: string;
	watchedCountLabel: string;
}

export function getLibraryCardProgressInfo(
	item: LibraryAnime,
): LibraryCardProgressInfo {
	const episodesWatched = getEpisodesWatched(item);
	const totalEpisodes =
		item.totalEpisodes && item.totalEpisodes > 0
			? item.totalEpisodes
			: undefined;
	const currentEpisode =
		item.currentEpisode || item.progress.currentEpisode || 0;
	const lastPosMs =
		item.lastPositionMs ?? Math.round((item.progress.currentTime ?? 0) * 1000);
	const durationMs =
		item.durationMs ?? Math.round((item.progress.duration ?? 0) * 1000);
	const episodePercent =
		lastPosMs > 0 && durationMs > 0
			? Math.max(0, Math.min(100, Math.round((lastPosMs / durationMs) * 100)))
			: null;
	const hasActivePlayback =
		currentEpisode > 0 &&
		!item.progress.completed &&
		(lastPosMs > 0 ||
			(item.status === "watching" && currentEpisode > episodesWatched));

	const watchedCountLabel = totalEpisodes
		? `${episodesWatched}/${totalEpisodes} vistos`
		: `${episodesWatched} ${episodesWatched === 1 ? "visto" : "vistos"}`;

	if (hasActivePlayback) {
		const epLabel = `Ep. ${formatEpisodeNumber(currentEpisode)}`;
		const compactLabel =
			episodePercent !== null
				? `${epLabel} · ${episodePercent}%`
				: totalEpisodes
					? `${epLabel} / ${totalEpisodes}`
					: epLabel;
		const listPrimaryLabel =
			episodePercent !== null
				? `Assistindo ${epLabel} (${episodePercent}%)`
				: `Assistindo ${epLabel}`;
		return {
			hasActivePlayback: true,
			currentEpisode,
			episodesWatched,
			totalEpisodes,
			episodePercent,
			compactLabel,
			listPrimaryLabel,
			watchedCountLabel,
		};
	}

	return {
		hasActivePlayback: false,
		currentEpisode,
		episodesWatched,
		totalEpisodes,
		episodePercent,
		compactLabel: watchedCountLabel,
		listPrimaryLabel: watchedCountLabel,
		watchedCountLabel,
	};
}

export function getEpisodeCounterLabel(item: LibraryAnime): string {
	return getLibraryCardProgressInfo(item).compactLabel;
}

export function getWatchEpisodeNumberLabel(
	item: LibraryAnime | LibraryHistoryEntry,
) {
	return `EP ${formatEpisodeNumber(getWatchEpisode(item))}`;
}

export function getHistoryHeroAction(item: HistoryCardItem) {
	return "progress" in item ? "Continuar" : "Reassistir";
}

export function getProgressPercent(item: LibraryAnime) {
	const lastPos = item.lastPositionMs ?? 0;
	const durMs = item.durationMs ?? 0;
	if (lastPos > 0 && durMs > 0) {
		return Math.max(0, Math.min(100, (lastPos / durMs) * 100));
	}
	const watched = getEpisodesWatched(item);
	if (item.totalEpisodes && item.totalEpisodes > 0 && watched > 0) {
		return Math.max(0, Math.min(100, (watched / item.totalEpisodes) * 100));
	}
	const current = Number(item.progress.currentTime ?? 0);
	const duration = Number(item.progress.duration ?? 0);
	if (!Number.isFinite(current) || !Number.isFinite(duration) || duration <= 0)
		return 0;
	return Math.max(0, Math.min(100, (current / duration) * 100));
}

export function secondaryLine(item: LibraryAnime) {
	const pieces: string[] = [];
	const currentEp = item.currentEpisode || item.progress.currentEpisode;
	if (currentEp) {
		pieces.push(getEpisodeLabel(item.progress.episodeTitle, currentEp));
	}
	if (item.status === "completed") pieces.push("Concluído");
	else if (item.status === "planned") pieces.push("Planejado");
	else if (item.status === "paused") pieces.push("Pausado");
	else if (item.status === "dropped") pieces.push("Dropado");
	const progress = getProgressPercent(item);
	if (progress > 0 && progress < 100) pieces.push(`${Math.round(progress)}%`);
	return pieces.join(" · ") || statusLabel(item.status);
}

export function historyEpisodeLine(item: LibraryHistoryEntry) {
	return getEpisodeLabel(item.episodeTitle, item.episodeNumber);
}

function getEpisodeLabel(title: string | undefined, episodeNumber: number) {
	const cleaned = title?.trim();
	if (cleaned && isUsefulEpisodeTitle(cleaned, episodeNumber)) return cleaned;
	return `Episódio ${formatEpisodeNumber(episodeNumber)}`;
}

function isUsefulEpisodeTitle(title: string, episodeNumber: number) {
	if (/[\u3040-\u30ff\u3400-\u9fff]/u.test(title)) return false;
	if (/^unknown$/i.test(title) || /^no title$/i.test(title)) return false;
	const escaped = String(episodeNumber).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return !new RegExp(`^(ep\\.?|episode|epis[oó]dio)\\s*${escaped}$`, "i").test(
		title,
	);
}

export function statusLabel(status: LibraryAnime["status"]) {
	if (status === "planned") return "Planejado";
	if (status === "completed") return "Completo";
	if (status === "paused") return "Pausado";
	if (status === "dropped") return "Dropado";
	if (status === "favorite") return "Favorito";
	return "Assistindo";
}

export function formatEpisodeNumber(value: number) {
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function formatScore(score: number | undefined): string {
	if (!score || !Number.isFinite(score) || score <= 0) return "";
	return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

export function formatHeroStatsLine(stats: LibraryStats | undefined): string {
	if (!stats || stats.totalAnime <= 0) return "";
	const obras = `${stats.totalAnime} ${stats.totalAnime === 1 ? "obra" : "obras"}`;
	const eps = `${stats.totalEpisodes} eps`;
	const days = `${stats.daysWatched.toFixed(1).replace(".", ",")} dias`;
	const parts = [obras, eps, days];
	if (stats.meanScore > 0) {
		parts.push(`★ ${stats.meanScore.toFixed(1)}`);
	}
	return parts.join(" · ");
}

export function formatDate(value: number) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	const dayMs = 24 * 60 * 60 * 1000;
	const dayDiff = Math.round(
		(startOfLocalDay(new Date()).getTime() - startOfLocalDay(date).getTime()) /
			dayMs,
	);
	if (dayDiff === 0) return "Hoje";
	if (dayDiff === 1) return "Ontem";
	return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

export function formatTime(value: number) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return date.toLocaleTimeString("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
	});
}

export interface HistoryDateGroup {
	key: string;
	label: string;
	items: LibraryHistoryEntry[];
}

export function groupHistoryByDate(
	items: LibraryHistoryEntry[],
): HistoryDateGroup[] {
	const groups = new Map<string, HistoryDateGroup>();
	for (const item of items) {
		const date = new Date(item.watchedAt);
		const key = Number.isNaN(date.getTime())
			? "unknown"
			: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
		const existing = groups.get(key);
		if (existing) {
			existing.items.push(item);
		} else {
			groups.set(key, {
				key,
				label: formatDate(item.watchedAt) || "Recente",
				items: [item],
			});
		}
	}
	return Array.from(groups.values());
}

export function epochMsToDateInput(value: number | undefined): string {
	if (!value || !Number.isFinite(value) || value <= 0) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	const year = date.getUTCFullYear();
	const month = String(date.getUTCMonth() + 1).padStart(2, "0");
	const day = String(date.getUTCDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export function dateInputToEpochMs(value: string): number | null {
	const trimmed = value.trim();
	if (!trimmed) return null;
	const ms = Date.parse(`${trimmed}T00:00:00Z`);
	return Number.isFinite(ms) ? ms : null;
}

function startOfLocalDay(date: Date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
