const SEASON_LABELS: Record<string, string> = {
	WINTER: "Inverno",
	winter: "Inverno",
	INVERNO: "Inverno",
	Inverno: "Inverno",
	inverno: "Inverno",
	SPRING: "Primavera",
	spring: "Primavera",
	PRIMAVERA: "Primavera",
	Primavera: "Primavera",
	primavera: "Primavera",
	SUMMER: "Verão",
	summer: "Verão",
	VERAO: "Verão",
	VERÃO: "Verão",
	Verao: "Verão",
	Verão: "Verão",
	verao: "Verão",
	verão: "Verão",
	FALL: "Outono",
	fall: "Outono",
	AUTUMN: "Outono",
	autumn: "Outono",
	OUTONO: "Outono",
	Outono: "Outono",
	outono: "Outono",
};

function normalizeSeasonLabel(value?: string | null) {
	const raw = value?.trim();
	if (!raw) return "";
	return SEASON_LABELS[raw] || raw;
}

export function formatAnimeSeason(
	season?: string | null,
	year?: string | number | null,
) {
	const seasonLabel = normalizeSeasonLabel(season);
	const yearLabel =
		year !== undefined && year !== null && String(year).trim() !== "?"
			? String(year).trim()
			: "";

	if (seasonLabel && yearLabel) return `${seasonLabel} ${yearLabel}`;
	return seasonLabel || yearLabel;
}
