import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import { t as translate, useI18n } from "@/lib/i18n";
import { walunaSocket } from "@/lib/waluna-socket";
import type { JsonObject, JsonValue } from "@/server/json";
import { type PluginUiView, triggerPluginFn } from "@/server/plugins";
import { resolveClientApiUrl } from "@/server/utils";

interface ModalField {
	id: string;
	label: string;
	type?: string;
	placeholder?: string;
	default?: JsonValue;
	options?: Array<{ value: string; label: string }>;
}

interface ModalActionButton {
	label: string;
	action?: string;
	hook?: string;
	variant?: string;
}

interface OpenPluginModal {
	id: string;
	pluginId: string;
	title: string;
	description?: string;
	fields: ModalField[];
	buttons: ModalActionButton[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function parseModalPayload(
	pluginId: string,
	raw: unknown,
): OpenPluginModal | null {
	const rec = asRecord(raw);
	if (!rec) return null;
	const id = typeof rec.id === "string" && rec.id ? rec.id : `${pluginId}:modal`;
	const title = typeof rec.title === "string" ? rec.title : pluginId;
	const description =
		typeof rec.description === "string" ? rec.description : undefined;
	const fields: ModalField[] = [];
	if (Array.isArray(rec.fields)) {
		for (const item of rec.fields) {
			const f = asRecord(item);
			if (!f || typeof f.id !== "string") continue;
			const options: Array<{ value: string; label: string }> = [];
			if (Array.isArray(f.options)) {
				for (const opt of f.options) {
					const o = asRecord(opt);
					if (!o || typeof o.value !== "string") continue;
					options.push({
						value: o.value,
						label: typeof o.label === "string" ? o.label : o.value,
					});
				}
			}
			fields.push({
				id: f.id,
				label: typeof f.label === "string" ? f.label : f.id,
				type: typeof f.type === "string" ? f.type : "text",
				placeholder:
					typeof f.placeholder === "string" ? f.placeholder : undefined,
				default: (f.default ?? undefined) as JsonValue | undefined,
				options: options.length > 0 ? options : undefined,
			});
		}
	}
	const buttons: ModalActionButton[] = [];
	if (Array.isArray(rec.buttons)) {
		for (const item of rec.buttons) {
			const b = asRecord(item);
			if (!b || typeof b.label !== "string") continue;
			buttons.push({
				label: b.label,
				action: typeof b.action === "string" ? b.action : undefined,
				hook: typeof b.hook === "string" ? b.hook : undefined,
				variant: typeof b.variant === "string" ? b.variant : undefined,
			});
		}
	}
	if (buttons.length === 0) {
		buttons.push({ label: translate("common.close") });
	}
	return { id, pluginId, title, description, fields, buttons };
}

export function PluginRuntimeOverlays() {
	const { t } = useI18n();
	const [modal, setModal] = useState<OpenPluginModal | null>(null);
	const [formValues, setFormValues] = useState<Record<string, JsonValue>>({});
	const [submitting, setSubmitting] = useState(false);
	const [activeView, setActiveView] = useState<PluginUiView | null>(null);
	const iframeRef = useRef<HTMLIFrameElement | null>(null);
	const { data: uiData } = usePluginUiSlots(true);
	const views = uiData?.views ?? [];

	useEffect(() => {
		const stopEvent = walunaSocket.onType("plugin.event", (msg) => {
			const outer = asRecord(msg.payload);
			if (!outer) return;
			const type = typeof outer.type === "string" ? outer.type : "";
			const pluginId =
				typeof outer.pluginId === "string"
					? outer.pluginId
					: typeof outer.plugin_id === "string"
						? outer.plugin_id
						: "";
			if (!pluginId) return;
			if (type === "ui.modal.open") {
				const parsed = parseModalPayload(pluginId, outer.payload);
				if (!parsed) return;
				const initial: Record<string, JsonValue> = {};
				for (const field of parsed.fields) {
					initial[field.id] =
						field.default ?? (field.type === "boolean" ? false : "");
				}
				setFormValues(initial);
				setModal(parsed);
			} else if (type === "ui.modal.close") {
				const payload = asRecord(outer.payload);
				const targetId = typeof payload?.id === "string" ? payload.id : null;
				setModal((current) => {
					if (!current || current.pluginId !== pluginId) return current;
					if (targetId && current.id !== targetId) return current;
					return null;
				});
			}
		});
		const stopCleanup = walunaSocket.onType("plugin.cleanup", (msg) => {
			const payload = asRecord(msg.payload);
			const pluginId =
				typeof payload?.pluginId === "string" ? payload.pluginId : "";
			if (!pluginId) return;
			setModal((current) => (current?.pluginId === pluginId ? null : current));
			setActiveView((current) =>
				current?.pluginId === pluginId ? null : current,
			);
		});
		return () => {
			stopEvent();
			stopCleanup();
		};
	}, []);

	// Relay strictly typed postMessage commands from sandboxed plugin view iframes.
	useEffect(() => {
		if (!activeView) return;
		const onMessage = (event: MessageEvent) => {
			if (
				!iframeRef.current?.contentWindow ||
				event.source !== iframeRef.current.contentWindow
			) {
				return;
			}
			const data = asRecord(event.data);
			if (!data || data.channel !== "waluna-plugin-view") return;
			if (data.type === "trigger" && typeof data.hook === "string") {
				void triggerPluginFn({
					data: {
						id: activeView.pluginId,
						hook: data.hook,
						payload: (data.payload ?? {}) as JsonValue,
					},
				}).then((res) => {
					iframeRef.current?.contentWindow?.postMessage(
						{
							channel: "waluna-plugin-view",
							type: "result",
							requestId: data.requestId ?? null,
							res,
						},
						"*",
					);
				});
			}
		};
		window.addEventListener("message", onMessage);
		const forwardWs = (type: "plugin.ui.state" | "plugin.event") =>
			walunaSocket.onType(type, (msg) => {
				const payload = asRecord(msg.payload);
				const pid =
					typeof payload?.pluginId === "string"
						? payload.pluginId
						: typeof payload?.plugin_id === "string"
							? payload.plugin_id
							: "";
				if (pid !== activeView.pluginId) return;
				iframeRef.current?.contentWindow?.postMessage(
					{
						channel: "waluna-plugin-view",
						type: msg.type,
						payload: msg.payload,
					},
					"*",
				);
			});
		const stopState = forwardWs("plugin.ui.state");
		const stopEvent = forwardWs("plugin.event");
		return () => {
			window.removeEventListener("message", onMessage);
			stopState();
			stopEvent();
		};
	}, [activeView]);

	const handleModalButton = async (button: ModalActionButton) => {
		if (!modal) return;
		const hook = button.hook || button.action;
		if (!hook) {
			setModal(null);
			return;
		}
		setSubmitting(true);
		try {
			const payload: JsonObject = {
				modalId: modal.id,
				action: button.action ?? button.label,
				values: formValues,
			};
			const res = await triggerPluginFn({
				data: { id: modal.pluginId, hook, payload },
			});
			if (!res.ok) {
				toast.error(res.error || t("runtime.pluginActionError"));
			} else {
				setModal(null);
			}
		} catch (err) {
			toast.error(`${t("common.error")}: ${String(err)}`);
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<>
			<Dialog
				open={Boolean(modal)}
				onOpenChange={(open) => {
					if (!open) setModal(null);
				}}
			>
				{modal && (
					<DialogContent className="border-white/[0.08] bg-zinc-950 text-zinc-100 sm:max-w-md">
						<DialogHeader>
							<DialogTitle>{modal.title}</DialogTitle>
							<DialogDescription className="text-zinc-500">
								{modal.description ||
									t("runtime.pluginActionRequestedBy", {
										pluginId: modal.pluginId,
									})}
							</DialogDescription>
						</DialogHeader>
						{modal.fields.length > 0 && (
							<div className="space-y-3 py-2">
								{modal.fields.map((field) => {
									const val = formValues[field.id];
									if (field.type === "boolean") {
										return (
											<div
												key={field.id}
												className="flex items-center justify-between gap-3"
											>
												<label
													htmlFor={`pm-${field.id}`}
													className="text-xs text-zinc-300"
												>
													{field.label}
												</label>
												<Switch
													id={`pm-${field.id}`}
													checked={Boolean(val)}
													onCheckedChange={(checked) =>
														setFormValues((prev) => ({
															...prev,
															[field.id]: checked,
														}))
													}
												/>
											</div>
										);
									}
									if (field.type === "select" && field.options?.length) {
										return (
											<div key={field.id} className="space-y-1">
												<label
													htmlFor={`pm-${field.id}`}
													className="text-xs text-zinc-400"
												>
													{field.label}
												</label>
												<select
													id={`pm-${field.id}`}
													value={typeof val === "string" ? val : ""}
													onChange={(e) =>
														setFormValues((prev) => ({
															...prev,
															[field.id]: e.target.value,
														}))
													}
													className="h-9 w-full rounded-md border border-white/[0.08] bg-zinc-900 px-3 text-xs text-zinc-100 outline-none"
												>
													{field.options.map((opt) => (
														<option key={opt.value} value={opt.value}>
															{opt.label}
														</option>
													))}
												</select>
											</div>
										);
									}
									return (
										<div key={field.id} className="space-y-1">
											<label
												htmlFor={`pm-${field.id}`}
												className="text-xs text-zinc-400"
											>
												{field.label}
											</label>
											<Input
												id={`pm-${field.id}`}
												type={
													field.type === "password"
														? "password"
														: field.type === "number"
															? "number"
															: "text"
												}
												placeholder={field.placeholder}
												value={val == null ? "" : String(val)}
												onChange={(e) =>
													setFormValues((prev) => ({
														...prev,
														[field.id]:
															field.type === "number"
																? Number(e.target.value)
																: e.target.value,
													}))
												}
												className="border-white/[0.08] bg-zinc-900 text-xs text-zinc-100"
											/>
										</div>
									);
								})}
							</div>
						)}
						<div className="flex justify-end gap-2 pt-2">
							{modal.buttons.map((button) => (
								<Button
									key={`${button.label}:${button.action ?? ""}`}
									size="sm"
									variant={
										button.variant === "primary" ? "default" : "outline"
									}
									disabled={submitting}
									onClick={() => {
										void handleModalButton(button);
									}}
								>
									{button.label}
								</Button>
							))}
						</div>
					</DialogContent>
				)}
			</Dialog>

			{views.length > 0 && !activeView && (
				<div className="fixed right-4 bottom-20 z-40 flex flex-col gap-1.5">
					{views.map((view) => (
						<button
							key={`${view.pluginId}:${view.id}`}
							type="button"
							onClick={() => setActiveView(view)}
							className="rounded-lg border border-white/[0.08] bg-zinc-950/95 px-3 py-1.5 text-xs font-medium text-zinc-200 shadow-lg backdrop-blur hover:bg-zinc-900"
						>
							{view.title}
						</button>
					))}
				</div>
			)}

			{activeView && (
				<div className="fixed right-4 bottom-20 z-50 flex w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-950 shadow-2xl">
					<div className="flex items-center justify-between border-b border-white/[0.08] px-3 py-2">
						<span className="truncate text-xs font-medium text-zinc-200">
							{activeView.title}
						</span>
						<button
							type="button"
							onClick={() => setActiveView(null)}
							aria-label={t("runtime.pluginCloseViewAria")}
							className="rounded p-1 text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
						>
							<X className="size-3.5" />
						</button>
					</div>
					<iframe
						ref={iframeRef}
						title={activeView.title}
						src={resolveClientApiUrl(activeView.entryUrl)}
						sandbox="allow-scripts"
						className="h-[340px] w-full border-0 bg-zinc-950"
					/>
				</div>
			)}
		</>
	);
}
