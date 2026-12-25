import type { CSSProperties } from "react";
import type {
	ProfileBadge,
	ProfileBadgeRarity,
	ProfileCosmetics,
	ProfileStats,
	UserProfile,
} from "@/server/profiles";

export type AvatarFrameId =
	| "none"
	| "pulse"
	| "orbital"
	| "wired"
	| "eclipse"
	| "sakura"
	| "abyss"
	| "alchemy"
	| "aurora"
	| "solar"
	| "constellation"
	| "prism"
	| "custom";

export type NameStyleId =
	| "default"
	| "silver_shimmer"
	| "wired_cyan"
	| "sakura"
	| "pop_outline"
	| "amber"
	| "amethyst"
	| "aurora"
	| "abyss_glow"
	| "frieren_mana"
	| "tempest_aura"
	| "death_crimson"
	| "rainbow_shift"
	| "prism"
	| "custom";

export type ProfileFontId =
	| "default"
	| "lain_tech"
	| "lain_orbitron"
	| "frieren_cinzel"
	| "pop_fredoka"
	| "shonen_bangers"
	| "pirate_one"
	| "gothic_death"
	| "manga_marker"
	| "script_kaushan"
	| "pixel_silkscreen";

export type BannerEffectId =
	| "none"
	| "stardust"
	| "rain"
	| "sakura"
	| "snow"
	| "wired_grid";

export interface CosmeticRequirement {
	requiredLevel?: number;
	requiredBadgeId?: string;
	/** AniList IDs — watching any one of these unlocks the cosmetic */
	requiredAnimeIds?: number[];
	requiredAnimeName?: string;
	ownerOnly?: boolean;
}

export interface ProfileFontDef extends CosmeticRequirement {
	id: ProfileFontId;
	name: string;
	animeTag: string;
	fontFamily: string;
	letterSpacing?: string;
}

export interface AvatarFrameDef extends CosmeticRequirement {
	id: AvatarFrameId;
	name: string;
	description: string;
	primary: string;
	secondary: string;
	animated: boolean;
}

export interface NameStyleDef extends CosmeticRequirement {
	id: NameStyleId;
	name: string;
	description: string;
	colors: [string, string, ...string[]];
	animated: boolean;
	className: string;
}

export interface BannerEffectDef extends CosmeticRequirement {
	id: BannerEffectId;
	name: string;
	description: string;
	previewColor: string;
}

export interface LainTitleDef {
	id: string;
	layerCode: string;
	name: string;
	requiredLevel: number;
}

