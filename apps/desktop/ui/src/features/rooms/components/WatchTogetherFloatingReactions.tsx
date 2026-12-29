import { usePlayerSession } from "@/features/watch/context/player-session-store";
import { getMascotEmoteSrc } from "@/server/rooms";
import { useWatchTogether } from "../context/watch-together-context";

function safeAccent(color?: string | null): string {
	if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
	return "#e4e4e7";
}

/**
 * Subtle floating reactions overlay shown in the player corner when peers react
 * with emojis or Waluna mascot stickers. Hidden in miniplayer/PiP.
 */
export function WatchTogetherFloatingReactions() {
	const wt = useWatchTogether();
	const playerSession = usePlayerSession();
	if (
		!wt?.room ||
		!wt.floatingReactionsEnabled ||
		wt.floatingReactions.length === 0 ||
		playerSession?.mode === "mini" ||
		playerSession?.mode === "pip"
	) {
		return null;
	}

	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute bottom-24 right-5 z-[62] flex flex-col items-end gap-2 overflow-visible"
		>
			{wt.floatingReactions.map((item) => {
				const emoteSrc =
					item.kind === "emote" ? getMascotEmoteSrc(item.value) : null;
				return (
					<div
						key={item.id}
						className="waluna-overlay-font flex items-center gap-2 rounded-full bg-zinc-950/82 px-3 py-1.5 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-300"
					>
						{emoteSrc ? (
							<img
								src={emoteSrc}
								alt=""
								width={26}
								height={26}
								draggable={false}
								className="size-6 object-contain"
							/>
						) : (
							<span className="text-base leading-none">{item.value}</span>
						)}
						<span
							style={{ color: safeAccent(item.accentColor) }}
							className="max-w-[110px] truncate text-[11px] font-semibold"
						>
							{item.displayName}
						</span>
					</div>
				);
			})}
		</div>
	);
}
