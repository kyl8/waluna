import { X } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import type { InfoAnime } from "../types/info.types";

interface SynopsisModalProps {
	anime: InfoAnime;
	heroBackgroundImage: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const BANNER_FADE_MASK =
	"linear-gradient(to bottom, rgba(0, 0, 0, 1) 20%, rgba(0, 0, 0, 0.65) 58%, rgba(0, 0, 0, 0) 98%)";

export function SynopsisModal({
	anime,
	heroBackgroundImage,
	open,
	onOpenChange,
}: SynopsisModalProps) {
	const { t } = useI18n();
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={false}
				onOpenAutoFocus={(event) => event.preventDefault()}
				className="flex flex-col gap-0 overflow-hidden rounded-2xl border-0 bg-[#0b0b0d] p-0 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:max-w-[440px]"
			>
				<DialogHeader className="sr-only">
					<DialogTitle>{anime.titles?.display || anime.title}</DialogTitle>
				</DialogHeader>
				<button
					type="button"
					aria-label={t("infoPage.synopsis.closeAria")}
					onClick={() => onOpenChange(false)}
					className="absolute right-3 top-3 z-20 inline-flex size-7 items-center justify-center rounded-full bg-black/45 text-white/75 backdrop-blur-sm transition-colors duration-150 hover:bg-black/75 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
				>
					<X className="size-3.5" />
				</button>
				{heroBackgroundImage && (
					<div
						className="relative h-36 w-full shrink-0 overflow-hidden sm:h-40"
						style={{
							maskImage: BANNER_FADE_MASK,
							WebkitMaskImage: BANNER_FADE_MASK,
						}}
					>
						<OptimizedImage
							src={heroBackgroundImage}
							alt={anime.titles?.display || anime.title}
							variant="backdrop"
							placeholder="none"
							className="absolute inset-0 size-full bg-transparent"
							imgClassName="scale-[1.02] object-cover opacity-85"
						/>
					</div>
				)}
				<div className="bg-[#0b0b0d] px-2.5 pb-5 pt-2.5">
					<div className="max-h-[40vh] overflow-y-auto px-3.5 py-0.5 text-[13px] leading-[1.7] text-zinc-300/90">
						<p className="whitespace-pre-line">
							{anime.synopsis || anime.description || ""}
						</p>
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
