import type { ReactNode } from "react";

interface NavBtnProps {
	onClick: () => void;
	disabled?: boolean;
	label: string;
	children: ReactNode;
}

export function NavBtn({ onClick, disabled, label, children }: NavBtnProps) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			title={label}
			aria-label={label}
			className="flex h-9 items-center gap-1.5 rounded-lg border border-transparent bg-zinc-900 px-3 text-zinc-300 transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-35"
		>
			{children}
		</button>
	);
}
