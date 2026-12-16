import { Loader2 } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function AutoSelectButton({
	disabled,
	loading,
	onClick,
}: {
	disabled: boolean;
	loading: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className={cn(
				"mt-3 h-12 w-full rounded-xl border border-transparent text-sm font-semibold transition-[color,background-color,border-color,box-shadow,transform] sm:h-11 sm:rounded-lg",
				"bg-white text-zinc-950 shadow-[0_4px_20px_rgba(255,255,255,0.12)]",
				"hover:bg-zinc-200 hover:shadow-[0_4px_24px_rgba(255,255,255,0.18)]",
				"disabled:opacity-40 disabled:cursor-not-allowed disabled:shadow-none",
			)}
		>
			{loading ? (
				<span className="flex items-center justify-center gap-2">
					<Loader2 className="size-4 animate-spin text-zinc-950" />
					{t("torrents.starting")}
				</span>
			) : (
				t("torrents.autoSelect")
			)}
		</button>
	);
}
