import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import { usePluginSettings, useSavePluginSettings } from "@/hooks/usePlugins";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { JsonValue } from "@/server/json";
import {
	type PluginSettingsField,
	type PluginSettingsOption,
	type PluginSettingsSchema,
	savePluginSettingsFn,
} from "@/server/plugins";
import { resolveClientApiUrl } from "@/server/utils";

interface PluginSettingsModalProps {
	pluginId: string;
	pluginName?: string;
	fallbackSchema?: PluginSettingsSchema | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const QUICK_PIXEL_PRESETS = [24, 32, 48, 64] as const;

function resolvePreviewCursorCss(cursor?: string | null): string | undefined {
	if (!cursor) return undefined;
	const trimmed = cursor.trim();
	if (!trimmed) return undefined;
	if (trimmed.startsWith("url(")) {
		return trimmed.replace(
			/url\(\s*(?:"(\/plugins\/[^"]+)"|'(\/plugins\/[^']+)'|(\/plugins\/[^)\s]+))\s*\)/g,
			(_match, doubleQuoted, singleQuoted, unquoted) => {
				const rawPath = doubleQuoted || singleQuoted || unquoted;
				return rawPath ? `url("${resolveClientApiUrl(rawPath)}")` : _match;
			},
		);
	}
	if (trimmed.startsWith("/plugins/")) {
		return `url("${resolveClientApiUrl(trimmed)}") 0 0, auto`;
	}
	return trimmed;
}

function buildInitialDraft(
	schema: PluginSettingsSchema | null | undefined,
	savedValues: Record<string, JsonValue> | undefined,
): Record<string, JsonValue> {
	const next: Record<string, JsonValue> = {};
	if (schema) {
		for (const field of schema.fields) {
			if (field.default !== undefined) {
				next[field.id] = field.default;
			}
		}
	}
	if (savedValues) {
		for (const [key, value] of Object.entries(savedValues)) {
			next[key] = value;
		}
	}
	return next;
}

function buildDefaultDraft(
	schema: PluginSettingsSchema | null | undefined,
): Record<string, JsonValue> {
	const next: Record<string, JsonValue> = {};
	if (!schema) return next;
	for (const field of schema.fields) {
		if (field.default !== undefined) {
			next[field.id] = field.default;
		}
	}
	return next;
}

export function PluginSettingsModal({
	pluginId,
	pluginName,
	fallbackSchema,
	open,
	onOpenChange,
}: PluginSettingsModalProps) {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const { data, isLoading, error } = usePluginSettings(pluginId, open);
	const saveSettings = useSavePluginSettings();
	const schema = data?.schema ?? fallbackSchema ?? null;
	const serverValues = data?.values;

	const [baseline, setBaseline] = useState<Record<string, JsonValue>>(() =>
		buildInitialDraft(schema, serverValues),
	);
	const [draft, setDraft] = useState<Record<string, JsonValue>>(() =>
		buildInitialDraft(schema, serverValues),
	);
	const hydratedFromServerRef = useRef(false);
	const previewAppliedRef = useRef<string | null>(null);
	const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		if (!open) {
			hydratedFromServerRef.current = false;
			previewAppliedRef.current = null;
			if (liveTimerRef.current) {
				clearTimeout(liveTimerRef.current);
				liveTimerRef.current = null;
			}
			return;
		}

		if (serverValues && !hydratedFromServerRef.current) {
			const next = buildInitialDraft(schema, serverValues);
			setBaseline(next);
			setDraft(next);
			previewAppliedRef.current = JSON.stringify(next);
			hydratedFromServerRef.current = true;
		} else if (!hydratedFromServerRef.current && schema) {
			const next = buildInitialDraft(schema, undefined);
			setBaseline(next);
			setDraft(next);
			previewAppliedRef.current = JSON.stringify(next);
		}
	}, [open, schema, serverValues]);

	const serializedBaseline = useMemo(
		() => JSON.stringify(baseline),
		[baseline],
	);
	const serializedDraft = useMemo(() => JSON.stringify(draft), [draft]);
	const hasChanges = serializedDraft !== serializedBaseline;

	useEffect(() => {
		if (!open || !schema?.livePreview || !hydratedFromServerRef.current) {
			return;
		}
		if (previewAppliedRef.current === serializedDraft) {
			return;
		}
		if (liveTimerRef.current) {
			clearTimeout(liveTimerRef.current);
		}
		liveTimerRef.current = setTimeout(() => {
			previewAppliedRef.current = serializedDraft;
			savePluginSettingsFn({ data: { id: pluginId, values: draft } }).catch(
				() => {},
			);
		}, 90);

		return () => {
			if (liveTimerRef.current) {
				clearTimeout(liveTimerRef.current);
				liveTimerRef.current = null;
			}
		};
	}, [open, schema?.livePreview, pluginId, draft, serializedDraft]);

	const updateField = (id: string, value: JsonValue) => {
		setDraft((current) => ({ ...current, [id]: value }));
	};

	const handleReset = () => {
		setDraft(buildDefaultDraft(schema));
	};

	const handleCancel = () => {
		if (liveTimerRef.current) {
			clearTimeout(liveTimerRef.current);
			liveTimerRef.current = null;
		}
		if (
			schema?.livePreview &&
			hydratedFromServerRef.current &&
			previewAppliedRef.current !== serializedBaseline
		) {
			void savePluginSettingsFn({ data: { id: pluginId, values: baseline } })
				.then(() => {
					queryClient.invalidateQueries({
						queryKey: ["plugins", "settings", pluginId],
					});
					queryClient.invalidateQueries({ queryKey: ["plugins", "ui-slots"] });
				})
				.catch(() => {});
		}
		onOpenChange(false);
	};

	const handleDialogOpenChange = (nextOpen: boolean) => {
		if (!nextOpen) {
			handleCancel();
		} else {
			onOpenChange(true);
		}
	};

	const handleSave = () => {
		if (liveTimerRef.current) {
			clearTimeout(liveTimerRef.current);
			liveTimerRef.current = null;
		}
		saveSettings.mutate(
			{ id: pluginId, values: draft },
			{
				onSuccess: (res) => {
					if (res.ok) {
						setBaseline(draft);
						previewAppliedRef.current = serializedDraft;
						toast.success(
							t("plugins.settings.saved", { name: pluginName || pluginId }),
						);
						onOpenChange(false);
					} else {
						toast.error(res.error || t("plugins.settings.saveError"));
					}
				},
				onError: (err) =>
					toast.error(t("plugins.errorPrefix", { error: String(err) })),
			},
		);
	};

	return (
		<Dialog open={open} onOpenChange={handleDialogOpenChange}>
			<DialogContent className="max-h-[calc(100vh-4rem)] max-w-2xl overflow-hidden border-white/[0.08] bg-[#0a0a0c] text-zinc-100 shadow-2xl">
				<DialogHeader className="pb-1">
					<DialogTitle className="text-base font-semibold tracking-tight text-zinc-50">
						{schema?.title || pluginName || pluginId}
					</DialogTitle>
					{schema?.description && (
						<DialogDescription className="text-xs text-zinc-400">
							{schema.description}
						</DialogDescription>
					)}
				</DialogHeader>

				<ScrollArea className="max-h-[62vh]">
					{isLoading && !schema && (
						<div className="flex items-center gap-2 py-8 pr-4 text-xs text-zinc-400">
							<Loader2 className="size-4 animate-spin" />
							{t("common.loading")}
						</div>
					)}

					{error && (
						<div className="mr-4 rounded-xl border border-red-900/50 bg-red-950/30 p-3 text-xs text-red-300">
							{t("plugins.settings.loadError", { error: String(error) })}
						</div>
					)}

					{!isLoading && !error && (!schema || schema.fields.length === 0) && (
						<div className="py-8 pr-4 text-xs text-zinc-500">
							{t("plugins.settings.empty")}
						</div>
					)}

					{schema && schema.fields.length > 0 && (
						<div className="space-y-3.5 py-1 pr-4">
							{schema.fields.map((field) => (
								<SettingsFieldControl
									key={field.id}
									field={field}
									value={draft[field.id] ?? field.default ?? null}
									onChange={(val) => updateField(field.id, val)}
								/>
							))}
						</div>
					)}
				</ScrollArea>

				<DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 sm:justify-between">
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={handleReset}
						disabled={!schema || saveSettings.isPending}
						className="h-8 gap-1.5 px-2.5 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
					>
						<RotateCcw className="size-3.5" />
						{t("plugins.settings.default")}
					</Button>
					<div className="flex items-center gap-2">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={handleCancel}
							disabled={saveSettings.isPending}
							className="h-8 px-3 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
						>
							{t("common.cancel")}
						</Button>
						<Button
							type="button"
							size="sm"
							onClick={handleSave}
							disabled={!schema || saveSettings.isPending}
							className="h-8 gap-1.5 px-3.5 text-xs font-medium"
						>
							{saveSettings.isPending && (
								<Loader2 className="size-3.5 animate-spin" />
							)}
							{hasChanges ? t("common.save") : t("plugins.settings.done")}
						</Button>
					</div>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

interface SettingsFieldControlProps {
	field: PluginSettingsField;
	value: JsonValue;
	onChange: (value: JsonValue) => void;
}

function SettingsFieldControl({
	field,
	value,
	onChange,
}: SettingsFieldControlProps) {
	if (field.type === "boolean") {
		const checked = Boolean(value);
		return (
			<div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3">
				<div className="min-w-0 space-y-0.5">
					<div className="text-[13px] font-medium text-zinc-100">
						{field.label}
					</div>
					{field.description && (
						<p className="text-xs text-zinc-400">{field.description}</p>
					)}
				</div>
				<Switch checked={checked} onCheckedChange={onChange} />
			</div>
		);
	}

	if (field.type === "select") {
		const selectedValue = typeof value === "string" ? value : "";
		const options = field.options ?? [];
		const hasPreviews =
			field.layout === "grid" ||
			options.some((opt) => (opt.preview?.images?.length ?? 0) > 0);

		if (hasPreviews) {
			return (
				<div className="space-y-2">
					<div className="text-[13px] font-medium text-zinc-200">
						{field.label}
					</div>
					<div className="grid gap-2.5 sm:grid-cols-2">
						{options.map((option) => (
							<PreviewOptionCard
								key={option.value}
								option={option}
								selected={selectedValue === option.value}
								onSelect={() => onChange(option.value)}
							/>
						))}
					</div>
				</div>
			);
		}

		return (
			<div className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
				<label
					htmlFor={`plugin-field-${field.id}`}
					className="block text-[13px] font-medium text-zinc-100"
				>
					{field.label}
				</label>
				{field.description && (
					<p className="text-xs text-zinc-400">{field.description}</p>
				)}
				<select
					id={`plugin-field-${field.id}`}
					value={selectedValue}
					onChange={(e) => onChange(e.target.value)}
					className="h-9 w-full rounded-lg border border-white/[0.08] bg-zinc-900 px-3 text-xs text-zinc-100 outline-none focus:border-white/25"
				>
					{options.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
			</div>
		);
	}

	if (
		field.type === "range" ||
		(field.type === "number" && field.min != null && field.max != null)
	) {
		const min = field.min ?? 16;
		const max = field.max ?? 64;
		const step = field.step ?? 1;
		const rawVal =
			typeof value === "number"
				? value
				: typeof field.default === "number"
					? field.default
					: min;
		const numericValue = Math.min(max, Math.max(min, rawVal));
		const progressPct =
			max > min ? ((numericValue - min) / (max - min)) * 100 : 0;
		const presets = QUICK_PIXEL_PRESETS.filter((p) => p >= min && p <= max);

		return (
			<div className="space-y-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<label
							htmlFor={`plugin-field-${field.id}`}
							className="text-[13px] font-medium text-zinc-100"
						>
							{field.label}
						</label>
						<span className="rounded-md bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-200">
							{numericValue} px
						</span>
					</div>
					{presets.length > 0 && (
						<div className="flex items-center gap-1">
							{presets.map((preset) => {
								const active = numericValue === preset;
								return (
									<button
										key={preset}
										type="button"
										onClick={() => onChange(preset)}
										className={cn(
											"rounded-md px-2 py-0.5 font-mono text-[11px] tabular-nums transition",
											active
												? "bg-zinc-300 text-zinc-950 font-semibold"
												: "bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200",
										)}
									>
										{preset}
									</button>
								);
							})}
						</div>
					)}
				</div>

				<div className="relative flex h-5 items-center select-none">
					<div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.09]">
						<div
							className="h-full rounded-full bg-zinc-300 transition-[width] duration-75"
							style={{ width: `${progressPct}%` }}
						/>
					</div>
					<div
						aria-hidden="true"
						className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-300 shadow-[0_0_0_2px_#0a0a0c,0_2px_6px_rgba(0,0,0,0.65)] transition-[left] duration-75"
						style={{ left: `${progressPct}%` }}
					/>
					<input
						id={`plugin-field-${field.id}`}
						type="range"
						min={min}
						max={max}
						step={step}
						value={numericValue}
						onChange={(e) => {
							const parsed = Number(e.target.value);
							onChange(Number.isFinite(parsed) ? parsed : min);
						}}
						className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
					/>
				</div>
			</div>
		);
	}

	if (field.type === "number") {
		const numericValue = typeof value === "number" ? value : "";
		return (
			<div className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
				<label
					htmlFor={`plugin-field-${field.id}`}
					className="block text-[13px] font-medium text-zinc-100"
				>
					{field.label}
				</label>
				{field.description && (
					<p className="text-xs text-zinc-400">{field.description}</p>
				)}
				<input
					id={`plugin-field-${field.id}`}
					type="number"
					value={numericValue}
					min={field.min ?? undefined}
					max={field.max ?? undefined}
					step={field.step ?? undefined}
					placeholder={field.placeholder ?? undefined}
					onChange={(e) => {
						const parsed = Number(e.target.value);
						onChange(Number.isFinite(parsed) ? parsed : 0);
					}}
					className="h-9 w-full rounded-lg border border-white/[0.08] bg-zinc-900 px-3 text-xs text-zinc-100 outline-none focus:border-white/25"
				/>
			</div>
		);
	}

	const textValue = typeof value === "string" ? value : "";
	return (
		<div className="space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
			<label
				htmlFor={`plugin-field-${field.id}`}
				className="block text-[13px] font-medium text-zinc-100"
			>
				{field.label}
			</label>
			{field.description && (
				<p className="text-xs text-zinc-400">{field.description}</p>
			)}
			<input
				id={`plugin-field-${field.id}`}
				type="text"
				value={textValue}
				placeholder={field.placeholder ?? undefined}
				onChange={(e) => onChange(e.target.value)}
				className="h-9 w-full rounded-lg border border-white/[0.08] bg-zinc-900 px-3 text-xs text-zinc-100 outline-none focus:border-white/25"
			/>
		</div>
	);
}

interface PreviewOptionCardProps {
	option: PluginSettingsOption;
	selected: boolean;
	onSelect: () => void;
}

function PreviewOptionCard({
	option,
	selected,
	onSelect,
}: PreviewOptionCardProps) {
	const images = option.preview?.images ?? [];

	return (
		<button
			type="button"
			onClick={onSelect}
			aria-pressed={selected}
			className={cn(
				"group flex flex-col gap-2.5 rounded-xl border p-3 text-left transition",
				selected
					? "border-white/40 bg-white/[0.07] shadow-[0_0_0_1px_rgba(255,255,255,0.14)]"
					: "border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="truncate text-[13px] font-medium text-zinc-100">
					{option.label}
				</span>
				<span
					className={cn(
						"flex size-4 shrink-0 items-center justify-center rounded-full border transition",
						selected
							? "border-zinc-300 bg-zinc-300 text-zinc-950"
							: "border-zinc-600 bg-transparent text-transparent",
					)}
				>
					<Check className="size-2.5 stroke-[3]" />
				</span>
			</div>

			{images.length > 0 && (
				<div className="flex flex-wrap gap-1.5 rounded-lg border border-white/[0.05] bg-zinc-950/80 p-1.5">
					{images.map((img, idx) => {
						const hoverCursor = resolvePreviewCursorCss(img.cursor);
						return (
							<div
								key={`${img.src}-${idx}`}
								ref={(el) => {
									if (!el) return;
									if (hoverCursor) {
										el.style.setProperty("cursor", hoverCursor, "important");
									} else {
										el.style.removeProperty("cursor");
									}
								}}
								title={img.label ?? undefined}
								className="flex size-9 items-center justify-center rounded-md border border-white/[0.05] bg-zinc-900/80 p-1 transition hover:border-white/25 hover:bg-zinc-800/80"
							>
								<img
									src={resolveClientApiUrl(img.src)}
									alt={img.label ?? option.label}
									loading="lazy"
									className="max-h-full max-w-full object-contain"
								/>
							</div>
						);
					})}
				</div>
			)}
		</button>
	);
}
