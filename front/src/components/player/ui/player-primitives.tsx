import { ChevronRight } from "lucide-react";
import type { ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SettingsItem({
	icon: Icon,
	label,
	value,
	onClick,
}: {
	icon: ElementType;
	label: string;
	value: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="group/item flex w-full items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] transition-colors hover:bg-zinc-800/50"
		>
			<Icon
				size={16}
				className="shrink-0 text-zinc-500 group-hover/item:text-zinc-300 transition-colors"
			/>
			<span className="min-w-0 flex-1 text-left font-medium text-zinc-100">
				{label}
			</span>
			{value && (
				<span className="max-w-28 truncate text-[12px] tabular-nums text-zinc-500">
					{value}
				</span>
			)}
			<ChevronRight
				size={14}
				className="shrink-0 text-zinc-700 group-hover/item:text-zinc-400 transition-colors"
			/>
		</button>
	);
}

export function PopupShell({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			data-popup
			className={cn(
				"absolute bottom-full right-0 z-50 mb-3 rounded-xl border border-transparent bg-zinc-950 text-zinc-100 shadow-2xl",
				className,
			)}
		>
			{children}
		</div>
	);
}
