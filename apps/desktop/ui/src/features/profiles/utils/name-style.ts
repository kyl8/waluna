import {
	type CosmeticFontInfo,
	listCosmeticFontsFn,
	type NameStyleConfig,
	type NameStyleEffect,
} from "@/server/cosmetics";
import { getClientApiUrl } from "@/server/utils";
import {
	isValidHexColor,
	parseHexColor,
	relativeLuminance,
	rgbToHex,
} from "./profile-theme";

export interface BuiltinNameFont {
	id: string;
	label: string;
	fontFamily: string;
	category: "discord" | "lain";
	sampleScale?: number;
}

export const BUILTIN_NAME_FONTS: BuiltinNameFont[] = [
	{
		id: "default",
		label: "Default",
		fontFamily: "var(--waluna-font-sans)",
		category: "discord",
	},
	{
		id: "zilla-slab",
		label: "Tempo",
		fontFamily: '"WalunaNS_ZillaSlab", Georgia, serif',
		category: "discord",
	},
	{
		id: "cherry-bomb-one",
		label: "Sakura",
		fontFamily: '"WalunaNS_CherryBombOne", var(--waluna-font-sans)',
		category: "discord",
		sampleScale: 1.06,
	},
	{
		id: "chicle",
		label: "Jellybean",
		fontFamily: '"WalunaNS_Chicle", var(--waluna-font-sans)',
		category: "discord",
		sampleScale: 1.12,
	},
	{
		id: "museo-moderno",
		label: "Modern",
		fontFamily: '"WalunaNS_MuseoModerno", var(--waluna-font-sans)',
		category: "discord",
	},
	{
		id: "cinzel-decorative",
		label: "Medieval",
		fontFamily: '"WalunaNS_CinzelDecorative", Georgia, serif',
		category: "discord",
		sampleScale: 0.96,
	},
	{
		id: "pixelify-sans",
		label: "8Bit",
		fontFamily: '"WalunaNS_PixelifySans", monospace',
		category: "discord",
		sampleScale: 1.05,
	},
	{
		id: "unifraktur-maguntia",
		label: "Vampyre",
		fontFamily: '"WalunaNS_UnifrakturMaguntia", Georgia, serif',
		category: "discord",
		sampleScale: 1.12,
	},
	{
		id: "bangers",
		label: "Monkey Bars",
		fontFamily: '"WalunaNS_Bangers", Impact, sans-serif',
		category: "discord",
		sampleScale: 1.12,
	},
	{
		id: "orbitron",
		label: "Mainframe",
		fontFamily: '"WalunaNS_Orbitron", var(--waluna-font-sans)',
		category: "discord",
		sampleScale: 0.92,
	},
	{
		id: "metal-mania",
		label: "Headbang",
		fontFamily: '"WalunaNS_MetalMania", Georgia, serif',
		category: "discord",
		sampleScale: 1.1,
	},
	{
		id: "permanent-marker",
		label: "Journal",
		fontFamily: '"WalunaNS_PermanentMarker", cursive',
		category: "discord",
	},
	{
		id: "biorhyme",
		label: "BioRhyme",
		fontFamily: '"WalunaNS_BioRhyme", Georgia, serif',
		category: "discord",
		sampleScale: 0.96,
	},
	{
		id: "cormorant-garamond",
		label: "Frieren Serif",
		fontFamily: '"WalunaNS_CormorantGaramond", Georgia, serif',
		category: "discord",
		sampleScale: 1.12,
	},
	// Serial Experiments Lain inspired collection (prefers exact installed font if present, falls back to bundled offline OFL twin)
	{
		id: "love-letter-tw",
		label: "Love Letter Tw",
		fontFamily:
			'"Love LetterTW", "Love Letter Tw", "WalunaNS_CourierPrime", monospace',
		category: "lain",
		sampleScale: 0.98,
	},
	{
		id: "trixie-cyrg-plain",
		label: "TrixieCyrG Plain",
		fontFamily:
			'"TrixieCyrG Plain", "TrixieCyrG", "WalunaNS_SpecialElite", monospace',
		category: "lain",
		sampleScale: 0.98,
	},
	{
		id: "narrowband-prime",
		label: "Narrowband Prime ICG",
		fontFamily:
			'"Narrowband Prime ICG", "WalunaNS_VT323", "WalunaNS_ShareTechMono", monospace',
		category: "lain",
		sampleScale: 1.16,
	},
	{
		id: "moms-typewriter",
		label: "Mom's Typewriter",
		fontFamily:
			'"Mom\'s Typewriter", "MomsTypewriter", "WalunaNS_SpecialElite", monospace',
		category: "lain",
		sampleScale: 0.98,
	},
];

