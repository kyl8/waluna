import type { LucideIcon } from "lucide-react";
import { FileText, HardDrive, Users } from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";

export type WorkspaceSection = "torrents" | "files" | "peers";

export interface TorrentWorkspaceProps {
	onSelectTorrent?: (id: string) => void;
	onOpenMagnet?: () => void;
}

export const SECTION_META: Array<{
	id: WorkspaceSection;
	labelKey: TranslationKey;
	icon: LucideIcon;
}> = [
	{ id: "torrents", labelKey: "torrentUi.tabs.torrents", icon: HardDrive },
	{ id: "files", labelKey: "torrentUi.tabs.files", icon: FileText },
	{ id: "peers", labelKey: "torrentUi.tabs.peers", icon: Users },
];
