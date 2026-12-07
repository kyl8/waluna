import type { LibraryAnime, LibraryHistoryEntry } from "@/server/library";
import type { HistoryCardItem } from "../types/library.types";

export function buildUndoPayload(item: LibraryAnime | LibraryHistoryEntry) {
	return {
		anilistId: item.anilistId,
		title: item.title,
		poster: item.poster,
		banner: item.banner,
		totalEpisodes: "totalEpisodes" in item ? item.totalEpisodes : undefined,
		sourceId: item.sourceId,
		status: "status" in item ? item.status : "watching",
		favorite: "favorite" in item ? item.favorite : false,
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
					? (item as LibraryAnime).progress.sourceEpisode
					: undefined,
		ep: getWatchEpisode(item),
	};
}

export function mergeHistoryItems(
	continueItems: LibraryAnime[],
	historyItems: LibraryHistoryEntry[],
): HistoryCardItem[] {
	const seen = new Set<string>();
	const items: HistoryCardItem[] = [];
	for (const item of continueItems) {
		const key = historyItemKey(item);
		seen.add(key);
		items.push(item);
	}
	for (const item of historyItems) {
		const key = historyItemKey(item);
		if (seen.has(key)) continue;
		seen.add(key);
		items.push(item);
	}
	return items;
}

function historyItemKey(item: HistoryCardItem) {
	const episode = getWatchEpisode(item);
	const normalized = Number.isFinite(episode)
		? episode.toFixed(3)
		: String(episode);
	return `${item.anilistId}:${normalized}`;
}

function getWatchEpisode(item: LibraryAnime | LibraryHistoryEntry) {
	if ("progress" in item) return item.progress.currentEpisode || 1;
	return item.episodeNumber || 1;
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
	const current = Number(item.progress.currentTime ?? 0);
	const duration = Number(item.progress.duration ?? 0);
	if (!Number.isFinite(current) || !Number.isFinite(duration) || duration <= 0)
		return 0;
	return Math.max(0, Math.min(100, (current / duration) * 100));
}

export function secondaryLine(item: LibraryAnime) {
	const pieces = [];
	if (item.progress.currentEpisode) {
		pieces.push(
			getEpisodeLabel(item.progress.episodeTitle, item.progress.currentEpisode),
		);
	}
	if (item.status === "completed") pieces.push("Concluído");
	else if (item.status === "planned") pieces.push("Planejado");
	else if (item.favorite) pieces.push("Favorito");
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
	if (status === "completed") return "Concluído";
	if (status === "paused") return "Pausado";
	if (status === "dropped") return "Abandonado";
	if (status === "favorite") return "Favorito";
	return "Assistindo";
}

function formatEpisodeNumber(value: number) {
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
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

function startOfLocalDay(date: Date) {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
