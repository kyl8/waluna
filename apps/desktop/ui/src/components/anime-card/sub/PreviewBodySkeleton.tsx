import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";

export function PreviewBodyFrame({ children }: { children: ReactNode }) {
	return (
		<div className="waluna-overlay-font relative -mt-px flex h-[120px] shrink-0 flex-col justify-between bg-zinc-950 px-3.5 py-3">
			{children}
		</div>
	);
}

export function PreviewBodySkeleton() {
	const { t } = useI18n();
	return (
		<PreviewBodyFrame>
			<output
				aria-live="polite"
				aria-busy="true"
				aria-label={t("animeCard.loadingMetadataAria")}
				className="flex h-full flex-col justify-between"
			>
				<div className="flex h-5 items-center justify-center">
					<Skeleton width="66%" height={15} />
				</div>
				<div className="flex h-6 items-center justify-center">
					<Skeleton width="54%" height={14} />
				</div>
				<div className="flex h-7 items-center justify-center gap-1.5">
					<Skeleton width={88} height={28} borderRadius={8} />
					<Skeleton width={28} height={28} borderRadius={8} />
					<Skeleton width={28} height={28} borderRadius={8} />
				</div>
			</output>
		</PreviewBodyFrame>
	);
}

export function PreviewBodyUnavailable() {
	const { t } = useI18n();
	return (
		<PreviewBodyFrame>
			<div className="flex h-full items-center justify-center text-center">
				<div className="max-w-[220px]">
					<p className="text-xs font-bold leading-4 text-zinc-200">
						{t("animeCard.unavailableDetails")}
					</p>
					<p className="mt-1 text-[11px] leading-4 text-zinc-500">
						{t("animeCard.tryAgainSoon")}
					</p>
				</div>
			</div>
		</PreviewBodyFrame>
	);
}