export const PROFILE_FONTS: readonly ProfileFontDef[] = [
	{
		id: "default",
		name: "Waluna Sans",
		animeTag: "Padrão",
		fontFamily: '"Inter", "Geist", system-ui, sans-serif',
		requiredLevel: 1,
	},
	{
		id: "lain_tech",
		name: "Wired Terminal",
		animeTag: "Serial Experiments Lain",
		fontFamily: '"WalunaLainTech", ui-monospace, monospace',
		letterSpacing: "0.03em",
		requiredLevel: 1,
	},
	{
		id: "pop_fredoka",
		name: "Pop Round",
		animeTag: "Discord Pop",
		fontFamily: '"WalunaPopFredoka", system-ui, sans-serif',
		requiredLevel: 2,
	},
	{
		id: "lain_orbitron",
		name: "Navi Cyber",
		animeTag: "Serial Experiments Lain",
		fontFamily: '"WalunaLainOrbitron", system-ui, sans-serif',
		letterSpacing: "0.04em",
		requiredLevel: 4,
		requiredAnimeIds: [339],
		requiredAnimeName: "Serial Experiments Lain",
	},
	{
		id: "frieren_cinzel",
		name: "Élfica Clássica",
		animeTag: "Sousou no Frieren",
		fontFamily: '"WalunaFrierenCinzel", Georgia, serif',
		letterSpacing: "0.02em",
		requiredLevel: 8,
		requiredAnimeIds: [154587, 182255],
		requiredAnimeName: "Frieren",
	},
	{
		id: "manga_marker",
		name: "Pincel Mangá",
		animeTag: "Kekkai Sensen",
		fontFamily: '"WalunaMangaMarker", cursive, sans-serif',
		requiredLevel: 12,
		requiredAnimeIds: [20727, 20755],
		requiredAnimeName: "Kekkai Sensen",
	},
	{
		id: "script_kaushan",
		name: "Caligrafia",
		animeTag: "Magi · Made in Abyss",
		fontFamily: '"WalunaScriptKaushan", cursive, serif',
		requiredLevel: 16,
		requiredAnimeIds: [14513, 97986],
		requiredAnimeName: "Magi / Made in Abyss",
	},
	{
		id: "shonen_bangers",
		name: "Shonen Impact",
		animeTag: "Dragon Ball · Gurren Lagann",
		fontFamily: '"WalunaShonenBangers", Impact, sans-serif',
		letterSpacing: "0.05em",
		requiredLevel: 20,
		requiredAnimeIds: [223, 813, 2001],
		requiredAnimeName: "Dragon Ball / Gurren Lagann",
	},
	{
		id: "pirate_one",
		name: "Grand Line",
		animeTag: "One Piece",
		fontFamily: '"WalunaPirateOne", Georgia, serif',
		letterSpacing: "0.03em",
		requiredLevel: 25,
		requiredAnimeIds: [21],
		requiredAnimeName: "One Piece",
	},
	{
		id: "gothic_death",
		name: "Shinigami Gótica",
		animeTag: "Death Note · GANGSTA.",
		fontFamily: '"WalunaGothicDeath", Georgia, serif',
		letterSpacing: "0.02em",
		requiredLevel: 30,
		requiredAnimeIds: [1535, 20773],
		requiredAnimeName: "Death Note / GANGSTA.",
	},
	{
		id: "pixel_silkscreen",
		name: "Arcade Pixel",
		animeTag: "Log Horizon · Retro",
		fontFamily: '"WalunaPixelSilkscreen", ui-monospace, monospace',
		requiredLevel: 35,
		requiredAnimeIds: [17265],
		requiredAnimeName: "Log Horizon",
	},
];

/** Maps each achievement ID to its matching anime font */
export const BADGE_FONT_MAP: Record<string, ProfileFontId> = {
	first_dive: "script_kaushan", // Made in Abyss
	night_owl: "manga_marker", // Kekkai Sensen
	marathon: "shonen_bangers", // Assassination Classroom
	genre_explorer: "script_kaushan", // Magi
	critic: "gothic_death", // Death Note
	completionist: "frieren_cinzel", // Fullmetal Alchemist
	century: "shonen_bangers", // Hunter x Hunter
	tempest: "pop_fredoka", // Tensei Shitara Slime
	spiral_power: "shonen_bangers", // Gurren Lagann
	ergastulum: "gothic_death", // GANGSTA.
	quindecim: "frieren_cinzel", // Death Parade
	frieren_journey: "frieren_cinzel", // Sousou no Frieren
};

export function getFontStyle(fontId?: string | null): CSSProperties {
	if (!fontId || fontId === "default") return {};
	const def = PROFILE_FONTS.find((f) => f.id === fontId);
	if (!def) return {};
	return {
		fontFamily: def.fontFamily,
		letterSpacing: def.letterSpacing,
	};
}

export function getFontFamilyString(fontId?: string | null): string {
	const def = PROFILE_FONTS.find((f) => f.id === fontId);
	return def?.fontFamily ?? '"Inter", "Geist", system-ui, sans-serif';
}

