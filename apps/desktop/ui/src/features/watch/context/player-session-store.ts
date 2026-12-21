import { createContext, useContext } from "react";
import type { WatchSearch } from "../types/watch-types";

export type PlayerDisplayMode = "full" | "mini" | "pip";

export interface ActiveWatchSession {
	routeId: string;
	search: WatchSearch;
}

export interface PlayerSessionContextValue {
	session: ActiveWatchSession | null;
	mode: PlayerDisplayMode;
	isClosing: boolean;
	activateWatchRoute: (routeId: string, search: WatchSearch) => void;
	updateSessionSearch: (search: WatchSearch) => void;
	enterMiniplayer: () => void;
	expandToFull: () => void;
	enterPip: (options?: { noActivate?: boolean }) => void;
	exitPip: () => void;
	togglePip: () => void;
	closeSession: (options?: { navigateAway?: boolean }) => void;
}

type GlobalWithPlayerSession = typeof globalThis & {
	__WALUNA_PLAYER_SESSION_CTX__?: React.Context<PlayerSessionContextValue | null>;
};

const globalStore = globalThis as GlobalWithPlayerSession;

export const PlayerSessionContext =
	globalStore.__WALUNA_PLAYER_SESSION_CTX__ ??
	createContext<PlayerSessionContextValue | null>(null);

if (import.meta.env.DEV) {
	globalStore.__WALUNA_PLAYER_SESSION_CTX__ = PlayerSessionContext;
}

export function usePlayerSession() {
	return useContext(PlayerSessionContext);
}
