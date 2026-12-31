import type { CSSProperties } from "react";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import type { ProfileTheme } from "@/server/cosmetics";
import { getClientApiUrl } from "@/server/utils";
import { resolveProfileMediaUrl } from "../components/profile-avatar-view";

export interface ProfileThemePreset {
	id: string;
	nameKey:
		| "cosmetics.theme.preset.crimsonWeb"
		| "cosmetics.theme.preset.sakuraDusk"
		| "cosmetics.theme.preset.midnightViolet"
		| "cosmetics.theme.preset.emeraldForest"
		| "cosmetics.theme.preset.sunsetAmber"
		| "cosmetics.theme.preset.cyberCyan"
		| "cosmetics.theme.preset.obsidianMonochrome"
		| "cosmetics.theme.preset.defaultDark";
	enabled: boolean;
	primaryColor: string;
	accentColor: string;
	intensity: number;
}

export const PROFILE_THEME_PRESETS: ProfileThemePreset[] = [
	{
		id: "crimson-web",
		nameKey: "cosmetics.theme.preset.crimsonWeb",
		enabled: true,
		primaryColor: "#7f1d1d",
		accentColor: "#1e3a8a",
		intensity: 0.85,
	},
	{
		id: "sakura-dusk",
		nameKey: "cosmetics.theme.preset.sakuraDusk",
		enabled: true,
		primaryColor: "#9d174d",
		accentColor: "#3b0764",
		intensity: 0.85,
	},
	{
		id: "midnight-violet",
		nameKey: "cosmetics.theme.preset.midnightViolet",
		enabled: true,
		primaryColor: "#312e81",
		accentColor: "#0f172a",
		intensity: 0.85,
	},
	{
		id: "emerald-forest",
		nameKey: "cosmetics.theme.preset.emeraldForest",
		enabled: true,
		primaryColor: "#065f46",
		accentColor: "#0f172a",
		intensity: 0.85,
	},
	{
		id: "sunset-amber",
		nameKey: "cosmetics.theme.preset.sunsetAmber",
		enabled: true,
		primaryColor: "#9a3412",
		accentColor: "#4c0519",
		intensity: 0.85,
	},
	{
		id: "cyber-cyan",
		nameKey: "cosmetics.theme.preset.cyberCyan",
		enabled: true,
		primaryColor: "#155e75",
		accentColor: "#1e1b4b",
		intensity: 0.85,
	},
	{
		id: "obsidian-monochrome",
		nameKey: "cosmetics.theme.preset.obsidianMonochrome",
		enabled: true,
		primaryColor: "#27272a",
		accentColor: "#09090b",
		intensity: 0.85,
	},
	{
		id: "default-dark",
		nameKey: "cosmetics.theme.preset.defaultDark",
		enabled: false,
		primaryColor: "#18181b",
		accentColor: "#09090b",
		intensity: 0.85,
	},
];

export const DEFAULT_PROFILE_THEME: ProfileTheme = {
	enabled: false,
	primaryColor: "#7f1d1d",
	accentColor: "#1e3a8a",
	intensity: 0.85,
	presetId: "default-dark",
};

export interface RgbTuple {
	r: number;
	g: number;
	b: number;
}

