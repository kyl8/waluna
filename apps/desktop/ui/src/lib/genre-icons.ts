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

const GENERIC_GENRES = new Set(["animacao", "animation", "anime"]);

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

export function selectInformativeGenres(
	genres: readonly string[],
	limit: number,
) {
	return genres
		.filter(
			(genre) => genre.trim() && !GENERIC_GENRES.has(normalizeGenreName(genre)),
		)
		.slice(0, limit);
}
