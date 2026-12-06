import type { LucideIcon } from "lucide-react";
import { FileText, HardDrive, LayoutGrid, Users } from "lucide-react";

export type WorkspaceSection = "overview" | "torrents" | "peers" | "files";

export interface TorrentWorkspaceProps {
	onSelectTorrent?: (id: string) => void;
}

export const SECTION_META: Array<{
	id: WorkspaceSection;
	label: string;
	icon: LucideIcon;
}> = [
	{ id: "overview", label: "Resumo", icon: LayoutGrid },
	{ id: "torrents", label: "Torrents", icon: HardDrive },
	{ id: "peers", label: "Peers", icon: Users },
	{ id: "files", label: "Arquivos", icon: FileText },
];
