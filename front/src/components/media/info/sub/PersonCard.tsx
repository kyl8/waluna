import { UserRound } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";

interface PersonCardProps {
	image?: string;
	name: string;
	subtitle: string;
	id: string | number;
}

export function PersonCard({ image, name, subtitle, id }: PersonCardProps) {
	const imageSrc = isUsablePersonImage(image) ? image : undefined;
	const placeholder = <PersonImagePlaceholder name={name} />;

	return (
		<div
			key={id}
			className="group flex w-32 flex-shrink-0 snap-start flex-col items-center pb-2 text-center sm:w-36"
		>
			<div className="relative mb-4 size-20 overflow-hidden rounded-full bg-muted shadow-md sm:size-24">
				{imageSrc ? (
					<OptimizedImage
						src={imageSrc}
						alt={name}
						variant="avatar"
						className="absolute inset-0 size-full"
						imgClassName="group-hover:scale-110 transition-transform duration-500"
						fallback={placeholder}
					/>
				) : (
					placeholder
				)}
			</div>
			<div className="flex w-full min-w-0 flex-col items-center space-y-1 px-0.5">
				<span className="line-clamp-1 max-w-full text-center text-sm font-semibold text-foreground">
					{name}
				</span>
				<span className="line-clamp-1 max-w-full text-center text-xs text-muted-foreground">
					{subtitle}
				</span>
			</div>
		</div>
	);
}

function PersonImagePlaceholder({ name }: { name: string }) {
	return (
		<div
			className="relative flex size-full items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgb(63_63_70/.58),rgb(24_24_27))]"
			role="img"
			aria-label={`Imagem indisponível para ${name}`}
		>
			<div
				className="absolute inset-2 rounded-full border border-white/10"
				aria-hidden="true"
			/>
			<UserRound
				className="relative size-10 text-zinc-400/75 sm:size-11"
				strokeWidth={1.25}
				aria-hidden="true"
			/>
		</div>
	);
}

function isUsablePersonImage(image?: string) {
	if (!image?.trim()) return false;
	const normalized = image.trim().toLowerCase();
	return !(
		normalized.includes("no-image") ||
		normalized.includes("no_image") ||
		normalized.includes("noimage") ||
		normalized.includes("placeholder") ||
		normalized.includes("image-not-found") ||
		normalized.includes("/default")
	);
}
