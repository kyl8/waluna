import { Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function EmptyState({ type }: { type: string }) {
	const { translateEmptyStateType } = useI18n();
	return (
		<div className="col-span-full py-16 flex flex-col items-center justify-center border border-dashed border-border rounded-xl bg-card text-muted-foreground">
			<Users size={28} className="mb-3 opacity-15" />
			<p className="text-xs font-bold uppercase opacity-40">
				{translateEmptyStateType(type)}
			</p>
		</div>
	);
}
