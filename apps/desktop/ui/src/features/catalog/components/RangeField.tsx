import { useI18n } from "@/lib/i18n";

interface RangeFieldProps {
	label: string;
	min: number;
	max: number;
	unit?: string;
	valueMin?: number;
	valueMax?: number;
	onChange: (next: { min?: number; max?: number }) => void;
}

export function RangeField({
	label,
	min,
	max,
	unit,
	valueMin,
	valueMax,
	onChange,
}: RangeFieldProps) {
	const { t } = useI18n();
	const clamp = (n: number) => Math.min(max, Math.max(min, n));

	const inputClass =
		"h-9 w-full min-w-0 rounded-xl bg-zinc-900/90 px-3 text-center font-mono text-xs tabular-nums text-zinc-100 placeholder:font-sans placeholder:text-zinc-600 transition-colors hover:bg-zinc-800/90 focus:bg-zinc-800/90 focus:outline-none";

	const parse = (raw: string): number | undefined => {
		const digits = raw.replace(/\D/g, "");
		if (digits === "") return undefined;
		const n = Number(digits);
		return Number.isFinite(n) ? clamp(Math.round(n)) : undefined;
	};

	return (
		<div className="text-left">
			<p className="mb-1.5 text-[11px] font-medium text-zinc-500">
				{label}
				{unit ? ` (${unit})` : ""}
			</p>
			<div className="flex items-center gap-2">
				<input
					type="text"
					inputMode="numeric"
					placeholder={t("catalog.range.min")}
					value={valueMin ?? ""}
					onChange={(e) =>
						onChange({ min: parse(e.target.value), max: valueMax })
					}
					className={inputClass}
				/>
				<span className="text-xs text-zinc-600">–</span>
				<input
					type="text"
					inputMode="numeric"
					placeholder={t("catalog.range.max")}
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
