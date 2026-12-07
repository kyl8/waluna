import { X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { YouTubeTrailer } from "../YouTubeTrailer";

interface PreviewMediaProps {
	title: string;
	trailerId?: string;
	image?: string;
	loading?: boolean;
	onClose: () => void;
}

export function PreviewMedia({
	title,
	trailerId,
	image,
	loading = false,
	onClose,
}: PreviewMediaProps) {
	return (
		<section
			className="relative block aspect-video w-full shrink-0 overflow-hidden bg-zinc-950 leading-none"
			aria-busy={loading || undefined}
			aria-label={loading ? "Carregando mídia localizada" : undefined}
		>
			{loading ? (
				<Skeleton
					containerClassName="absolute inset-0 block leading-none"
					height="100%"
					borderRadius={0}
				/>
			) : (
				<YouTubeTrailer
					trailerId={trailerId}
					fallbackImage={image}
					title={title}
					className="rounded-none bg-zinc-950"
				/>
			)}

			<div
				className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[36%] bg-gradient-to-t from-zinc-950 from-[4px] via-zinc-950/35 to-transparent"
				aria-hidden="true"
			/>
			<PreviewCloseButton title={title} onClose={onClose} />
		</section>
	);
}

function PreviewCloseButton({
	title,
	onClose,
}: {
	title: string;
	onClose: () => void;
}) {
	return (
		<button
			type="button"
			onClick={(event) => {
				event.stopPropagation();
				onClose();
			}}
			className="absolute right-2 top-2 z-30 flex size-6 items-center justify-center rounded-full bg-black/50 text-white/80 backdrop-blur-sm transition-colors hover:bg-black/75 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
			aria-label={`Fechar prévia de ${title}`}
		>
			<X className="size-3.5" />
		</button>
	);
}
