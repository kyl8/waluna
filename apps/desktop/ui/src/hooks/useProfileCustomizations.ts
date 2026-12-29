import { useEffect, useState, useSyncExternalStore } from "react";
import { getAppearancePreferences, getSettings } from "@/lib/settings";

function subscribeSettings(onStoreChange: () => void) {
	if (typeof window === "undefined") return () => {};
	const handler = () => onStoreChange();
	window.addEventListener("waluna-settings-changed", handler);
	window.addEventListener("waluna-appearance-changed", handler);
	window.addEventListener("storage", handler);
	return () => {
		window.removeEventListener("waluna-settings-changed", handler);
		window.removeEventListener("waluna-appearance-changed", handler);
		window.removeEventListener("storage", handler);
	};
}

function getEnabledSnapshot(): boolean {
	// Respect both backend-persisted master switch and local mirror (for pre-hydration paint).
	return (
		getSettings().cosmetics.enableProfileCosmetics &&
		getAppearancePreferences().profileCustomizations
	);
}

function getHoverOnlySnapshot(): boolean {
	return getSettings().cosmetics.animateCosmeticsOnHoverOnly;
}

function getServerEnabledSnapshot(): boolean {
	return true;
}

function getServerHoverOnlySnapshot(): boolean {
	return false;
}

export function useProfileCustomizationsEnabled(): boolean {
	return useSyncExternalStore(
		subscribeSettings,
		getEnabledSnapshot,
		getServerEnabledSnapshot,
	);
}

export function useAnimateCosmeticsOnHoverOnly(): boolean {
	return useSyncExternalStore(
		subscribeSettings,
		getHoverOnlySnapshot,
		getServerHoverOnlySnapshot,
	);
}

export function usePrefersReducedMotion(): boolean {
	const [reduced, setReduced] = useState(() => {
		if (
			typeof window === "undefined" ||
			typeof window.matchMedia !== "function"
		) {
			return false;
		}
		return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	});

	useEffect(() => {
		if (
			typeof window === "undefined" ||
			typeof window.matchMedia !== "function"
		) {
			return;
		}
		const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
		const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
		setReduced(mql.matches);
		mql.addEventListener("change", onChange);
		return () => mql.removeEventListener("change", onChange);
	}, []);

	return reduced;
}

export function useProfileCosmeticsSettings() {
	const enableProfileCosmetics = useProfileCustomizationsEnabled();
	const animateCosmeticsOnHoverOnly = useAnimateCosmeticsOnHoverOnly();
	const prefersReducedMotion = usePrefersReducedMotion();
	return {
		enableProfileCosmetics,
		animateCosmeticsOnHoverOnly,
		prefersReducedMotion,
	};
}
