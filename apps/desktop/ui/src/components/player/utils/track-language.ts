const LANG_ALIASES: Record<string, string> = {
	pt: "pt",
	por: "pt",
	"pt-br": "pt",
	"pt-pt": "pt",
	portugues: "pt",
	portuguese: "pt",
	ja: "ja",
	jpn: "ja",
	jap: "ja",
	japanese: "ja",
	japones: "ja",
	en: "en",
	eng: "en",
	"en-us": "en",
	english: "en",
	ingles: "en",
	es: "es",
	spa: "es",
	spanish: "es",
	espanhol: "es",
};

export function normalizeTrackLang(raw?: string | null): string {
	const cleaned = String(raw || "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.trim()
		.toLowerCase()
		.replaceAll("_", "-");
	if (!cleaned || cleaned === "und" || cleaned === "off") return "";
	if (LANG_ALIASES[cleaned]) return LANG_ALIASES[cleaned];
	const base = cleaned.split(/[\s-]/)[0] ?? "";
	return LANG_ALIASES[base] ?? base;
}

export function matchPreferredTrack<
	T extends { id: string; label?: string; language?: string },
>(tracks: readonly T[], preferredLang: string): T | null {
	const wanted = normalizeTrackLang(preferredLang);
	if (!wanted) return null;
	for (const track of tracks) {
		if (normalizeTrackLang(track.language) === wanted) return track;
	}
	for (const track of tracks) {
		const labelNorm = normalizeTrackLang(track.label);
		if (labelNorm === wanted || track.label?.toLowerCase().includes(wanted)) {
			return track;
		}
	}
	return null;
}
