import {
	Activity,
	BookmarkCheck,
	Camera,
	Check,
	MonitorUp,
	PictureInPicture2,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { PopupShell } from "../ui/player-primitives";

interface LunaMoreMenuProps {
	open: boolean;
	showStats: boolean;
	showScrobble?: boolean;
	scrobbleState?: "monitoring" | "scrobbled" | "saving" | "unavailable" | "error";
	screenShareMode?: boolean;
	onToggleStats: () => void;
	onToggleScrobble?: () => void;
	onToggleScreenShare?: () => void;
	onScreenshot: () => void;
	onPictureInPicture?: () => void;
}

export function LunaMoreMenu({
	open,
	showStats,
	showScrobble = false,
	scrobbleState,
	screenShareMode = false,
	onToggleStats,
	onToggleScrobble,
	onToggleScreenShare,
	onScreenshot,
	onPictureInPicture,
}: LunaMoreMenuProps) {
	const { t } = useI18n();
	return (
		<PopupShell open={open} className="w-60 p-1.5">
			<button
				type="button"
				onClick={onToggleStats}
				className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
			>
				<Activity size={18} className="text-zinc-400" />
				<span className="flex-1 text-left font-medium text-white">
					{t("player.more.videoStats")}
				</span>
				{showStats && <Check size={14} className="text-zinc-100" />}
			</button>
			{onToggleScrobble && (
				<button
					type="button"
					onClick={onToggleScrobble}
					className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
				>
					<BookmarkCheck size={18} className="text-zinc-400" />
					<span className="flex-1 text-left font-medium text-white">
						{t("player.more.scrobbling")}
					</span>
					{showScrobble ? (
						<Check size={14} className="text-zinc-100" />
					) : scrobbleState === "scrobbled" ? (
						<span
							className="size-2 rounded-full bg-zinc-100"
							title={t("player.more.saved")}
						/>
					) : scrobbleState === "monitoring" || scrobbleState === "saving" ? (
						<span
							className="size-2 animate-pulse rounded-full bg-zinc-300"
							title={t("player.more.monitoring")}
						/>
					) : null}
				</button>
			)}
			{onToggleScreenShare && (
				<button
					type="button"
					onClick={onToggleScreenShare}
					className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
				>
					<MonitorUp size={18} className="text-zinc-400" />
					<span className="flex-1 text-left font-medium text-white">
						{t("player.more.screenShare")}
					</span>
					{screenShareMode && <Check size={14} className="text-zinc-100" />}
				</button>
			)}
			<button
				type="button"
				onClick={onScreenshot}
				className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
			>
				<Camera size={18} className="text-zinc-400" />
				<span className="flex-1 text-left font-medium text-white">
					{t("player.more.screenshot")}
				</span>
			</button>
			{onPictureInPicture && (
				<button
					type="button"
					onClick={onPictureInPicture}
					className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
				>
					<PictureInPicture2 size={18} className="text-zinc-400" />
					<span className="flex-1 text-left font-medium text-white">
						{t("player.more.pip")}
					</span>
				</button>
			)}
		</PopupShell>
	);
}
