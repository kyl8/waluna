import { useMemo, useSyncExternalStore } from "react";
import ptBRJson from "@/locales/pt-BR.json";

export interface LocaleTranslator {
	name: string;
	github?: string;
	url?: string;
}

export interface LocaleMeta {
	code: string;
	name: string;
	nativeName: string;
	flagCode: string;
	direction?: "ltr" | "rtl";
	translators?: LocaleTranslator[];
}

interface RawLocaleFile {
	_meta: LocaleMeta;
	strings: Record<string, string>;
}

export interface LocaleSummary {
	code: string;
	name: string;
	nativeName: string;
	flagCode: string;
	direction: "ltr" | "rtl";
	translators: LocaleTranslator[];
	translatedCount: number;
	totalCount: number;
	completionPercent: number;
	isReference: boolean;
}

export type UiLocale = string;
export type TranslationKey = keyof typeof ptBRJson.strings;

export const DEFAULT_UI_LOCALE = "pt-BR";
const LOCALE_EVENT = "waluna-locale-changed";
const UI_PREFERENCES_STORAGE_KEY = "waluna-ui-preferences-v1";

// Auto-discover every community translation JSON placed in `src/locales/*.json`.
// Adding a new language via PR requires ZERO code changes!
const rawLocaleModules = import.meta.glob<RawLocaleFile>("../locales/*.json", {
	eager: true,
	import: "default",
});

const referenceStrings: Record<string, string> = ptBRJson.strings;
const referenceKeys = Object.keys(referenceStrings);

const LOCALE_REGISTRY = new Map<
	string,
	{ meta: LocaleMeta; strings: Record<string, string> }
>();

for (const mod of Object.values(rawLocaleModules)) {
	if (!mod || !mod._meta?.code || !mod.strings) continue;
	const code = mod._meta.code.trim();
	if (!code) continue;
	LOCALE_REGISTRY.set(code, {
		meta: {
			code,
			name: mod._meta.name || code,
			nativeName: mod._meta.nativeName || mod._meta.name || code,
			flagCode: (mod._meta.flagCode || "").trim().toUpperCase(),
			direction: mod._meta.direction === "rtl" ? "rtl" : "ltr",
			translators: Array.isArray(mod._meta.translators)
				? mod._meta.translators.filter((tr) => Boolean(tr?.name?.trim()))
				: [],
		},
		strings: mod.strings,
	});
}

// Always guarantee reference locale is registered even in unusual test runners.
if (!LOCALE_REGISTRY.has(DEFAULT_UI_LOCALE)) {
	LOCALE_REGISTRY.set(DEFAULT_UI_LOCALE, {
		meta: ptBRJson._meta as LocaleMeta,
		strings: ptBRJson.strings,
	});
}

const localeListeners = new Set<() => void>();

function notifyLocaleListeners() {
	for (const listener of localeListeners) {
		listener();
	}
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent(LOCALE_EVENT, { detail: getUiLocale() }),
		);
	}
}

function subscribeLocale(listener: () => void): () => void {
	localeListeners.add(listener);
	if (typeof window === "undefined") {
		return () => {
			localeListeners.delete(listener);
		};
	}
	const onExternal = () => listener();
	window.addEventListener(LOCALE_EVENT, onExternal);
	window.addEventListener("waluna-appearance-changed", onExternal);
	return () => {
		localeListeners.delete(listener);
		window.removeEventListener(LOCALE_EVENT, onExternal);
		window.removeEventListener("waluna-appearance-changed", onExternal);
	};
}

export function normalizeUiLocale(locale?: string | null): UiLocale {
	const cleaned = (locale || "").trim().replace(/_/g, "-");
	if (!cleaned) return DEFAULT_UI_LOCALE;
	const lower = cleaned.toLowerCase();

	for (const code of LOCALE_REGISTRY.keys()) {
		if (code.toLowerCase() === lower) return code;
	}
	const base = lower.split("-")[0];
	for (const code of LOCALE_REGISTRY.keys()) {
		if (code.toLowerCase().split("-")[0] === base) return code;
	}
	return DEFAULT_UI_LOCALE;
}

export function getAvailableLocales(): LocaleSummary[] {
	const total = referenceKeys.length;
	const list: LocaleSummary[] = [];
	for (const [code, entry] of LOCALE_REGISTRY.entries()) {
		let translatedCount = 0;
		for (const key of referenceKeys) {
			const val = entry.strings[key];
			if (typeof val === "string" && val.trim().length > 0) {
				translatedCount += 1;
			}
		}
		const completionPercent =
			total > 0 ? Math.min(100, Math.round((translatedCount / total) * 100)) : 100;
		list.push({
			code,
			name: entry.meta.name,
			nativeName: entry.meta.nativeName,
			flagCode: entry.meta.flagCode,
			direction: entry.meta.direction === "rtl" ? "rtl" : "ltr",
			translators: entry.meta.translators ?? [],
			translatedCount,
			totalCount: total,
			completionPercent,
			isReference: code === DEFAULT_UI_LOCALE,
		});
	}
	return list.sort((a, b) => {
		if (a.code === DEFAULT_UI_LOCALE) return -1;
		if (b.code === DEFAULT_UI_LOCALE) return 1;
		if (a.code === "en-US") return -1;
		if (b.code === "en-US") return 1;
		return a.nativeName.localeCompare(b.nativeName);
	});
}

