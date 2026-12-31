export interface KaraokePalette {
	colors: [string, string, string];
	glowRgba: [string, string, string];
}

const DEFAULT_PALETTE: KaraokePalette = {
	colors: ["#e4e4e7", "#c4b5fd", "#93c5fd"],
	glowRgba: [
		"rgba(228, 228, 231, 0.55)",
		"rgba(196, 181, 253, 0.6)",
		"rgba(147, 197, 253, 0.6)",
	],
};

const paletteCache = new Map<string, KaraokePalette>();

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
	if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
	else if (max === gn) h = ((bn - rn) / d + 2) / 6;
	else h = ((rn - gn) / d + 4) / 6;
	return [h * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const hn = ((h % 360) + 360) % 360 / 360;
	if (s === 0) {
		const v = Math.round(l * 255);
		return [v, v, v];
	}
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	const hue2rgb = (t: number) => {
		let tt = t;
		if (tt < 0) tt += 1;
		if (tt > 1) tt -= 1;
		if (tt < 1 / 6) return p + (q - p) * 6 * tt;
		if (tt < 1 / 2) return q;
		if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
		return p;
	};
	return [
		Math.round(hue2rgb(hn + 1 / 3) * 255),
		Math.round(hue2rgb(hn) * 255),
		Math.round(hue2rgb(hn - 1 / 3) * 255),
	];
}

function rgbToHex(r: number, g: number, b: number): string {
	const toHex = (n: number) =>
		Math.max(0, Math.min(255, Math.round(n)))
			.toString(16)
			.padStart(2, "0");
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Normalizes any sampled hue into a soft, luminous pastel fansub-typesetting tone
 * that stays crisp and elegant on dark Waluna surfaces.
 */
function toLuminousTone(hue: number, sat: number): { hex: string; rgba: string } {
	const cleanSat = Math.max(0.45, Math.min(0.82, sat * 1.15));
	const cleanLight = 0.76;
	const [r, g, b] = hslToRgb(hue, cleanSat, cleanLight);
	return {
		hex: rgbToHex(r, g, b),
		rgba: `rgba(${r}, ${g}, ${b}, 0.62)`,
	};
}

/**
 * Extracts a 3-color harmonious luminous palette from an anime cover/thumbnail URL
 * via a tiny 24x24 offscreen canvas. Cached by URL.
 */
export async function extractKaraokePalette(
	imageUrl?: string | null,
): Promise<KaraokePalette> {
	const url = imageUrl?.trim();
	if (!url || typeof window === "undefined") return DEFAULT_PALETTE;
	const existing = paletteCache.get(url);
	if (existing) return existing;

	try {
		const img = await new Promise<HTMLImageElement>((resolve, reject) => {
			const el = new Image();
			el.crossOrigin = "anonymous";
			el.decoding = "async";
			el.onload = () => resolve(el);
			el.onerror = reject;
			el.src = url;
		});

		const size = 24;
		const canvas = document.createElement("canvas");
		canvas.width = size;
		canvas.height = size;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) return DEFAULT_PALETTE;

		ctx.drawImage(img, 0, 0, size, size);
		const data = ctx.getImageData(0, 0, size, size).data;

		// Bucket pixels into 12 hue sectors (30 deg each), weighted by saturation & mid-lightness
		const buckets = Array.from({ length: 12 }, () => ({
			weight: 0,
			hueSum: 0,
			satSum: 0,
			count: 0,
		}));

		for (let i = 0; i < data.length; i += 4) {
			const a = data[i + 3];
			if (a < 180) continue;
			const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
			// Ignore near-black, near-white, and desaturated grays
			if (s < 0.14 || l < 0.12 || l > 0.92) continue;
			const idx = Math.floor(h / 30) % 12;
			const weight = s * (1 - Math.abs(l - 0.55) * 1.1);
			const b = buckets[idx];
			b.weight += weight;
			b.hueSum += h * weight;
			b.satSum += s * weight;
			b.count += 1;
		}

		const ranked = buckets
			.map((b, idx) => ({ ...b, idx }))
			.filter((b) => b.weight > 0.05)
			.sort((a, b) => b.weight - a.weight);

		if (ranked.length === 0) {
			paletteCache.set(url, DEFAULT_PALETTE);
			return DEFAULT_PALETTE;
		}

		// Pick up to 3 visually distinct hues (>= 35 deg apart)
		const chosen: Array<{ hue: number; sat: number }> = [];
		for (const bucket of ranked) {
			const hue = bucket.hueSum / bucket.weight;
			const sat = bucket.satSum / bucket.weight;
			const tooClose = chosen.some((c) => {
				const diff = Math.abs(c.hue - hue);
				return Math.min(diff, 360 - diff) < 35;
			});
			if (!tooClose) {
				chosen.push({ hue, sat });
				if (chosen.length === 3) break;
			}
		}

		// Fill remaining slots with analogous/triadic companions so all 3 tones are cohesive
		const base = chosen[0];
		while (chosen.length < 3) {
			const offset = chosen.length === 1 ? 38 : -34;
			chosen.push({
				hue: (base.hue + offset + 360) % 360,
				sat: Math.max(0.45, base.sat * 0.9),
			});
		}

		const tones = chosen.map((c) => toLuminousTone(c.hue, c.sat));
		const palette: KaraokePalette = {
			colors: [tones[0].hex, tones[1].hex, tones[2].hex],
			glowRgba: [tones[0].rgba, tones[1].rgba, tones[2].rgba],
		};
		paletteCache.set(url, palette);
		return palette;
	} catch {
		return DEFAULT_PALETTE;
	}
}

export function getDefaultKaraokePalette(): KaraokePalette {
	return DEFAULT_PALETTE;
}
