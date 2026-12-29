import { Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className={cn(
				"h-10 w-full rounded-xl px-4 text-xs font-semibold transition-colors",
				"bg-zinc-300 text-zinc-950 hover:bg-zinc-200",
				"disabled:cursor-not-allowed disabled:opacity-40",
			)}
		>
			{loading ? (
				<span className="flex items-center justify-center gap-2">
					<Loader2 className="size-3.5 animate-spin text-zinc-950" />
					{t("torrents.starting")}
				</span>
			) : (
				t("torrents.autoSelect")
			)}
		</button>
	);
}
