import { X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";

export function CatalogEmptyState({ onClear }: { onClear: () => void }) {
	const { t } = useI18n();
	const [mascotSrc, setMascotSrc] = useState("/brand/emotes/confused.webp");

	return (
		<div className="flex min-h-[340px] flex-col items-center justify-center px-6 py-16 text-center">
			<img
				src={mascotSrc}
				alt={t("catalog.empty.mascotAlt")}
				width={120}
				height={120}
				draggable={false}
				onError={() => {
					if (mascotSrc !== "/brand/emotes/distant.webp") {
						setMascotSrc("/brand/emotes/distant.webp");
					}
				}}
				className="mb-4 size-28 object-contain opacity-90"
			/>
			<h3 className="text-base font-semibold text-zinc-100">
				{t("catalog.empty.title")}
			</h3>
			<p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-500">
				{t("catalog.empty.description")}
			</p>
			<button
				type="button"
				onClick={onClear}
				className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.97]"
			>
				<X className="size-3.5" />
				{t("common.clearFilters")}
			</button>
		</div>
	);
}
