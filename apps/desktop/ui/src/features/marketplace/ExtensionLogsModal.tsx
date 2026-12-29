import { Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { MonokaiJson, tryPrettyJson } from "@/components/ui/monokai-json";
import { useI18n } from "@/lib/i18n";
import {
	clearExtensionLogs,
	type ExtensionLogEntry,
	getExtensionLogs,
} from "@/server/marketplace";

interface ExtensionLogsModalProps {
	kind: "source" | "plugin";
	id: string;
	name: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCleared?: () => void;
}

const LEVEL_CLS: Record<string, string> = {
	error: "bg-red-500/15 text-red-400",
	warn: "bg-amber-500/15 text-amber-300",
	info: "bg-emerald-500/15 text-emerald-300",
	debug: "bg-zinc-800/80 text-zinc-400",
};

function formatTime(ts: string, locale: string): string {
	try {
		return new Date(ts).toLocaleTimeString(locale, {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
	} catch {
		return ts;
	}
}

export function ExtensionLogsModal({
	kind,
	id,
	name,
	open,
	onOpenChange,
	onCleared,
}: ExtensionLogsModalProps) {
	const { t, locale } = useI18n();
	const [entries, setEntries] = useState<ExtensionLogEntry[]>([]);
	const [loading, setLoading] = useState(false);
	const [clearing, setClearing] = useState(false);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			const res = await getExtensionLogs(kind, id);
			if (res.ok) setEntries(res.data ?? []);
			else toast.error(res.error || t("marketplace.logs.loadError"));
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setLoading(false);
		}
	}, [id, kind, t]);

	useEffect(() => {
		if (open) void load();
	}, [load, open]);

	const handleClear = async () => {
		setClearing(true);
		try {
			const res = await clearExtensionLogs(kind, id);
			if (res.ok) {
				setEntries([]);
				onCleared?.();
				toast.success(t("marketplace.logs.cleared"));
			}
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setClearing(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="w-[95vw] max-w-2xl border-0 bg-zinc-950 text-zinc-100 shadow-2xl">
				<DialogHeader>
					<div className="flex items-center justify-between gap-3 pr-7">
						<div className="flex min-w-0 items-center gap-2">
							<DialogTitle className="truncate text-base font-semibold text-zinc-100">
								{name}
							</DialogTitle>
							<span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
								{t("marketplace.logs.badge")}
							</span>
						</div>
						{entries.length > 0 && (
							<button
								type="button"
								disabled={clearing}
								onClick={() => void handleClear()}
								className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
							>
								<Trash2 className="size-3" />
								{t("common.clear")}
							</button>
						)}
					</div>
				</DialogHeader>

				<div className="player-settings-scrollbar h-[55vh] max-h-[460px] overflow-y-auto rounded-xl bg-white/[0.02] p-2.5 font-mono text-[11.5px]">
					{loading && (
						<div className="flex items-center gap-2 p-2 text-zinc-500">
							<Loader2 className="size-3.5 animate-spin" />
							{t("common.loading")}
						</div>
					)}
					{!loading && entries.length === 0 && (
						<div className="p-2 text-zinc-500">
							{t("marketplace.logs.empty")}
						</div>
					)}
					<div className="space-y-1.5">
						{entries.map((entry, idx) => {
							const levelKey = entry.level.toLowerCase();
							const pretty = tryPrettyJson(entry.message);
							return (
								<div
									key={`${entry.ts}-${idx}`}
									className="rounded-lg bg-white/[0.025] px-3 py-2"
								>
									<div className="flex items-center justify-between gap-2">
										<span
											className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${LEVEL_CLS[levelKey] ?? LEVEL_CLS.debug}`}
										>
											{entry.level}
										</span>
										<span className="text-[10px] tabular-nums text-zinc-600">
											{formatTime(entry.ts, locale)}
										</span>
									</div>
									{pretty ? (
										<pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
											<MonokaiJson value={pretty} />
										</pre>
									) : (
										<p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-zinc-200">
											{entry.message}
										</p>
									)}
									{entry.stack && (
										<pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-red-500/[0.06] p-2 text-[10.5px] leading-relaxed text-red-300/85">
											{entry.stack}
										</pre>
									)}
								</div>
							);
						})}
					</div>
				</div>
			</DialogContent>
		</Dialog>
	);
}
