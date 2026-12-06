interface PageBubbleProps {
	page: number;
	active?: boolean;
	disabled?: boolean;
	onPageChange: (page: number) => void;
}

export function PageBubble({
	page,
	active = false,
	disabled,
	onPageChange,
}: PageBubbleProps) {
	return (
		<button
			type="button"
			onClick={() => onPageChange(page)}
			disabled={disabled || active}
			aria-current={active ? "page" : undefined}
			className={[
				"size-9 rounded-lg border border-transparent text-sm font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400",
				active
					? "bg-zinc-800/80 text-zinc-100"
					: "bg-zinc-900 text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35",
			].join(" ")}
		>
			{page}
		</button>
	);
}
