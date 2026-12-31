import { applyPalette, GIFEncoder, quantize } from "gifenc";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import { getUiLocale, t, translateGenre, type UiLocale } from "@/lib/i18n";
import type { ProfileStats, UserProfile } from "@/server/profiles";
import { getClientApiUrl } from "@/server/utils";
import {
	getFrameColors,
	getLocalizedBadgeName,
	normalizeBadgeRarity,
	RARITY_META,
	resolveProfileAppearance,
} from "../constants/profile-cosmetics";
import {
	parseProfileMediaFraming,
	type ProfileMediaFraming,
} from "../utils/profile-media-framing";
import { resolveProfileMediaUrl } from "./profile-avatar-view";
import { computeProfileThemeTokens, parseHexColor } from "../utils/profile-theme";
import {
	deriveDiscordNamePalette,
	isNameStyleActive,
	resolveNameFontFamily,
} from "../utils/name-style";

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
const MONO_STACK =
	'"JetBrains Mono", "Cascadia Code", ui-monospace, SFMono-Regular, monospace';
const BANNER_HEIGHT = 310;
const PAD = 44;
const RIGHT_COL_W = 684;
const RIGHT_X = WRAPPED_CARD_WIDTH - PAD - RIGHT_COL_W;
const LEFT_W = RIGHT_X - 24 - PAD;
const HEADER_AVATAR_SIZE = 94;
const HEADER_AVATAR_X = PAD;
const HEADER_AVATAR_Y = 38;
const HEADER_TEXT_X = HEADER_AVATAR_X + HEADER_AVATAR_SIZE + 24;
const DIVIDER_Y = 160;
const MAIN_Y = 180;
const KPI_GAP_X = 10;
const KPI_GAP_Y = 10;
const KPI_CARD_H = 74;
const KPI_CARD_W = Math.floor((LEFT_W - KPI_GAP_X * 2) / 3);
const CHARTS_Y = 354;
const CHARTS_H = 204;
const CHARTS_GAP = 12;
const SCORE_CHART_W = 216;
const TOD_CHART_W = LEFT_W - SCORE_CHART_W - CHARTS_GAP;
const FAV_Y = 204;
const FAV_W = 128;
const FAV_H = 190;
const FAV_GAP = 11;
const FAV_LOGO_TOP = FAV_Y + FAV_H + 12;
const FAV_LOGO_H = 42;
const GENRE_LABEL_Y = 478;
const GENRE_PILL_Y = 490;
const FOOTER_DIVIDER_Y = 572;

function getWrappedPeriodLabel(period: string, locale: UiLocale): string {
	switch (period) {
		case "dawn":
			return t("profileOverview.period.dawn", undefined, locale);
		case "morning":
			return t("profileOverview.period.morning", undefined, locale);
		case "afternoon":
			return t("profileOverview.period.afternoon", undefined, locale);
		default:
			return t("profileOverview.period.night", undefined, locale);
	}
}

type Rgb = [number, number, number];