export const LAIN_COLOR_PALETTES: Array<{
	id: string;
	name: string;
	colors: string[];
}> = [
	{
		id: "wired-phosphor",
		name: "Wired Phosphor",
		colors: ["#e4e4e7", "#38bdf8", "#0284c7", "#1e3a8a"],
	},
	{
		id: "cyberia-red",
		name: "Cyberia Red",
		colors: ["#f43f5e", "#dc2626", "#7f1d1d", "#fb7185"],
	},
	{
		id: "layer-07-crt",
		name: "Layer 07 CRT",
		colors: ["#a3e635", "#22d3ee", "#e4e4e7", "#6366f1"],
	},
	{
		id: "tachibana-dusk",
		name: "Tachibana Dusk",
		colors: ["#c084fc", "#f43f5e", "#38bdf8", "#818cf8"],
	},
	{
		id: "static-monochrome",
		name: "Wired Static",
		colors: ["#fafafa", "#a1a1aa", "#52525b", "#e4e4e7"],
	},
];

export interface NameStyleEffectMeta {
	id: NameStyleEffect;
	label: string;
	group: "discord" | "custom";
	colorSlots: number;
	defaultColors: string[];
}

export const NAME_STYLE_EFFECTS: NameStyleEffectMeta[] = [
	{
		id: "solid",
		label: "Solid",
		group: "discord",
		colorSlots: 1,
		defaultColors: ["#ffffff"],
	},
	{
		id: "gradient",
		label: "Gradient",
		group: "discord",
		colorSlots: 2,
		defaultColors: ["#ff5ca8", "#5c7cff"],
	},
	{
		id: "neon",
		label: "Neon",
		group: "discord",
		colorSlots: 1,
		defaultColors: ["#38bdf8"],
	},
	{
		id: "toon",
		label: "Toon",
		group: "discord",
		colorSlots: 1,
		defaultColors: ["#ec4899"],
	},
	{
		id: "pop",
		label: "Pop",
		group: "discord",
		colorSlots: 1,
		defaultColors: ["#a855f7"],
	},
	{
		id: "gummy",
		label: "Gummy",
		group: "discord",
		colorSlots: 4,
		defaultColors: ["#ff6b6b", "#facc15", "#4ade80", "#60a5fa"],
	},
	{
		id: "prism",
		label: "Prism",
		group: "discord",
		colorSlots: 5,
		defaultColors: ["#ff5f6d", "#ffc371", "#47e891", "#4facfe", "#b06ab3"],
	},
	{
		id: "glow",
		label: "Glow",
		group: "discord",
		colorSlots: 1,
		defaultColors: ["#ff6ec7"],
	},
	{
		id: "rainbow",
		label: "Rainbow",
		group: "custom",
		colorSlots: 0,
		defaultColors: ["#ff4d6d", "#ffe66d", "#38bdf8"],
	},
	{
		id: "hue-cycle",
		label: "RGB Shift",
		group: "custom",
		colorSlots: 1,
		defaultColors: ["#ff5ca8"],
	},
	{
		id: "aurora",
		label: "Aurora",
		group: "custom",
		colorSlots: 3,
		defaultColors: ["#38bdf8", "#818cf8", "#f472b6"],
	},
	{
		id: "shiny",
		label: "Shiny",
		group: "custom",
		colorSlots: 1,
		defaultColors: ["#e2e8f0"],
	},
	{
		id: "sparkles",
		label: "Sparkles",
		group: "custom",
		colorSlots: 2,
		defaultColors: ["#f472b6", "#fde047"],
	},
	{
		id: "glitch",
		label: "Glitch",
		group: "custom",
		colorSlots: 1,
		defaultColors: ["#e4e4e7"],
	},
];

