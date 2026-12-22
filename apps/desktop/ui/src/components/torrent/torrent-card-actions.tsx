import {
	type LucideIcon,
	Pause,
	Play,
	RotateCcw,
	Trash2,
	Users,
} from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface TorrentCardActionsProps {
	torrentId: string;
	torrentName: string;
	finished: boolean;
	paused: boolean;
	isMultiFile: boolean;
	defaultFileIndex: number;
	canWatchDirect: boolean;
	onPause?: (id: string) => void;
	onResume?: (id: string) => void;
	onWatchDirect?: (
		id: string,
		fileIndex?: number,
		ready?: boolean,
	) => void | Promise<void>;
	onDelete?: (id: string) => void;
	onViewPeers?: (id: string, name: string) => void;
	onPickFile: () => void;
}

export function TorrentCardActions(props: TorrentCardActionsProps) {
	return (
		<div className="mt-auto grid grid-cols-2 gap-2 border-t border-zinc-800/60 pt-3 sm:flex sm:flex-row sm:flex-wrap sm:items-center">
			{props.canWatchDirect && (
				<ActionButton
					kind="primary"
					onClick={(event) => {
						event.stopPropagation();
						if (props.isMultiFile) {
							props.onPickFile();
							return;
						}
						props.onWatchDirect?.(
							props.torrentId,
							props.defaultFileIndex,
							props.finished,
						);
					}}
					icon={Play}
				>
					Assistir
				</ActionButton>
			)}
			{props.paused
				? props.onResume && (
						<ActionButton
							kind="outline"
							onClick={(event) => {
								event.stopPropagation();
								props.onResume?.(props.torrentId);
							}}
							icon={RotateCcw}
						>
							Retomar
						</ActionButton>
					)
				: props.onPause && (
						<ActionButton
							kind="outline"
							onClick={(event) => {
								event.stopPropagation();
								props.onPause?.(props.torrentId);
							}}
							icon={Pause}
						>
							Pausar
						</ActionButton>
					)}
			{props.onViewPeers && (
				<ActionButton
					kind="outline"
					title="Ver Peers"
					onClick={(event) => {
						event.stopPropagation();
						props.onViewPeers?.(props.torrentId, props.torrentName);
					}}
					icon={Users}
				>
					Peers
				</ActionButton>
			)}
			<div className="hidden sm:block sm:flex-1" />
			{props.onDelete && (
				<Button
					size="sm"
					variant="ghost"
					className="h-8 w-full rounded-md p-0 text-zinc-400 hover:bg-red-400/10 hover:text-red-300 sm:h-7 sm:w-7"
					onClick={(event) => {
						event.stopPropagation();
						props.onDelete?.(props.torrentId);
					}}
					title="Excluir torrent e arquivos"
				>
					<Trash2 className="h-3.5 w-3.5" />
				</Button>
			)}
		</div>
	);
}

function ActionButton({
	kind,
	icon: Icon,
	children,
	onClick,
	title,
}: {
	kind: "primary" | "outline";
	icon: LucideIcon;
	children: ReactNode;
	onClick: (event: MouseEvent<HTMLButtonElement>) => void;
	title?: string;
}) {
	const className =
		kind === "primary"
			? "h-8 w-full justify-center gap-1 rounded-md bg-zinc-300 px-3 text-[11px] font-semibold text-zinc-950 shadow-sm hover:bg-zinc-200 sm:h-7 sm:w-auto"
			: "h-8 w-full justify-center gap-1 rounded-md border-zinc-800/60 bg-zinc-950 px-2.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800/60 hover:text-zinc-100 sm:h-7 sm:w-auto";
	return (
		<Button
			size="sm"
			variant={kind === "primary" ? "default" : "outline"}
			className={className}
			onClick={onClick}
			title={title}
		>
			<Icon className="h-3 w-3" />
			{children}
		</Button>
	);
}
