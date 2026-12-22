export const PROFILE_SELECTION_SESSION_KEY = "waluna.profile.selected";
export const PROFILE_SELECTION_PERSIST_KEY = "waluna.profile.selected.persist";
export const PROFILE_ASK_ON_START_KEY = "waluna.profile.ask_on_start";

export function getAskProfileOnStart(): boolean {
	if (typeof window === "undefined") return true;
	const raw = window.localStorage.getItem(PROFILE_ASK_ON_START_KEY);
	if (raw === "false") return false;
	return true;
}

export function setAskProfileOnStart(value: boolean): void {
	if (typeof window === "undefined") return;
	window.localStorage.setItem(PROFILE_ASK_ON_START_KEY, value ? "true" : "false");
}
