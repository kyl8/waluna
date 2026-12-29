import { AlertTriangle, ClipboardPaste, Loader2, Play } from "lucide-react";
import { useId } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface MagnetInputFormProps {
	magnetLink: string;
	inputError?: string | null;
	isPending: boolean;
	isValidMagnet: boolean;
	onMagnetChange: (value: string) => void;
	onSubmit: (e: React.FormEvent) => void;
	onCancel: () => void;
}

export function MagnetInputForm({
	magnetLink,
	inputError,
	isPending,
	isValidMagnet,
	onMagnetChange,
	onSubmit,
	onCancel,
}: MagnetInputFormProps) {
	const { t } = useI18n();
	const magnetInputId = useId();

	const handlePaste = async () => {
		try {
			const text = await navigator.clipboard.readText();
			if (text.trim()) onMagnetChange(text.trim());
		} catch {
			// clipboard permission unavailable
		}
	};

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<div className="space-y-2">
				<div className="flex items-center justify-between gap-2">
					<label
						htmlFor={magnetInputId}
						className="text-[11px] font-medium text-zinc-500"
					>
						{t("torrentUi.magnet.inputLabel")}
					</label>
					<button
						type="button"
						disabled={isPending}
						onClick={() => void handlePaste()}
						className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
					>
						<ClipboardPaste className="size-3" />
						<span>{t("torrentUi.magnet.paste")}</span>
					</button>
				</div>

				<textarea
					id={magnetInputId}
					placeholder="magnet:?xt=urn:btih:…"
					value={magnetLink}
					onChange={(e) => onMagnetChange(e.target.value)}
					className={cn(
						"min-h-28 w-full resize-none rounded-xl border-0 bg-white/[0.04] px-3.5 py-3 font-mono text-xs leading-5 text-zinc-100 outline-none transition-colors duration-150 placeholder:text-zinc-600 focus:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-50",
						inputError && "ring-1 ring-red-400/35",
					)}
					aria-invalid={Boolean(
						inputError || (magnetLink.trim() && !isValidMagnet),
					)}
					disabled={isPending}
				/>

				{inputError && (
					<div className="flex items-start gap-2 rounded-xl bg-red-500/10 px-3 py-2 text-xs text-red-200">
						<AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
						<span className="break-words">{inputError}</span>
					</div>
				)}
			</div>

			<div className="flex items-center justify-end gap-2">
				<button
					type="button"
					onClick={onCancel}
					disabled={isPending}
					className="inline-flex h-9 items-center justify-center rounded-xl bg-white/[0.05] px-4 text-xs font-medium text-zinc-300 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.1] hover:text-white active:scale-[0.96] disabled:opacity-50"
				>
					{t("common.cancel")}
				</button>
				<button
					type="submit"
					disabled={!magnetLink.trim() || isPending}
					className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-zinc-200 px-5 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-100 active:scale-[0.96] disabled:opacity-45"
				>
					{isPending ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<Play className="size-3.5 fill-current" />
					)}
					<span>{t("torrentUi.magnet.continue")}</span>
				</button>
			</div>
		</form>
	);
}
