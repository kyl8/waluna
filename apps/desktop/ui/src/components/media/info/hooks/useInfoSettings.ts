import { useEffect, useState } from "react";
import { getSettings } from "@/lib/settings";

export function useInfoSettings() {
	const [settings, setSettingsState] = useState(() => getSettings());

	useEffect(() => {
		const handleSettings = (event: CustomEvent) =>
			setSettingsState(event.detail);
		window.addEventListener(
			"waluna-settings-changed",
			handleSettings as EventListener,
		);
		return () =>
			window.removeEventListener(
				"waluna-settings-changed",
				handleSettings as EventListener,
			);
	}, []);

	return settings;
}
