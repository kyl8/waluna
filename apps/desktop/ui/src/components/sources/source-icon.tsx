import { Globe, Signal, Zap } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { cn } from "@/lib/utils";
import type { SourceInfo } from "@/server/sources";

const typeIcons: Record<string, typeof Globe> = {
	anime: Globe,
	torrent: Zap,
	streaming: Signal,
};

export function resolveSourceIconUrl(source: Pick<SourceInfo, "icon_url" | "auth">) {
	if (source.icon_url) return source.icon_url;
	if (!source.auth?.loginUrl) return null;

	try {
		const loginUrl = new URL(source.auth.loginUrl);
		return `${loginUrl.origin}/favicon.ico`;
	} catch {
		return null;
	}
}

export function SourceIcon({
	source,
	className = "size-6",
	iconClassName = "size-4",
}: {
	source: Pick<SourceInfo, "icon_url" | "auth" | "source_type">;
	className?: string;
	iconClassName?: string;
}) {
	const FallbackIcon =
		typeIcons[String(source.source_type || "anime").toLowerCase()] || Globe;
	const sourceIconUrl = resolveSourceIconUrl(source);

	if (!sourceIconUrl) {
		return (
			<span
				className={cn(
					"inline-flex shrink-0 items-center justify-center rounded-md text-zinc-400",
					className,
				)}
			>
				<FallbackIcon className={iconClassName} />
			</span>
		);
	}

	return (
		<OptimizedImage
			src={sourceIconUrl}
			alt=""
			proxy={false}
			priority
			loading="eager"
			placeholder="none"
			className={cn(
				"flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-transparent",
				className,
			)}
			imgClassName="object-contain"
			fallback={<FallbackIcon className={cn(iconClassName, "text-zinc-400")} />}
		/>
	);
}
