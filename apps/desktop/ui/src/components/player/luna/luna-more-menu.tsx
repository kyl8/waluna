import {
	Activity,
	BookmarkCheck,
	Camera,
	Check,
	PictureInPicture2,
} from "lucide-react";
import { PopupShell } from "../ui/player-primitives";

interface LunaMoreMenuProps {
	open: boolean;
	showStats: boolean;
	showScrobble?: boolean;
	scrobbleState?: "monitoring" | "scrobbled" | "saving" | "unavailable" | "error";
	onToggleStats: () => void;
	onToggleScrobble?: () => void;
	onScreenshot: () => void;
	onPictureInPicture?: () => void;
}

export function LunaMoreMenu({
	open,
	showStats,
	showScrobble = false,
	scrobbleState,
	onToggleStats,
	onToggleScrobble,
	onScreenshot,
	onPictureInPicture,
}: LunaMoreMenuProps) {
	return (
		<PopupShell open={open} className="w-56 p-1.5">
			<button
				type="button"
				onClick={onToggleStats}
				className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
			>
				<Activity size={18} className="text-zinc-400" />
				<span className="flex-1 text-left font-medium text-white">
					Video Stats
				</span>
				{showStats && <Check size={14} className="text-blue-400" />}
			</button>
			{onToggleScrobble && (
				<button
					type="button"
					onClick={onToggleScrobble}
					className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
				>
					<BookmarkCheck size={18} className="text-zinc-400" />
					<span className="flex-1 text-left font-medium text-white">
						Scrobbling
					</span>
					{showScrobble ? (
						<Check size={14} className="text-emerald-400" />
					) : scrobbleState === "scrobbled" ? (
						<span
							className="size-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.65)]"
							title="Salvo"
						/>
					) : scrobbleState === "monitoring" || scrobbleState === "saving" ? (
						<span
							className="size-2 animate-pulse rounded-full bg-emerald-400"
							title="Monitorando"
						/>
					) : null}
				</button>
			)}
			<button
				type="button"
				onClick={onScreenshot}
				className="waluna-popup-item flex w-full items-center gap-3.5 rounded-xl px-4 py-3 text-[13px] transition-colors hover:bg-white/[0.06]"
			>
				<Camera size={18} className="text-zinc-400" />
				<span className="flex-1 text-left font-medium text-white">
					Screenshot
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
						Picture-in-Picture
					</span>
				</button>
			)}
		</PopupShell>
	);
}
