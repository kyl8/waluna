import { resolveSafeRoomAvatarUrl } from "@/server/rooms";
import { useWatchTogether } from "../context/watch-together-context";

function safeAccent(color?: string | null): string {
	if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
	return "#e4e4e7";
}

/**
 * Subtle corner bubble shown in fullscreen mode when a new room chat message
 * arrives while the side panel is collapsed.
 */
export function WatchTogetherFullscreenToast({
	fullscreen,
}: {
	fullscreen: boolean;
}) {
	const wt = useWatchTogether();
	if (
		!fullscreen ||
		!wt?.room ||
		wt.panelOpen ||
		!wt.fullscreenToastsEnabled ||
		!wt.fullscreenToastMessage
	) {
		return null;
	}

	const msg = wt.fullscreenToastMessage;
	const avatar = resolveSafeRoomAvatarUrl(msg.senderAvatar);

	return (
		<button
			type="button"
			onClick={(e) => {
				e.stopPropagation();
				wt.setPanelOpen(true);
			}}
			className="absolute right-5 top-14 z-[65] flex max-w-[300px] items-start gap-2.5 rounded-xl bg-zinc-950/90 px-3 py-2.5 text-left text-zinc-100 shadow-2xl backdrop-blur-md transition-transform hover:bg-zinc-900/95 active:scale-[0.98]"
		>
			{avatar ? (
				<img
					src={avatar}
					alt=""
					referrerPolicy="no-referrer"
					className="size-6 shrink-0 rounded-full object-cover"
				/>
			) : (
				<div
					style={{ color: safeAccent(msg.senderAccent) }}
					className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[10px] font-semibold"
				>
					{(msg.senderName.trim().slice(0, 2) || "?").toUpperCase()}
				</div>
			)}
			<div className="min-w-0 flex-1">
				<div
					style={{ color: safeAccent(msg.senderAccent) }}
					className="truncate text-[11px] font-semibold"
				>
					{msg.senderName}
				</div>
				<p className="line-clamp-2 break-words text-[11.5px] leading-snug text-zinc-200">
					{msg.text}
				</p>
			</div>
		</button>
	);
}
