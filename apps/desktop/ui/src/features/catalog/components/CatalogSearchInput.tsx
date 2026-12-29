import { Loader2, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";

interface CatalogSearchInputProps {
	value: string;
	onChange: (value: string) => void;
	isFetching?: boolean;
}

/** Centered debounced search field synced to the URL `search` param. */
export function CatalogSearchInput({
	value,
	onChange,
	isFetching = false,
}: CatalogSearchInputProps) {
	const { t } = useI18n();
	const [local, setLocal] = useState(value);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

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
		timer.current = setTimeout(() => onChange(next.trim()), 360);
	};

	return (
		<div className="relative flex-1">
			{isFetching ? (
				<Loader2 className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-zinc-400" />
			) : (
				<Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
			)}
			<input
				type="text"
				value={local}
				onChange={(e) => commit(e.target.value)}
				placeholder={t("catalog.searchPlaceholder")}
				className="h-11 w-full rounded-xl bg-zinc-900/90 pl-11 pr-10 text-sm text-zinc-100 placeholder:text-zinc-500 transition-[background-color,box-shadow] duration-150 hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none focus:ring-1 focus:ring-white/15"
			/>
			{local && (
				<button
					type="button"
					aria-label={t("catalog.clearSearchAria")}
					onClick={() => {
						setLocal("");
						if (timer.current) clearTimeout(timer.current);
						onChange("");
					}}
					className="absolute right-2.5 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
				>
					<X className="size-3.5" />
				</button>
			)}
		</div>
	);
}