export function getLocaleMeta(code?: string | null): LocaleMeta {
	const normalized = normalizeUiLocale(code);
	return (
		LOCALE_REGISTRY.get(normalized)?.meta ??
		LOCALE_REGISTRY.get(DEFAULT_UI_LOCALE)!.meta
	);
}

function readStoredAppearanceLocale(): string | null {
	if (typeof window === "undefined") return null;
	try {
		const raw = window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as { appearance?: { language?: string } };
		const lang = parsed?.appearance?.language;
		return typeof lang === "string" && lang.trim() ? lang.trim() : null;
	} catch {
		return null;
	}
}

export function getUiLocale(): UiLocale {
	const stored = readStoredAppearanceLocale();
	if (stored) return normalizeUiLocale(stored);
	if (typeof document !== "undefined") {
		const htmlLang = document.documentElement.lang?.trim();
		if (htmlLang) return normalizeUiLocale(htmlLang);
	}
	return DEFAULT_UI_LOCALE;
}

export function applyLocaleToDocument(locale: string): UiLocale {
	const normalized = normalizeUiLocale(locale);
	if (typeof document !== "undefined") {
		const meta = getLocaleMeta(normalized);
		document.documentElement.lang = normalized;
		document.documentElement.dir = meta.direction === "rtl" ? "rtl" : "ltr";
	}
	return normalized;
}

export function setUiLocale(locale: string): UiLocale {
	const normalized = applyLocaleToDocument(locale);
	if (typeof window !== "undefined") {
		try {
			const raw = window.localStorage.getItem(UI_PREFERENCES_STORAGE_KEY);
			const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
			const appearance =
				parsed.appearance && typeof parsed.appearance === "object"
					? { ...(parsed.appearance as Record<string, unknown>) }
					: {};
			appearance.language = normalized;
			window.localStorage.setItem(
				UI_PREFERENCES_STORAGE_KEY,
				JSON.stringify({ ...parsed, appearance }),
			);
		} catch {
			// Ignore storage quota errors
		}
	}
	notifyLocaleListeners();
	return normalized;
}

export function t(
	key: TranslationKey,
	vars?: Record<string, string | number>,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = normalizeUiLocale(locale);
	const dict = LOCALE_REGISTRY.get(normalized)?.strings;
	const enFallback = LOCALE_REGISTRY.get("en-US")?.strings;
	let text: string =
		dict?.[key] ||
		(normalized !== DEFAULT_UI_LOCALE ? enFallback?.[key] : undefined) ||
		referenceStrings[key] ||
		String(key);
	if (!vars) return text;
	for (const [name, value] of Object.entries(vars)) {
		text = text.replaceAll(`{${name}}`, String(value));
	}
	return text;
}

const PERSON_ROLE_MAP_PT: Record<string, string> = {
	main: "Principal",
	supporting: "Coadjuvante",
	background: "Figurante",
	cast: "Elenco",
	director: "Diretor",
	"chief director": "Diretor-chefe",
	"assistant director": "Assistente de direção",
	"episode director": "Diretor de episódio",
	"original creator": "Criador original",
	"original story": "História original",
	"series composition": "Composição da série",
	script: "Roteiro",
	screenplay: "Roteiro",
	music: "Trilha sonora",
	"character design": "Design de personagens",
	"chief animation director": "Diretor-chefe de animação",
	"animation director": "Diretor de animação",
	"art director": "Diretor de arte",
	"sound director": "Diretor de som",
	"director of photography": "Diretor de fotografia",
	producer: "Produtor",
	"executive producer": "Produtor executivo",
	creator: "Criador",
	author: "Autor",
	illustrator: "Ilustrador",
	"theme song performance": "Tema musical",
};

export function translateInfoTab(
	tab: string,
	locale: UiLocale = getUiLocale(),
): string {
	if (tab === "Episodes") return t("info.tabs.episodes", undefined, locale);
	if (tab === "Soundtrack") return t("info.tabs.soundtrack", undefined, locale);
	if (tab === "Relations") return t("info.tabs.details", undefined, locale);
	if (tab === "Recommendations") return t("info.tabs.similar", undefined, locale);
	return tab;
}