export interface NameStylePreset {
	id: string;
	label: string;
	tag?: "discord" | "lain" | "custom";
	config: NameStyleConfig | null;
}

export const NAME_STYLE_PRESETS: NameStylePreset[] = [
	{
		id: "candy-gothic",
		label: "Candy Gothic",
		tag: "discord",
		config: {
			effect: "gummy",
			colors: ["#ff6b6b", "#facc15", "#4ade80", "#60a5fa"],
			font: "unifraktur-maguntia",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "candy-gothic",
		},
	},
	{
		id: "sakura-toon",
		label: "Sakura Toon",
		tag: "discord",
		config: {
			effect: "toon",
			colors: ["#ec4899"],
			font: "cherry-bomb-one",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "sakura-toon",
		},
	},
	{
		id: "neon-flicker",
		label: "Neon Flicker",
		tag: "discord",
		config: {
			effect: "neon",
			colors: ["#38bdf8"],
			font: "orbitron",
			glowIntensity: 1.1,
			speed: 1.0,
			presetId: "neon-flicker",
		},
	},
	{
		id: "five-color-prism",
		label: "5-Color Prism",
		tag: "discord",
		config: {
			effect: "prism",
			colors: ["#ff5f6d", "#ffc371", "#47e891", "#4facfe", "#b06ab3"],
			font: "museo-moderno",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "five-color-prism",
		},
	},
	{
		id: "white-pop",
		label: "White Pop",
		tag: "discord",
		config: {
			effect: "pop",
			colors: ["#a855f7"],
			font: "bangers",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "white-pop",
		},
	},
	{
		id: "pink-bloom",
		label: "Pink Bloom",
		tag: "discord",
		config: {
			effect: "glow",
			colors: ["#ff6ec7"],
			font: "chicle",
			glowIntensity: 1.15,
			speed: 1.0,
			presetId: "pink-bloom",
		},
	},
	{
		id: "rainbow-flow",
		label: "Rainbow Flow",
		tag: "custom",
		config: {
			effect: "rainbow",
			colors: ["#ff4d6d", "#ffe66d", "#38bdf8"],
			outline: { enabled: true, color: "#141418", width: 2.0 },
			font: "default",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "rainbow-flow",
		},
	},
	{
		id: "rgb-shift",
		label: "RGB Shift",
		tag: "custom",
		config: {
			effect: "hue-cycle",
			colors: ["#ff5ca8"],
			font: "pixelify-sans",
			glowIntensity: 1.1,
			speed: 1.0,
			presetId: "rgb-shift",
		},
	},
	{
		id: "wired-lain",
		label: "Wired Lain",
		tag: "lain",
		config: {
			effect: "glitch",
			colors: ["#e4e4e7"],
			font: "trixie-cyrg-plain",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "wired-lain",
		},
	},
	{
		id: "cyberia-lain",
		label: "Cyberia Lain",
		tag: "lain",
		config: {
			effect: "neon",
			colors: ["#f43f5e"],
			font: "love-letter-tw",
			glowIntensity: 1.15,
			speed: 1.0,
			presetId: "cyberia-lain",
		},
	},
	{
		id: "layer-07-crt",
		label: "Layer 07 CRT",
		tag: "lain",
		config: {
			effect: "shiny",
			colors: ["#38bdf8"],
			font: "narrowband-prime",
			glowIntensity: 1.0,
			speed: 1.1,
			presetId: "layer-07-crt",
		},
	},
	{
		id: "moms-protocol",
		label: "Mom's Protocol",
		tag: "lain",
		config: {
			effect: "gradient",
			colors: ["#f43f5e", "#6366f1"],
			font: "moms-typewriter",
			glowIntensity: 1.0,
			speed: 1.0,
			presetId: "moms-protocol",
		},
	},
	{
		id: "frieren-serif",
		label: "Frieren Serif",
		tag: "custom",
		config: {
			effect: "shiny",
			colors: ["#e2e8f0"],
			font: "cormorant-garamond",
			glowIntensity: 1.0,
			speed: 0.9,
			presetId: "frieren-serif",
		},
	},
	{
		id: "default-clean",
		label: "Default Clean",
		config: null,
	},
];

