import { cn } from "@/lib/utils";
import type { PluginRuntimeStatus } from "@/server/plugins";

interface PluginStatusBadgeProps {
	status: PluginRuntimeStatus;
	hasError?: boolean;
	className?: string;
}

const STATUS_LABELS: Record<PluginRuntimeStatus, string> = {
	manifest_loaded: "Pronto",
	loaded: "Ativo",
	disabled: "Desativado",
	pending_approval: "Aguardando aprovação",
	error: "Com erro",
};

const STATUS_STYLES: Record<PluginRuntimeStatus, string> = {
	manifest_loaded: "text-zinc-400",
	loaded: "text-zinc-300",
	disabled: "text-zinc-600",
	pending_approval: "text-amber-300",
	error: "text-red-400",
};

export function PluginStatusBadge({
	status,
	hasError,
	className,
}: PluginStatusBadgeProps) {
	const effective: PluginRuntimeStatus = hasError ? "error" : status;
	return (
		<span
			className={cn(
				"inline-flex items-center text-[11px] font-medium leading-none",
				STATUS_STYLES[effective],
				className,
			)}
		>
			{STATUS_LABELS[effective]}
		</span>
	);
}