export const LAIN_LEVEL_TITLES: readonly LainTitleDef[] = [
	{ id: "layer_00", layerCode: "Layer 00", name: "Weird", requiredLevel: 1 },
	{ id: "layer_01", layerCode: "Layer 01", name: "Navi", requiredLevel: 3 },
	{ id: "layer_02", layerCode: "Layer 02", name: "Psyche", requiredLevel: 6 },
	{ id: "layer_03", layerCode: "Layer 03", name: "Accela", requiredLevel: 10 },
	{
		id: "layer_04",
		layerCode: "Layer 04",
		name: "Protocol 7",
		requiredLevel: 15,
	},
	{
		id: "layer_05",
		layerCode: "Layer 05",
		name: "Distortion",
		requiredLevel: 22,
	},
	{ id: "layer_06", layerCode: "Layer 06", name: "Knights", requiredLevel: 30 },
	{ id: "layer_07", layerCode: "Layer 07", name: "Cyberia", requiredLevel: 40 },
	{ id: "layer_08", layerCode: "Layer 08", name: "Wired", requiredLevel: 52 },
	{
		id: "layer_09",
		layerCode: "Layer 09",
		name: "Present Day, Present Time",
		requiredLevel: 65,
	},
	{
		id: "layer_10",
		layerCode: "Layer 10",
		name: "Close the World",
		requiredLevel: 80,
	},
	{
		id: "layer_11",
		layerCode: "Layer 11",
		name: "God of the Wired",
		requiredLevel: 100,
	},
];

export const AVATAR_FRAMES: readonly AvatarFrameDef[] = [
	{
		id: "none",
		name: "Padrão",
		description: "Borda minimalista clássica",
		primary: "#3f3f46",
		secondary: "#27272a",
		animated: false,
		requiredLevel: 1,
	},
	{
		id: "pulse",
		name: "Pulso Sutil",
		description: "Aura respirando na cor do perfil",
		primary: "#e4e4e7",
		secondary: "#71717a",
		animated: true,
		requiredLevel: 1,
	},
	{
		id: "orbital",
		name: "Órbita Dupla",
		description: "Anel orbital com satélites luminosos",
		primary: "#f4f4f5",
		secondary: "#52525b",
		animated: true,
		requiredLevel: 3,
	},
	{
		id: "wired",
		name: "Protocol 7",
		description: "Arcos técnicos ciano em rotação",
		primary: "#38bdf8",
		secondary: "#818cf8",
		animated: true,
		requiredLevel: 8,
		requiredAnimeIds: [339],
		requiredAnimeName: "Serial Experiments Lain",
	},
	{
		id: "eclipse",
		name: "Eclipse Lunar",
		description: "Corona monocromática prata minimalista",
		primary: "#fafafa",
		secondary: "#52525b",
		animated: true,
		requiredLevel: 15,
	},
	{
		id: "sakura",
		name: "Quartzo Rosa",
		description: "Anel luminoso rosa suave em rotação",
		primary: "#f9a8d4",
		secondary: "#f472b6",
		animated: true,
		requiredLevel: 22,
	},
	{
		id: "abyss",
		name: "Relíquia do Abismo",
		description: "Arcos finos turquesa e âmbar",
		primary: "#2dd4bf",
		secondary: "#fbbf24",
		animated: true,
		requiredLevel: 32,
		requiredAnimeIds: [97986, 114745],
		requiredAnimeName: "Made in Abyss",
	},
	{
		id: "alchemy",
		name: "Transmutação",
		description: "Anel duplo carmesim e dourado",
		primary: "#f87171",
		secondary: "#fbbf24",
		animated: true,
		requiredLevel: 42,
		requiredAnimeIds: [5114],
		requiredAnimeName: "Fullmetal Alchemist: Brotherhood",
	},
	{
		id: "aurora",
		name: "Aurora Boreal",
		description: "Ondas suaves ciano e violeta",
		primary: "#22d3ee",
		secondary: "#a78bfa",
		animated: true,
		requiredLevel: 50,
	},
	{
		id: "solar",
		name: "Corona Solar",
		description: "Halo dourado e âmbar em rotação",
		primary: "#fbbf24",
		secondary: "#f97316",
		animated: true,
		requiredLevel: 65,
		requiredAnimeIds: [2001],
		requiredAnimeName: "Gurren Lagann",
	},
	{
		id: "constellation",
		name: "Estelar",
		description: "Anel azul celeste com órbita fina",
		primary: "#93c5fd",
		secondary: "#c4b5fd",
		animated: true,
		requiredLevel: 80,
		requiredAnimeIds: [154587, 182255],
		requiredAnimeName: "Frieren",
	},
	{
		id: "prism",
		name: "Prisma Holo",
		description: "Arco holográfico suave contínuo",
		primary: "#f472b6",
		secondary: "#38bdf8",
		animated: true,
		requiredLevel: 100,
	},
];

