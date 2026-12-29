import { X } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";

interface TrailerModalProps {
	open: boolean;
	title: string;
	youtubeId: string | null;
	onOpenChange: (open: boolean) => void;
}

export function TrailerModal({
	open,
	title,
	youtubeId,
	onOpenChange,
}: TrailerModalProps) {
	const { t } = useI18n();
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-3xl p-0 bg-background/95 backdrop-blur-md overflow-hidden rounded-xl border border-border/50 shadow-2xl">
				<DialogHeader className="sr-only">
					<DialogTitle>
						{t("infoPage.trailer.dialogTitle", { title })}
					</DialogTitle>
				</DialogHeader>
				<div className="relative w-full aspect-video">
					<button
						type="button"
						aria-label={t("common.close")}
						onClick={() => onOpenChange(false)}
						className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-muted/80 backdrop-blur flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
					>
						<X size={16} />
					</button>
					{youtubeId && open && (
						<iframe
							src={`https://www.youtube.com/embed/${youtubeId}?autoplay=1&rel=0`}
							allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
							allowFullScreen
							className="w-full h-full"
							title={t("infoPage.trailer.iframeTitle")}
						/>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
