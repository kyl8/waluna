import { PLUGIN_SENSITIVE_PERMISSIONS } from "@/features/plugins/constants";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface PluginPermissionListProps {
	permissions: string[];
	className?: string;
}

export function PluginPermissionList({
	permissions,
	className,
}: PluginPermissionListProps) {
	const { t } = useI18n();
	if (permissions.length === 0) {
		return (
			<span className="text-xs text-zinc-600">
				{t("plugins.permissions.empty")}
			</span>
		);
	}
	return (
		<div className={cn("flex flex-wrap gap-1.5", className)}>
			{permissions.map((perm) => {
				const sensitive = PLUGIN_SENSITIVE_PERMISSIONS.has(perm);
				return (
					<span
						key={perm}
						className={cn(
							"inline-flex h-5 items-center rounded bg-white/[0.04] px-2 font-mono text-[11px]",
							sensitive ? "text-amber-300/85" : "text-zinc-400",
						)}
					>
						{perm}
					</span>
				);
			})}
		</div>
	);
}