export const NAME_STYLES: readonly NameStyleDef[] = [
	{
		id: "default",
		name: "Branco Waluna",
		description: "Tipografia limpa original",
		colors: ["#fafafa", "#e4e4e7"],
		animated: false,
		className: "text-zinc-50",
		requiredLevel: 1,
	},
	{
		id: "silver_shimmer",
		name: "Reflexo Prata",
		description: "Brilho metálico passando devagar",
		colors: ["#a1a1aa", "#ffffff", "#a1a1aa"],
		animated: true,
		className: "waluna-name-silver-shimmer",
		requiredLevel: 2,
	},
	{
		id: "wired_cyan",
		name: "Ciano Wired",
		description: "Pulso azul gelo e ciano",
		colors: ["#e0f2fe", "#38bdf8", "#818cf8"],
		animated: true,
		className: "waluna-name-wired-cyan",
		requiredLevel: 5,
		requiredAnimeIds: [339],
		requiredAnimeName: "Serial Experiments Lain",
	},
	{
		id: "pop_outline",
		name: "Pop Contorno",
		description: "Rosa vibrante com contorno estilo Discord",
		colors: ["#fbcfe8", "#f472b6", "#ec4899"],
		animated: true,
		className: "waluna-name-pop-outline",
		requiredLevel: 8,
	},
	{
		id: "sakura",
		name: "Sakura",
		description: "Degradê rosa suave",
		colors: ["#fce7f3", "#f9a8d4", "#f472b6"],
		animated: true,
		className: "waluna-name-sakura",
		requiredLevel: 12,
	},
	{
		id: "abyss_glow",
		name: "Luz do Abismo",
		description: "Turquesa profundo com brilho âmbar",
		colors: ["#5eead4", "#2dd4bf", "#fbbf24"],
		animated: true,
		className: "waluna-name-abyss",
		requiredLevel: 16,
		requiredAnimeIds: [97986, 114745],
		requiredAnimeName: "Made in Abyss",
	},
	{
		id: "amber",
		name: "Ouro Real",
		description: "Dourado metálico quente",
		colors: ["#fef3c7", "#fbbf24", "#f59e0b"],
		animated: true,
		className: "waluna-name-amber",
		requiredLevel: 20,
	},
	{
		id: "frieren_mana",
		name: "Mana de Frieren",
		description: "Azul celestial e prata etérea",
		colors: ["#e0f2fe", "#93c5fd", "#c4b5fd"],
		animated: true,
		className: "waluna-name-frieren",
		requiredLevel: 24,
		requiredAnimeIds: [154587, 182255],
		requiredAnimeName: "Frieren",
	},
	{
		id: "tempest_aura",
		name: "Aura Tempest",
		description: "Azul slime elétrico e dourado",
		colors: ["#38bdf8", "#60a5fa", "#fde047"],
		animated: true,
		className: "waluna-name-tempest",
		requiredLevel: 28,
		requiredAnimeIds: [101280],
		requiredAnimeName: "Tensei Shitara Slime",
	},
	{
		id: "amethyst",
		name: "Ametista",
		description: "Violeta lunar com brilho",
		colors: ["#ede9fe", "#c084fc", "#818cf8"],
		animated: true,
		className: "waluna-name-amethyst",
		requiredLevel: 34,
	},
	{
		id: "aurora",
		name: "Aurora Fluida",
		description: "Esmeralda, ciano e lavanda",
		colors: ["#6ee7b7", "#38bdf8", "#c084fc"],
		animated: true,
		className: "waluna-name-aurora",
		requiredLevel: 45,
	},
	{
		id: "death_crimson",
		name: "Shinigami",
		description: "Carmesim sombrio pulsante",
		colors: ["#fecdd3", "#fb7185", "#be123c"],
		animated: true,
		className: "waluna-name-crimson",
		requiredLevel: 55,
		requiredAnimeIds: [1535, 20773],
		requiredAnimeName: "Death Note / GANGSTA.",
	},
	{
		id: "rainbow_shift",
		name: "Rainbow Fluido",
		description: "Arco-íris vivo em ciclo contínuo",
		colors: ["#ff6b9d", "#ffd166", "#5eead4", "#60a5fa", "#c084fc"],
		animated: true,
		className: "waluna-name-rainbow",
		requiredLevel: 70,
	},
	{
		id: "prism",
		name: "Prisma Pastel",
		description: "Espectro holográfico suave",
		colors: ["#f9a8d4", "#fde68a", "#67e8f9", "#c4b5fd"],
		animated: true,
		className: "waluna-name-prism",
		requiredLevel: 90,
	},
];

