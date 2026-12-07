export function parseEnum<T extends string>(
	value: unknown,
	allowed: readonly T[],
): T | undefined {
	return typeof value === "string" &&
		(allowed as readonly string[]).includes(value)
		? (value as T)
		: undefined;
}

export function parseEnumWithFallback<T extends string>(
	value: unknown,
	allowed: readonly T[],
	fallback: T,
): T {
	return parseEnum(value, allowed) ?? fallback;
}

export function parseOptionalEnumWithFallback<T extends string>(
	value: unknown,
	allowed: readonly T[],
	fallback: T,
): T | undefined {
	if (value === undefined) return undefined;
	return parseEnum(value, allowed) ?? fallback;
}

export function parseOptionalString(
	value: unknown,
	maxLength?: number,
): string | undefined {
	if (typeof value !== "string") return undefined;
	if (maxLength !== undefined && value.length > maxLength) {
		return value.slice(0, maxLength);
	}
	return value;
}

export function parseOptionalStringWithFallback(
	value: unknown,
	fallback: string,
): string | undefined {
	if (value === undefined) return undefined;
	return typeof value === "string" ? value : fallback;
}

export function parseOptionalIntInRange(
	value: unknown,
	min: number,
	max: number,
): number | undefined {
	if (value === undefined || value === null || value === "") return undefined;
	const num = typeof value === "number" ? value : Number(value);
	if (!Number.isInteger(num) || num < min || num > max) return undefined;
	return num;
}

export function parseOptionalNumber(value: unknown): number | undefined {
	if (typeof value === "number") {
		return Number.isFinite(value) ? value : undefined;
	}
	if (typeof value === "string" && value.trim() !== "") {
		const num = Number(value);
		return Number.isFinite(num) ? num : undefined;
	}
	return undefined;
}

export function stringifySearchValue(value: unknown): string | undefined {
	if (value === undefined || value === null) return undefined;
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") {
		return String(value);
	}
	try {
		return JSON.stringify(value);
	} catch {
		return undefined;
	}
}
