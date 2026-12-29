import RakunParser from "@lowlighter/rakun";
import { t } from "@/lib/i18n";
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

const CONTAINER_ONLY_QUALITY_RE =
	/^(MKV|MP4|WEBM|AVI|TS|M4V|MOV|FLV|WMV|HLS|M3U8|DIRECT|PROXY|AUTO|DEFAULT)$/i;

export function isContainerOnlyQuality(label: string): boolean {
	return CONTAINER_ONLY_QUALITY_RE.test(String(label || "").trim());
}

export function parseQualityHeight(label: string): number {
	const normalized = String(label || "")
		.toUpperCase()
		.trim();
	if (!normalized || isContainerOnlyQuality(normalized)) return 0;
	const explicitP = /\b(\d{3,4})P\b/.exec(normalized);
	if (explicitP) {
		const parsed = Number(explicitP[1]);
		if (Number.isFinite(parsed) && parsed >= 144 && parsed <= 4320) {
			return parsed;
		}
	}
	if (/\b(4K|UHD)\b/.test(normalized)) return 2160;
	if (/\b(2K|QHD)\b/.test(normalized)) return 1440;
	if (/\b(F-HD|FHD|FULL\s*HD)\b/.test(normalized)) return 1080;
	if (/\bHD\b/.test(normalized)) return 720;
	if (/\bSD\b/.test(normalized)) return 480;
	const standalone = /^(\d{3,4})$/.exec(normalized);
	if (standalone) {
		const parsed = Number(standalone[1]);
		if (Number.isFinite(parsed) && parsed >= 144 && parsed <= 4320) {
			return parsed;
		}
	}
	return 0;
}

export function formatQualityLabel(height: number, fallback?: string): string {
	if (Number.isFinite(height) && height >= 2000) return `4K (${height}p)`;
	if (Number.isFinite(height) && height >= 1300) return `2K (${height}p)`;
	if (Number.isFinite(height) && height > 0) return `${height}p`;
	const clean = String(fallback || "").trim();
	return clean && !isContainerOnlyQuality(clean)
		? clean
		: t("player.settings.auto");
}
