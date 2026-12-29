import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PluginRuntimeStatus } from "@/server/plugins";

interface PluginStatusBadgeProps {
	status: PluginRuntimeStatus;
	hasError?: boolean;
	className?: string;
}

const STATUS_LABEL_KEYS: Record<PluginRuntimeStatus, TranslationKey> = {
	manifest_loaded: "plugins.status.ready",
	loaded: "plugins.status.active",
	disabled: "plugins.status.disabled",
	pending_approval: "plugins.status.pendingApproval",
	error: "plugins.status.error",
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
	const { t } = useI18n();
	const effective: PluginRuntimeStatus = hasError ? "error" : status;
	return (
		<span
			className={cn(
				"inline-flex items-center text-[11px] font-medium leading-none",
				STATUS_STYLES[effective],
				className,
			)}
		>
			{t(STATUS_LABEL_KEYS[effective])}
		</span>
	);
}
