import type { TranslationKey } from "@/lib/i18n";
import type { RoomPeer } from "@/server/rooms";

export type RoomCommandId =
	| "ban"
	| "kick"
	| "host"
	| "controle"
	| "trancar"
	| "destrancar"
	| "play"
	| "pause"
	| "seek"
	| "iniciar"
	| "prox"
	| "enquete"
	| "convite"
	| "sync"
	| "limpar"
	| "shrug"
	| "ajuda"
	| "sair";

export interface RoomCommandDef {
	id: RoomCommandId;
	name: string;
	aliases?: string[];
	argHint?: string;
	argHintKey?: TranslationKey;
	descriptionKey: TranslationKey;
	hostOnly?: boolean;
	controlRequired?: boolean;
	expectsPeer?: boolean;
	argChoices?: string[];
}

export const ROOM_COMMANDS: readonly RoomCommandDef[] = [
	{
		id: "ban",
		name: "ban",
		argHintKey: "wt.cmd.arg.user",
		descriptionKey: "wt.cmd.desc.ban",
		hostOnly: true,
		expectsPeer: true,
	},
	{
		id: "kick",
		name: "kick",
		argHintKey: "wt.cmd.arg.user",
		descriptionKey: "wt.cmd.desc.kick",
		hostOnly: true,
		expectsPeer: true,
	},
	{
		id: "host",
		name: "host",
		argHintKey: "wt.cmd.arg.user",
		descriptionKey: "wt.cmd.desc.host",
		hostOnly: true,
		expectsPeer: true,
	},
	{
		id: "controle",
		name: "controle",
		aliases: ["guests"],
		argHint: "on | off",
		descriptionKey: "wt.cmd.desc.controle",
		hostOnly: true,
		argChoices: ["on", "off"],
	},
	{
		id: "trancar",
		name: "trancar",
		aliases: ["lock"],
		descriptionKey: "wt.cmd.desc.trancar",
		hostOnly: true,
	},
	{
		id: "destrancar",
		name: "destrancar",
		aliases: ["unlock"],
		descriptionKey: "wt.cmd.desc.destrancar",
		hostOnly: true,
	},
	{
		id: "iniciar",
		name: "iniciar",
		aliases: ["start"],
		descriptionKey: "wt.cmd.desc.iniciar",
		hostOnly: true,
	},
	{
		id: "prox",
		name: "prox",
		aliases: ["next"],
		descriptionKey: "wt.cmd.desc.prox",
		controlRequired: true,
	},
	{
		id: "play",
		name: "play",
		descriptionKey: "wt.cmd.desc.play",
		controlRequired: true,
	},
	{
		id: "pause",
		name: "pause",
		descriptionKey: "wt.cmd.desc.pause",
		controlRequired: true,
	},
	{
		id: "seek",
		name: "seek",
		argHint: "mm:ss",
		descriptionKey: "wt.cmd.desc.seek",
		controlRequired: true,
	},
	{
		id: "enquete",
		name: "enquete",
		aliases: ["poll"],
		argHintKey: "wt.cmd.arg.poll",
		descriptionKey: "wt.cmd.desc.enquete",
	},
	{
		id: "convite",
		name: "convite",
		aliases: ["invite"],
		descriptionKey: "wt.cmd.desc.convite",
	},
	{
		id: "sync",
		name: "sync",
		descriptionKey: "wt.cmd.desc.sync",
	},
	{
		id: "limpar",
		name: "limpar",
		aliases: ["clear"],
		descriptionKey: "wt.cmd.desc.limpar",
	},
	{
		id: "shrug",
		name: "shrug",
		descriptionKey: "wt.cmd.desc.shrug",
	},
	{
		id: "ajuda",
		name: "ajuda",
		aliases: ["help"],
		descriptionKey: "wt.cmd.desc.ajuda",
	},
	{
		id: "sair",
		name: "sair",
		aliases: ["leave"],
		descriptionKey: "wt.cmd.desc.sair",
	},
];

export function isCommandAllowed(
	cmd: RoomCommandDef,
	role: { isHost: boolean; allowGuestControl: boolean },
): boolean {
	if (cmd.hostOnly) return role.isHost;
	if (cmd.controlRequired) return role.isHost || role.allowGuestControl;
	return true;
}

