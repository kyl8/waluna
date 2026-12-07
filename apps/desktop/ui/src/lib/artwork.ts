const NON_LOGO_PATH_SEGMENTS = [
	"/icon/",
	"/icons/",
	"/poster/",
	"/posters/",
	"/background/",
	"/backgrounds/",
];

const OPAQUE_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".bmp", ".jfif"];

export function isPlausibleClearLogoUrl(value?: string | null) {
	const normalized = value?.trim().toLowerCase();
	if (!normalized) return false;

	const path = normalized.split(/[?#]/, 1)[0];
	if (NON_LOGO_PATH_SEGMENTS.some((segment) => path.includes(segment))) {
		return false;
	}

	return !OPAQUE_IMAGE_EXTENSIONS.some((extension) => path.endsWith(extension));
}

export function resolveClearLogo(
	...candidates: Array<string | null | undefined>
) {
	return candidates.find(isPlausibleClearLogoUrl) || "";
}
