export interface MagnetModalProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export interface TorrentFileItem {
	index: number;
	path: string;
	size: number;
}
