import { Loader2, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useTestPluginHook } from "@/hooks/usePlugins";
import { cn } from "@/lib/utils";
import type { JsonObject } from "@/server/json";
import type { PluginInfo } from "@/server/plugins";

interface PluginTestHookModalProps {
	plugin: PluginInfo;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const DEFAULT_PAYLOAD = JSON.stringify({}, null, 2);

const CTX_SHAPE_HINT = `{
  "app":     { "version": "...", "desktop": true },
  "anime":   { "title": "..." },
  "episode": { "number": 0 },
  "player":  { "state": "...", "position": 0 },
  "stream":  { "quality": "..." }
}`;

const PAYLOAD_SHAPE_HINT = `{
  "anyKey": "anyValue"
}`;

export function PluginTestHookModal({
	plugin,
	open,
	onOpenChange,
}: PluginTestHookModalProps) {
	const hooks = useMemo(
		() => (plugin.hooks.length > 0 ? plugin.hooks : ["on_app_start"]),
		[plugin.hooks],
	);
	const [hook, setHook] = useState(hooks[0]);
	const [ctxRaw, setCtxRaw] = useState(DEFAULT_PAYLOAD);
	const [payloadRaw, setPayloadRaw] = useState(DEFAULT_PAYLOAD);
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
			setError(`ctx invalido: ${String(err)}`);
			return;
		}
		try {
			payloadParsed = payloadRaw.trim()
				? (JSON.parse(payloadRaw) as JsonObject)
				: undefined;
		} catch (err) {
			setError(`payload invalido: ${String(err)}`);
			return;
		}

		test.mutate(
			{ id: plugin.id, hook, ctx: ctxParsed, payload: payloadParsed },
			{
				onSuccess: (response) => {
					if (response.ok) {
						setResult(response.result);
						toast.success(`Hook ${hook} executado`);
					} else {
						setError(response.error || "execucao falhou");
						toast.error(`Hook ${hook} falhou`);
					}
				},
				onError: (err) => {
					setError(String(err));
					toast.error(`Erro ao executar hook: ${String(err)}`);
				},
			},
		);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="w-[95vw] max-w-xl">
				<DialogHeader>
					<DialogTitle>Test Hook - {plugin.id}</DialogTitle>
					<DialogDescription>
						Executa um hook do plugin manualmente. Util para debug.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4">
					<div className="space-y-1.5">
						<div className="text-xs font-semibold uppercase text-zinc-500">
							Hook
						</div>
						<Select value={hook} onValueChange={setHook}>
							<SelectTrigger className="w-full">
								<SelectValue placeholder="Selecione" />
							</SelectTrigger>
							<SelectContent>
								{hooks.map((h) => (
									<SelectItem key={h} value={h}>
										{h}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className="grid gap-4 sm:grid-cols-2">
						<JsonField
							label="ctx (JSON)"
							value={ctxRaw}
							onChange={setCtxRaw}
							placeholder={CTX_SHAPE_HINT}
						/>
						<JsonField
							label="payload (JSON)"
							value={payloadRaw}
							onChange={setPayloadRaw}
							placeholder={PAYLOAD_SHAPE_HINT}
						/>
					</div>

					{error && (
						<div className="rounded-md border border-red-950/50 bg-red-950/20 p-3 text-xs text-red-300">
							{error}
						</div>
					)}

					{result !== null && (
						<div className="rounded-md border border-emerald-950/40 bg-emerald-950/15 p-3 text-xs text-emerald-200">
							<div className="mb-1 font-semibold">Resultado:</div>
							<ScrollArea className="h-40">
								<pre className="whitespace-pre-wrap font-mono">
									{JSON.stringify(result, null, 2)}
								</pre>
							</ScrollArea>
						</div>
					)}
				</div>

				<DialogFooter>
					<Button
						onClick={handleRun}
						disabled={test.isPending}
						className="gap-2"
					>
						{test.isPending ? (
							<Loader2 className="h-3.5 w-3.5 animate-spin" />
						) : (
							<Play className="h-3.5 w-3.5" />
						)}
						Run
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function JsonField({
	label,
	value,
	onChange,
	placeholder,
}: {
	label: string;
	value: string;
	onChange: (v: string) => void;
	placeholder?: string;
}) {
	return (
		<label className="space-y-1.5 block">
			<span className="text-xs font-semibold uppercase text-zinc-500 block">
				{label}
			</span>
			<textarea
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={placeholder}
				className={cn(
					"h-24 w-full rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-700 resize-y",
					"focus:outline-none focus:ring-2 focus:ring-zinc-700",
				)}
				spellCheck={false}
			/>
		</label>
	);
}
