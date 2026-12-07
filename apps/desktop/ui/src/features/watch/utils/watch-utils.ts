import RakunParser from "@lowlighter/rakun";
import type { ParsedTorrentTitle } from "../types/watch-types";

export function parseTorrentTitle(rawTitle: string): ParsedTorrentTitle {
	try {
		const parsed = RakunParser.parse(rawTitle);

		return {
			title:
				parsed.name ||
				rawTitle
					.replace(/\.[^.]+$/, "")
					.replace(/[_.]+/g, " ")
					.trim(),
			seasonNumber: parsed.season ? Number(parsed.season.split("-")[0]) : null,
			episodeNumber: parsed.episode
				? Number(parsed.episode.split("-")[0])
				: null,
			resolution: parsed.resolution || null,
			codecs: parsed.codecs || null,
			subber: parsed.subber || null,
		};
	} catch {
		return {
			title: rawTitle
				.replace(/\.[^.]+$/, "")
				.replace(/[_.]+/g, " ")
				.trim(),
			seasonNumber: null,
			episodeNumber: null,
			resolution: null,
			codecs: null,
			subber: null,
		};
	}
}

export function decodeRouteId(routeId: string): string {
	try {
		return decodeURIComponent(routeId);
	} catch {
		return routeId;
	}
}

function isMagnetIdentifier(value: string): boolean {
	return /^magnet:\?/i.test(value);
}

export function isLikelyTorrentIdentifier(value: string): boolean {
	const normalized = String(value || "").trim();
	if (!normalized) return false;
	if (isMagnetIdentifier(normalized)) return true;
	if (/^[a-f0-9]{40}$/i.test(normalized)) return true;
	if (/^dl_\d+$/i.test(normalized)) return true;
	return false;
}

export function parseQualityHeight(label: string): number {
	const normalized = String(label || "")
		.toUpperCase()
		.trim();
	const numeric = Number(normalized.replace(/\D/g, ""));
	if (Number.isFinite(numeric) && numeric > 0) return numeric;
	if (normalized === "F-HD" || normalized === "FHD" || normalized === "FULLHD")
		return 1080;
	if (normalized === "HD") return 720;
	if (normalized === "SD") return 480;
	return 360;
}
