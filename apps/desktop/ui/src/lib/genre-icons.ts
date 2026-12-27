import {
	Baby,
	Bot,
	Brain,
	Coffee,
	Compass,
	Flame,
	Ghost,
	Heart,
	Laugh,
	type LucideIcon,
	MoonStar,
	Music,
	Orbit,
	Scale,
	Search,
	Shield,
	Sparkles,
	Swords,
	Tag,
	Theater,
	Trophy,
	Users,
	Zap,
} from "lucide-react";
import { getUiLocale, translateGenre, type UiLocale } from "./i18n";

const GENERIC_GENRES = new Set(["animacao", "animation", "anime"]);

const COMPOUND_GENRE_SPLITS_PT: Record<string, readonly string[]> = {
	"action & adventure": ["Ação", "Aventura"],
	"sci-fi & fantasy": ["Ficção Científica", "Fantasia"],
	"war & politics": ["Guerra", "Política"],
};

const COMPOUND_GENRE_SPLITS_EN: Record<string, readonly string[]> = {
	"action & adventure": ["Action", "Adventure"],
	"sci-fi & fantasy": ["Sci-Fi", "Fantasy"],
	"war & politics": ["War", "Politics"],
};

const GENRE_ICON_RULES: ReadonlyArray<
	readonly [keywords: readonly string[], icon: LucideIcon]
> = [
	[["sci-fi", "scifi", "ficcao", "fiction"], Orbit],
	[["acao", "action"], Swords],
	[["aventura", "adventure"], Compass],
	[["fantasia", "fantasy", "mahou"], Sparkles],
	[["comedia", "comedy"], Laugh],
	[["romance"], Heart],
	[["drama"], Theater],
	[["misterio", "mystery"], Search],
	[["terror", "horror"], Ghost],
	[["suspense", "thriller"], Zap],
	[["slice of life", "cotidiano"], Coffee],
	[["sobrenatural", "supernatural"], MoonStar],
	[["esportes", "sports"], Trophy],
	[["mecha"], Bot],
	[["musica", "music"], Music],
	[["psicologico", "psychological"], Brain],
	[["ecchi"], Flame],
	[["crime"], Scale],
	[["familia", "family"], Users],
	[["guerra", "war"], Shield],
	[["infantil", "kids"], Baby],
];

function normalizeGenreName(genre: string) {
	return genre
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.trim()
		.toLowerCase();
}

export function resolveGenreIcon(genre: string): LucideIcon {
	const normalized = normalizeGenreName(genre);
	for (const [keywords, icon] of GENRE_ICON_RULES) {
		if (keywords.some((keyword) => normalized.includes(keyword))) {
			return icon;
		}
	}
	return Tag;
}

export function formatInformativeGenres(
	genres: readonly string[],
	locale: UiLocale = getUiLocale(),
): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	const compoundSplits =
		locale === "en-US" ? COMPOUND_GENRE_SPLITS_EN : COMPOUND_GENRE_SPLITS_PT;

	const push = (label: string) => {
		const trimmed = label.trim();
		if (!trimmed) return;
		const key = normalizeGenreName(trimmed);
		if (!key || GENERIC_GENRES.has(key) || seen.has(key)) return;
		seen.add(key);
		result.push(trimmed);
	};

	for (const raw of genres) {
		const trimmed = raw.trim();
		if (!trimmed) continue;
		const normalized = normalizeGenreName(trimmed);
		if (GENERIC_GENRES.has(normalized)) continue;

		const split = compoundSplits[normalized];
		if (split) {
			for (const item of split) push(item);
			continue;
		}

		push(translateGenre(trimmed, locale));
	}

	return result;
}

export function selectInformativeGenres(
	genres: readonly string[],
	limit: number,
	locale: UiLocale = getUiLocale(),
) {
	return formatInformativeGenres(genres, locale).slice(0, limit);
}
