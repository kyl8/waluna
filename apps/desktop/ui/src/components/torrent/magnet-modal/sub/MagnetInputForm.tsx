import { AlertTriangle, Loader2, Play } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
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
	const magnetInputId = useId();

	return (
		<form onSubmit={onSubmit} className="space-y-4">
			<div className="space-y-2">
				<label
					htmlFor={magnetInputId}
					className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500"
				>
					Magnet link
				</label>
				<textarea
					id={magnetInputId}
					placeholder="magnet:?xt=urn:btih:..."
					value={magnetLink}
					onChange={(e) => onMagnetChange(e.target.value)}
					className={cn(
						"min-h-28 w-full resize-none rounded-lg border bg-zinc-900 px-3 py-3 font-mono text-xs leading-5 text-zinc-100 outline-none transition duration-150 placeholder:text-zinc-600 focus:border-zinc-600 focus:ring-2 focus:ring-zinc-100/10 disabled:cursor-not-allowed disabled:opacity-60",
						inputError ? "border-red-400/40" : "border-zinc-800",
					)}
					aria-invalid={Boolean(
						inputError || (magnetLink.trim() && !isValidMagnet),
					)}
					disabled={isPending}
				/>
				{inputError && (
					<div className="flex items-start gap-2 rounded-lg bg-red-950/25 px-3 py-2 text-xs text-red-200">
						<AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
						<span className="break-words">{inputError}</span>
					</div>
				)}
			</div>

			<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<Button
					type="button"
					variant="ghost"
					className="h-9 rounded-lg px-4 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
					onClick={onCancel}
					disabled={isPending}
				>
					Cancelar
				</Button>
				<Button
					type="submit"
					className="h-9 rounded-lg bg-zinc-100 px-5 font-semibold text-zinc-950 hover:bg-zinc-200"
					disabled={!magnetLink.trim() || isPending}
				>
					{isPending ? (
						<Loader2 className="h-4 w-4 animate-spin" />
					) : (
						<Play className="h-4 w-4 fill-current" />
					)}
					Continuar
				</Button>
			</div>
		</form>
	);
}
