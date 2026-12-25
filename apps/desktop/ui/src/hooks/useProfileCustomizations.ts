import { useSyncExternalStore } from "react";
import { getAppearancePreferences } from "@/lib/settings";

function subscribe(onStoreChange: () => void) {
	if (typeof window === "undefined") return () => {};
	const handler = () => onStoreChange();
	window.addEventListener("waluna-appearance-changed", handler);
	window.addEventListener("storage", handler);
	return () => {
		window.removeEventListener("waluna-appearance-changed", handler);
		window.removeEventListener("storage", handler);
	};
}

function getSnapshot(): boolean {
	return getAppearancePreferences().profileCustomizations;
}

function getServerSnapshot(): boolean {
	return true;
}

export function useProfileCustomizationsEnabled(): boolean {
	return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
