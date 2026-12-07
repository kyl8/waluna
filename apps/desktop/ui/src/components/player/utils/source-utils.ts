import type { PlayerSrc } from "../player-contract";

export function getPrimarySrc(src: PlayerSrc): string {
	if (typeof src === "string") return src;

	if (Array.isArray(src)) {
		const first = src[0];
		return first?.src || "";
	}

	if (src && typeof src === "object" && "src" in src) {
		return String(src.src || "");
	}

	return "";
}