// --- 1:1 Discord Color Math (from 3limssmile/Discord-Profile-Editor discord-theme.js) ---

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
	if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
	else if (max === gn) h = (bn - rn) / d + 2;
	else h = (rn - gn) / d + 4;
	return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
	const hh = ((h % 360) + 360) % 360;
	const ss = Math.max(0, Math.min(1, s));
	const ll = Math.max(0, Math.min(1, l));
	const c = (1 - Math.abs(2 * ll - 1)) * ss;
	const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
	const m = ll - c / 2;
	let r = 0;
	let g = 0;
	let b = 0;
	if (hh < 60) [r, g, b] = [c, x, 0];
	else if (hh < 120) [r, g, b] = [x, c, 0];
	else if (hh < 180) [r, g, b] = [0, c, x];
	else if (hh < 240) [r, g, b] = [0, x, c];
	else if (hh < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function contrastRatio(hexA: string, hexB: string): number {
	const l1 = relativeLuminance(hexA);
	const l2 = relativeLuminance(hexB);
	const bright = Math.max(l1, l2);
	const dark = Math.min(l1, l2);
	return (bright + 0.05) / (dark + 0.05);
}

export function contrastAdjustForDarkBg(
	rawHex: string,
	minRatio = 3.0,
	bgHex = "#141418",
): string {
	let hex = isValidHexColor(rawHex) ? rawHex.trim().toLowerCase() : "#ffffff";
	for (let i = 0; i < 10 && contrastRatio(hex, bgHex) < minRatio; i++) {
		const { r, g, b } = parseHexColor(hex);
		const [h, s, l] = rgbToHsl(r, g, b);
		if (l >= 0.94) break;
		hex = hslToHex(h, s, Math.min(0.95, l + 0.05));
	}
	return hex;
}

export interface DiscordNamePalette {
	main: string;
	light1: string;
	light2: string;
	dark1: string;
	dark2: string;
	toonStroke: string;
	neonStroke: string;
}

/** Exact 1:1 port of Discord's `namePalette(hex)` derivation. */
export function deriveDiscordNamePalette(rawHex: string): DiscordNamePalette {
	const main = contrastAdjustForDarkBg(rawHex, 3.0);
	const { r, g, b } = parseHexColor(main);
	const [h, s, l] = rgbToHsl(r, g, b);
	return {
		main,
		light1: hslToHex(h, s, Math.min(1, 1.2 * l)),
		light2: hslToHex(h, s, Math.min(1, 1.6 * l)),
		dark1: hslToHex(h, s, Math.max(0, 0.6 * l)),
		dark2: hslToHex(h, s, Math.max(0, 0.2 * l)),
		toonStroke: hslToHex(h, s, Math.max(0.12, 0.4 * l)),
		neonStroke: hslToHex(h, Math.min(1, 1.2 * s), Math.min(0.6, l + 0.1)),
	};
}

export function resolveNameFontFamily(fontId: string | null | undefined): string {
	if (!fontId || fontId === "default") return "var(--waluna-font-sans)";
	if (fontId.startsWith("custom:")) {
		const clean = fontId.slice("custom:".length).replace(/[^a-zA-Z0-9_-]/g, "");
		if (clean) return `"WalunaCustomFont_${clean}", var(--waluna-font-sans)`;
	}
	const builtin = BUILTIN_NAME_FONTS.find((f) => f.id === fontId);
	return builtin ? builtin.fontFamily : "var(--waluna-font-sans)";
}

export function isNameStyleActive(
	style: NameStyleConfig | null | undefined,
): boolean {
	if (!style) return false;
	if (style.effect && style.effect !== "none") return true;
	if (style.font && style.font !== "default") return true;
	if (style.outline?.enabled) return true;
	return false;
}

// --- Dynamic Custom Font Loader via Browser FontFace API (Zero Restart) ---

const loadedCustomFonts = new Set<string>();
const pendingCustomFonts = new Map<string, Promise<void>>();

export async function ensureCustomFontLoaded(
	fontId: string,
	customUrl?: string | null,
): Promise<void> {
	if (typeof window === "undefined" || typeof FontFace === "undefined") return;
	if (!fontId.startsWith("custom:")) return;
	const clean = fontId.slice("custom:".length).replace(/[^a-zA-Z0-9_-]/g, "");
	if (!clean || loadedCustomFonts.has(clean)) return;
	const existing = pendingCustomFonts.get(clean);
	if (existing) return existing;

	const family = `WalunaCustomFont_${clean}`;
	const relUrl = customUrl || `/api/v1/cosmetics/fonts/${encodeURIComponent(clean)}/file`;
	const fullUrl = relUrl.startsWith("http")
		? relUrl
		: `${getClientApiUrl()}${relUrl}`;

	const task = (async () => {
		try {
			const face = new FontFace(family, `url("${fullUrl}")`);
			const loaded = await face.load();
			document.fonts.add(loaded);
			loadedCustomFonts.add(clean);
		} catch {
			// Safe fallback to Waluna UI font
		} finally {
			pendingCustomFonts.delete(clean);
		}
	})();
	pendingCustomFonts.set(clean, task);
	return task;
}

export async function preloadAllCustomFonts(): Promise<CosmeticFontInfo[]> {
	try {
		const fonts = await listCosmeticFontsFn();
		await Promise.all(
			fonts
				.filter((f) => f.isCustom)
				.map((f) => ensureCustomFontLoaded(f.id, f.url)),
		);
		return fonts;
	} catch {
		return [];
	}
}

/** One-click "Surprise Me" generator picking a harmonious Font + Effect + Palette. */
export function generateSurpriseNameStyle(
	availableFonts?: string[],
): NameStyleConfig {
	const pools = [
		["#ff6b6b", "#facc15", "#4ade80", "#60a5fa", "#c084fc"],
		["#ec4899", "#a855f7", "#38bdf8", "#818cf8", "#f472b6"],
		["#f43f5e", "#fb7185", "#f97316", "#facc15", "#fda4af"],
		["#22d3ee", "#38bdf8", "#818cf8", "#a855f7", "#34d399"],
		["#4ade80", "#2dd4bf", "#38bdf8", "#60a5fa", "#a3e635"],
		...LAIN_COLOR_PALETTES.map((p) => p.colors),
	];
	const effects: NameStyleEffect[] = [
		"solid",
		"gradient",
		"neon",
		"toon",
		"pop",
		"gummy",
		"prism",
		"glow",
		"rainbow",
		"hue-cycle",
		"aurora",
		"shiny",
		"sparkles",
		"glitch",
	];
	const fonts =
		availableFonts && availableFonts.length > 0
			? availableFonts
			: BUILTIN_NAME_FONTS.map((f) => f.id);

	const effect = effects[Math.floor(Math.random() * effects.length)];
	const font = fonts[Math.floor(Math.random() * fonts.length)];
	const palette = pools[Math.floor(Math.random() * pools.length)];
	const meta = NAME_STYLE_EFFECTS.find((e) => e.id === effect);
	const count = Math.max(1, meta?.colorSlots ?? 1);
	const colors = Array.from(
		{ length: count },
		(_, i) => palette[i % palette.length],
	);
	const useOutline = effect === "rainbow" || (effect === "gradient" && Math.random() > 0.65);

	return {
		effect,
		colors,
		outline: useOutline
			? { enabled: true, color: "#141418", width: 2.0 }
			: undefined,
		font,
		glowIntensity: 1.0,
		speed: 1.0,
		presetId: null,
	};
}
