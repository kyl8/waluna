import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import type { JsonValue } from "@/server/json";
import {
	getSourceSettings,
	saveSourceSettings,
	type SourceSettingSchema,
	type SourceSettingValueEntry,
} from "@/server/marketplace";

interface SourceSettingsModalProps {
	sourceId: string;
	sourceName: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function SourceSettingsModal({
	sourceId,
	sourceName,
	open,
	onOpenChange,
}: SourceSettingsModalProps) {
	const { t } = useI18n();
	const [schema, setSchema] = useState<SourceSettingSchema[]>([]);
	const [meta, setMeta] = useState<Record<string, SourceSettingValueEntry>>({});
	const [draft, setDraft] = useState<Record<string, JsonValue>>({});
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		if (!open) return;
		setLoading(true);
		void getSourceSettings(sourceId)
			.then((res) => {
				if (!res.ok || !res.data) {
					toast.error(res.error || t("marketplace.sourceSettings.loadError"));
					return;
				}
				setSchema(res.data.schema ?? []);
				setMeta(res.data.values ?? {});
				const initial: Record<string, JsonValue> = {};
				for (const field of res.data.schema ?? []) {
					const entry = res.data.values?.[field.key];
					if (field.secret || entry?.secret) {
						initial[field.key] = "";
					} else {
						initial[field.key] =
							entry?.value ??
							field.default ??
							(field.type === "boolean" ? false : "");
					}
				}
				setDraft(initial);
			})
			.catch((err) =>
				toast.error(t("marketplace.errorPrefix", { error: String(err) })),
			)
			.finally(() => setLoading(false));
	}, [open, sourceId, t]);

	const handleSave = async () => {
		setSaving(true);
		try {
			const payload: Record<string, JsonValue> = {};
			for (const field of schema) {
				const isSecret = field.secret || meta[field.key]?.secret;
				const next = draft[field.key];
				if (isSecret && (typeof next !== "string" || !next.trim())) continue;
				payload[field.key] = next ?? null;
			}
			const res = await saveSourceSettings(sourceId, payload);
			if (res.ok) {
				toast.success(t("marketplace.sourceSettings.saved", { name: sourceName }));
				onOpenChange(false);
			} else {
				toast.error(res.error || t("marketplace.sourceSettings.saveError"));
			}
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="border-0 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="text-base font-semibold text-zinc-100">
						{sourceName}
					</DialogTitle>
				</DialogHeader>
				{loading ? (
					<div className="flex items-center gap-2 py-6 text-xs text-zinc-500">
						<Loader2 className="size-3.5 animate-spin" />
						{t("common.loading")}
					</div>
				) : schema.length === 0 ? (
					<p className="py-4 text-xs text-zinc-500">
						{t("marketplace.sourceSettings.empty")}
					</p>
				) : (
					<div className="space-y-3.5 py-1">
						{schema.map((field) => {
							const info = meta[field.key];
							const isSecret = Boolean(field.secret || info?.secret);
							const val = draft[field.key];
							if (field.type === "boolean") {
								return (
									<div
										key={field.key}
										className="flex items-center justify-between gap-4 rounded-lg bg-white/[0.025] px-3 py-2.5"
									>
										<div className="min-w-0">
											<p className="text-xs font-medium text-zinc-200">
												{field.label}
											</p>
											{field.description && (
												<p className="mt-0.5 text-[11px] text-zinc-500">
													{field.description}
												</p>
											)}
										</div>
										<Switch
											checked={Boolean(val)}
											onCheckedChange={(checked) =>
												setDraft((prev) => ({ ...prev, [field.key]: checked }))
											}
										/>
									</div>
								);
							}
							if (field.type === "select" && field.options?.length) {
								return (
									<div key={field.key} className="space-y-1.5">
										<label
											htmlFor={`ss-${field.key}`}
											className="text-xs font-medium text-zinc-300"
										>
											{field.label}
										</label>
										<select
											id={`ss-${field.key}`}
											value={typeof val === "string" ? val : ""}
											onChange={(e) =>
												setDraft((prev) => ({
													...prev,
													[field.key]: e.target.value,
												}))
											}
											className="h-9 w-full rounded-lg bg-zinc-900 px-3 text-xs text-zinc-100 outline-none"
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
								<div key={field.key} className="space-y-1.5">
									<div className="flex items-center justify-between gap-2">
										<label
											htmlFor={`ss-${field.key}`}
											className="text-xs font-medium text-zinc-300"
										>
											{field.label}
										</label>
										{isSecret && info?.hasValue && (
											<span className="text-[10px] text-emerald-400/80">
												{t("marketplace.sourceSettings.secretSaved")}
											</span>
										)}
									</div>
									<input
										id={`ss-${field.key}`}
										type={
											isSecret || field.type === "password"
												? "password"
												: "text"
										}
										placeholder={
											isSecret && info?.hasValue
												? t("marketplace.sourceSettings.keepCurrent")
												: undefined
										}
										value={typeof val === "string" ? val : ""}
										onChange={(e) =>
											setDraft((prev) => ({
												...prev,
												[field.key]: e.target.value,
											}))
										}
										className="h-9 w-full rounded-lg bg-zinc-900 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-zinc-800/80"
									/>
									{field.description && (
										<p className="text-[11px] text-zinc-500">
											{field.description}
										</p>
									)}
								</div>
							);
						})}
					</div>
				)}
				<div className="flex justify-end gap-2 pt-2">
					<button
						type="button"
						onClick={() => onOpenChange(false)}
						className="h-8 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
					>
						{t("common.cancel")}
					</button>
					{schema.length > 0 && (
						<button
							type="button"
							disabled={saving || loading}
							onClick={() => void handleSave()}
							className="h-8 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
						>
							{saving ? t("common.saving") : t("common.save")}
						</button>
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