export function translateEmptyStateType(
	type: string,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = type.trim().toLowerCase();
	if (normalized === "episodes" || normalized === "episódios") {
		return t("info.emptyEpisodes", undefined, locale);
	}
	if (normalized === "recommendations" || normalized === "recomendações") {
		return t("info.emptyRecommendations", undefined, locale);
	}
	return t("info.emptyGeneric", undefined, locale);
}

function lookupOptionalLocaleKey(
	key: string,
	locale: UiLocale,
): string | undefined {
	const normalized = normalizeUiLocale(locale);
	const dict = LOCALE_REGISTRY.get(normalized)?.strings;
	const value = dict?.[key];
	return typeof value === "string" && value.trim().length > 0
		? value
		: undefined;
}

export function translatePersonRole(
	role?: string,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = String(role || "")
		.replace(/[_-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!normalized) return "";
	const slug = normalizeLookupKey(normalized).replace(/\s+/g, "_");
	const fromJson = lookupOptionalLocaleKey(`role.${slug}`, locale);
	if (fromJson) return fromJson;
	if (normalizeUiLocale(locale) === "pt-BR") {
		const mapped = PERSON_ROLE_MAP_PT[normalized.toLowerCase()];
		if (mapped) return mapped;
	}
	return normalized
		.toLocaleLowerCase("en-US")
		.replace(/(^|\s)\p{L}/gu, (match) => match.toUpperCase());
}

const GENRE_MAP_PT: Record<string, string> = {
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
	"action & adventure": "Ação e Aventura",
	"sci-fi & fantasy": "Ficção Científica e Fantasia",
	"war & politics": "Guerra e Política",
};

const GENRE_MAP_EN: Record<string, string> = {
	action: "Action",
	acao: "Action",
	adventure: "Adventure",
	aventura: "Adventure",
	comedy: "Comedy",
	comedia: "Comedy",
	drama: "Drama",
	ecchi: "Ecchi",
	fantasy: "Fantasy",
	fantasia: "Fantasy",
	horror: "Horror",
	terror: "Horror",
	"mahou shoujo": "Mahou Shoujo",
	mecha: "Mecha",
	music: "Music",
	musica: "Music",
	mystery: "Mystery",
	misterio: "Mystery",
	psychological: "Psychological",
	psicologico: "Psychological",
	romance: "Romance",
	"sci-fi": "Sci-Fi",
	scifi: "Sci-Fi",
	"science fiction": "Sci-Fi",
	"ficcao cientifica": "Sci-Fi",
	"slice of life": "Slice of Life",
	cotidiano: "Slice of Life",
	sports: "Sports",
	esportes: "Sports",
	supernatural: "Supernatural",
	sobrenatural: "Supernatural",
	thriller: "Thriller",
	suspense: "Thriller",
	crime: "Crime",
	family: "Family",
	familia: "Family",
	history: "History",
	historico: "History",
	kids: "Kids",
	infantil: "Kids",
	war: "War",
	guerra: "War",
	politics: "Politics",
	politica: "Politics",
	western: "Western",
	documentary: "Documentary",
	documentario: "Documentary",
	hentai: "Hentai",
};

const STATUS_MAP_PT: Record<string, string> = {
	RELEASING: "Em exibição",
	CURRENTLY_AIRING: "Em exibição",
	AIRING: "Em exibição",
	FINISHED: "Finalizado",
	FINISHED_AIRING: "Finalizado",
	COMPLETED: "Finalizado",
	NOT_YET_RELEASED: "Em breve",
	NOT_YET_AIRED: "Em breve",
	UPCOMING: "Em breve",
	CANCELLED: "Cancelado",
	CANCELED: "Cancelado",
	HIATUS: "Em hiato",
};

const STATUS_MAP_EN: Record<string, string> = {
	RELEASING: "Airing",
	CURRENTLY_AIRING: "Airing",
	AIRING: "Airing",
	FINISHED: "Finished",
	FINISHED_AIRING: "Finished",
	COMPLETED: "Finished",
	NOT_YET_RELEASED: "Upcoming",
	NOT_YET_AIRED: "Upcoming",
	UPCOMING: "Upcoming",
	CANCELLED: "Cancelled",
	CANCELED: "Cancelled",
	HIATUS: "Hiatus",
};

const FORMAT_MAP_PT: Record<string, string> = {
	TV: "Série",
	TV_SHORT: "TV Curta",
	MOVIE: "Filme",
	OVA: "OVA",
	ONA: "ONA",
	SPECIAL: "Especial",
	MUSIC: "Música",
};

const FORMAT_MAP_EN: Record<string, string> = {
	TV: "TV",
	TV_SHORT: "TV Short",
	MOVIE: "Movie",
	OVA: "OVA",
	ONA: "ONA",
	SPECIAL: "Special",
	MUSIC: "Music",
};

const TAG_CATEGORY_SEGMENT_PT: Record<string, string> = {
	cast: "Elenco",
	"main cast": "Elenco principal",
	traits: "Traços",
	demographic: "Demografia",
	setting: "Cenário",
	scene: "Ambiente",
	time: "Época",
	universe: "Universo",
	technical: "Técnico",
	theme: "Tema",
	action: "Ação",
	arts: "Artes",
	comedy: "Comédia",
	drama: "Drama",
	fantasy: "Fantasia",
	game: "Jogos",
	"other-organisations": "Organizações",
	"other-vehicles": "Veículos",
	other: "Outros",
	romance: "Romance",
	"sci-fi": "Ficção Científica",
	"slice of life": "Cotidiano",
	"sexual content": "Conteúdo adulto",
};

function normalizeLookupKey(raw: string): string {
	return raw
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.trim()
		.toLowerCase();
}

export function translateGenre(
	genre: string,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = genre.trim();
	if (!trimmed) return "";
	const key = normalizeLookupKey(trimmed);
	const slug = key.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
	const fromJson = lookupOptionalLocaleKey(`genre.${slug}`, locale);
	if (fromJson) return fromJson;
	const map = normalizeUiLocale(locale) === "pt-BR" ? GENRE_MAP_PT : GENRE_MAP_EN;
	return map[key] ?? trimmed;
}

export function translateAnimeStatus(
	status?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = (status || "").trim();
	if (!trimmed) return "";
	const key = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
	const fromJson = lookupOptionalLocaleKey(
		`status.${key.toLowerCase()}`,
		locale,
	);
	if (fromJson) return fromJson;
	const map =
		normalizeUiLocale(locale) === "pt-BR" ? STATUS_MAP_PT : STATUS_MAP_EN;
	return map[key] ?? trimmed;
}

export function translateAnimeFormat(
	format?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = (format || "").trim();
	if (!trimmed) return "";
	const key = trimmed.toUpperCase().replace(/[\s-]+/g, "_");
	const fromJson = lookupOptionalLocaleKey(
		`format.${key.toLowerCase()}`,
		locale,
	);
	if (fromJson) return fromJson;
	const map =
		normalizeUiLocale(locale) === "pt-BR" ? FORMAT_MAP_PT : FORMAT_MAP_EN;
	return map[key] ?? trimmed;
}

export function translateTagCategory(
	category: string,
	locale: UiLocale = getUiLocale(),
): string {
	const trimmed = category.trim();
	if (!trimmed) return "";

	const dashIndex = trimmed.indexOf("-");
	const parts =
		dashIndex === -1
			? [trimmed]
			: [
					trimmed.slice(0, dashIndex).trim(),
					trimmed.slice(dashIndex + 1).trim(),
				].filter(Boolean);

	if (normalizeUiLocale(locale) !== "pt-BR") return parts.join(" · ");

	const normalizedWhole = normalizeLookupKey(trimmed);
	if (TAG_CATEGORY_SEGMENT_PT[normalizedWhole]) {
		return TAG_CATEGORY_SEGMENT_PT[normalizedWhole];
	}

	return parts
		.map((segment) => {
			const normalized = normalizeLookupKey(segment);
			if (TAG_CATEGORY_SEGMENT_PT[normalized]) {
				return TAG_CATEGORY_SEGMENT_PT[normalized];
			}
			if (segment.includes("-")) {
				return segment
					.split("-")
					.map((sub) => {
						const cleaned = sub.trim();
						return (
							TAG_CATEGORY_SEGMENT_PT[normalizeLookupKey(cleaned)] ?? cleaned
						);
					})
					.join(" · ");
			}
			return segment;
		})
		.join(" · ");
}

export function useI18n(preferredLocale?: string | null) {
	const reactiveLocale = useSyncExternalStore(
		subscribeLocale,
		getUiLocale,
		() => DEFAULT_UI_LOCALE,
	);
	const locale = preferredLocale
		? normalizeUiLocale(preferredLocale)
		: reactiveLocale;
	return useMemo(
		() => ({
			locale,
			meta: getLocaleMeta(locale),
			t: (key: TranslationKey, vars?: Record<string, string | number>) =>
				t(key, vars, locale),
			translateInfoTab: (tab: string) => translateInfoTab(tab, locale),
			translateEmptyStateType: (type: string) =>
				translateEmptyStateType(type, locale),
			translatePersonRole: (role?: string) => translatePersonRole(role, locale),
			translateGenre: (genre: string) => translateGenre(genre, locale),
			translateAnimeStatus: (status?: string | null) =>
				translateAnimeStatus(status, locale),
			translateAnimeFormat: (format?: string | null) =>
				translateAnimeFormat(format, locale),
			translateTagCategory: (category: string) =>
				translateTagCategory(category, locale),
		}),
		[locale],
	);
}
