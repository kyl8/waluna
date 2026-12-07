interface RangeFieldProps {
	label: string;
	min: number;
	max: number;
	unit?: string;
	valueMin?: number;
	valueMax?: number;
	onChange: (next: { min?: number; max?: number }) => void;
}

/**
 * Compact min–max numeric range. Empty / boundary values map to `undefined`
 * (no constraint). Avoids native range inputs since the app globally restyles
 * them into tiny volume-slider thumbs.
 */
export function RangeField({
	label,
	min,
	max,
	unit,
	valueMin,
	valueMax,
	onChange,
}: RangeFieldProps) {
	const clamp = (n: number) => Math.min(max, Math.max(min, n));

	const inputClass =
		"h-9 w-full min-w-0 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-700 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

	const parse = (raw: string): number | undefined => {
		if (raw.trim() === "") return undefined;
		const n = Number(raw);
		return Number.isFinite(n) ? clamp(Math.round(n)) : undefined;
	};

	return (
		<div>
			<p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
				{label}
				{unit ? ` (${unit})` : ""}
			</p>
			<div className="flex items-center gap-2">
				<input
					type="number"
					inputMode="numeric"
					min={min}
					max={max}
					placeholder="Mín"
					value={valueMin ?? ""}
					onChange={(e) =>
						onChange({ min: parse(e.target.value), max: valueMax })
					}
					className={inputClass}
				/>
				<span className="text-zinc-600">–</span>
				<input
					type="number"
					inputMode="numeric"
					min={min}
					max={max}
					placeholder="Máx"
					value={valueMax ?? ""}
					onChange={(e) =>
						onChange({ min: valueMin, max: parse(e.target.value) })
					}
					className={inputClass}
				/>
			</div>
		</div>
	);
}