export function isValidHexColor(hex: string | null | undefined): boolean {
	return Boolean(hex && /^#[0-9a-fA-F]{6}$/.test(hex.trim()));
}

export function parseHexColor(hex: string): RgbTuple {
	const clean = isValidHexColor(hex) ? hex.trim() : "#111115";
	return {
		r: Number.parseInt(clean.slice(1, 3), 16),
		g: Number.parseInt(clean.slice(3, 5), 16),
		b: Number.parseInt(clean.slice(5, 7), 16),
	};
}

export function rgbToHex(r: number, g: number, b: number): string {
	const clamp = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, "0");
	return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

/** WCAG 2.1 relative luminance (0.0 black .. 1.0 white). */
export function relativeLuminance(hex: string): number {
	const { r, g, b } = parseHexColor(hex);
	const lin = (channel: number) => {
		const s = channel / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Blend foreground hex color over dark glass scrim rgba(10,10,14,scrimAlpha). */
export function blendOverScrim(hex: string, scrimAlpha: number): string {
	const { r, g, b } = parseHexColor(hex);
	const a = Math.max(0, Math.min(1, scrimAlpha));
	const inv = 1 - a;
	return rgbToHex(r * inv + 10 * a, g * inv + 10 * a, b * inv + 14 * a);
}

export function rgbaFromHex(hex: string, alpha: number): string {
	const { r, g, b } = parseHexColor(hex);
	return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export interface ComputedProfileThemeTokens {
	isThemed: boolean;
	primaryColor: string;
	accentColor: string;
	intensity: number;
	scrimAlpha: number;
	surfaceTopHex: string;
	surfaceBottomHex: string;
	rimGradient: string;
	bodyGradient: string;
	bannerFadeGradient: string;
	pillBg: string;
	pillBorder: string;
	cssVars: CSSProperties;
}

/**
 * Deterministic Discord-inspired Profile Theme color engine with automatic WCAG readability guard.
 * - Dynamically tightens the dark glass scrim when bright/pastel colors are picked so white text
 *   always retains crisp legibility (>= 4.5:1 contrast).
 * - Computes exact surfaceTopHex so the banner bottom fade melts seamlessly into the themed body.
 */
export function computeProfileThemeTokens(
	theme: ProfileTheme | null | undefined,
	cosmeticsEnabled: boolean,
): ComputedProfileThemeTokens {
	if (
		!cosmeticsEnabled ||
		!theme ||
		!theme.enabled ||
		!isValidHexColor(theme.primaryColor) ||
		!isValidHexColor(theme.accentColor)
	) {
		return {
			isThemed: false,
			primaryColor: "#111115",
			accentColor: "#111115",
			intensity: 0,
			scrimAlpha: 1,
			surfaceTopHex: "#111115",
			surfaceBottomHex: "#111115",
			rimGradient: "none",
			bodyGradient: "#111115",
			bannerFadeGradient:
				"linear-gradient(to top, #111115 0%, rgba(17, 17, 21, 0.62) 48%, transparent 100%)",
			pillBg: "rgba(255, 255, 255, 0.05)",
			pillBorder: "rgba(255, 255, 255, 0.07)",
			cssVars: {},
		};
	}

	const primary = theme.primaryColor.trim().toLowerCase();
	const accent = theme.accentColor.trim().toLowerCase();
	const intensity = Number.isFinite(theme.intensity)
		? Math.max(0.2, Math.min(1.0, theme.intensity))
		: 0.85;

	// Base glass scrim per spec: 1 - intensity * 0.55
	// Auto-contrast guard: brighten-heavy/pastel colors smoothly pull scrim higher so text stays >= 4.5:1
	const lumPrimary = relativeLuminance(primary);
	const lumAccent = relativeLuminance(accent);
	const avgLum = (lumPrimary + lumAccent) / 2;
	const maxLum = Math.max(lumPrimary, lumAccent);
	const baseScrim = 1 - intensity * 0.55;
	const contrastBoost =
		maxLum > 0.22 ? Math.min(0.36, (avgLum * 0.55 + maxLum * 0.45 - 0.16) * 0.58) : 0;
	const scrimAlpha = Math.max(0.32, Math.min(0.82, baseScrim + contrastBoost));

	const surfaceTopHex = blendOverScrim(primary, scrimAlpha);
	const surfaceBottomHex = blendOverScrim(accent, scrimAlpha);
	const rimGradient = `linear-gradient(180deg, ${primary} 0%, ${accent} 100%)`;
	const bodyGradient = `linear-gradient(180deg, rgba(10, 10, 14, ${scrimAlpha.toFixed(3)}) 0%, rgba(10, 10, 14, ${Math.min(0.88, scrimAlpha + 0.06).toFixed(3)}) 100%), linear-gradient(180deg, ${primary} 0%, ${accent} 100%)`;
	const bannerFadeGradient = `linear-gradient(to top, ${surfaceTopHex} 0%, ${rgbaFromHex(surfaceTopHex, 0.72)} 45%, transparent 100%)`;
	const pillBg = `color-mix(in srgb, ${accent} 22%, rgba(0, 0, 0, 0.45))`;
	const pillBorder = `color-mix(in srgb, ${accent} 38%, rgba(255, 255, 255, 0.12))`;
	const divider = `color-mix(in srgb, ${accent} 26%, rgba(255, 255, 255, 0.08))`;

	const cssVars = {
		"--profile-primary": primary,
		"--profile-accent": accent,
		"--profile-surface": surfaceTopHex,
		"--profile-surface-bottom": surfaceBottomHex,
		"--profile-pill-bg": pillBg,
		"--profile-pill-border": pillBorder,
		"--profile-border": rimGradient,
		"--profile-divider": divider,
		"--profile-text": "#ffffff",
		"--profile-text-muted": "rgba(255, 255, 255, 0.78)",
	} as CSSProperties;

	return {
		isThemed: true,
		primaryColor: primary,
		accentColor: accent,
		intensity,
		scrimAlpha,
		surfaceTopHex,
		surfaceBottomHex,
		rimGradient,
		bodyGradient,
		bannerFadeGradient,
		pillBg,
		pillBorder,
		cssVars,
	};
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	switch (max) {
		case rn:
			h = (gn - bn) / d + (gn < bn ? 6 : 0);
			break;
		case gn:
			h = (bn - rn) / d + 2;
			break;
		default:
			h = (rn - gn) / d + 4;
			break;
	}
	return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RgbTuple {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0;
	let g = 0;
	let b = 0;
	if (h < 60) [r, g, b] = [c, x, 0];
	else if (h < 120) [r, g, b] = [x, c, 0];
	else if (h < 180) [r, g, b] = [0, c, x];
	else if (h < 240) [r, g, b] = [0, x, c];
	else if (h < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	return {
		r: Math.round((r + m) * 255),
		g: Math.round((g + m) * 255),
		b: Math.round((b + m) * 255),
	};
}

/** Tune extracted colors into rich dark-first theme tones (avoiding muddy grey or blinding white). */
function tuneExtractedTone(r: number, g: number, b: number, targetMaxL: number): string {
	const [h, s, l] = rgbToHsl(r, g, b);
	const tunedS = Math.max(0.28, Math.min(0.86, s * 1.15));
	const tunedL = Math.max(0.18, Math.min(targetMaxL, l));
	const out = hslToRgb(h, tunedS, tunedL);
	return rgbToHex(out.r, out.g, out.b);
}

/**
 * Pure client-side Canvas palette extractor ("Match Banner Colors"):
 * Quantizes pixels from the user's banner (or avatar fallback) into a harmonious
 * dominant Primary color + visually distinct Accent color with zero external API calls.
 */
export async function extractThemeColorsFromImage(
	rawSource: string | null | undefined,
): Promise<{ primaryColor: string; accentColor: string } | null> {
	if (typeof window === "undefined" || !rawSource) return null;
	const resolved = resolveProfileMediaUrl(rawSource);
	if (!resolved) return null;
	const url =
		/^https?:\/\//i.test(resolved) && !resolved.startsWith(getClientApiUrl())
			? toWalunaImageUrl(resolved)
			: resolved;

	let objectUrl: string | null = null;
	try {
		const img = await new Promise<HTMLImageElement | null>((resolve) => {
			const load = (src: string, cors: boolean) => {
				const el = new Image();
				if (cors) el.crossOrigin = "anonymous";
				el.decoding = "async";
				el.onload = () => resolve(el);
				el.onerror = () => resolve(null);
				el.src = src;
			};
			fetch(url, { mode: "cors", credentials: "omit", cache: "force-cache" })
				.then((res) => (res.ok ? res.blob() : null))
				.then((blob) => {
					if (blob) {
						objectUrl = URL.createObjectURL(blob);
						load(objectUrl, false);
					} else {
						load(url, true);
					}
				})
				.catch(() => load(url, true));
		});
		if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return null;

		const size = 48;
		const canvas = document.createElement("canvas");
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return null;
		ctx.drawImage(img, 0, 0, size, size);
		const { data } = ctx.getImageData(0, 0, size, size);

		// 5-bit quantized color buckets weighted by saturation & mid-range luminance
		const buckets = new Map<
			number,
			{ rSum: number; gSum: number; bSum: number; count: number; score: number }
		>();
		for (let i = 0; i < data.length; i += 4) {
			const a = data[i + 3];
			if (a < 180) continue;
			const r = data[i];
			const g = data[i + 1];
			const b = data[i + 2];
			const [, s, l] = rgbToHsl(r, g, b);
			if (l < 0.07 || l > 0.92) continue;

			const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
			const weight = 0.35 + s * 1.65 + (1 - Math.abs(l - 0.45)) * 0.5;
			const cur = buckets.get(key);
			if (cur) {
				cur.rSum += r;
				cur.gSum += g;
				cur.bSum += b;
				cur.count += 1;
				cur.score += weight;
			} else {
				buckets.set(key, { rSum: r, gSum: g, bSum: b, count: 1, score: weight });
			}
		}

		if (buckets.size === 0) return null;
		const sorted = Array.from(buckets.values())
			.map((b) => ({
				r: b.rSum / b.count,
				g: b.gSum / b.count,
				b: b.bSum / b.count,
				score: b.score,
			}))
			.sort((a, b) => b.score - a.score);

		const top = sorted[0];
		const [topH] = rgbToHsl(top.r, top.g, top.b);

		// Pick the highest-scoring color that has clear visual separation from Primary
		let secondary = sorted[1] ?? top;
		let bestDistScore = -1;
		for (let i = 1; i < Math.min(sorted.length, 24); i++) {
			const cand = sorted[i];
			const dr = cand.r - top.r;
			const dg = cand.g - top.g;
			const db = cand.b - top.b;
			const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db);
			const [ch, cs] = rgbToHsl(cand.r, cand.g, cand.b);
			const hueDiff = Math.min(Math.abs(ch - topH), 360 - Math.abs(ch - topH));
			if (rgbDist < 42 && hueDiff < 24) continue;
			const combined = cand.score * (0.6 + rgbDist / 260) * (0.7 + cs);
			if (combined > bestDistScore) {
				bestDistScore = combined;
				secondary = cand;
			}
		}

		const primaryColor = tuneExtractedTone(top.r, top.g, top.b, 0.44);
		let accentColor = tuneExtractedTone(secondary.r, secondary.g, secondary.b, 0.36);
		if (accentColor === primaryColor) {
			const [h, s, l] = rgbToHsl(top.r, top.g, top.b);
			const shifted = hslToRgb((h + 38) % 360, Math.max(0.3, s), Math.max(0.16, l * 0.65));
			accentColor = rgbToHex(shifted.r, shifted.g, shifted.b);
		}
		return { primaryColor, accentColor };
	} catch {
		return null;
	} finally {
		if (objectUrl) {
			URL.revokeObjectURL(objectUrl);
		}
	}
}
