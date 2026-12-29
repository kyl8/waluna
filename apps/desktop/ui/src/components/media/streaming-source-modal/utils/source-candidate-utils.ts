import { getUiLocale, t, type UiLocale } from "@/lib/i18n";
import type { SourceCandidate, SourceInfo } from "@/server/sources";

const DEFAULT_CANDIDATE_ID_FIELDS = ["url", "href", "id", "path"];

export function requiresManualSourceMatch(source: SourceInfo) {
	return source.matching?.requiresManualSelection !== false;
}

export function sourceAnimeIdFromCandidate(
	candidate: SourceCandidate,
	source: SourceInfo,
) {
	const fields = source.matching?.candidateIdFields?.length
		? source.matching.candidateIdFields
		: DEFAULT_CANDIDATE_ID_FIELDS;

	for (const field of fields) {
		const value = candidateStringField(candidate, field);
		if (value) return value;
	}

	return undefined;
}

export function isPlayableSourceCandidate(
	candidate: SourceCandidate,
	source: SourceInfo,
) {
	const sourceAnimeId = sourceAnimeIdFromCandidate(candidate, source);
	if (!sourceAnimeId) return false;

	const requirements = source.matching?.candidateRequirements;

	if (requirements?.isDirectory && !isDirectoryCandidate(candidate)) {
		return false;
	}

	if (
		requirements?.idPattern &&
		!matchesConfiguredPattern(sourceAnimeId, requirements.idPattern)
	) {
		return false;
	}

	return true;
}

export function sourceCandidateTitle(
	candidate: SourceCandidate,
	locale: UiLocale = getUiLocale(),
) {
	return (
		candidate.title ||
		candidate.anime_title ||
		sourceCandidatePoster(candidate) ||
		t("streamingModal.candidateFallback", undefined, locale)
	);
}

export function sourceCandidatePoster(candidate: SourceCandidate) {
	return candidate.poster || candidate.img_src;
}

export function sourcePayloadFromCandidate(
	candidate: SourceCandidate,
	sourceAnimeId: string,
) {
	const raw =
		candidate.raw && typeof candidate.raw === "object" ? candidate.raw : {};
	const rawType = unknownString(raw.type);
	const matchType = unknownString(candidate.matchType) || rawType;
	const isDirectory = isDirectoryCandidate(candidate);

	return {
		...raw,
		id: unknownString(raw.id) || candidate.id || sourceAnimeId,
		path: unknownString(raw.path) || candidate.path || sourceAnimeId,
		url:
			unknownString(raw.url) ||
			candidate.url ||
			candidate.href ||
			sourceAnimeId,
		title: unknownString(raw.title) || candidate.title || candidate.anime_title,
		isDirectory,
		type: rawType || (isDirectory ? "directory" : matchType),
		matchType,
	};
}

function candidateStringField(candidate: SourceCandidate, field: string) {
	const directValue = unknownString(
		(candidate as unknown as Record<string, unknown>)[field],
	);
	if (directValue) return directValue;

	return unknownString(candidate.raw?.[field]);
}

function unknownString(value: unknown) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isDirectoryCandidate(candidate: SourceCandidate) {
	const rawType =
		typeof candidate.raw?.type === "string"
			? candidate.raw.type.toLowerCase()
			: "";

	return (
		candidate.isDirectory === true ||
		candidate.raw?.isDirectory === true ||
		candidate.raw?.is_directory === true ||
		rawType === "directory" ||
		rawType === "folder"
	);
}

function matchesConfiguredPattern(value: string, pattern: string) {
	try {
		return new RegExp(pattern, "i").test(value);
	} catch {
		return false;
	}
}
