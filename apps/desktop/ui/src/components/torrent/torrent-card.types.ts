import type { LucideIcon } from "lucide-react";
import type { TranslationKey } from "@/lib/i18n";
import type { TorrentFileInfo, TorrentSeedInfo } from "@/server/torrent";

export interface TorrentCardProps {
	torrent: TorrentSeedInfo;
	selected?: boolean;
	files?: TorrentFileInfo[];
	recommendedFile?: TorrentFileInfo | null;
	onPause?: (id: string) => void;
	onResume?: (id: string) => void;
	onWatchDirect?: (
		id: string,
		fileIndex?: number,
		ready?: boolean,
	) => void | Promise<void>;
	onDelete?: (id: string) => void;
	onSelect?: (id: string) => void;
	onViewPeers?: (id: string, name: string) => void;
	onViewFiles?: (id: string, name: string) => void;
}

export interface TorrentStateConfig {
	icon: LucideIcon;
	color: string;
	bg: string;
	labelKey: TranslationKey;
	barColor: string;
	spin?: boolean;
}
