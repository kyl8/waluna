import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface PluginHookListProps {
	hooks: string[];
	className?: string;
}

export function PluginHookList({ hooks, className }: PluginHookListProps) {
	const { t } = useI18n();
	if (hooks.length === 0) {
		return <span className="text-xs text-zinc-600">{t("plugins.hooks.empty")}</span>;
	}
	return (
		<div className={cn("flex flex-wrap gap-1.5", className)}>
			{hooks.map((hook) => (
				<span
					key={hook}
					className="inline-flex h-5 items-center rounded bg-white/[0.04] px-2 font-mono text-[11px] text-zinc-400"
				>
					{hook}
				</span>
			))}
		</div>
	);
}
