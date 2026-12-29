import { Loader2, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { MonokaiJson, MonokaiJsonInput } from "@/components/ui/monokai-json";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useTestPluginHook } from "@/hooks/usePlugins";
import { useI18n } from "@/lib/i18n";
import type { JsonObject } from "@/server/json";
import type { PluginInfo } from "@/server/plugins";

interface PluginTestHookModalProps {
	plugin: PluginInfo;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const DEFAULT_JSON = "{}";

export function PluginTestHookModal({
	plugin,
	open,
	onOpenChange,
}: PluginTestHookModalProps) {
	const { t } = useI18n();
	const hooks = useMemo(
		() => (plugin.hooks.length > 0 ? plugin.hooks : ["on_app_start"]),
		[plugin.hooks],
	);
	const [hook, setHook] = useState(hooks[0]);
	const [ctxRaw, setCtxRaw] = useState(DEFAULT_JSON);
	const [payloadRaw, setPayloadRaw] = useState(DEFAULT_JSON);
	const [error, setError] = useState<string | null>(null);
	const [result, setResult] = useState<unknown | null>(null);
	const test = useTestPluginHook();

	useEffect(() => {
		if (!hooks.includes(hook)) {
			setHook(hooks[0]);
		}
	}, [hooks, hook]);

	const handleRun = () => {
		setError(null);
		setResult(null);

		let ctxParsed: JsonObject | undefined;
		let payloadParsed: JsonObject | undefined;
		try {
			ctxParsed = ctxRaw.trim()
				? (JSON.parse(ctxRaw) as JsonObject)
				: undefined;
		} catch (err) {
			setError(t("plugins.testHook.invalidCtx", { error: String(err) }));
			return;
		}
		try {
			payloadParsed = payloadRaw.trim()
				? (JSON.parse(payloadRaw) as JsonObject)
				: undefined;
		} catch (err) {
			setError(t("plugins.testHook.invalidPayload", { error: String(err) }));
			return;
		}

		test.mutate(
			{ id: plugin.id, hook, ctx: ctxParsed, payload: payloadParsed },
			{
				onSuccess: (response) => {
					if (response.ok) {
						setResult(response.result);
						toast.success(t("plugins.testHook.executed", { hook }));
					} else {
						setError(response.error || t("plugins.testHook.failedFallback"));
						toast.error(t("plugins.testHook.failed", { hook }));
					}
				},
				onError: (err) => {
					setError(String(err));
					toast.error(t("plugins.errorPrefix", { error: String(err) }));
				},
			},
		);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="w-[95vw] max-w-xl border-0 bg-zinc-950 text-zinc-100 shadow-2xl">
				<DialogHeader>
					<div className="flex min-w-0 items-center gap-2 pr-7">
						<DialogTitle className="truncate text-base font-semibold text-zinc-100">
							{plugin.name || plugin.id}
						</DialogTitle>
						<span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] font-medium text-zinc-400">
							{t("plugins.card.testHook")}
						</span>
					</div>
				</DialogHeader>

				<div className="space-y-3.5">
					<div className="space-y-1.5">
						<span className="block text-[11px] font-medium text-zinc-500">
							{t("plugins.testHook.hookLabel")}
						</span>
						<Select value={hook} onValueChange={setHook}>
							<SelectTrigger className="h-9 w-full border-0 bg-white/[0.04] font-mono text-xs text-zinc-100 focus:ring-0">
								<SelectValue
									placeholder={t("plugins.testHook.selectPlaceholder")}
								/>
							</SelectTrigger>
							<SelectContent className="border-0 bg-zinc-900 text-zinc-100 shadow-xl">
								{hooks.map((h) => (
									<SelectItem key={h} value={h} className="font-mono text-xs">
										{h}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<span className="block font-mono text-[11px] text-zinc-500">
								ctx
							</span>
							<MonokaiJsonInput
								value={ctxRaw}
								onChange={setCtxRaw}
								placeholder='{"anime": {"title": "..."}}'
							/>
						</div>
						<div className="space-y-1.5">
							<span className="block font-mono text-[11px] text-zinc-500">
								payload
							</span>
							<MonokaiJsonInput
								value={payloadRaw}
								onChange={setPayloadRaw}
								placeholder="{}"
							/>
						</div>
					</div>

					{error && (
						<pre className="whitespace-pre-wrap break-words rounded-lg bg-red-500/[0.08] p-3 font-mono text-[11.5px] leading-relaxed text-red-300">
							{error}
						</pre>
					)}

					{result !== null && (
						<div className="space-y-1.5">
							<span className="block text-[11px] font-medium text-zinc-500">
								{t("plugins.testHook.resultLabel")}
							</span>
							<div className="player-settings-scrollbar max-h-48 overflow-y-auto rounded-lg bg-white/[0.025] p-3 font-mono text-[11.5px]">
								<pre className="whitespace-pre-wrap break-words leading-relaxed">
									<MonokaiJson value={JSON.stringify(result, null, 2)} />
								</pre>
							</div>
						</div>
					)}
				</div>

				<DialogFooter>
					<button
						type="button"
						onClick={handleRun}
						disabled={test.isPending}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
					>
						{test.isPending ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Play className="size-3.5" />
						)}
						{t("plugins.testHook.run")}
					</button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
