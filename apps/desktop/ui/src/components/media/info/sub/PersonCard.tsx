import { UserRound } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";

interface PersonCardProps {
	image?: string;
	name: string;
	subtitle: string;
	id: string | number;
	onClick?: () => void;
}

export function PersonCard({
	image,
	name,
	subtitle,
	id,
	onClick,
}: PersonCardProps) {
	const imageSrc = isUsablePersonImage(image) ? image : undefined;
	const placeholder = <PersonImagePlaceholder name={name} />;

	const content = (
		<>
			<div className="relative mb-4 size-20 overflow-hidden rounded-full bg-muted shadow-md ring-1 ring-white/[0.06] transition-[box-shadow,transform] duration-200 group-hover:ring-white/25 sm:size-24">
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
		</>
	);

	if (onClick) {
		return (
			<button
				key={id}
				type="button"
				onClick={onClick}
				className="group flex w-32 flex-shrink-0 cursor-pointer snap-start flex-col items-center rounded-xl pb-2 text-center outline-none transition-transform duration-150 focus-visible:ring-2 focus-visible:ring-zinc-300/70 active:scale-[0.97] sm:w-36"
			>
				{content}
			</button>
		);
	}

	return (
		<div
			key={id}
			className="group flex w-32 flex-shrink-0 snap-start flex-col items-center pb-2 text-center sm:w-36"
		>
			{content}
		</div>
	);
}

function PersonImagePlaceholder({ name }: { name: string }) {
	const { t } = useI18n();
	return (
		<div
			className="relative flex size-full items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgb(63_63_70/.58),rgb(24_24_27))]"
			role="img"
			aria-label={t("infoPage.person.imageUnavailable", { name })}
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
