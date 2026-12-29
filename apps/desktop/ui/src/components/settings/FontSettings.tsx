import { Check, Loader2, Trash2, Type, Upload } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import {
	BUILTIN_UI_FONTS,
	CUSTOM_FONTS_CHANGED_EVENT,
	DEFAULT_UI_FONT_ID,
	getCustomFontStack,
	type InstalledCustomFont,
	installCustomFontFile,
	listInstalledCustomFonts,
	makeCustomUiFontId,
	readCustomFontsMetaSync,
	removeInstalledCustomFont,
	resolveUiFontLabel,
} from "@/lib/ui-fonts";
import { cn } from "@/lib/utils";

interface FontSettingsProps {
	value: string;
	onChange: (nextFontId: string) => void;
}

function formatFontSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function FontSettings({ value, onChange }: FontSettingsProps) {
	const { t, locale } = useI18n();
	const [customFonts, setCustomFonts] = useState<InstalledCustomFont[]>(() =>
		readCustomFontsMetaSync(),
	);
	const [installing, setInstalling] = useState(false);
	const [dragging, setDragging] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		let active = true;
		void listInstalledCustomFonts().then((list) => {
			if (active) setCustomFonts(list);
		});
		const onFontsChanged = (event: Event) => {
			const detail = (event as CustomEvent<InstalledCustomFont[]>).detail;
			if (Array.isArray(detail)) {
				setCustomFonts(detail);
			}
		};
		window.addEventListener(CUSTOM_FONTS_CHANGED_EVENT, onFontsChanged);
		return () => {
			active = false;
			window.removeEventListener(CUSTOM_FONTS_CHANGED_EVENT, onFontsChanged);
		};
	}, []);

	async function handleInstallFiles(files: FileList | File[] | null) {
		if (!files || files.length === 0) return;
		setInstalling(true);
		try {
			let lastInstalled: InstalledCustomFont | null = null;
			for (const file of Array.from(files)) {
				lastInstalled = await installCustomFontFile(file);
			}
			if (lastInstalled) {
				const customId = makeCustomUiFontId(lastInstalled.id);
				onChange(customId);
				toast.success(
					t("settingsFonts.toastInstalled", { name: lastInstalled.name }),
				);
			}
		} catch (error) {
			const message =
				error instanceof Error
					? error.message
					: t("settingsFonts.toastInstallError");
			toast.error(message);
		} finally {
			setInstalling(false);
			if (inputRef.current) inputRef.current.value = "";
		}
	}

	async function handleRemoveCustomFont(font: InstalledCustomFont) {
		try {
			await removeInstalledCustomFont(font.id);
			const removedId = makeCustomUiFontId(font.id);
			if (value === removedId) {
				onChange(DEFAULT_UI_FONT_ID);
			}
			toast.success(t("settingsFonts.toastRemoved", { name: font.name }));
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: t("settingsFonts.toastRemoveError"),
			);
		}
	}

	function onDragOver(event: DragEvent<HTMLElement>) {
		event.preventDefault();
		if (!dragging) setDragging(true);
	}

	function onDragLeave(event: DragEvent<HTMLElement>) {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
			setDragging(false);
		}
	}

	function onDrop(event: DragEvent<HTMLElement>) {
		event.preventDefault();
		setDragging(false);
		void handleInstallFiles(event.dataTransfer?.files ?? null);
	}

	const activeLabel = resolveUiFontLabel(value, locale);

	return (
		<section
			aria-label={t("settingsFonts.sectionAria")}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
			className={cn(
				"group/section waluna-settings-section overflow-hidden rounded-2xl bg-white/[0.025] transition-colors",
				dragging && "bg-white/[0.055] ring-1 ring-white/20",
			)}
		>
			<input
				ref={inputRef}
				type="file"
				accept=".ttf,.otf,.woff,.woff2"
				multiple
				className="sr-only"
				aria-label={t("settingsFonts.fileInputAria")}
				onChange={(event) => void handleInstallFiles(event.target.files)}
			/>

			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex items-center gap-3">
					<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300 transition-transform duration-200 ease-out group-hover/section:scale-105">
						<Type className="size-4" />
					</div>
					<div>
						<h2 className="text-sm font-semibold leading-tight text-zinc-100">
							{t("settingsFonts.title")}
						</h2>
						<p className="mt-0.5 text-xs text-zinc-500">
							{t("settingsFonts.description")}
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2">
					<span className="hidden rounded-lg bg-white/[0.045] px-2.5 py-1 text-xs font-medium text-zinc-300 sm:inline-flex">
						{activeLabel}
					</span>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={installing}
						onClick={() => inputRef.current?.click()}
						className="rounded-lg bg-white/[0.07] text-xs font-medium text-zinc-100 hover:bg-white/[0.12] hover:text-white"
					>
						{installing ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Upload className="size-3.5" />
						)}
						{installing
							? t("settingsFonts.installing")
							: t("settingsFonts.install")}
					</Button>
				</div>
			</div>

			<div className="space-y-5 p-5">
				{/* Live Typography Preview */}
				<div className="flex flex-col gap-1.5 rounded-xl bg-white/[0.025] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
					<div className="min-w-0">
						<p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
							{t("settingsFonts.previewSeason")}
						</p>
						<p className="mt-0.5 truncate text-[15px] font-semibold tracking-[-0.015em] text-zinc-100">
							{t("settingsFonts.previewTitle")}
						</p>
						<p className="mt-0.5 text-xs text-zinc-400">
							{t("settingsFonts.previewMeta")}
						</p>
					</div>
					<span className="shrink-0 self-start rounded-lg bg-white/[0.045] px-2.5 py-1 text-[11px] font-medium tabular-nums text-zinc-400 sm:self-center">
						{t("settingsFonts.livePreview")}
					</span>
				</div>

				{/* Built-in Curated Fonts */}
				<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
					{BUILTIN_UI_FONTS.map((font) => {
						const selected = value === font.id;
						const fontName = font.nameKey ? t(font.nameKey) : font.name;
						return (
							<button
								key={font.id}
								type="button"
								aria-pressed={selected}
								onClick={() => onChange(font.id)}
								className={cn(
									"group/font relative flex items-center gap-3.5 rounded-xl p-3 text-left transition-[background-color,transform] duration-150 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/25",
									selected
										? "bg-white/[0.095] text-white"
										: "bg-white/[0.025] text-zinc-200 hover:bg-white/[0.06]",
								)}
							>
								<span
									style={{ fontFamily: font.stack }}
									className={cn(
										"flex size-10 shrink-0 items-center justify-center rounded-lg text-[17px] font-semibold tracking-tight transition-colors",
										selected
											? "bg-zinc-200 text-zinc-950"
											: "bg-white/[0.05] text-zinc-200 group-hover/font:bg-white/[0.09]",
									)}
									aria-hidden="true"
								>
									Aa
								</span>

								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-1.5">
										<span
											style={{ fontFamily: font.stack }}
											className="truncate text-[13px] font-semibold text-zinc-100"
										>
											{fontName}
										</span>
										{font.isDefault && (
											<span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-400">
												{t("settingsFonts.defaultBadge")}
											</span>
										)}
									</div>
									<p className="mt-0.5 truncate text-[11px] text-zinc-500">
										{t(font.taglineKey)}
									</p>
								</div>

								{selected && (
									<span
										className="flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-zinc-950"
										aria-hidden="true"
									>
										<Check className="size-3 stroke-[2.8]" />
									</span>
								)}
							</button>
						);
					})}
				</div>

				{/* Installed Custom Fonts */}
				<div className="space-y-2.5 pt-1">
					<div className="flex items-center justify-between gap-2">
						<span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
							{t("settingsFonts.installedTitle")}
						</span>
						<span className="text-[11px] text-zinc-500">
							.ttf · .otf · .woff · .woff2
						</span>
					</div>

					{customFonts.length === 0 ? (
						<button
							type="button"
							disabled={installing}
							onClick={() => inputRef.current?.click()}
							className="flex w-full items-center justify-between gap-3 rounded-xl bg-white/[0.02] px-4 py-3 text-left text-xs text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-zinc-200"
						>
							<span>{t("settingsFonts.dropPrompt")}</span>
							<Upload className="size-3.5 shrink-0 text-zinc-500" />
						</button>
					) : (
						<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
							{customFonts.map((font) => {
								const fontId = makeCustomUiFontId(font.id);
								const selected = value === fontId;
								const stack = getCustomFontStack(font.familyName);
								return (
									<div
										key={font.id}
										className={cn(
											"group/custom relative flex items-center gap-3 rounded-xl p-3 transition-colors",
											selected
												? "bg-white/[0.095] text-white"
												: "bg-white/[0.025] text-zinc-200 hover:bg-white/[0.06]",
										)}
									>
										<button
											type="button"
											aria-pressed={selected}
											onClick={() => onChange(fontId)}
											className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
										>
											<span
												style={{ fontFamily: stack }}
												className={cn(
													"flex size-10 shrink-0 items-center justify-center rounded-lg text-[17px] font-semibold tracking-tight transition-colors",
													selected
														? "bg-zinc-200 text-zinc-950"
														: "bg-white/[0.05] text-zinc-200",
												)}
												aria-hidden="true"
											>
												Aa
											</span>
											<div className="min-w-0 flex-1">
												<p
													style={{ fontFamily: stack }}
													className="truncate text-[13px] font-semibold text-zinc-100"
													title={font.name}
												>
													{font.name}
												</p>
												<p className="mt-0.5 truncate text-[11px] tabular-nums text-zinc-500">
													{formatFontSize(font.sizeBytes)} ·{" "}
													{t("settingsFonts.customBadge")}
												</p>
											</div>
										</button>

										<div className="flex shrink-0 items-center gap-1">
											{selected && (
												<span
													className="flex size-5 items-center justify-center rounded-full bg-zinc-200 text-zinc-950"
													aria-hidden="true"
												>
													<Check className="size-3 stroke-[2.8]" />
												</span>
											)}
											<button
												type="button"
												onClick={() => void handleRemoveCustomFont(font)}
												aria-label={t("settingsFonts.removeAria", {
													name: font.name,
												})}
												title={t("settingsFonts.removeTitle")}
												className="flex size-7 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-red-500/15 hover:text-red-300"
											>
												<Trash2 className="size-3.5" />
											</button>
										</div>
									</div>
								);
							})}
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
