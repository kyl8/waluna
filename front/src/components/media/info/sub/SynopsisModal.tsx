import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import type { InfoAnime } from "../types/info.types";

interface SynopsisModalProps {
	anime: InfoAnime;
	heroBackgroundImage: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function SynopsisModal({
	anime,
	heroBackgroundImage,
	open,
	onOpenChange,
}: SynopsisModalProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-xl p-0 bg-zinc-950 border border-zinc-800/60 rounded-2xl overflow-hidden shadow-2xl">
				<DialogHeader className="sr-only">
					<DialogTitle>{anime.titles?.display || anime.title}</DialogTitle>
				</DialogHeader>
				{heroBackgroundImage && (
					<div className="relative h-52 w-full overflow-hidden">
						<OptimizedImage
							src={heroBackgroundImage}
							alt={anime.titles?.display || anime.title}
							variant="backdrop"
							className="absolute inset-0 size-full bg-zinc-950"
							imgClassName="opacity-70"
						/>
						<div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/40 to-transparent" />
						<div className="absolute bottom-4 left-6 right-6">
							<h2 className="text-xl font-bold text-white drop-shadow-md line-clamp-1">
								{anime.titles?.display || anime.title}
							</h2>
							<p className="text-xs text-white/50 mt-1">
								{[
									anime.year,
									anime.formatLabel || anime.format,
									anime.genres.slice(0, 2).join(" • "),
								]
									.filter(Boolean)
									.join(" · ")}
							</p>
						</div>
					</div>
				)}
				<div className="px-6 py-5 max-h-[40vh] overflow-y-auto text-sm text-zinc-300 leading-relaxed [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full">
					<p className="whitespace-pre-line">
						{anime.synopsis || anime.description || ""}
					</p>
				</div>
			</DialogContent>
		</Dialog>
	);
}
