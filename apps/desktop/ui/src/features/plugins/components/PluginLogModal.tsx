import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	PLUGIN_INSPECT_REFETCH_MS,
	PLUGIN_LOG_LINES_DEFAULT,
} from "@/features/plugins/constants";
import { useClearPluginLogs, usePluginLogs } from "@/hooks/usePlugins";

interface PluginLogModalProps {
	pluginId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function formatDateTime(ts: string): { date: string; time: string } {
	try {
		const d = new Date(ts);
		return {
			date: d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
			time: d.toLocaleTimeString("pt-BR", {
				hour: "2-digit",
				minute: "2-digit",
				second: "2-digit",
			}),
		};
	} catch {
		return { date: "", time: ts };
	}
}

function formatPayload(payload: unknown): string {
	if (payload === null || payload === undefined) return "";
	if (typeof payload === "string") return payload;
	if (typeof payload === "object") {
		const obj = payload as Record<string, unknown>;
		if ("message" in obj && typeof obj.message === "string") {
			const rest = { ...obj };
			delete rest.message;
			const extra = Object.keys(rest).length
				? `  ${Object.entries(rest)
						.map(([k, v]) => `${k}=${JSON.stringify(v)}`)
						.join("  ")}`
				: "";
			return `${obj.message}${extra}`;
		}
		const entries = Object.entries(obj);
		if (entries.length <= 4) {
			return entries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("  ");
		}
	}
	return JSON.stringify(payload, null, 2);
}

const LEVEL_COLOR: Record<string, string> = {
	error: "text-red-300",
	warn: "text-amber-300",
	debug: "text-zinc-500",
	info: "text-emerald-300",
	hook: "text-sky-300",
};

export function PluginLogModal({
	pluginId,
	open,
	onOpenChange,
}: PluginLogModalProps) {
	const { data, isLoading, error } = usePluginLogs(
		pluginId,
		PLUGIN_LOG_LINES_DEFAULT,
		open,
	);
	const clearLogs = useClearPluginLogs();
	const hasLogs = (data?.data?.length ?? 0) > 0;
	const refreshSeconds = Math.max(
		1,
		Math.round(PLUGIN_INSPECT_REFETCH_MS / 1000),
	);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="w-[95vw] max-w-2xl">
				<DialogHeader>
					<div className="flex items-center justify-between gap-3 pr-6">
						<div>
							<DialogTitle>Logs - {pluginId}</DialogTitle>
							<DialogDescription>
								Últimas {PLUGIN_LOG_LINES_DEFAULT} linhas. Atualiza a cada{" "}
								{refreshSeconds}s.
							</DialogDescription>
						</div>
						{hasLogs && (
							<Button
								variant="outline"
								size="xs"
								onClick={() => clearLogs.mutate(pluginId)}
								disabled={clearLogs.isPending}
								className="gap-1.5 border-zinc-800 text-zinc-300 hover:text-red-300"
							>
								<Trash2 className="size-3" />
								Limpar
							</Button>
						)}
					</div>
				</DialogHeader>
				<ScrollArea className="h-[60vh] max-h-[500px] rounded-lg border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px]">
					{isLoading && (
						<div className="flex items-center gap-2 text-zinc-500 p-2">
							<Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando...
						</div>
					)}
					{error && (
						<div className="text-red-300 p-2">
							Falha ao carregar logs: {String(error)}
						</div>
					)}
					{!isLoading && !error && (data?.data?.length ?? 0) === 0 && (
						<div className="text-zinc-500 p-2">Sem logs ainda.</div>
					)}
					<div className="space-y-0.5">
						{data?.data.map((entry, idx) => {
							const stableKey =
								typeof entry.ts === "string"
									? `${entry.ts}-${entry.level || "log"}-${idx}`
									: entry.raw || `log-${idx}`;
							if (entry.raw) {
								return (
									<div
										key={stableKey}
										className="text-zinc-400 break-all px-2 py-1"
									>
										{entry.raw}
									</div>
								);
							}
							const { date, time } =
								typeof entry.ts === "string"
									? formatDateTime(entry.ts)
									: { date: "", time: "" };
							const level = entry.level || "info";
							const color = LEVEL_COLOR[level] || LEVEL_COLOR.info;
							return (
								<div
									key={stableKey}
									className="flex items-start justify-between gap-3 px-2 py-1 border-b border-zinc-800/50"
								>
									<div className="flex items-start gap-2 min-w-0">
										<span
											className={`uppercase font-bold shrink-0 w-12 text-center ${color}`}
										>
											{level}
										</span>
										<span className="text-zinc-300 break-all whitespace-pre-wrap">
											{formatPayload(entry.payload)}
										</span>
									</div>
									<span className="text-zinc-600 text-[9px] shrink-0 text-right leading-tight pt-0.5">
										{date}
										<br />
										{time}
									</span>
								</div>
							);
						})}
					</div>
				</ScrollArea>
			</DialogContent>
		</Dialog>
	);
}
