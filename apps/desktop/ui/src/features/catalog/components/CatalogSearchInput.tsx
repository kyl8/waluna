import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface CatalogSearchInputProps {
	value: string;
	onChange: (value: string) => void;
}

/** Debounced search field synced to the URL `search` param. */
export function CatalogSearchInput({
	value,
	onChange,
}: CatalogSearchInputProps) {
	const [local, setLocal] = useState(value);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	// Keep local state in sync when the URL changes externally (back/forward, clear).
	useEffect(() => {
		if (timer.current) {
			clearTimeout(timer.current);
			timer.current = undefined;
		}
		setLocal(value);
	}, [value]);

	useEffect(() => {
		return () => {
			if (timer.current) clearTimeout(timer.current);
		};
	}, []);

	const commit = (next: string) => {
		setLocal(next);
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => onChange(next.trim()), 400);
	};

	return (
		<div className="relative w-full">
			<Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
			<input
				type="text"
				value={local}
				onChange={(e) => commit(e.target.value)}
				placeholder="Buscar anime..."
				className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-10 pr-9 text-sm font-medium text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-800/70 focus:border-zinc-700 focus:outline-none focus:ring-0"
			/>
			{local && (
				<button
					type="button"
					aria-label="Limpar busca"
					onClick={() => {
						setLocal("");
						if (timer.current) clearTimeout(timer.current);
						onChange("");
					}}
					className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
				>
					<X className="size-4" />
				</button>
			)}
		</div>
	);
}