export const BANNER_EFFECTS: readonly BannerEffectDef[] = [
	{
		id: "none",
		name: "Nenhum",
		description: "Banner limpo sem partículas",
		previewColor: "#52525b",
		requiredLevel: 1,
	},
	{
		id: "stardust",
		name: "Poeira Estelar",
		description: "Pontos luminosos flutuando devagar",
		previewColor: "#e4e4e7",
		requiredLevel: 5,
	},
	{
		id: "rain",
		name: "Chuva Fina",
		description: "Gotas sutis diagonais no escuro",
		previewColor: "#93c5fd",
		requiredLevel: 15,
	},
	{
		id: "sakura",
		name: "Pétalas",
		description: "Pétalas leves caindo no vento",
		previewColor: "#f9a8d4",
		requiredLevel: 30,
	},
	{
		id: "snow",
		name: "Neve Suave",
		description: "Flocos discretos em queda lenta",
		previewColor: "#f4f4f5",
		requiredLevel: 50,
	},
	{
		id: "wired_grid",
		name: "Sinal Wired",
		description: "Pulsos de dados minimalistas",
		previewColor: "#38bdf8",
		requiredLevel: 70,
		requiredAnimeIds: [339],
		requiredAnimeName: "Serial Experiments Lain",
	},
];

export const RARITY_META: Record<
	ProfileBadgeRarity,
	{
		label: string;
		textClass: string;
		pillClass: string;
		cardClass: string;
		color: string;
	}
> = {
	common: {
		label: "Comum",
		textClass: "text-zinc-400",
		pillClass: "bg-white/[0.05] text-zinc-300",
		cardClass: "waluna-badge-common",
		color: "#a1a1aa",
	},
	rare: {
		label: "Rara",
		textClass: "text-sky-300",
		pillClass: "bg-sky-400/12 text-sky-200",
		cardClass: "waluna-badge-rare",
		color: "#38bdf8",
	},
	epic: {
		label: "Épica",
		textClass: "text-violet-300",
		pillClass: "bg-violet-400/14 text-violet-200",
		cardClass: "waluna-badge-epic",
		color: "#c084fc",
	},
	mythic: {
		label: "Mítica",
		textClass: "text-amber-300",
		pillClass: "bg-amber-400/14 text-amber-200",
		cardClass: "waluna-badge-mythic",
		color: "#fbbf24",
	},
};

export function normalizeBadgeRarity(raw?: string): ProfileBadgeRarity {
	if (raw === "rare" || raw === "epic" || raw === "mythic") return raw;
	return "common";
}

