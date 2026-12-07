import type { KeyboardEvent, RefObject } from "react";

interface PaginationJumpProps {
	disabled: boolean;
	jumpRef: RefObject<HTMLInputElement | null>;
	jumpValue: string;
	onChange: (value: string) => void;
	onCommit: () => void;
}

export function PaginationJump({
	disabled,
	jumpRef,
	jumpValue,
	onChange,
	onCommit,
}: PaginationJumpProps) {
	return (
		<div className="flex items-center gap-2">
			<span className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-600">
				Ir para
			</span>
			<input
				ref={jumpRef}
				type="number"
				min={1}
				value={jumpValue}
				onChange={(event) => onChange(event.target.value)}
				onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
					if (event.key === "Enter") onCommit();
				}}
				placeholder="Pág."
				className="h-9 w-20 rounded-lg border border-transparent bg-zinc-900 text-center text-sm font-semibold tabular-nums text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-zinc-400 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
			/>
			<button
				type="button"
				onClick={onCommit}
				disabled={!jumpValue || disabled}
				className="h-9 rounded-lg bg-zinc-100 px-3.5 text-sm font-semibold text-zinc-950 transition-colors duration-150 hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:cursor-not-allowed disabled:opacity-35"
			>
				Ir
			</button>
		</div>
	);
}
