import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import type { ProfileStats, UserProfile } from "@/server/profiles";
import { getClientApiUrl } from "@/server/utils";
import { resolveProfileMediaUrl } from "./profile-avatar-view";

export interface WrappedFavoriteItem {
	id: string;
	title: string;
	coverUrl?: string;
	logo?: string;
}

export const WRAPPED_CARD_WIDTH = 1200;
export const WRAPPED_CARD_HEIGHT = 630;
export const WRAPPED_GIF_DURATION_SECONDS = 2.4;
export const WRAPPED_GIF_FPS = 10;

const FONT_STACK =
	'"Inter", "Geist", system-ui, -apple-system, "Segoe UI", sans-serif';
const BANNER_HEIGHT = 368;
const PAD = 48;
const RIGHT_COL_W = 688;
const RIGHT_X = WRAPPED_CARD_WIDTH - PAD - RIGHT_COL_W;
const LEFT_W = RIGHT_X - 24 - PAD;
const HEADER_AVATAR_SIZE = 96;
const HEADER_AVATAR_X = PAD;
const HEADER_AVATAR_Y = 38;
const HEADER_TEXT_X = HEADER_AVATAR_X + HEADER_AVATAR_SIZE + 22;
const DIVIDER_Y = 156;
const MAIN_Y = 176;
const KPI_GAP_X = 10;
const KPI_GAP_Y = 10;
const KPI_CARD_H = 76;
const KPI_CARD_W = Math.floor((LEFT_W - KPI_GAP_X * 2) / 3);
const CHARTS_Y = 352;
const CHARTS_H = 204;
const CHARTS_GAP = 12;
const SCORE_CHART_W = 220;
const TOD_CHART_W = LEFT_W - SCORE_CHART_W - CHARTS_GAP;
const FAV_Y = 200;
const FAV_W = 128;
const FAV_H = 192;
const FAV_GAP = 12;
const FAV_LOGO_TOP = FAV_Y + FAV_H + 12;
const FAV_LOGO_H = 44;
const GENRE_LABEL_Y = 476;
const GENRE_PILL_Y = 488;
const FOOTER_DIVIDER_Y = 566;

const PERIOD_LABELS: Record<string, string> = {
	dawn: "Madrugada",
	morning: "Manhã",
	afternoon: "Tarde",
	night: "Noite",
};

type Rgb = [number, number, number];

export interface WrappedCardAssets {
	avatar: HTMLImageElement | null;
	banner: HTMLImageElement | null;
	brandLogo: HTMLImageElement | null;
	covers: Array<HTMLImageElement | null>;
	logos: Array<HTMLImageElement | null>;
}

export interface WrappedCardRenderer {
	width: number;
	height: number;
	drawFrame(ctx: CanvasRenderingContext2D, timeSeconds: number): void;
}

function resolveCardImageSource(source?: string | null): string | undefined {
	const resolved = resolveProfileMediaUrl(source);
	if (!resolved) return undefined;
	if (!/^https?:\/\//i.test(resolved)) return resolved;
	if (resolved.startsWith(getClientApiUrl())) return resolved;
	return toWalunaImageUrl(resolved);
}

function loadImageElement(
	src: string,
	crossOrigin: boolean,
): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image();
		if (crossOrigin) img.crossOrigin = "anonymous";
		img.decoding = "async";
		img.onload = () => resolve(img);
		img.onerror = () => resolve(null);
		img.src = src;
	});
}

async function loadCanvasImage(
	src: string | undefined,
	objectUrls: string[],
): Promise<HTMLImageElement | null> {
	if (!src) return null;
	// Fetch into a blob URL so the canvas stays untainted even when the
	// upstream host does not send usable CORS headers inside the desktop WebView.
	try {
		const response = await fetch(src, {
			mode: "cors",
			credentials: "omit",
			cache: "force-cache",
		});
		if (response.ok) {
			const blob = await response.blob();
			const objectUrl = URL.createObjectURL(blob);
			objectUrls.push(objectUrl);
			const img = await loadImageElement(objectUrl, false);
			if (img) return img;
		}
	} catch {
		// Fall back to a CORS-enabled image element below.
	}
	return loadImageElement(src, true);
}

export function revokeObjectUrls(objectUrls: string[]) {
	for (const objectUrl of objectUrls) {
		URL.revokeObjectURL(objectUrl);
	}
}

