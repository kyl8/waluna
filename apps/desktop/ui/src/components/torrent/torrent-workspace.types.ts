import type { LucideIcon } from "lucide-react";
import { FileText, HardDrive, Users } from "lucide-react";

export type WorkspaceSection = "torrents" | "files" | "peers";

export interface TorrentWorkspaceProps {
	onSelectTorrent?: (id: string) => void;
	onOpenMagnet?: () => void;
}

export const SECTION_META: Array<{
	id: WorkspaceSection;
	label: string;
	icon: LucideIcon;
}> = [
	{ id: "torrents", label: "Torrents", icon: HardDrive },
	{ id: "files", label: "Arquivos", icon: FileText },
	{ id: "peers", label: "Peers", icon: Users },
];