export function isCosmeticUnlocked(
	req: CosmeticRequirement,
	level: number,
	badges: ProfileBadge[] | undefined,
	unlockedAll: boolean,
	watchedAnimeIds?: number[],
): boolean {
	if (unlockedAll) return true;
	if (req.ownerOnly) return false;
	const levelOk = !req.requiredLevel || level >= req.requiredLevel;
	const badgeOk =
		!req.requiredBadgeId ||
		Boolean(badges?.some((b) => b.id === req.requiredBadgeId && b.unlocked));
	const animeOk =
		!req.requiredAnimeIds?.length ||
		Boolean(
			watchedAnimeIds &&
				req.requiredAnimeIds.some((id) => watchedAnimeIds.includes(id)),
		);

	// Unlock if level threshold OR special badge OR watched the themed anime!
	if (req.requiredLevel && (req.requiredBadgeId || req.requiredAnimeIds?.length)) {
		return (
			levelOk ||
			(Boolean(req.requiredBadgeId) && badgeOk) ||
			(Boolean(req.requiredAnimeIds?.length) && animeOk)
		);
	}
	return levelOk && badgeOk && animeOk;
}

export function formatUnlockRequirement(
	req: CosmeticRequirement,
	badges?: ProfileBadge[],
): string {
	if (req.ownerOnly) return "Debug";
	const parts: string[] = [];
	if (req.requiredAnimeName) {
		parts.push(`Ver ${req.requiredAnimeName}`);
	}
	if (req.requiredLevel && req.requiredLevel > 1) {
		parts.push(`Nv. ${req.requiredLevel}`);
	}
	if (req.requiredBadgeId) {
		const badgeName =
			badges?.find((b) => b.id === req.requiredBadgeId)?.name ??
			req.requiredBadgeId;
		parts.push(badgeName);
	}
	return parts.join(" · ") || "Liberado";
}

export interface ResolvedProfileAppearance {
	level: number;
	levelLabel: string;
	layerCode: string | null;
	title: string;
	ownerBadge: string | null;
	avatarFrame: AvatarFrameId;
	nameStyle: NameStyleId;
	nameFont: ProfileFontId;
	titleStyle: NameStyleId;
	titleFont: ProfileFontId;
	bannerEffect: BannerEffectId;
	unlockedAll: boolean;
	hasCustomOverride: boolean;
}

export function resolveProfileAppearance(
	profile: UserProfile | undefined | null,
	stats?: ProfileStats | null,
): ResolvedProfileAppearance {
	const c: ProfileCosmetics = profile?.cosmetics ?? {};
	const unlockedAll = Boolean(c.unlockedAll);
	const computedLevel = stats?.level?.level ?? 1;
	const effectiveLevel =
		typeof c.customLevel === "number" && c.customLevel > 0
			? c.customLevel
			: computedLevel;
	const levelLabel = c.customLevelLabel?.trim()
		? c.customLevelLabel.trim()
		: `Nv. ${effectiveLevel}`;

	let title = stats?.level?.title ?? "Weird";
	let layerCode: string | null = stats?.level?.layerCode ?? "Layer 00";

	if (c.customTitle?.trim()) {
		title = c.customTitle.trim();
		layerCode = null;
	} else if (c.selectedTitle) {
		const found = LAIN_LEVEL_TITLES.find((t) => t.id === c.selectedTitle);
		if (found && (unlockedAll || effectiveLevel >= found.requiredLevel)) {
			title = found.name;
			layerCode = found.layerCode;
		}
	}

	const avatarFrame = (c.avatarFrame || "none") as AvatarFrameId;
	const nameStyle = (c.nameStyle || "default") as NameStyleId;
	const nameFont = (c.nameFont || "default") as ProfileFontId;
	const titleStyle = (c.titleStyle || "default") as NameStyleId;
	const titleFont = (c.titleFont || "default") as ProfileFontId;
	const bannerEffect = (c.bannerEffect || "none") as BannerEffectId;

	const hasCustomOverride = Boolean(
		c.customTitle ||
			c.customLevel ||
			c.customLevelLabel ||
			c.customBadgeLabel ||
			c.customNameColor ||
			c.customFrameColor ||
			c.customTitleColor ||
			c.customBadgeColor,
	);

	return {
		level: effectiveLevel,
		levelLabel,
		layerCode,
		title,
		ownerBadge: c.customBadgeLabel?.trim() || null,
		avatarFrame,
		nameStyle,
		nameFont,
		titleStyle,
		titleFont,
		bannerEffect,
		unlockedAll,
		hasCustomOverride,
	};
}