export async function loadWrappedCardAssets(
	profile: UserProfile,
	favorites: WrappedFavoriteItem[],
) {
	const objectUrls: string[] = [];
	const favoriteItems = favorites.slice(0, 5);
	const avatarSource =
		profile.avatar && !profile.avatar.startsWith("waluna://avatar/")
			? profile.avatar
			: undefined;

	const [avatar, banner, brandLogo, ...rest] = await Promise.all([
		loadCanvasImage(resolveCardImageSource(avatarSource), objectUrls),
		loadCanvasImage(resolveCardImageSource(profile.banner), objectUrls),
		loadCanvasImage("/brand/logo.svg", objectUrls),
		...favoriteItems.map((item) =>
			loadCanvasImage(resolveCardImageSource(item.coverUrl), objectUrls),
		),
		...favoriteItems.map((item) =>
			loadCanvasImage(resolveCardImageSource(item.logo), objectUrls),
		),
	]);

	const count = favoriteItems.length;
	const assets: WrappedCardAssets = {
		avatar,
		banner,
		brandLogo,
		covers: rest.slice(0, count),
		logos: rest.slice(count, count * 2),
	};

	return {
		assets,
		objectUrls,
		revoke: () => revokeObjectUrls(objectUrls),
	};
}

function resolveAccentRgb(color: string | undefined): Rgb {
	const fallback: Rgb = [125, 167, 255];
	const raw = color?.trim();
	if (!raw || typeof document === "undefined") return fallback;
	const probe = document.createElement("canvas");
	probe.width = 1;
	probe.height = 1;
	const ctx = probe.getContext("2d", { willReadFrequently: true });
	if (!ctx) return fallback;
	const sentinel = "#010203";
	ctx.fillStyle = sentinel;
	ctx.fillStyle = raw;
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
	if (a === 0) return fallback;
	if (r === 1 && g === 2 && b === 3) return fallback;
	return [r, g, b];
}

