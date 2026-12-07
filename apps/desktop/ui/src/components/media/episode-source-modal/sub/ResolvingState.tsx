import { Loader2 } from "lucide-react";

export function ResolvingState() {
	return (
		<div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center px-6">
			<div className="flex size-12 items-center justify-center rounded-xl bg-zinc-800">
				<Loader2 className="size-6 animate-spin text-zinc-200" />
			</div>
			<div>
				<p className="text-sm font-semibold text-white">
					Reading torrent metadata
				</p>
				<p className="mt-1 text-xs text-zinc-500">
					The player will continue once files are resolved.
				</p>
			</div>
		</div>
	);
}
