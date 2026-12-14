import { translatePersonRole } from "@/lib/i18n";

export function formatPersonRole(role?: string) {
	return translatePersonRole(role);
}