export function findRoomCommand(rawName: string): RoomCommandDef | null {
	const needle = rawName.trim().toLowerCase();
	if (!needle) return null;
	return (
		ROOM_COMMANDS.find(
			(cmd) =>
				cmd.name === needle ||
				Boolean(cmd.aliases?.some((a) => a === needle)),
		) ?? null
	);
}

export type AutocompleteState =
	| { kind: "none" }
	| { kind: "commands"; query: string; items: RoomCommandDef[] }
	| {
			kind: "peers";
			command: RoomCommandDef;
			query: string;
			items: RoomPeer[];
	  }
	| {
			kind: "choices";
			command: RoomCommandDef;
			query: string;
			items: string[];
	  };

export function computeRoomAutocomplete(
	draft: string,
	peers: RoomPeer[],
	localPeerId: string,
	role: { isHost: boolean; allowGuestControl: boolean },
): AutocompleteState {
	if (!draft.startsWith("/")) return { kind: "none" };
	const body = draft.slice(1);
	const spaceIdx = body.indexOf(" ");

	// Stage 1: completing command name
	if (spaceIdx === -1) {
		const query = body.toLowerCase();
		const items = ROOM_COMMANDS.filter((cmd) => {
			if (!isCommandAllowed(cmd, role)) return false;
			if (!query) return true;
			return (
				cmd.name.startsWith(query) ||
				Boolean(cmd.aliases?.some((a) => a.startsWith(query)))
			);
		});
		return items.length > 0
			? { kind: "commands", query, items }
			: { kind: "none" };
	}

	// Stage 2: completing argument for a matched command
	const cmdName = body.slice(0, spaceIdx);
	const argQuery = body.slice(spaceIdx + 1).trimStart();
	const cmd = findRoomCommand(cmdName);
	if (!cmd || !isCommandAllowed(cmd, role)) return { kind: "none" };

	if (cmd.expectsPeer) {
		const normalized = argQuery.replace(/^@/, "").toLowerCase();
		const eligible = peers.filter(
			(p) =>
				p.peerId !== localPeerId &&
				(!normalized ||
					p.displayName.toLowerCase().includes(normalized) ||
					p.peerId.toLowerCase().startsWith(normalized)),
		);
		return eligible.length > 0
			? { kind: "peers", command: cmd, query: normalized, items: eligible }
			: { kind: "none" };
	}

	if (cmd.argChoices && cmd.argChoices.length > 0) {
		const normalized = argQuery.toLowerCase();
		const matches = cmd.argChoices.filter((c) => c.startsWith(normalized));
		return matches.length > 0
			? { kind: "choices", command: cmd, query: normalized, items: matches }
			: { kind: "none" };
	}

	return { kind: "none" };
}

/** Parses `mm:ss`, `hh:mm:ss`, or raw seconds (`90`, `90s`) safely into bounded seconds. */
export function parseSeekTimestamp(raw: string): number | null {
	const trimmed = raw.trim().toLowerCase().replace(/s$/, "");
	if (!trimmed || trimmed.length > 16) return null;
	if (/^\d+$/.test(trimmed)) {
		const secs = Number(trimmed);
		return Number.isFinite(secs) && secs >= 0 && secs <= 86400 ? secs : null;
	}
	const parts = trimmed.split(":");
	if (parts.length < 2 || parts.length > 3) return null;
	if (!parts.every((p) => /^\d{1,2}$/.test(p))) return null;
	const nums = parts.map(Number);
	let total = 0;
	if (nums.length === 2) {
		const [m, s] = nums;
		if (s >= 60) return null;
		total = m * 60 + s;
	} else {
		const [h, m, s] = nums;
		if (m >= 60 || s >= 60) return null;
		total = h * 3600 + m * 60 + s;
	}
	return total >= 0 && total <= 86400 ? total : null;
}

export function resolvePeerByArg(
	rawArg: string,
	peers: RoomPeer[],
	localPeerId: string,
): RoomPeer | null {
	const cleaned = rawArg.trim().replace(/^@/, "").toLowerCase();
	if (!cleaned) return null;
	const others = peers.filter((p) => p.peerId !== localPeerId);
	return (
		others.find((p) => p.displayName.toLowerCase() === cleaned) ??
		others.find((p) => p.displayName.toLowerCase().startsWith(cleaned)) ??
		others.find((p) => p.peerId.toLowerCase().startsWith(cleaned)) ??
		null
	);
}
