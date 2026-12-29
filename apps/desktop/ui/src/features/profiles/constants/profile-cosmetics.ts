import {
	getUiLocale,
	t,
	type TranslationKey,
	type UiLocale,
} from "@/lib/i18n";
import type {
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

export type BannerEffectId =
	| "none"
	| "stardust"
	| "rain"
	| "sakura"
	| "snow"
	| "wired_grid";

export interface AvatarFrameDef {
	id: AvatarFrameId;
	nameKey: TranslationKey;
	primary: string;
	secondary: string;
}

export const AVATAR_FRAMES: readonly AvatarFrameDef[] = [
	{ id: "none", nameKey: "profileCosmetics.frame.none", primary: "#3f3f46", secondary: "#27272a" },
	{ id: "pulse", nameKey: "profileCosmetics.frame.pulse", primary: "#e4e4e7", secondary: "#71717a" },
	{ id: "orbital", nameKey: "profileCosmetics.frame.orbital", primary: "#f4f4f5", secondary: "#52525b" },
	{ id: "wired", nameKey: "profileCosmetics.frame.wired", primary: "#38bdf8", secondary: "#818cf8" },
	{ id: "eclipse", nameKey: "profileCosmetics.frame.eclipse", primary: "#fafafa", secondary: "#52525b" },
	{ id: "sakura", nameKey: "profileCosmetics.frame.sakura", primary: "#f9a8d4", secondary: "#f472b6" },
	{ id: "abyss", nameKey: "profileCosmetics.frame.abyss", primary: "#2dd4bf", secondary: "#fbbf24" },
	{ id: "alchemy", nameKey: "profileCosmetics.frame.alchemy", primary: "#f87171", secondary: "#fbbf24" },
	{ id: "aurora", nameKey: "profileCosmetics.frame.aurora", primary: "#22d3ee", secondary: "#a78bfa" },
	{ id: "solar", nameKey: "profileCosmetics.frame.solar", primary: "#fbbf24", secondary: "#f97316" },
	{ id: "constellation", nameKey: "profileCosmetics.frame.constellation", primary: "#93c5fd", secondary: "#c4b5fd" },
	{ id: "prism", nameKey: "profileCosmetics.frame.prism", primary: "#f472b6", secondary: "#38bdf8" },
];

export function getAvatarFrameName(
	id: AvatarFrameId,
	locale: UiLocale = getUiLocale(),
): string {
	const def = AVATAR_FRAMES.find((frame) => frame.id === id);
	return def ? t(def.nameKey, undefined, locale) : id;
}

export const RARITY_META: Record<
	ProfileBadgeRarity,
	{
		labelKey: TranslationKey;
		textClass: string;
		pillClass: string;
		cardClass: string;
		color: string;
	}
> = {
	common: {
		labelKey: "profileBadges.rarity.common",
		textClass: "text-zinc-400",
		pillClass: "bg-white/[0.05] text-zinc-300",
		cardClass: "waluna-badge-common",
		color: "#a1a1aa",
	},
	rare: {
		labelKey: "profileBadges.rarity.rare",
		textClass: "text-sky-300",
		pillClass: "bg-sky-400/12 text-sky-200",
		cardClass: "waluna-badge-rare",
		color: "#38bdf8",
	},
	epic: {
		labelKey: "profileBadges.rarity.epic",
		textClass: "text-violet-300",
		pillClass: "bg-violet-400/14 text-violet-200",
		cardClass: "waluna-badge-epic",
		color: "#c084fc",
	},
	mythic: {
		labelKey: "profileBadges.rarity.mythic",
		textClass: "text-amber-300",
		pillClass: "bg-amber-400/14 text-amber-200",
		cardClass: "waluna-badge-mythic",
		color: "#fbbf24",
	},
};

export function getBadgeRarityLabel(
	rarity: ProfileBadgeRarity,
	locale: UiLocale = getUiLocale(),
): string {
	return t(RARITY_META[rarity].labelKey, undefined, locale);
}

const KNOWN_BADGE_KEYS: Record<
	string,
	{ name: TranslationKey; description: TranslationKey }
> = {
	first_dive: {
		name: "profileBadges.item.first_dive.name",
		description: "profileBadges.item.first_dive.description",
	},
	night_owl: {
		name: "profileBadges.item.night_owl.name",
		description: "profileBadges.item.night_owl.description",
	},
	marathon: {
		name: "profileBadges.item.marathon.name",
		description: "profileBadges.item.marathon.description",
	},
	genre_explorer: {
		name: "profileBadges.item.genre_explorer.name",
		description: "profileBadges.item.genre_explorer.description",
	},
	critic: {
		name: "profileBadges.item.critic.name",
		description: "profileBadges.item.critic.description",
	},
	completionist: {
		name: "profileBadges.item.completionist.name",
		description: "profileBadges.item.completionist.description",
	},
	century: {
		name: "profileBadges.item.century.name",
		description: "profileBadges.item.century.description",
	},
	tempest: {
		name: "profileBadges.item.tempest.name",
		description: "profileBadges.item.tempest.description",
	},
	spiral_power: {
		name: "profileBadges.item.spiral_power.name",
		description: "profileBadges.item.spiral_power.description",
	},
	ergastulum: {
		name: "profileBadges.item.ergastulum.name",
		description: "profileBadges.item.ergastulum.description",
	},
	quindecim: {
		name: "profileBadges.item.quindecim.name",
		description: "profileBadges.item.quindecim.description",
	},
	frieren_journey: {
		name: "profileBadges.item.frieren_journey.name",
		description: "profileBadges.item.frieren_journey.description",
	},
};

export function getLocalizedBadgeName(
	badge: { id: string; name: string },
	locale: UiLocale = getUiLocale(),
): string {
	const entry = KNOWN_BADGE_KEYS[badge.id];
	return entry ? t(entry.name, undefined, locale) : badge.name;
}

export function getLocalizedBadgeDescription(
	badge: { id: string; description: string },
	locale: UiLocale = getUiLocale(),
): string {
	const entry = KNOWN_BADGE_KEYS[badge.id];
	return entry ? t(entry.description, undefined, locale) : badge.description;
}

export function normalizeBadgeRarity(raw?: string): ProfileBadgeRarity {
	if (raw === "rare" || raw === "epic" || raw === "mythic") return raw;
	return "common";
}

export interface ResolvedProfileAppearance {
	level: number;
	levelLabel: string;
	ownerBadge: string | null;
	avatarFrame: AvatarFrameId;
	bannerEffect: BannerEffectId;
	unlockedAll: boolean;
	hasCustomOverride: boolean;
}

export function resolveProfileAppearance(
	profile: UserProfile | undefined | null,
	stats?: ProfileStats | null,
	locale: UiLocale = getUiLocale(),
): ResolvedProfileAppearance {
	const c: ProfileCosmetics = profile?.cosmetics ?? {};
	const unlockedAll = Boolean(c.unlockedAll);
	const computedLevel = stats?.level?.level ?? 1;
	const effectiveLevel = computedLevel;
	const levelLabel = t(
		"profileCosmetics.levelShort",
		{ level: effectiveLevel },
		locale,
	);

	const avatarFrame = (c.avatarFrame || "none") as AvatarFrameId;
	const bannerEffect = (c.bannerEffect || "none") as BannerEffectId;

	const hasCustomOverride = Boolean(
		c.customFrameColor || c.customBadgeColor,
	);

	return {
		level: effectiveLevel,
		levelLabel,
		ownerBadge: null,
		avatarFrame,
		bannerEffect,
		unlockedAll,
		hasCustomOverride,
	};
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
