export function formatResumeTime(totalSeconds: number) {
	const seconds = Math.max(0, Math.floor(totalSeconds));
	const minutes = Math.floor(seconds / 60);
	const rest = seconds % 60;
	return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function getLibraryEpisodeTitle(
	title: string | undefined,
	episodeNumber: number,
) {
	const cleaned = title?.trim();
	if (!cleaned || !isUsefulEpisodeTitle(cleaned, episodeNumber))
		return undefined;
	return cleaned;
}

function isUsefulEpisodeTitle(title: string, episodeNumber: number) {
	if (/[\u3040-\u30ff\u3400-\u9fff]/u.test(title)) return false;
	if (/^unknown$/i.test(title)) return false;
	if (/^no title$/i.test(title)) return false;
	const escaped = String(episodeNumber).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return !new RegExp(`^(ep\\.?|episode|epis[oó]dio)\\s*${escaped}$`, "i").test(
		title,
	);
}
