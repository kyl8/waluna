import { translatePersonRole, type UiLocale } from "@/lib/i18n";

export function formatPersonRole(role?: string, locale?: UiLocale) {
	return translatePersonRole(role, locale);
}