export interface WrappedCardAssets {
	avatar: HTMLImageElement | null;
	decoration: HTMLImageElement | null;
	nameplate: HTMLImageElement | null;
	profileEffect: HTMLImageElement | null;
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
		// Fall back to direct CORS image element.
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
	includeCosmetics = true,
) {
	const objectUrls: string[] = [];
	const favoriteItems = favorites.slice(0, 5);
	const avatarSource =
		profile.avatar && !profile.avatar.startsWith("waluna://avatar/")
			? profile.avatar
			: undefined;
	const decorationSource = includeCosmetics
		? profile.avatarDecoration?.staticUrl || profile.avatarDecoration?.url
		: undefined;
	const nameplateSource = includeCosmetics
		? profile.nameplate?.staticUrl ||
			(!profile.nameplate?.isVideo ? profile.nameplate?.url : undefined)
		: undefined;
	const profileEffectSource = includeCosmetics
		? profile.profileEffect?.reducedMotionUrl ||
			profile.profileEffect?.staticUrl ||
			profile.profileEffect?.layers?.[0]?.url
		: undefined;

	const [
		avatar,
		decoration,
		nameplate,
		profileEffect,
		banner,
		brandLogo,
		...rest
	] = await Promise.all([
		loadCanvasImage(resolveCardImageSource(avatarSource), objectUrls),
		loadCanvasImage(resolveCardImageSource(decorationSource), objectUrls),
		loadCanvasImage(resolveCardImageSource(nameplateSource), objectUrls),
		loadCanvasImage(resolveCardImageSource(profileEffectSource), objectUrls),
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
		decoration,
		nameplate,
		profileEffect,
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

function resolveColorRgb(
	color: string | undefined,
	fallback: Rgb = [228, 228, 231],
): Rgb {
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
	if (a === 0 || (r === 1 && g === 2 && b === 3)) return fallback;
	return [r, g, b];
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
	framing?: ProfileMediaFraming,
	extraZoom = 1,
	panX = 0,
	panY = 0,
) {
	const iw = img.naturalWidth || img.width || w;
	const ih = img.naturalHeight || img.height || h;
	if (!iw || !ih) return;
	const zoom = (framing?.zoom ?? 1) * extraZoom;
	const baseScale = Math.max(w / iw, h / ih);
	const dw = iw * baseScale * zoom;
	const dh = ih * baseScale * zoom;
	const fx = (framing?.x ?? 50) / 100;
	const fy = (framing?.y ?? 50) / 100;
	const dx = x - (dw - w) * fx + panX;
	const dy = y - (dh - h) * fy + panY;

	ctx.save();
	if (framing?.flipX || framing?.flipY) {
		ctx.translate(x + w / 2, y + h / 2);
		ctx.scale(framing.flipX ? -1 : 1, framing.flipY ? -1 : 1);
		ctx.translate(-(x + w / 2), -(y + h / 2));
	}
	ctx.drawImage(img, dx, dy, dw, dh);
	ctx.restore();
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

function formatNumber(
	value: number,
	fractionDigits = 0,
	locale: UiLocale = getUiLocale(),
) {
	return new Intl.NumberFormat(locale, {
		minimumFractionDigits: fractionDigits,
		maximumFractionDigits: fractionDigits,
	}).format(value);
}

function createLayer(locale: UiLocale = getUiLocale()) {
	const canvas = document.createElement("canvas");
	canvas.width = WRAPPED_CARD_WIDTH;
	canvas.height = WRAPPED_CARD_HEIGHT;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		throw new Error(t("profileWrapped.canvasUnavailable", undefined, locale));
	}
	return { canvas, ctx };
}

function drawGlassSurface(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	w: number,
	h: number,
	radius = 16,
	alpha = 0.042,
) {
	ctx.save();
	ctx.fillStyle = `rgba(18, 18, 22, 0.72)`;
	drawRoundedRect(ctx, x, y, w, h, radius);
	ctx.fill();
	ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
	drawRoundedRect(ctx, x, y, w, h, radius);
	ctx.fill();
	ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
	ctx.lineWidth = 1;
	drawRoundedRect(ctx, x, y, w, h, radius);
	ctx.stroke();
	ctx.restore();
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
	const avatarFraming = parseProfileMediaFraming(profile.avatar).framing;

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
			avatarFraming,
		);
	} else {
		const gradient = ctx.createLinearGradient(
			HEADER_AVATAR_X,
			HEADER_AVATAR_Y,
			HEADER_AVATAR_X + HEADER_AVATAR_SIZE,
			HEADER_AVATAR_Y + HEADER_AVATAR_SIZE,
		);
		gradient.addColorStop(0, rgba(accent, 0.75));
		gradient.addColorStop(1, "#18181b");
		ctx.fillStyle = gradient;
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

function drawPill(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	text: string,
	options: {
		bg?: string;
		textColor?: string;
		dotColor?: string;
		font?: string;
		height?: number;
		px?: number;
	} = {},
): number {
	const height = options.height ?? 24;
	const px = options.px ?? 10;
	const font = options.font ?? `600 10.5px ${FONT_STACK}`;
	ctx.save();
	ctx.font = font;
	const textW = ctx.measureText(text).width;
	const dotExtra = options.dotColor ? 11 : 0;
	const w = textW + px * 2 + dotExtra;

	ctx.fillStyle = options.bg ?? "rgba(255, 255, 255, 0.075)";
	drawRoundedRect(ctx, x, y, w, height, height / 2);
	ctx.fill();
	ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
	ctx.lineWidth = 1;
	drawRoundedRect(ctx, x, y, w, height, height / 2);
	ctx.stroke();

	if (options.dotColor) {
		ctx.fillStyle = options.dotColor;
		ctx.beginPath();
		ctx.arc(x + px + 3, y + height / 2, 2.5, 0, Math.PI * 2);
		ctx.fill();
	}

	ctx.fillStyle = options.textColor ?? "#e4e4e7";
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillText(text, x + px + dotExtra, y + height / 2 + 0.5);
	ctx.restore();
	return w;
}

function drawHeader(
	ctx: CanvasRenderingContext2D,
	assets: WrappedCardAssets,
	profile: UserProfile,
	stats: ProfileStats | undefined,
	accent: Rgb,
	locale: UiLocale,
) {
	if (assets.nameplate && profile.nameplate) {
		const npX = HEADER_AVATAR_X - 8;
		const npY = HEADER_AVATAR_Y - 6;
		const npW = WRAPPED_CARD_WIDTH - PAD - 210 - npX;
		const npH = HEADER_AVATAR_SIZE + 12;
		const npRgb = resolveColorRgb(
			profile.nameplate.paletteColor ?? undefined,
			accent,
		);
		ctx.save();
		drawRoundedRect(ctx, npX, npY, npW, npH, 16);
		ctx.clip();
		const tint = ctx.createLinearGradient(npX, npY, npX + npW, npY);
		tint.addColorStop(0, "rgba(14, 14, 17, 0.72)");
		tint.addColorStop(0.55, rgba(npRgb, 0.16));
		tint.addColorStop(1, rgba(npRgb, 0.30));
		ctx.fillStyle = tint;
		ctx.fillRect(npX, npY, npW, npH);
		ctx.globalAlpha = 0.62;
		drawCoverImage(
			ctx,
			assets.nameplate,
			npX + npW * 0.25,
			npY,
			npW * 0.75,
			npH,
			{ x: 100, y: 50, zoom: 1, flipX: false, flipY: false },
		);
		const veil = ctx.createLinearGradient(npX, npY, npX + npW * 0.75, npY);
		veil.addColorStop(0, "rgba(12, 12, 15, 0.86)");
		veil.addColorStop(0.5, "rgba(12, 12, 15, 0.38)");
		veil.addColorStop(1, "rgba(12, 12, 15, 0)");
		ctx.globalAlpha = 1;
		ctx.fillStyle = veil;
		ctx.fillRect(npX, npY, npW, npH);
		ctx.restore();
	}

	if (assets.profileEffect && profile.profileEffect) {
		ctx.save();
		ctx.globalAlpha = 0.55;
		drawCoverImage(
			ctx,
			assets.profileEffect,
			0,
			0,
			WRAPPED_CARD_WIDTH,
			BANNER_HEIGHT,
			{ x: 50, y: 0, zoom: 1, flipX: false, flipY: false },
		);
		ctx.restore();
	}

	drawAvatar(ctx, assets, profile, accent);

	// Waluna brand mark (refined monochrome, top right)
	const logoReservedW = 190;
	if (assets.brandLogo) {
		const logoH = 58;
		const ratio =
			(assets.brandLogo.naturalWidth || 686) /
			Math.max(1, assets.brandLogo.naturalHeight || 274);
		const logoW = Math.min(180, logoH * ratio);
		ctx.save();
		ctx.globalAlpha = 0.92;
		ctx.drawImage(
			assets.brandLogo,
			WRAPPED_CARD_WIDTH - PAD - logoW,
			38,
			logoW,
			logoH,
		);
		ctx.restore();
	} else {
		ctx.save();
		ctx.fillStyle = "#f4f4f5";
		ctx.font = `700 28px ${FONT_STACK}`;
		ctx.textAlign = "right";
		ctx.textBaseline = "alphabetic";
		ctx.fillText("waluna", WRAPPED_CARD_WIDTH - PAD, 76);
		ctx.restore();
	}

	const appearance = resolveProfileAppearance(profile, stats, locale);
	const maxTextW =
		WRAPPED_CARD_WIDTH - PAD - logoReservedW - 24 - HEADER_TEXT_X;

	ctx.save();
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	const ns = isNameStyleActive(profile.nameStyle) ? profile.nameStyle : null;
	const resolvedFont = ns
		? resolveNameFontFamily(ns.font).replace("var(--waluna-font-sans)", FONT_STACK)
		: FONT_STACK;
	ctx.font = `700 32px ${resolvedFont}`;
	const displayName = fitText(ctx, profile.name.slice(0, 32), maxTextW - 110);
	const textWidth = Math.max(1, ctx.measureText(displayName).width);

	if (ns) {
		const colors = ns.colors?.length ? ns.colors : ["#fafafa"];
		const mainColor = colors[0] || "#fafafa";
		const pal = deriveDiscordNamePalette(mainColor);
		const glowScale = Math.max(0.5, Math.min(1.5, ns.glowIntensity ?? 1.0));

		if (ns.effect === "toon") {
			ctx.save();
			ctx.lineJoin = "round";
			ctx.lineWidth = 6;
			ctx.strokeStyle = ns.outline?.enabled ? ns.outline.color : pal.toonStroke;
			ctx.strokeText(displayName, HEADER_TEXT_X, 72);
			ctx.restore();
		} else if (ns.effect === "pop") {
			ctx.save();
			ctx.fillStyle = pal.dark1;
			ctx.fillText(displayName, HEADER_TEXT_X, 75);
			ctx.fillStyle = pal.main;
			ctx.fillText(displayName, HEADER_TEXT_X, 74);
			ctx.restore();
		} else if (ns.outline?.enabled) {
			ctx.save();
			ctx.lineJoin = "round";
			ctx.lineWidth = Math.max(2, (ns.outline.width || 2) * 2);
			ctx.strokeStyle = ns.outline.color || "#141418";
			ctx.strokeText(displayName, HEADER_TEXT_X, 72);
			ctx.restore();
		}

		if (ns.effect === "gummy") {
			const candy =
				colors.length >= 2
					? colors
					: ["#ff6b6b", "#facc15", "#4ade80", "#60a5fa"];
			let cursorX = HEADER_TEXT_X;
			for (const [idx, ch] of Array.from(displayName).entries()) {
				ctx.fillStyle = candy[idx % candy.length];
				ctx.fillText(ch, cursorX, 72);
				cursorX += ctx.measureText(ch).width;
			}
		} else if (
			ns.effect === "gradient" ||
			ns.effect === "prism" ||
			ns.effect === "aurora" ||
			ns.effect === "rainbow"
		) {
			const grad = ctx.createLinearGradient(
				HEADER_TEXT_X,
				44,
				HEADER_TEXT_X + textWidth,
				76,
			);
			const stops =
				ns.effect === "rainbow"
					? ["#ff4d6d", "#ff9f1c", "#ffe66d", "#4ade80", "#38bdf8", "#a855f7"]
					: colors.length >= 2
						? colors
						: [pal.light1, pal.main];
			stops.forEach((c, idx) => {
				grad.addColorStop(
					stops.length <= 1 ? 0 : idx / (stops.length - 1),
					c,
				);
			});
			ctx.fillStyle = grad;
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		} else if (ns.effect === "toon") {
			const grad = ctx.createLinearGradient(HEADER_TEXT_X, 44, HEADER_TEXT_X, 76);
			grad.addColorStop(0, "#ffffff");
			grad.addColorStop(0.35, pal.light2);
			grad.addColorStop(0.7, pal.main);
			grad.addColorStop(1, pal.dark1);
			ctx.fillStyle = grad;
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		} else if (ns.effect === "neon") {
			ctx.shadowColor = pal.main;
			ctx.shadowBlur = 14 * glowScale;
			ctx.fillStyle = "#ffffff";
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		} else if (ns.effect === "glow" || ns.effect === "hue-cycle") {
			ctx.shadowColor = pal.main;
			ctx.shadowBlur = 16 * glowScale;
			ctx.fillStyle = pal.main;
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		} else if (ns.effect === "pop") {
			ctx.fillStyle = "#ffffff";
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		} else {
			ctx.fillStyle = pal.main;
			ctx.fillText(displayName, HEADER_TEXT_X, 72);
		}
	} else {
		ctx.fillStyle = "#fafafa";
		ctx.fillText(displayName, HEADER_TEXT_X, 72);
	}
	ctx.restore();

	// Level + Pinned Achievements row
	let pillX = HEADER_TEXT_X;
	const pillY = 84;
	pillX +=
		drawPill(ctx, pillX, pillY, appearance.levelLabel, {
			bg: "rgba(255, 255, 255, 0.075)",
			textColor: "#e4e4e7",
			font: `600 10.5px ${MONO_STACK}`,
			height: 24,
			px: 9,
		}) + 8;

	const pinnedSet = new Set(profile.pinnedBadges ?? []);
	const pinnedBadges = (stats?.badges ?? [])
		.filter((b) => b.unlocked && pinnedSet.has(b.id))
		.slice(0, 3);
	for (const badge of pinnedBadges) {
		const rarity = normalizeBadgeRarity(badge.rarity);
		const color = RARITY_META[rarity].color;
		const badgeLabel = getLocalizedBadgeName(badge, locale);
		ctx.font = `600 10px ${FONT_STACK}`;
		const approxW = ctx.measureText(badgeLabel).width + 32;
		if (pillX + approxW > WRAPPED_CARD_WIDTH - PAD - logoReservedW) break;
		pillX +=
			drawPill(ctx, pillX, pillY, badgeLabel, {
				bg: "rgba(255, 255, 255, 0.05)",
				textColor: "#d4d4d8",
				dotColor: color,
				font: `600 10px ${FONT_STACK}`,
				height: 24,
				px: 9,
			}) + 6;
	}

	// Bio line
	const bioText = profile.bio?.trim();
	if (bioText) {
		ctx.save();
		ctx.textAlign = "left";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "rgba(212, 212, 216, 0.78)";
		ctx.font = `400 13.5px ${FONT_STACK}`;
		ctx.fillText(fitText(ctx, bioText, maxTextW), HEADER_TEXT_X, 132);
		ctx.restore();
	}

	ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(PAD, DIVIDER_Y);
	ctx.lineTo(WRAPPED_CARD_WIDTH - PAD, DIVIDER_Y);
	ctx.stroke();
}

function drawKpiGrid(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	locale: UiLocale,
) {
	const hours = Math.round(((stats?.totalWatchMinutes ?? 0) / 60) * 10) / 10;
	const kpis = [
		{
			label: t("profileWrapped.kpiHours", undefined, locale),
			value: t(
				"profileOverview.hoursValue",
				{ hours: formatNumber(hours, hours % 1 === 0 ? 0 : 1, locale) },
				locale,
			),
		},
		{
			label: t("profileWrapped.kpiEpisodes", undefined, locale),
			value: formatNumber(stats?.episodesWatched ?? 0, 0, locale),
		},
		{
			label: t("profileWrapped.kpiCompleted", undefined, locale),
			value: formatNumber(stats?.completedAnimeCount ?? 0, 0, locale),
		},
		{
			label: t("profileWrapped.kpiStreak", undefined, locale),
			value: t(
				"profileOverview.daysShort",
				{ days: formatNumber(stats?.currentStreakDays ?? 0, 0, locale) },
				locale,
			),
		},
		{
			label: t("profileWrapped.kpiBest", undefined, locale),
			value: t(
				"profileOverview.daysShort",
				{ days: formatNumber(stats?.longestStreakDays ?? 0, 0, locale) },
				locale,
			),
		},
		{
			label: t("profileWrapped.kpiAverage", undefined, locale),
			value:
				stats && stats.meanScore > 0
					? formatNumber(stats.meanScore, 1, locale)
					: "—",
		},
	];

	kpis.forEach((kpi, index) => {
		const col = index % 3;
		const row = Math.floor(index / 3);
		const bx = PAD + col * (KPI_CARD_W + KPI_GAP_X);
		const by = MAIN_Y + row * (KPI_CARD_H + KPI_GAP_Y);
		const cx = bx + KPI_CARD_W / 2;

		drawGlassSurface(ctx, bx, by, KPI_CARD_W, KPI_CARD_H, 14, 0.036);

		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "#8f8f9b";
		ctx.font = `600 9px ${FONT_STACK}`;
		ctx.fillText(fitText(ctx, kpi.label, KPI_CARD_W - 16), cx, by + 27);

		ctx.fillStyle = "#f4f4f5";
		ctx.font = `700 24px ${FONT_STACK}`;
		ctx.fillText(fitText(ctx, kpi.value, KPI_CARD_W - 14), cx, by + 56);
	});
}

function drawScoreChart(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	accent: Rgb,
	locale: UiLocale,
) {
	const x = PAD;
	const y = CHARTS_Y;
	const w = SCORE_CHART_W;
	const h = CHARTS_H;
	drawGlassSurface(ctx, x, y, w, h, 16, 0.032);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#8f8f9b";
	ctx.font = `600 9.5px ${FONT_STACK}`;
	ctx.fillText(t("profileWrapped.scoresHeading", undefined, locale), x + 14, y + 24);

	if (stats && stats.meanScore > 0) {
		ctx.textAlign = "right";
		ctx.fillStyle = "#71717a";
		ctx.font = `500 9.5px ${FONT_STACK}`;
		ctx.fillText(
			t(
				"profileWrapped.averageValue",
				{ value: formatNumber(stats.meanScore, 1, locale) },
				locale,
			),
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
	const baselineY = y + 162;
	const maxBarH = 102;

	ctx.strokeStyle = "rgba(255,255,255,0.06)";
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
			ctx.fillStyle = "rgba(255,255,255,0.06)";
		} else {
			const gradient = ctx.createLinearGradient(0, by, 0, baselineY);
			gradient.addColorStop(0, rgba(accent, 0.92));
			gradient.addColorStop(1, rgba(accent, 0.42));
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
		ctx.fillText(String(bucket.score), bx + barW / 2, y + 182);
	});
}

function drawTimeOfDayChart(
	ctx: CanvasRenderingContext2D,
	stats: ProfileStats | undefined,
	accent: Rgb,
	locale: UiLocale,
) {
	const x = PAD + SCORE_CHART_W + CHARTS_GAP;
	const y = CHARTS_Y;
	const w = TOD_CHART_W;
	const h = CHARTS_H;
	drawGlassSurface(ctx, x, y, w, h, 16, 0.032);

	const tod = stats?.timeOfDayDistribution;
	const rows = [
		{
			key: "dawn",
			label: t("profileOverview.period.dawn", undefined, locale),
			value: tod?.dawn ?? 0,
		},
		{
			key: "morning",
			label: t("profileOverview.period.morning", undefined, locale),
			value: tod?.morning ?? 0,
		},
		{
			key: "afternoon",
			label: t("profileOverview.period.afternoon", undefined, locale),
			value: tod?.afternoon ?? 0,
		},
		{
			key: "night",
			label: t("profileOverview.period.night", undefined, locale),
			value: tod?.night ?? 0,
		},
	] as const;
	const total = rows.reduce((sum, row) => sum + row.value, 0);
	const favoritePeriod = tod?.favoritePeriod || "night";

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#8f8f9b";
	ctx.font = `600 9.5px ${FONT_STACK}`;
	ctx.fillText(
		t("profileWrapped.timeOfDayHeading", undefined, locale),
		x + 14,
		y + 24,
	);

	ctx.textAlign = "right";
	ctx.fillStyle = "#71717a";
	ctx.font = `500 9.5px ${FONT_STACK}`;
	ctx.fillText(
		total > 0
			? getWrappedPeriodLabel(favoritePeriod, locale)
			: t("profileWrapped.noData", undefined, locale),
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
		ctx.fillStyle = isFavorite ? "#f4f4f5" : "#a1a1aa";
		ctx.font = `500 10.5px ${FONT_STACK}`;
		ctx.fillText(row.label, innerX, rowY + 11);

		ctx.textAlign = "right";
		ctx.fillStyle = "#71717a";
		ctx.font = `600 10px ${FONT_STACK}`;
		ctx.fillText(String(row.value), innerX + innerW, rowY + 11);

		const trackY = rowY + 19;
		ctx.fillStyle = "rgba(255,255,255,0.06)";
		drawRoundedRect(ctx, innerX, trackY, innerW, 5, 2.5);
		ctx.fill();

		if (row.value > 0 && total > 0) {
			const fillW = Math.max(5, (row.value / total) * innerW);
			ctx.fillStyle = rgba(accent, isFavorite ? 0.92 : 0.42);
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
	locale: UiLocale,
) {
	const items = favorites.slice(0, 5);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#8f8f9b";
	ctx.font = `600 9.5px ${FONT_STACK}`;
	ctx.fillText(
		t("profileWrapped.top5Heading", undefined, locale),
		RIGHT_X,
		MAIN_Y + 14,
	);

	if (items.length === 0) {
		drawGlassSurface(ctx, RIGHT_X, FAV_Y, RIGHT_COL_W, FAV_H, 16, 0.025);
		ctx.textAlign = "center";
		ctx.textBaseline = "alphabetic";
		ctx.fillStyle = "#a1a1aa";
		ctx.font = `600 15px ${FONT_STACK}`;
		ctx.fillText(
			t("profileWrapped.noFavoritesTitle", undefined, locale),
			RIGHT_X + RIGHT_COL_W / 2,
			FAV_Y + FAV_H / 2 - 4,
		);
		ctx.fillStyle = "#71717a";
		ctx.font = `400 12px ${FONT_STACK}`;
		ctx.fillText(
			t("profileWrapped.noFavoritesHint", undefined, locale),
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
		ctx.shadowColor = "rgba(0,0,0,0.55)";
		ctx.shadowBlur = 16;
		ctx.shadowOffsetY = 6;
		ctx.fillStyle = "#141418";
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 13);
		ctx.fill();
		ctx.restore();

		ctx.save();
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 13);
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
			placeholder.addColorStop(0, rgba(accent, 0.28));
			placeholder.addColorStop(1, "#141418");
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

		ctx.strokeStyle = "rgba(255,255,255,0.09)";
		ctx.lineWidth = 1;
		drawRoundedRect(ctx, cx, FAV_Y, FAV_W, FAV_H, 13);
		ctx.stroke();

		const logo = assets.logos[index];
		if (logo) {
			ctx.save();
			ctx.shadowColor = "rgba(0,0,0,0.85)";
			ctx.shadowBlur = 8;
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
	locale: UiLocale,
) {
	const topGenres = (stats?.topGenres ?? []).slice(0, 5);

	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#8f8f9b";
	ctx.font = `600 9.5px ${FONT_STACK}`;
	ctx.fillText(
		t("profileWrapped.topGenresHeading", undefined, locale),
		RIGHT_X,
		GENRE_LABEL_Y,
	);

	if (topGenres.length === 0) return;

	let gx = RIGHT_X;
	const pillH = 29;
	for (const genre of topGenres) {
		ctx.font = `500 11px ${FONT_STACK}`;
		const label = fitText(ctx, translateGenre(genre.genre, locale), 155);
		const textW = ctx.measureText(label).width;
		const pillW = textW + 34;
		if (gx + pillW > RIGHT_X + RIGHT_COL_W) break;

		drawGlassSurface(ctx, gx, GENRE_PILL_Y, pillW, pillH, 10, 0.045);

		ctx.fillStyle = rgba(accent, 0.9);
		ctx.beginPath();
		ctx.arc(gx + 14, GENRE_PILL_Y + pillH / 2, 2.3, 0, Math.PI * 2);
		ctx.fill();

		ctx.fillStyle = "#e4e4e7";
		ctx.textBaseline = "middle";
		ctx.fillText(label, gx + 22, GENRE_PILL_Y + pillH / 2 + 0.5);
		ctx.textBaseline = "alphabetic";
		gx += pillW + 8;
	}
}

function drawFooter(
	ctx: CanvasRenderingContext2D,
	profile: UserProfile,
	stats: ProfileStats | undefined,
	locale: UiLocale,
) {
	const appearance = resolveProfileAppearance(profile, stats, locale);
	ctx.strokeStyle = "rgba(255,255,255,0.06)";
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(PAD, FOOTER_DIVIDER_Y);
	ctx.lineTo(WRAPPED_CARD_WIDTH - PAD, FOOTER_DIVIDER_Y);
	ctx.stroke();

	ctx.textBaseline = "alphabetic";
	ctx.fillStyle = "#71717a";
	ctx.font = `500 11px ${FONT_STACK}`;
	ctx.textAlign = "left";
	ctx.fillText(
		`waluna · ${profile.name} · ${appearance.levelLabel}`,
		PAD,
		598,
	);
	ctx.textAlign = "right";
	ctx.fillText(
		new Date().toLocaleDateString(locale),
		WRAPPED_CARD_WIDTH - PAD,
		598,
	);
}

function buildOverlayLayer(locale: UiLocale) {
	const { canvas, ctx } = createLayer(locale);
	const gradient = ctx.createLinearGradient(0, 0, 0, BANNER_HEIGHT);
	gradient.addColorStop(0, "rgba(9,9,11,0.42)");
	gradient.addColorStop(0.25, "rgba(9,9,11,0.22)");
	gradient.addColorStop(0.55, "rgba(9,9,11,0.58)");
	gradient.addColorStop(0.82, "rgba(9,9,11,0.92)");
	gradient.addColorStop(1, "rgba(9,9,11,1)");
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
	return canvas;
}

export function createWrappedCardRenderer(
	assets: WrappedCardAssets,
	profile: UserProfile,
	stats: ProfileStats | undefined,
	favorites: WrappedFavoriteItem[],
	locale: UiLocale = getUiLocale(),
): WrappedCardRenderer {
	const accent = resolveColorRgb(profile.accentColor, [212, 212, 216]);
	const themeTokens = computeProfileThemeTokens(
		profile.profileTheme,
		Boolean(profile.profileTheme?.enabled),
	);
	const frame = getFrameColors(profile.cosmetics, profile.accentColor);
	const framePrimary = resolveColorRgb(frame.primary, accent);
	const frameSecondary = resolveColorRgb(frame.secondary, [113, 113, 122]);
	const appearance = resolveProfileAppearance(profile, stats, locale);
	const bannerFraming = parseProfileMediaFraming(profile.banner).framing;
	const overlayLayer = buildOverlayLayer(locale);

	// Precompute deterministic subtle particles for the exported card
	const particleSeeds = Array.from({ length: 26 }, (_, i) => ({
		x: ((i * 197 + 41) % WRAPPED_CARD_WIDTH),
		y: ((i * 73 + 19) % (BANNER_HEIGHT - 30)),
		size: 1.3 + (i % 4) * 0.75,
		phase: (i * 0.7) % (Math.PI * 2),
	}));

	const content = createLayer(locale);
	drawHeader(content.ctx, assets, profile, stats, accent, locale);
	drawKpiGrid(content.ctx, stats, locale);
	drawScoreChart(content.ctx, stats, accent, locale);
	drawTimeOfDayChart(content.ctx, stats, accent, locale);
	drawFavorites(content.ctx, assets, favorites, accent, locale);
	drawGenres(content.ctx, stats, accent, locale);
	drawFooter(content.ctx, profile, stats, locale);

	// Crisp subtle outer Waluna frame line (or themed gradient rim border)
	if (themeTokens.isThemed) {
		const rimGrad = content.ctx.createLinearGradient(0, 12, 0, WRAPPED_CARD_HEIGHT - 12);
		rimGrad.addColorStop(0, themeTokens.primaryColor);
		rimGrad.addColorStop(1, themeTokens.accentColor);
		content.ctx.strokeStyle = rimGrad;
		content.ctx.lineWidth = 2.5;
	} else {
		content.ctx.strokeStyle = "rgba(255,255,255,0.075)";
		content.ctx.lineWidth = 1;
	}
	drawRoundedRect(
		content.ctx,
		12,
		12,
		WRAPPED_CARD_WIDTH - 24,
		WRAPPED_CARD_HEIGHT - 24,
		24,
	);
	content.ctx.stroke();

	const avatarCx = HEADER_AVATAR_X + HEADER_AVATAR_SIZE / 2;
	const avatarCy = HEADER_AVATAR_Y + HEADER_AVATAR_SIZE / 2;
	const avatarRingRadius = HEADER_AVATAR_SIZE / 2 + 2.5;

	const drawBackdrop = (ctx: CanvasRenderingContext2D, phase: number) => {
		if (themeTokens.isThemed) {
			const grad = ctx.createLinearGradient(0, 0, 0, WRAPPED_CARD_HEIGHT);
			grad.addColorStop(0, themeTokens.primaryColor);
			grad.addColorStop(1, themeTokens.accentColor);
			ctx.fillStyle = grad;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);

			const scrim = ctx.createLinearGradient(0, 0, 0, WRAPPED_CARD_HEIGHT);
			scrim.addColorStop(0, `rgba(10, 10, 14, ${themeTokens.scrimAlpha.toFixed(3)})`);
			scrim.addColorStop(
				1,
				`rgba(10, 10, 14, ${Math.min(0.88, themeTokens.scrimAlpha + 0.08).toFixed(3)})`,
			);
			ctx.fillStyle = scrim;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);
		} else {
			ctx.fillStyle = "#09090b";
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, WRAPPED_CARD_HEIGHT);
		}

		if (assets.banner) {
			const zoom = 1.03 + 0.015 * Math.sin(phase);
			const panX = 6 * Math.cos(phase);
			const panY = 2 * Math.sin(phase);
			ctx.save();
			ctx.beginPath();
			ctx.rect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
			ctx.clip();
			drawCoverImage(
				ctx,
				assets.banner,
				0,
				0,
				WRAPPED_CARD_WIDTH,
				BANNER_HEIGHT,
				bannerFraming,
				zoom,
				panX,
				panY,
			);
			ctx.restore();
			if (themeTokens.isThemed) {
				const topRgb = parseHexColor(themeTokens.surfaceTopHex);
				const fade = ctx.createLinearGradient(0, 0, 0, BANNER_HEIGHT);
				fade.addColorStop(0, `rgba(${topRgb.r},${topRgb.g},${topRgb.b},0.28)`);
				fade.addColorStop(0.55, `rgba(${topRgb.r},${topRgb.g},${topRgb.b},0.72)`);
				fade.addColorStop(1, `rgba(${topRgb.r},${topRgb.g},${topRgb.b},1)`);
				ctx.fillStyle = fade;
				ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
			} else {
				ctx.drawImage(overlayLayer, 0, 0);
			}
		} else if (!themeTokens.isThemed) {
			const bg = ctx.createLinearGradient(0, 0, 0, BANNER_HEIGHT);
			bg.addColorStop(0, "#121216");
			bg.addColorStop(1, "#09090b");
			ctx.fillStyle = bg;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);

			const glow = ctx.createRadialGradient(
				WRAPPED_CARD_WIDTH * 0.5,
				-30,
				20,
				WRAPPED_CARD_WIDTH * 0.5,
				-30,
				560,
			);
			glow.addColorStop(0, rgba(accent, 0.22));
			glow.addColorStop(1, rgba(accent, 0));
			ctx.fillStyle = glow;
			ctx.fillRect(0, 0, WRAPPED_CARD_WIDTH, BANNER_HEIGHT);
		}

		// Subtle ambient particles matching profile's bannerEffect
		if (appearance.bannerEffect !== "none") {
			ctx.save();
			for (const p of particleSeeds) {
				const py =
					(p.y + (phase / (Math.PI * 2)) * 34) % Math.max(40, BANNER_HEIGHT - 20);
				const fade = Math.max(0, 1 - py / BANNER_HEIGHT);
				const twinkle = 0.55 + 0.45 * Math.sin(phase + p.phase);
				if (appearance.bannerEffect === "sakura") {
					ctx.fillStyle = `rgba(249, 168, 212, ${(0.35 * fade * twinkle).toFixed(3)})`;
					ctx.beginPath();
					ctx.ellipse(p.x, py, p.size * 1.6, p.size * 0.9, p.phase, 0, Math.PI * 2);
					ctx.fill();
				} else if (appearance.bannerEffect === "rain") {
					ctx.strokeStyle = `rgba(186, 230, 253, ${(0.28 * fade).toFixed(3)})`;
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.moveTo(p.x, py);
					ctx.lineTo(p.x - 3, py - 12);
					ctx.stroke();
				} else if (appearance.bannerEffect === "wired_grid") {
					ctx.fillStyle = `rgba(125, 211, 252, ${(0.26 * fade * twinkle).toFixed(3)})`;
					ctx.fillRect(p.x, py, 28, 1);
				} else {
					ctx.fillStyle = `rgba(244, 244, 245, ${(0.36 * fade * twinkle).toFixed(3)})`;
					ctx.beginPath();
					ctx.arc(p.x, py, p.size, 0, Math.PI * 2);
					ctx.fill();
				}
			}
			ctx.restore();
		}
	};

	const drawAvatarFrame = (ctx: CanvasRenderingContext2D, phase: number) => {
		if (assets.decoration && profile.avatarDecoration) {
			const scale =
				Number.isFinite(profile.avatarDecoration.scale) &&
				profile.avatarDecoration.scale > 0
					? Math.min(1.5, Math.max(1.0, profile.avatarDecoration.scale))
					: 1.2;
			const decSize = HEADER_AVATAR_SIZE * scale;
			ctx.save();
			ctx.drawImage(
				assets.decoration,
				avatarCx - decSize / 2,
				avatarCy - decSize / 2,
				decSize,
				decSize,
			);
			ctx.restore();
			return;
		}
		if (frame.id === "none") {
			ctx.save();
			ctx.strokeStyle = "rgba(255,255,255,0.16)";
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(avatarCx, avatarCy, avatarRingRadius, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();
			return;
		}

		const ringGrad = ctx.createLinearGradient(
			avatarCx - avatarRingRadius * Math.cos(phase),
			avatarCy - avatarRingRadius * Math.sin(phase),
			avatarCx + avatarRingRadius * Math.cos(phase),
			avatarCy + avatarRingRadius * Math.sin(phase),
		);
		if (frame.id === "prism" || frame.customStyle === "prism") {
			ringGrad.addColorStop(0, "#f9a8d4");
			ringGrad.addColorStop(0.35, "#fde68a");
			ringGrad.addColorStop(0.7, "#38bdf8");
			ringGrad.addColorStop(1, "#c084fc");
		} else {
			ringGrad.addColorStop(0, rgba(framePrimary, 0.96));
			ringGrad.addColorStop(1, rgba(frameSecondary, 0.72));
		}

		ctx.save();
		ctx.strokeStyle = ringGrad;
		ctx.lineWidth = 3;
		ctx.shadowColor = rgba(framePrimary, 0.55);
		ctx.shadowBlur = 12;
		ctx.beginPath();
		ctx.arc(avatarCx, avatarCy, avatarRingRadius, 0, Math.PI * 2);
		ctx.stroke();
		ctx.restore();

		// Orbit dot for orbital / constellation / custom orbital
		const styleKey = frame.id === "custom" ? frame.customStyle : frame.id;
		if (styleKey === "orbital" || styleKey === "constellation") {
			const orbitR = avatarRingRadius + 4.5;
			const ox = avatarCx + Math.cos(phase) * orbitR;
			const oy = avatarCy + Math.sin(phase) * orbitR;
			ctx.save();
			ctx.fillStyle = rgba(framePrimary, 0.95);
			ctx.beginPath();
			ctx.arc(ox, oy, 3, 0, Math.PI * 2);
			ctx.fill();
			ctx.restore();
		}
	};

	const drawFrame = (ctx: CanvasRenderingContext2D, timeSeconds: number) => {
		const phase = (timeSeconds / WRAPPED_GIF_DURATION_SECONDS) * Math.PI * 2;
		drawBackdrop(ctx, phase);
		ctx.drawImage(content.canvas, 0, 0);
		drawAvatarFrame(ctx, phase);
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
	if (!ctx) throw new Error(t("profileWrapped.canvasUnavailable"));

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