function rgb(color: Rgb) {
	return `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
}

function rgba(color: Rgb, alpha: number) {
	return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function drawRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}

function drawTopRoundedRect(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	r: number,
) {
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x, y + h);
	ctx.lineTo(x, y + radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.lineTo(x + w, y + h);
	ctx.closePath();
}

function drawCoverImage(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	x: number,
	y: number,
	w: number,
	h: number,
) {
	const iw = img.naturalWidth || img.width || w;
	const ih = img.naturalHeight || img.height || h;
	if (!iw || !ih) return;
	const scale = Math.max(w / iw, h / ih);
	const dw = iw * scale;
	const dh = ih * scale;
	ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawContainImage(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	cx: number,
	cy: number,
	maxW: number,
	maxH: number,
) {
	const iw = img.naturalWidth || img.width || 0;
	const ih = img.naturalHeight || img.height || 0;
	if (!iw || !ih) return;
	const scale = Math.min(maxW / iw, maxH / ih);
	const dw = iw * scale;
	const dh = ih * scale;
	ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
}

function fitText(
	ctx: CanvasRenderingContext2D,
	text: string,
	maxWidth: number,
) {
	if (ctx.measureText(text).width <= maxWidth) return text;
	let end = text.length;
	while (end > 0) {
		const candidate = `${text.slice(0, end)}…`;
		if (ctx.measureText(candidate).width <= maxWidth) return candidate;
		end -= 1;
	}
	return "…";
}

function wrapText(
	ctx: CanvasRenderingContext2D,
	text: string,
	maxWidth: number,
	maxLines: number,
) {
	const words = text.trim().split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let index = 0;
	while (index < words.length && lines.length < maxLines) {
		let line = words[index] ?? "";
		index += 1;
		while (index < words.length) {
			const candidate = `${line} ${words[index]}`;
			if (ctx.measureText(candidate).width <= maxWidth) {
				line = candidate;
				index += 1;
			} else {
				break;
			}
		}
		lines.push(line);
	}
	if (lines.length > 0) {
		const lastIndex = lines.length - 1;
		const lastLine = lines[lastIndex] ?? "";
		lines[lastIndex] =
			index < words.length
				? fitText(ctx, `${lastLine}…`, maxWidth)
				: fitText(ctx, lastLine, maxWidth);
	}
	return lines;
}

function getInitials(name: string) {
	const initials = name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase())
		.join("");
	return initials || "W";
}

function formatNumber(value: number, fractionDigits = 0) {
	return new Intl.NumberFormat("pt-BR", {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
	}).format(value);
}

function createLayer() {
	const canvas = document.createElement("canvas");
	canvas.width = WRAPPED_CARD_WIDTH;
	canvas.height = WRAPPED_CARD_HEIGHT;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas 2D indisponível");
	return { canvas, ctx };
}

function drawAvatar(
	ctx: CanvasRenderingContext2D,
	assets: WrappedCardAssets,
	profile: UserProfile,
	accent: Rgb,
) {
	const cx = HEADER_AVATAR_X + HEADER_AVATAR_SIZE / 2;
	const cy = HEADER_AVATAR_Y + HEADER_AVATAR_SIZE / 2;
	const radius = HEADER_AVATAR_SIZE / 2;

	ctx.save();
	ctx.beginPath();
	ctx.arc(cx, cy, radius, 0, Math.PI * 2);
	ctx.closePath();
	ctx.clip();
	if (assets.avatar) {
		drawCoverImage(
			ctx,
			assets.avatar,
			HEADER_AVATAR_X,
			HEADER_AVATAR_Y,
			HEADER_AVATAR_SIZE,
			HEADER_AVATAR_SIZE,
		);
	} else {
		const gradient = ctx.createLinearGradient(
			HEADER_AVATAR_X,
			HEADER_AVATAR_Y,
			HEADER_AVATAR_X + HEADER_AVATAR_SIZE,
			HEADER_AVATAR_Y + HEADER_AVATAR_SIZE,
		);
		gradient.addColorStop(0, rgba(accent, 0.9));
		gradient.addColorStop(1, "#18181b");
		ctx.fillStyle = gradient;
		ctx.fillRect(
			HEADER_AVATAR_X,
			HEADER_AVATAR_Y,
			HEADER_AVATAR_SIZE,
			HEADER_AVATAR_SIZE,
		);
		ctx.fillStyle = "rgba(9,9,11,0.35)";
		ctx.fillRect(
			HEADER_AVATAR_X,
			HEADER_AVATAR_Y,
			HEADER_AVATAR_SIZE,
			HEADER_AVATAR_SIZE,
		);
		ctx.fillStyle = "#fafafa";
		ctx.font = `700 ${Math.round(HEADER_AVATAR_SIZE * 0.32)}px ${FONT_STACK}`;
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(getInitials(profile.name), cx, cy + 2);
	}
	ctx.restore();
}

function drawHeader(
	ctx: CanvasRenderingContext2D,
	assets: WrappedCardAssets,
	profile: UserProfile,
	accent: Rgb,
) {
	drawAvatar(ctx, assets, profile, accent);

	const logoX = WRAPPED_CARD_WIDTH - PAD - 210;
	if (assets.brandLogo) {
		const logoH = 84;
		const ratio =
			(assets.brandLogo.naturalWidth || 686) /
			Math.max(1, assets.brandLogo.naturalHeight || 274);
		const logoW = Math.min(220, logoH * ratio);
		ctx.save();
		ctx.shadowColor = "rgba(0,0,0,0.55)";
		ctx.shadowBlur = 18;
		ctx.shadowOffsetY = 4;
		ctx.globalAlpha = 0.98;
		ctx.drawImage(
			assets.brandLogo,
			WRAPPED_CARD_WIDTH - PAD - logoW,
			28,
			logoW,
			logoH,
		);
		ctx.restore();
	} else {
		ctx.save();
		ctx.fillStyle = "#fafafa";
		ctx.font = `800 38px ${FONT_STACK}`;
		ctx.textAlign = "right";
		ctx.textBaseline = "alphabetic";
		ctx.shadowColor = "rgba(0,0,0,0.55)";
		ctx.shadowBlur = 14;
		ctx.fillText("waluna", logoX + 210, 92);
		ctx.restore();
	}

	const maxTextW = WRAPPED_CARD_WIDTH - PAD - 210 - 24 - HEADER_TEXT_X;
	ctx.save();
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.shadowColor = "rgba(0,0,0,0.6)";
	ctx.shadowBlur = 14;
	ctx.shadowOffsetY = 2;
	ctx.fillStyle = "#fafafa";
	ctx.font = `700 34px ${FONT_STACK}`;
	ctx.fillText(
		fitText(ctx, profile.name.slice(0, 32), maxTextW),
		HEADER_TEXT_X,
		82,
	);

	ctx.fillStyle = "rgba(235,235,240,0.86)";
	ctx.font = `400 15px ${FONT_STACK}`;
	const bioText =
		profile.bio?.trim() || "Resumo da biblioteca • Waluna Desktop";
	const bioLines = wrapText(ctx, bioText, maxTextW, 2);
	bioLines.forEach((line, index) => {
		ctx.fillText(line, HEADER_TEXT_X, 111 + index * 20);
	});
	ctx.restore();

	ctx.strokeStyle = "rgba(255,255,255,0.1)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(PAD, DIVIDER_Y);
	ctx.lineTo(WRAPPED_CARD_WIDTH - PAD, DIVIDER_Y);
	ctx.stroke();
}

function drawKpiGrid(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
) {
	const hours = Math.round(((stats?.totalWatchMinutes ?? 0) / 60) * 10) / 10;
	const kpis = [
		{
			label: "HORAS ASSISTIDAS",
			value: `${formatNumber(hours, hours % 1 === 0 ? 0 : 1)}h`,
		},
		{ label: "EPISÓDIOS", value: formatNumber(stats?.episodesWatched ?? 0) },
		{
			label: "CONCLUÍDOS",
			value: formatNumber(stats?.completedAnimeCount ?? 0),
		},
		{
			label: "SEQUÊNCIA",
			value: `${formatNumber(stats?.currentStreakDays ?? 0)}d`,
		},
		{
			label: "MELHOR SEQUÊNCIA",
			value: `${formatNumber(stats?.longestStreakDays ?? 0)}d`,
		},
		{
			label: "NOTA MÉDIA",
			value:
				stats && stats.meanScore > 0 ? formatNumber(stats.meanScore, 1) : "—",
		},
	];

	kpis.forEach((kpi, index) => {
		const col = index % 3;
		const row = Math.floor(index / 3);
		const bx = PAD + col * (KPI_CARD_W + KPI_GAP_X);
		const by = MAIN_Y + row * (KPI_CARD_H + KPI_GAP_Y);
		const cx = bx + KPI_CARD_W / 2;

		ctx.fillStyle = "rgba(255,255,255,0.045)";
		drawRoundedRect(ctx, bx, by, KPI_CARD_W, KPI_CARD_H, 14);
		ctx.fill();
		ctx.strokeStyle = "rgba(255,255,255,0.08)";
		ctx.lineWidth = 1;
		drawRoundedRect(ctx, bx, by, KPI_CARD_W, KPI_CARD_H, 14);
		ctx.stroke();

		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "#9d9daa";
		ctx.font = `600 9px ${FONT_STACK}`;
		ctx.fillText(fitText(ctx, kpi.label, KPI_CARD_W - 16), cx, by + 29);

		ctx.fillStyle = "#f5f5f6";
		ctx.font = `700 25px ${FONT_STACK}`;
		ctx.fillText(fitText(ctx, kpi.value, KPI_CARD_W - 14), cx, by + 58);
	});
}

function drawPanel(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
) {
	ctx.fillStyle = "rgba(255,255,255,0.035)";
	drawRoundedRect(ctx, x, y, w, h, 16);
	ctx.fill();
	ctx.strokeStyle = "rgba(255,255,255,0.075)";
	ctx.lineWidth = 1;
	drawRoundedRect(ctx, x, y, w, h, 16);
	ctx.stroke();
}

function drawScoreChart(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	accent: Rgb,
) {
	const x = PAD;
	const y = CHARTS_Y;
	const w = SCORE_CHART_W;
	const h = CHARTS_H;
	drawPanel(ctx, x, y, w, h);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#9d9daa";
	ctx.font = `600 10px ${FONT_STACK}`;
	ctx.fillText("NOTAS", x + 14, y + 24);

	if (stats && stats.meanScore > 0) {
		ctx.textAlign = "right";
		ctx.fillStyle = "#8b8b96";
		ctx.font = `500 10px ${FONT_STACK}`;
		ctx.fillText(
			`média ${formatNumber(stats.meanScore, 1)}`,
			x + w - 14,
			y + 24,
		);
	}

	const counts = new Map(
		(stats?.scoreDistribution ?? []).map((bucket) => [
			bucket.score,
			bucket.count,
		]),
	);
	const buckets = Array.from({ length: 10 }, (_, index) => ({
		score: index + 1,
		count: counts.get(index + 1) ?? 0,
	}));
	const maxCount = Math.max(1, ...buckets.map((bucket) => bucket.count));
	const innerX = x + 14;
	const innerW = w - 28;
	const gap = 3;
	const barW = (innerW - gap * 9) / 10;
	const baselineY = y + 160;
	const maxBarH = 102;

	ctx.strokeStyle = "rgba(255,255,255,0.08)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(innerX, baselineY + 0.5);
	ctx.lineTo(innerX + innerW, baselineY + 0.5);
	ctx.stroke();

	buckets.forEach((bucket, index) => {
		const bx = innerX + index * (barW + gap);
		const ratio = bucket.count / maxCount;
		const barH = bucket.count === 0 ? 3 : Math.max(8, ratio * maxBarH);
		const by = baselineY - barH;

		if (bucket.count === 0) {
			ctx.fillStyle = "rgba(255,255,255,0.07)";
		} else {
			const gradient = ctx.createLinearGradient(0, by, 0, baselineY);
			gradient.addColorStop(0, rgba(accent, 0.95));
			gradient.addColorStop(1, rgba(accent, 0.6));
			ctx.fillStyle = gradient;
		}
		drawTopRoundedRect(ctx, bx, by, barW, barH, 4);
		ctx.fill();

		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		if (bucket.count > 0) {
			ctx.fillStyle = "#a1a1aa";
			ctx.font = `600 8px ${FONT_STACK}`;
			ctx.fillText(String(bucket.count), bx + barW / 2, by - 5);
		}
		ctx.fillStyle = "#71717a";
		ctx.font = `500 9px ${FONT_STACK}`;
		ctx.fillText(String(bucket.score), bx + barW / 2, y + 180);
	});
}

function drawTimeOfDayChart(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	accent: Rgb,
) {
	const x = PAD + SCORE_CHART_W + CHARTS_GAP;
	const y = CHARTS_Y;
	const w = TOD_CHART_W;
	const h = CHARTS_H;
	drawPanel(ctx, x, y, w, h);

	const tod = stats?.timeOfDayDistribution;
	const rows = [
		{ key: "dawn", label: "Madrugada", value: tod?.dawn ?? 0 },
		{ key: "morning", label: "Manhã", value: tod?.morning ?? 0 },
		{ key: "afternoon", label: "Tarde", value: tod?.afternoon ?? 0 },
		{ key: "night", label: "Noite", value: tod?.night ?? 0 },
	] as const;
	const total = rows.reduce((sum, row) => sum + row.value, 0);
	const favoritePeriod = tod?.favoritePeriod || "night";

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#9d9daa";
	ctx.font = `600 10px ${FONT_STACK}`;
	ctx.fillText("HORÁRIO", x + 14, y + 24);

	ctx.textAlign = "right";
	ctx.fillStyle = "#8b8b96";
	ctx.font = `500 9.5px ${FONT_STACK}`;
	ctx.fillText(
		total > 0 ? (PERIOD_LABELS[favoritePeriod] ?? "Noite") : "Sem dados",
		x + w - 14,
		y + 24,
	);

	const innerX = x + 14;
	const innerW = w - 28;
	rows.forEach((row, index) => {
		const rowY = y + 50 + index * 34;
		const isFavorite = total > 0 && row.key === favoritePeriod;

		ctx.textAlign = "left";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = isFavorite ? "#ececf0" : "#a1a1aa";
		ctx.font = `500 10.5px ${FONT_STACK}`;
		ctx.fillText(row.label, innerX, rowY + 11);

		ctx.textAlign = "right";
		ctx.fillStyle = "#8b8b96";
		ctx.font = `600 10px ${FONT_STACK}`;
		ctx.fillText(String(row.value), innerX + innerW, rowY + 11);

		const trackY = rowY + 19;
		ctx.fillStyle = "rgba(255,255,255,0.06)";
		drawRoundedRect(ctx, innerX, trackY, innerW, 5, 2.5);
		ctx.fill();

		if (row.value > 0 && total > 0) {
			const fillW = Math.max(5, (row.value / total) * innerW);
			ctx.fillStyle = rgba(accent, isFavorite ? 0.95 : 0.45);
			drawRoundedRect(ctx, innerX, trackY, fillW, 5, 2.5);
			ctx.fill();
		}
	});
}

function drawFavorites(
	ctx: CanvasRenderingContext2D,
	assets: WrappedCardAssets,
	favorites: WrappedFavoriteItem[],
	accent: Rgb,
) {
	const items = favorites.slice(0, 5);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#9d9daa";
	ctx.font = `600 10px ${FONT_STACK}`;
	ctx.fillText("TOP 5 FAVORITOS", RIGHT_X, MAIN_Y + 14);

	if (items.length === 0) {
		ctx.fillStyle = "rgba(255,255,255,0.03)";
		drawRoundedRect(ctx, RIGHT_X, FAV_Y, RIGHT_COL_W, FAV_H, 16);
		ctx.fill();
		ctx.save();
		ctx.setLineDash([8, 8]);
		ctx.strokeStyle = "rgba(255,255,255,0.1)";
		ctx.lineWidth = 1;
		drawRoundedRect(ctx, RIGHT_X, FAV_Y, RIGHT_COL_W, FAV_H, 16);
		ctx.stroke();
		ctx.restore();

		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "#a1a1aa";
		ctx.font = `600 16px ${FONT_STACK}`;
		ctx.fillText(
			"Sem favoritos definidos",
			RIGHT_X + RIGHT_COL_W / 2,
			FAV_Y + FAV_H / 2 - 6,
		);
		ctx.fillStyle = "#71717a";
		ctx.font = `400 13px ${FONT_STACK}`;
		ctx.fillText(
			"Escolha até 5 animes na aba Visão Geral",
			RIGHT_X + RIGHT_COL_W / 2,
			FAV_Y + FAV_H / 2 + 18,
		);
		return;
	}

	const rowW = items.length * FAV_W + (items.length - 1) * FAV_GAP;
	const startX = RIGHT_X + Math.floor((RIGHT_COL_W - rowW) / 2);
	const logoCenterY = FAV_LOGO_TOP + FAV_LOGO_H / 2;

	items.forEach((item, index) => {
		const cx = startX + index * (FAV_W + FAV_GAP);
		const centerX = cx + FAV_W / 2;
		const cover = assets.covers[index];

		ctx.save();
		ctx.shadowColor = "rgba(0,0,0,0.5)";
		ctx.shadowBlur = 18;
		ctx.shadowOffsetY = 8;
		ctx.fillStyle = "#18181b";
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 14);
		ctx.fill();
		ctx.restore();

		ctx.save();
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 14);
		ctx.clip();
		if (cover) {
			drawCoverImage(ctx, cover, cx, FAV_Y, FAV_W, FAV_H);
		} else {
			const placeholder = ctx.createLinearGradient(
				cx,
				FAV_Y,
				cx + FAV_W,
				FAV_Y + FAV_H,
			);
			placeholder.addColorStop(0, rgba(accent, 0.35));
			placeholder.addColorStop(1, "#18181b");
			ctx.fillStyle = placeholder;
			ctx.fillRect(cx, FAV_Y, FAV_W, FAV_H);
			ctx.fillStyle = "#d4d4d8";
			ctx.font = `600 11px ${FONT_STACK}`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			const fallbackLines = wrapText(ctx, item.title, FAV_W - 20, 4);
			const startLineY =
				FAV_Y + FAV_H / 2 - ((fallbackLines.length - 1) * 14) / 2;
			fallbackLines.forEach((line, lineIndex) => {
				ctx.fillText(line, centerX, startLineY + lineIndex * 14);
			});
		}
		ctx.restore();

		ctx.strokeStyle = "rgba(255,255,255,0.12)";
		ctx.lineWidth = 1;
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 14);
		ctx.stroke();

		const logo = assets.logos[index];
		if (logo) {
			ctx.save();
			ctx.shadowColor = "rgba(0,0,0,0.9)";
			ctx.shadowBlur = 10;
			ctx.shadowOffsetY = 2;
			drawContainImage(ctx, logo, centerX, logoCenterY, FAV_W - 4, FAV_LOGO_H);
			ctx.restore();
		} else {
			ctx.textAlign = "center";
			ctx.textBaseline = "alphabetic";
			ctx.fillStyle = "#d4d4d8";
			ctx.font = `600 10.5px ${FONT_STACK}`;
			const titleLines = wrapText(ctx, item.title, FAV_W, 2);
			const firstBaseline =
				logoCenterY -
				((titleLines.length - 1) * 13) / 2 +
				(titleLines.length > 1 ? 0 : 4);
			titleLines.forEach((line, lineIndex) => {
				ctx.fillText(line, centerX, firstBaseline + lineIndex * 13);
			});
		}
	});
}

function drawGenres(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	accent: Rgb,
) {
	const topGenres = (stats?.topGenres ?? []).slice(0, 5);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#9d9daa";
	ctx.font = `600 10px ${FONT_STACK}`;
	ctx.fillText("TOP GÊNEROS", RIGHT_X, GENRE_LABEL_Y);

	if (topGenres.length === 0) return;

	let gx = RIGHT_X;
	const pillH = 30;
	for (const genre of topGenres) {
		ctx.font = `500 11.5px ${FONT_STACK}`;
		const label = fitText(ctx, genre.genre, 160);
		const textW = ctx.measureText(label).width;
		const pillW = textW + 35;
		if (gx + pillW > RIGHT_X + RIGHT_COL_W) break;

		ctx.fillStyle = "rgba(255,255,255,0.055)";
		drawRoundedRect(ctx, gx, GENRE_PILL_Y, pillW, pillH, 10);
		ctx.fill();
		ctx.strokeStyle = "rgba(255,255,255,0.07)";
		ctx.lineWidth = 1;
		drawRoundedRect(ctx, gx, GENRE_PILL_Y, pillW, pillH, 10);
		ctx.stroke();

		ctx.fillStyle = rgba(accent, 0.95);
		ctx.beginPath();
		ctx.arc(gx + 14.5, GENRE_PILL_Y + pillH / 2, 2.5, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = "#e4e4e7";
		ctx.textBaseline = "middle";
		ctx.fillText(label, gx + 23, GENRE_PILL_Y + pillH / 2 + 0.5);
		ctx.textBaseline = "alphabetic";
		gx += pillW + 8;
	}
}

function drawFooter(ctx: CanvasRenderingContext2D, profile: UserProfile) {
	ctx.strokeStyle = "rgba(255,255,255,0.06)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(PAD, FOOTER_DIVIDER_Y);
	ctx.lineTo(WRAPPED_CARD_WIDTH - PAD, FOOTER_DIVIDER_Y);
	ctx.stroke();

	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#71717a";
	ctx.font = `400 11px ${FONT_STACK}`;
	ctx.textAlign = "left";
	ctx.fillText(`Perfil de ${profile.name}`, PAD, 594);
	ctx.textAlign = "right";
	ctx.fillText(
		`Gerado em ${new Date().toLocaleDateString("pt-BR")}`,
		WRAPPED_CARD_WIDTH - PAD,
		594,
	);
}

function buildOverlayLayer() {
	const { canvas, ctx } = createLayer();
	const gradient = ctx.createLinearGradient(0, 0, 0, BANNER_HEIGHT);
	gradient.addColorStop(0, "rgba(9,9,11,0.46)");
	gradient.addColorStop(0.16, "rgba(9,9,11,0.14)");
	gradient.addColorStop(0.34, "rgba(9,9,11,0.02)");
	gradient.addColorStop(0.5, "rgba(9,9,11,0.28)");
	gradient.addColorStop(0.68, "rgba(9,9,11,0.72)");
	gradient.addColorStop(0.84, "rgba(9,9,11,0.96)");
	gradient.addColorStop(1, "rgba(9,9,11,1)");
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
	return canvas;
}

function buildGlowLayer(accent: Rgb) {
	const { canvas, ctx } = createLayer();
	const gradient = ctx.createRadialGradient(
		WRAPPED_CARD_WIDTH * 0.5,
		-40,
		20,
		WRAPPED_CARD_WIDTH * 0.5,
		-40,
		760,
	);
	gradient.addColorStop(0, rgba(accent, 1));
	gradient.addColorStop(1, rgba(accent, 0));
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);
	return canvas;
}

export function createWrappedCardRenderer(
	assets: WrappedCardAssets,
	profile: UserProfile,
	stats: ProfileStats | undefined,
	favorites: WrappedFavoriteItem[],
): WrappedCardRenderer {
	const accent = resolveAccentRgb(profile.accentColor);
	const overlayLayer = buildOverlayLayer();
	const glowLayer = buildGlowLayer(accent);

	// Static content layer. Future animated frames, covers, achievements and
	// decorations can be added as separate layers drawn per frame in drawFrame.
	const content = createLayer();
	drawHeader(content.ctx, assets, profile, accent);
	drawKpiGrid(content.ctx, stats);
	drawScoreChart(content.ctx, stats, accent);
	drawTimeOfDayChart(content.ctx, stats, accent);
	drawFavorites(content.ctx, assets, favorites, accent);
	drawGenres(content.ctx, stats, accent);
	drawFooter(content.ctx, profile);

	content.ctx.strokeStyle = "rgba(255,255,255,0.09)";
	content.ctx.lineWidth = 1.5;
	drawRoundedRect(
		content.ctx,
		14,
		14,
		WRAPPED_CARD_WIDTH - 28,
		WRAPPED_CARD_HEIGHT - 28,
		26,
	);
	content.ctx.stroke();

	const avatarCx = HEADER_AVATAR_X + HEADER_AVATAR_SIZE / 2;
	const avatarCy = HEADER_AVATAR_Y + HEADER_AVATAR_SIZE / 2;
	const avatarRingRadius = HEADER_AVATAR_SIZE / 2 + 1.5;

	const drawBanner = (ctx: CanvasRenderingContext2D, phase: number) => {
		if (!assets.banner) return;
		const iw = assets.banner.naturalWidth || assets.banner.width || 0;
		const ih = assets.banner.naturalHeight || assets.banner.height || 0;
		if (!iw || !ih) return;
		const zoom = 1.075 + 0.025 * Math.sin(phase);
		const panX = 10 * Math.cos(phase);
		const panY = 3 * Math.sin(phase);
		const scale = Math.max(WRAPPED_CARD_WIDTH / iw, BANNER_HEIGHT / ih) * zoom;
		const dw = iw * scale;
		const dh = ih * scale;
		const dx = (WRAPPED_CARD_WIDTH - dw) / 2 + panX;
		const dy = (BANNER_HEIGHT - dh) / 2 + panY;
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
		ctx.clip();
		ctx.drawImage(assets.banner, dx, dy, dw, dh);
		ctx.restore();
	};

	const drawBackdrop = (ctx: CanvasRenderingContext2D, phase: number) => {
		ctx.fillStyle = "#09090b";
		ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);

		if (assets.banner) {
			drawBanner(ctx, phase);
			ctx.drawImage(overlayLayer, 0, 0);
		} else {
			const bg = ctx.createLinearGradient(0, 0, 0, WRAPPED_CARD_HEIGHT);
			bg.addColorStop(0, "#131316");
			bg.addColorStop(1, "#09090b");
			ctx.fillStyle = bg;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);

			const fallbackGlow = ctx.createRadialGradient(
				WRAPPED_CARD_WIDTH * 0.5,
				-20,
				10,
				WRAPPED_CARD_WIDTH * 0.5,
				-20,
				640,
			);
			fallbackGlow.addColorStop(0, rgba(accent, 0.32));
			fallbackGlow.addColorStop(1, rgba(accent, 0));
			ctx.fillStyle = fallbackGlow;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);
		}

		const pulse = 0.5 + 0.5 * Math.sin(phase - Math.PI / 2);
		ctx.save();
		ctx.globalAlpha = assets.banner ? 0.1 + pulse * 0.1 : 0.22 + pulse * 0.16;
		ctx.drawImage(glowLayer, 0, 0);
		ctx.restore();
	};

	const drawFrame = (ctx: CanvasRenderingContext2D, timeSeconds: number) => {
		const phase = (timeSeconds / WRAPPED_GIF_DURATION_SECONDS) * Math.PI * 2;
		drawBackdrop(ctx, phase);
		ctx.drawImage(content.canvas, 0, 0);

		const ringPulse = 0.5 + 0.5 * Math.sin(phase - Math.PI / 2);
		ctx.save();
		ctx.strokeStyle = rgb(accent);
		ctx.lineWidth = 3;
		ctx.shadowColor = rgba(accent, 0.9);
		ctx.shadowBlur = 14 + ringPulse * 14;
		ctx.beginPath();
		ctx.arc(avatarCx, avatarCy, avatarRingRadius, 0, Math.PI * 2);
		ctx.stroke();
		ctx.restore();

		ctx.save();
		ctx.strokeStyle = rgba(accent, 0.16 + ringPulse * 0.18);
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.arc(avatarCx, avatarCy, avatarRingRadius + 6, 0, Math.PI * 2);
		ctx.stroke();
		ctx.restore();
	};

	return {
		width: WRAPPED_CARD_WIDTH,
		height: WRAPPED_CARD_HEIGHT,
		drawFrame,
	};
}

function nextFrame() {
	return new Promise<void>((resolve) => {
		window.setTimeout(resolve, 0);
	});
}

export async function encodeWrappedCardGif(
	renderer: WrappedCardRenderer,
	options: {
		onProgress?: (progress: number) => void;
		isCancelled?: () => boolean;
	} = {},
): Promise<Blob | null> {
	const { onProgress, isCancelled } = options;
	const canvas = document.createElement("canvas");
	canvas.width = renderer.width;
	canvas.height = renderer.height;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw new Error("Canvas 2D indisponível");

	const frameCount = Math.max(
		2,
		Math.round(WRAPPED_GIF_DURATION_SECONDS * WRAPPED_GIF_FPS),
	);
	const delay = Math.round(1000 / WRAPPED_GIF_FPS);
	const gif = GIFEncoder();
	let palette: number[][] | null = null;

	for (let index = 0; index < frameCount; index += 1) {
		if (isCancelled?.()) return null;
		const time = (index / frameCount) * WRAPPED_GIF_DURATION_SECONDS;
		renderer.drawFrame(ctx, time);
		const image = ctx.getImageData(0, 0, renderer.width, renderer.height);
		if (!palette) {
			palette = quantize(image.data, 256, { format: "rgb565" });
		}
		const indexed = applyPalette(image.data, palette, "rgb565");
		gif.writeFrame(
			indexed,
			renderer.width,
			renderer.height,
			index === 0 ? { palette, delay, repeat: 0 } : { delay },
		);
		onProgress?.((index + 1) / frameCount);
		if (index < frameCount - 1) await nextFrame();
	}

	if (isCancelled?.()) return null;
	gif.finish();
	const bytes = gif.bytes();
	const buffer = bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
	return new Blob([buffer], { type: "image/gif" });
}
