import { ChevronLeft, List } from "lucide-react";
import { cn } from "@/lib/utils";

interface LunaTopControlsProps {
	visible: boolean;
	hasEpisodes: boolean;
	showEpisodes: boolean;
	onBack?: () => void;
	onToggleEpisodes: () => void;
}

export function LunaTopControls({
	visible,
	hasEpisodes,
	showEpisodes,
	onBack,
	onToggleEpisodes,
}: LunaTopControlsProps) {
	return (
		<div
			data-controls
			className={cn(
				"absolute inset-x-0 top-0 z-40 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-5 py-4 transition-[transform,opacity] duration-300 pointer-events-auto",
				visible
					? "translate-y-0 opacity-100"
					: "pointer-events-none -translate-y-4 opacity-0",
			)}
		>
			<div className="flex min-w-0 items-center gap-3">
				{onBack && (
					<button
						type="button"
						aria-label="Voltar"
						onClick={onBack}
						className="shrink-0 rounded-full p-1.5 text-white/70 transition-[color,background-color,transform] hover:bg-white/10 hover:text-white active:scale-95"
					>
						<ChevronLeft size={22} />
					</button>
				)}
			</div>
			{hasEpisodes && (
				<button
					type="button"
					aria-label="Episódios"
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
	);
}
