import { cn } from "@/lib/utils";

interface TrailerFrameProps {
	src: string;
	title?: string;
	loaded: boolean;
	onLoad?: () => void;
	frameRef?: React.Ref<HTMLIFrameElement>;
	ambient?: boolean;
}

export function TrailerFrame({
	src,
	title = "",
	loaded,
	onLoad,
	frameRef,
	ambient,
}: TrailerFrameProps) {
	const iframe = (
		<iframe
			ref={frameRef}
			src={src}
			title={title}
			allow={
				ambient ? "autoplay" : "autoplay; encrypted-media; picture-in-picture"
			}
			referrerPolicy={ambient ? undefined : "strict-origin-when-cross-origin"}
			onLoad={onLoad}
			className={cn(
				"absolute left-1/2 top-1/2 h-[calc(100%+200px)] w-[calc(100%+8px)] max-w-none -translate-x-1/2 -translate-y-1/2 border-0 transition-opacity duration-500",
				ambient ? "" : "pointer-events-none",
				loaded ? "opacity-100" : "opacity-0",
			)}
		/>
	);

	if (!ambient) return iframe;
	return (
		<div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-t blur-2xl saturate-200">
			{iframe}
		</div>
	);
}
