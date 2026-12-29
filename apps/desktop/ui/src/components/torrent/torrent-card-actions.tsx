import {
	FileText,
	type LucideIcon,
	Pause,
	Play,
	RotateCcw,
	Trash2,
	Users,
} from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface TorrentCardActionsProps {
	torrentId: string;
	torrentName: string;
	finished: boolean;
	isSeeding: boolean;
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
	onViewFiles?: (id: string, name: string) => void;
	onPickFile: () => void;
}

export function TorrentCardActions(props: TorrentCardActionsProps) {
	const { t } = useI18n();
	const [confirmDelete, setConfirmDelete] = useState(false);
	// Seeding/finished torrents open the dedicated seeding-ratio warning modal
	// instead of inline double-click confirm.
	const delegatesConfirmToModal = props.isSeeding || props.finished;

	useEffect(() => {
		if (!confirmDelete) return;
		const timer = window.setTimeout(() => setConfirmDelete(false), 3000);
		return () => window.clearTimeout(timer);
	}, [confirmDelete]);

	return (
		<div className="mt-auto flex items-center gap-1.5 pt-2">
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
					{t("common.play")}
				</ActionButton>
			)}
			{props.paused
				? props.onResume && (
						<ActionButton
							kind="subtle"
							onClick={(event) => {
								event.stopPropagation();
								props.onResume?.(props.torrentId);
							}}
							icon={RotateCcw}
						>
							{props.finished
								? t("torrentUi.actions.seed")
								: t("torrentUi.actions.resume")}
						</ActionButton>
					)
				: props.onPause && (
						<ActionButton
							kind="subtle"
							title={
								props.isSeeding
									? t("torrentUi.actions.pauseSeedingTitle")
									: t("torrentUi.actions.pauseDownloadTitle")
							}
							onClick={(event) => {
								event.stopPropagation();
								props.onPause?.(props.torrentId);
							}}
							icon={Pause}
						>
							{t("torrentUi.actions.pause")}
						</ActionButton>
					)}

			<div className="flex-1" />

			<div className="flex shrink-0 items-center gap-1">
				{props.onViewFiles && (
					<IconActionButton
						title={t("torrentUi.actions.viewFiles")}
						ariaLabel={t("torrentUi.actions.viewFiles")}
						icon={FileText}
						onClick={(event) => {
							event.stopPropagation();
							props.onViewFiles?.(props.torrentId, props.torrentName);
						}}
					/>
				)}
				{props.onViewPeers && (
					<IconActionButton
						title={t("torrentUi.actions.viewPeers")}
						ariaLabel={t("torrentUi.actions.viewPeers")}
						icon={Users}
						onClick={(event) => {
							event.stopPropagation();
							props.onViewPeers?.(props.torrentId, props.torrentName);
						}}
					/>
				)}
				{props.onDelete && (
					<button
						type="button"
						onClick={(event) => {
							event.stopPropagation();
							if (delegatesConfirmToModal) {
								props.onDelete?.(props.torrentId);
								return;
							}
							if (!confirmDelete) {
								setConfirmDelete(true);
								return;
							}
							setConfirmDelete(false);
							props.onDelete?.(props.torrentId);
						}}
						title={
							confirmDelete
								? t("torrentUi.actions.confirmDeleteTitle")
								: t("torrentUi.actions.deleteTitle")
						}
						aria-label={t("torrentUi.actions.deleteAria")}
						className={cn(
							"inline-flex h-8 transform-gpu items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.95]",
							confirmDelete
								? "bg-red-500/20 px-2.5 text-red-200 hover:bg-red-500/30"
								: "size-8 bg-white/[0.04] text-zinc-500 hover:bg-red-500/12 hover:text-red-300",
						)}
					>
						<Trash2 className="size-3.5" />
						{confirmDelete && <span>{t("common.confirm")}</span>}
					</button>
				)}
			</div>
		</div>
	);
}

function IconActionButton({
	icon: Icon,
	title,
	ariaLabel,
	onClick,
}: {
	icon: LucideIcon;
	title: string;
	ariaLabel: string;
	onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
	return (
		<button
			type="button"
			title={title}
			aria-label={ariaLabel}
			onClick={onClick}
			className="inline-flex size-8 transform-gpu items-center justify-center rounded-lg bg-white/[0.04] text-zinc-400 transition-[background-color,color,transform] duration-150 ease-out hover:bg-white/[0.09] hover:text-zinc-100 active:scale-[0.95]"
		>
			<Icon className="size-3.5" />
		</button>
	);
}

function ActionButton({
	kind,
	icon: Icon,
	children,
	onClick,
	title,
}: {
	kind: "primary" | "subtle";
	icon: LucideIcon;
	children: ReactNode;
	onClick: (event: MouseEvent<HTMLButtonElement>) => void;
	title?: string;
}) {
	return (
		<button
			type="button"
			title={title}
			onClick={onClick}
			className={cn(
				"inline-flex h-8 transform-gpu items-center justify-center gap-1.5 rounded-lg px-3 text-[11.5px] transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96]",
				kind === "primary"
					? "bg-zinc-200 font-semibold text-zinc-950 hover:bg-zinc-100"
					: "bg-white/[0.05] font-medium text-zinc-300 hover:bg-white/[0.1] hover:text-white",
			)}
		>
			<Icon className="size-3.5" />
			<span>{children}</span>
		</button>
	);
}
