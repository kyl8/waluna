import { ChevronLeft, List, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface LunaTopControlsProps {
	visible: boolean;
	hasEpisodes: boolean;
	showEpisodes: boolean;
	onBack?: () => void;
	onToggleEpisodes: () => void;
	watchTogetherActive?: boolean;
	watchTogetherPanelOpen?: boolean;
	watchTogetherPeerCount?: number;
	watchTogetherUnread?: number;
	onToggleWatchTogether?: () => void;
}

export function LunaTopControls({
	visible,
	hasEpisodes,
	showEpisodes,
	onBack,
	onToggleEpisodes,
	watchTogetherActive = false,
	watchTogetherPanelOpen = false,
	watchTogetherPeerCount = 0,
	watchTogetherUnread = 0,
	onToggleWatchTogether,
}: LunaTopControlsProps) {
	const { t } = useI18n();
	return (
		<div
			data-controls
			className={cn(
				"absolute inset-x-0 top-[var(--waluna-titlebar-height,0px)] z-40 flex items-center justify-between px-5 py-4 transition-[transform,opacity] duration-300 pointer-events-auto",
				visible
					? "translate-y-0 opacity-100"
					: "pointer-events-none -translate-y-4 opacity-0",
			)}
		>
			<div className="flex min-w-0 items-center gap-3">
				{onBack && (
					<button
						type="button"
						aria-label={t("player.controls.back")}
						onClick={onBack}
						className="shrink-0 rounded-full p-1.5 text-white/70 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-95"
					>
						<ChevronLeft size={22} />
					</button>
				)}
			</div>
			<div className="flex items-center gap-2">
				{onToggleWatchTogether && (
					<button
						type="button"
						aria-label={
							watchTogetherActive
								? t("player.top.watchTogetherOnlineAria", {
										count: watchTogetherPeerCount,
									})
								: t("player.top.watchTogetherP2p")
						}
						aria-expanded={watchTogetherPanelOpen}
						title={
							watchTogetherActive
								? t("player.top.watchTogetherOnlineTitle", {
										count: watchTogetherPeerCount,
									})
								: t("player.top.watchTogetherP2p")
						}
						onClick={onToggleWatchTogether}
						className={cn(
							"relative inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-[color,background-color,transform] active:scale-95",
							watchTogetherPanelOpen || watchTogetherActive
								? "bg-white/15 text-white"
								: "text-white/70 hover:bg-white/10 hover:text-white",
						)}
					>
						<Users size={18} />
						{watchTogetherActive && (
							<>
								<span className="size-1.5 rounded-full bg-emerald-400" />
								<span className="tabular-nums">{watchTogetherPeerCount}</span>
							</>
						)}
						{watchTogetherUnread > 0 && !watchTogetherPanelOpen && (
							<span className="inline-flex min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-zinc-950 tabular-nums">
								{watchTogetherUnread > 9 ? "9+" : watchTogetherUnread}
							</span>
						)}
					</button>
				)}
				{hasEpisodes && (
					<button
						type="button"
						aria-label={t("player.episodes.title")}
						aria-expanded={showEpisodes}
						onClick={onToggleEpisodes}
						className={cn(
							"rounded-lg p-2 transition-[color,background-color,transform] active:scale-95",
							showEpisodes
								? "bg-white/15 text-white"
								: "text-white/70 hover:bg-white/10 hover:text-white",
						)}
					>
						<List size={22} />
					</button>
				)}
			</div>
		</div>
	);
}
