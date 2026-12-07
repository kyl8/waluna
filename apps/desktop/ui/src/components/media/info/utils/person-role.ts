export function formatPersonRole(role?: string) {
	const normalized = String(role || "")
		.replace(/[_-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.toLocaleLowerCase("en-US");

	return normalized.replace(/(^|\s)\p{L}/gu, (match) => match.toUpperCase());
}
