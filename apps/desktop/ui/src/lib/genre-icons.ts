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

const COMPOUND_GENRE_SPLITS_PT: Record<string, readonly string[]> = {
	"action & adventure": ["Ação", "Aventura"],
	"sci-fi & fantasy": ["Ficção Científica", "Fantasia"],
	"war & politics": ["Guerra", "Política"],
};

const GENRE_TRANSLATIONS_PT: Record<string, string> = {
	action: "Ação",
	acao: "Ação",
	adventure: "Aventura",
	aventura: "Aventura",
	comedy: "Comédia",
	comedia: "Comédia",
	drama: "Drama",
	ecchi: "Ecchi",
	fantasy: "Fantasia",
	fantasia: "Fantasia",
	horror: "Terror",
	terror: "Terror",
	"mahou shoujo": "Mahou Shoujo",
	mecha: "Mecha",
	music: "Música",
	musica: "Música",
	mystery: "Mistério",
	misterio: "Mistério",
	psychological: "Psicológico",
	psicologico: "Psicológico",
	romance: "Romance",
	"sci-fi": "Ficção Científica",
	scifi: "Ficção Científica",
	"science fiction": "Ficção Científica",
	"ficcao cientifica": "Ficção Científica",
	"slice of life": "Cotidiano",
	cotidiano: "Cotidiano",
	sports: "Esportes",
	esportes: "Esportes",
	supernatural: "Sobrenatural",
	sobrenatural: "Sobrenatural",
	thriller: "Suspense",
	suspense: "Suspense",
	crime: "Crime",
	family: "Família",
	familia: "Família",
	history: "Histórico",
	historico: "Histórico",
	kids: "Infantil",
	infantil: "Infantil",
	war: "Guerra",
	guerra: "Guerra",
	politics: "Política",
	politica: "Política",
	western: "Faroeste",
	documentary: "Documentário",
	documentario: "Documentário",
	hentai: "Hentai",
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

export function formatInformativeGenres(genres: readonly string[]): string[] {
	const result: string[] = [];
	const seen = new Set<string>();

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

		const split = COMPOUND_GENRE_SPLITS_PT[normalized];
		if (split) {
			for (const item of split) push(item);
			continue;
		}

		push(GENRE_TRANSLATIONS_PT[normalized] ?? trimmed);
	}

	return result;
}

export function selectInformativeGenres(
	genres: readonly string[],
	limit: number,
) {
	return formatInformativeGenres(genres).slice(0, limit);
}