export function getTextStylePresentation(
	styleId: string | undefined | null,
	custom?: {
		color?: string | null;
		colorEnd?: string | null;
		animated?: boolean;
		fontId?: string | null;
	},
): {
	className: string;
	style?: CSSProperties;
	colors: string[];
	animated: boolean;
} {
	const fontStyle = getFontStyle(custom?.fontId);

	if (styleId === "custom" && custom?.color) {
		const c1 = custom.color;
		const c2 = custom.colorEnd || c1;
		if (c1 !== c2 || custom.animated) {
			return {
				className: custom.animated
					? "waluna-name-gradient waluna-name-custom-animated"
					: "waluna-name-gradient",
				style: {
					...fontStyle,
					backgroundImage: `linear-gradient(100deg, ${c1}, ${c2}, ${c1})`,
				},
				colors: [c1, c2],
				animated: Boolean(custom.animated),
			};
		}
		return {
			className: "",
			style: { ...fontStyle, color: c1 },
			colors: [c1],
			animated: false,
		};
	}

	const def = NAME_STYLES.find((s) => s.id === styleId) ?? NAME_STYLES[0];
	return {
		className: def.className,
		style: Object.keys(fontStyle).length > 0 ? fontStyle : undefined,
		colors: [...def.colors],
		animated: def.animated,
	};
}

export function getNameStylePresentation(cosmetics?: ProfileCosmetics | null) {
	return getTextStylePresentation(cosmetics?.nameStyle, {
		color: cosmetics?.customNameColor,
		colorEnd: cosmetics?.customNameColorEnd,
		animated: cosmetics?.customNameAnimated,
		fontId: cosmetics?.nameFont,
	});
}

export function getTitleStylePresentation(cosmetics?: ProfileCosmetics | null) {
	const useCustom = Boolean(cosmetics?.customTitleColor);
	return getTextStylePresentation(
		useCustom ? "custom" : cosmetics?.titleStyle || "default",
		{
			color: cosmetics?.customTitleColor,
			colorEnd: cosmetics?.customTitleColorEnd,
			animated: cosmetics?.customTitleAnimated,
			fontId: cosmetics?.titleFont,
		},
	);
}

export function getOwnerBadgePresentation(cosmetics?: ProfileCosmetics | null) {
	const useCustom = Boolean(cosmetics?.customBadgeColor);
	return getTextStylePresentation(useCustom ? "custom" : "default", {
		color: cosmetics?.customBadgeColor,
		colorEnd: cosmetics?.customBadgeColorEnd,
		animated: cosmetics?.customBadgeAnimated,
		fontId: cosmetics?.customBadgeFont,
	});
}

export function getFrameColors(
	cosmetics?: ProfileCosmetics | null,
	accentColor?: string,
): {
	id: AvatarFrameId;
	primary: string;
	secondary: string;
	customStyle: string;
} {
	const id = (cosmetics?.avatarFrame || "none") as AvatarFrameId;
	if (id === "custom" && cosmetics?.customFrameColor) {
		return {
			id: "custom",
			primary: cosmetics.customFrameColor,
			secondary: cosmetics.customFrameColorEnd || cosmetics.customFrameColor,
			customStyle: cosmetics.customFrameStyle || "orbital",
		};
	}
	const def = AVATAR_FRAMES.find((f) => f.id === id);
	if (!def || id === "none") {
		return {
			id: "none",
			primary: "#3f3f46",
			secondary: "#27272a",
			customStyle: "none",
		};
	}
	if (id === "pulse" && accentColor) {
		return {
			id: "pulse",
			primary: accentColor,
			secondary: "#a1a1aa",
			customStyle: "pulse",
		};
	}
	return {
		id,
		primary: def.primary,
		secondary: def.secondary,
		customStyle: id,
	};
}
