import { OptimizedImage } from "@/components/ui/optimized-image";

interface TrailerBackdropProps {
	fallbackImage?: string;
}

export function TrailerBackdrop({ fallbackImage }: TrailerBackdropProps) {
	return (
		<>
			{fallbackImage ? (
				<OptimizedImage
					src={fallbackImage}
					alt=""
					variant="backdrop"
					priority
					className="absolute inset-0 size-full"
					imgClassName="opacity-90"
				/>
			) : (
				<div className="absolute inset-0 bg-zinc-950" />
			)}
			<div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.04),rgba(0,0,0,0.42)_82%,rgba(0,0,0,0.68))]" />
		</>
	);
}
