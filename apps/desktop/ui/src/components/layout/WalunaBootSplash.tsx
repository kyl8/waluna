import { cn } from "@/lib/utils";

interface WalunaBootSplashProps {
	overlay?: boolean;
	exiting?: boolean;
}

export function WalunaBootSplash({
	overlay = false,
	exiting = false,
}: WalunaBootSplashProps) {
	return (
		<div
			data-waluna-boot-splash="1"
			data-tauri-drag-region=""
			aria-busy={!exiting}
			className={cn(
				"flex select-none flex-col items-center justify-center bg-zinc-950 text-zinc-100",
				overlay
					? "fixed inset-0 z-[65] transition-opacity duration-200 ease-out"
					: "min-h-dvh w-full",
				overlay && exiting ? "pointer-events-none opacity-0" : "opacity-100",
			)}
		>
			<div
				data-tauri-drag-region=""
				className="flex flex-col items-center justify-center"
			>
				<img
					src="/lain.png"
					alt="Waluna"
					draggable={false}
					className="h-16 w-16 rounded-2xl object-cover shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
				/>

				<h1 className="mt-4 text-lg font-semibold tracking-[-0.025em] text-zinc-100">
					Waluna
				</h1>

				<div
					aria-hidden="true"
					className="mt-5 h-[2px] w-28 overflow-hidden rounded-full bg-white/[0.08]"
				>
					<div className="waluna-boot-progress-bar h-full rounded-full bg-zinc-200/90" />
				</div>
			</div>
			<output aria-live="polite" className="sr-only">
				Carregando Waluna
			</output>
		</div>
	);
}
