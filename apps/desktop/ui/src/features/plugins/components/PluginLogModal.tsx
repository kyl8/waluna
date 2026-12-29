import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { MonokaiJson, tryPrettyJson } from "@/components/ui/monokai-json";
import { PLUGIN_LOG_LINES_DEFAULT } from "@/features/plugins/constants";
import { useClearPluginLogs, usePluginLogs } from "@/hooks/usePlugins";
import { useI18n } from "@/lib/i18n";

interface PluginLogModalProps {
	pluginId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

function formatDateTime(ts: string, locale: string): string {
	try {
		const d = new Date(ts);
		const date = d.toLocaleDateString(locale, {
			day: "2-digit",
			month: "2-digit",
		});
		const time = d.toLocaleTimeString(locale, {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		return `${date} ${time}`;
	} catch {
		return ts;
	}
}

const LEVEL_BADGE: Record<string, string> = {
	error: "bg-red-500/15 text-red-400",
	warn: "bg-amber-500/15 text-amber-300",
	debug: "bg-zinc-800/80 text-zinc-400",
	info: "bg-emerald-500/15 text-emerald-300",
	hook: "bg-sky-500/15 text-sky-300",
};

interface ParsedLogPayload {
	hook?: string;
	elapsedMs?: number;
	message?: string;
	error?: string;
	jsonBody?: string;
}

function parseLogPayload(payload: unknown): ParsedLogPayload {
	if (payload === null || payload === undefined) return {};
	if (typeof payload === "string") {
		const pretty = tryPrettyJson(payload);
		return pretty ? { jsonBody: pretty } : { message: payload };
	}
	if (typeof payload === "object" && !Array.isArray(payload)) {
		const obj = payload as Record<string, unknown>;
		const hook = typeof obj.hook === "string" ? obj.hook : undefined;
		const elapsedMs =
			typeof obj.elapsedMs === "number" ? obj.elapsedMs : undefined;
		const error = typeof obj.error === "string" ? obj.error : undefined;
		const message = typeof obj.message === "string" ? obj.message : undefined;

		if ("result" in obj && obj.result !== undefined) {
			return {
				hook,
				elapsedMs,
				error,
				message,
				jsonBody: JSON.stringify(obj.result, null, 2),
			};
		}

		const rest: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(obj)) {
			if (
				k === "hook" ||
				k === "elapsedMs" ||
				k === "status" ||
				k === "error" ||
				k === "message"
			) {
				continue;
			}
			rest[k] = v;
		}
		return {
			hook,
			elapsedMs,
			error,
			message,
			jsonBody:
				Object.keys(rest).length > 0 ? JSON.stringify(rest, null, 2) : undefined,
		};
	}
	return { jsonBody: JSON.stringify(payload, null, 2) };
}

export function PluginLogModal({
	pluginId,
	open,
	onOpenChange,
}: PluginLogModalProps) {
	const { t, locale } = useI18n();
	const queryClient = useQueryClient();
	const { data, isLoading, error } = usePluginLogs(
		pluginId,
		PLUGIN_LOG_LINES_DEFAULT,
		open,
	);
	const clearLogs = useClearPluginLogs();
	const hasLogs = (data?.data?.length ?? 0) > 0;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="w-[95vw] max-w-2xl border-0 bg-zinc-950 text-zinc-100 shadow-2xl">
				<DialogHeader>
					<div className="flex items-center justify-between gap-3 pr-7">
						<div className="flex min-w-0 items-center gap-2">
							<DialogTitle className="truncate text-base font-semibold text-zinc-100">
								{pluginId}
							</DialogTitle>
							<span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
								{t("plugins.logs.badge")}
							</span>
						</div>
						{hasLogs && (
							<button
								type="button"
								onClick={() =>
									clearLogs.mutate(pluginId, {
										onSuccess: () => {
											void queryClient.invalidateQueries({
												queryKey: ["plugins"],
											});
										},
									})
								}
								disabled={clearLogs.isPending}
								className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-red-500/15 hover:text-red-300 disabled:opacity-50"
							>
								<Trash2 className="size-3" />
								{t("common.clear")}
							</button>
						)}
					</div>
				</DialogHeader>

				<div className="player-settings-scrollbar h-[60vh] max-h-[500px] overflow-y-auto rounded-xl bg-white/[0.02] p-2.5 font-mono text-[11.5px]">
					{isLoading && (
						<div className="flex items-center gap-2 p-2 text-zinc-500">
							<Loader2 className="size-3.5 animate-spin" />
							{t("common.loading")}
						</div>
					)}
					{error && (
						<div className="p-2 text-red-400">
							{t("plugins.logs.loadError", { error: String(error) })}
						</div>
					)}
					{!isLoading && !error && !hasLogs && (
						<div className="p-2 text-zinc-500">{t("plugins.logs.empty")}</div>
					)}
					<div className="space-y-1.5">
						{data?.data.map((entry, idx) => {
							const stableKey =
								typeof entry.ts === "string"
									? `${entry.ts}-${entry.level || "log"}-${idx}`
									: entry.raw || `log-${idx}`;
							if (entry.raw) {
								const pretty = tryPrettyJson(entry.raw);
								return (
									<div
										key={stableKey}
										className="rounded-lg bg-white/[0.025] px-3 py-2"
									>
										{pretty ? (
											<pre className="overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
												<MonokaiJson value={pretty} />
											</pre>
										) : (
											<p className="whitespace-pre-wrap break-words text-zinc-400">
												{entry.raw}
											</p>
										)}
									</div>
								);
							}
							const level = (entry.level || "info").toLowerCase();
							const parsed = parseLogPayload(entry.payload);
							const stamp =
								typeof entry.ts === "string"
									? formatDateTime(entry.ts, locale)
									: "";
							return (
								<div
									key={stableKey}
									className="rounded-lg bg-white/[0.025] px-3 py-2"
								>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<div className="flex min-w-0 items-center gap-2">
											<span
												className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${LEVEL_BADGE[level] ?? LEVEL_BADGE.info}`}
											>
												{level}
											</span>
											{parsed.hook && (
												<span className="truncate font-medium text-[#66d9ef]">
													{parsed.hook}
												</span>
											)}
											{typeof parsed.elapsedMs === "number" && (
												<span className="text-[10.5px] tabular-nums text-zinc-500">
													{parsed.elapsedMs}ms
												</span>
											)}
										</div>
										{stamp && (
											<span className="text-[10px] tabular-nums text-zinc-600">
												{stamp}
											</span>
										)}
									</div>
									{parsed.message && (
										<p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-zinc-200">
											{parsed.message}
										</p>
									)}
									{parsed.error && (
										<pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-red-500/[0.06] p-2 text-[11px] leading-relaxed text-red-300/90">
											{parsed.error.replace(/\\n/g, "\n").replace(/\\t/g, "  ")}
										</pre>
									)}
									{parsed.jsonBody && (
										<pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed">
											<MonokaiJson value={parsed.jsonBody} />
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
