import {
	AlertTriangle,
	ArrowLeftRight,
	Check,
	Download,
	FolderArchive,
	Loader2,
	RefreshCw,
	Search,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import {
	directionSymbol,
	formatRelativeSyncTime,
	ProfileAnilistSyncPanel,
} from "@/features/profiles/components/profile-anilist-sync-panel";
import {
	useClearLibrary,
	useImportAnilistLibrary,
	useImportLibraryFile,
	useLibraryBackupConfig,
	usePreviewAnilistLibrary,
	useRunLibraryBackup,
	useUpdateLibraryBackupConfig,
} from "@/hooks/useLibrary";
import {
	useActiveProfile,
	useDeleteProfileAnilistSync,
	useProfileAnilistSync,
	useRunProfileAnilistSync,
	useUpsertProfileAnilistSync,
} from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import {
	type AnilistImportPreview,
	type BackupFormat,
	type BackupInterval,
	downloadLibraryExport,
	type ExportFormat,
	type ImportMode,
	type ImportReport,
} from "@/server/library";

type ModalSection = "import" | "sync" | "backup";

interface LibraryTransferModalProps {
	open: boolean;
	hasItems: boolean;
	onClose: () => void;
}

const INITIAL_VISIBLE_GENRES = 10;

function AniListIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			className={className}
			aria-hidden="true"
		>
			<path d="M6.361 2.943 0 21.056h4.942l1.077-3.133H11.4l1.052 3.133H22.9c.71 0 1.1-.392 1.1-1.101V17.53c0-.71-.39-1.101-1.1-1.101h-6.483V4.045c0-.71-.392-1.102-1.101-1.102h-2.422c-.71 0-1.101.392-1.101 1.102v1.064l-.758-2.166zm2.324 5.948 1.688 5.018H7.144z" />
		</svg>
	);
}

function MalIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			className={className}
			aria-hidden="true"
		>
			<path d="M1 7.2h2.3l2.2 3.8 2.2-3.8H10v9.6H7.9v-5.7L5.5 15l-2.4-3.9v5.7H1V7.2zm12.7 0h2.4l3 9.6h-2.3l-.6-2.1h-2.7l-.6 2.1h-2.2l3-9.6zm1.2 2.4-.9 3.2h1.8l-.9-3.2zm5.1-2.4h2.1v7.7H24v1.9h-4V7.2z" />
		</svg>
	);
}

export function LibraryTransferModal({
	open,
	hasItems,
	onClose,
}: LibraryTransferModalProps) {
	const { t, translateGenre } = useI18n();
	const [section, setSection] = useState<ModalSection>("import");
	const [username, setUsername] = useState("");
	const [importMode, setImportMode] = useState<ImportMode>("merge");
	const [lastReport, setLastReport] = useState<ImportReport | null>(null);
	const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
		null,
	);
	const [preview, setPreview] = useState<AnilistImportPreview | null>(null);
	const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
	const [selectedCustomLists, setSelectedCustomLists] = useState<string[]>([]);
	const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
	const [showAllGenres, setShowAllGenres] = useState(false);
	const [confirmClear, setConfirmClear] = useState(false);
	const [enableAutoSync, setEnableAutoSync] = useState(true);
	const [syncIntervalHours, setSyncIntervalHours] = useState<number>(24);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const anilistInputRef = useRef<HTMLInputElement>(null);

	const { data: activeProfile } = useActiveProfile();
	const anilistSyncQuery = useProfileAnilistSync(activeProfile?.id, open);
	const upsertAnilistSync = useUpsertProfileAnilistSync();
	const runAnilistSync = useRunProfileAnilistSync();
	const deleteAnilistSync = useDeleteProfileAnilistSync();
	const previewAnilist = usePreviewAnilistLibrary();
	const importAnilist = useImportAnilistLibrary();
	const importFile = useImportLibraryFile();
	const clearLibrary = useClearLibrary();
	const backupConfigQuery = useLibraryBackupConfig(open);
	const updateBackupConfig = useUpdateLibraryBackupConfig();
	const runBackup = useRunLibraryBackup();

	useEffect(() => {
		if (!open) {
			setConfirmClear(false);
			return;
		}
		const prevBodyOverflow = document.body.style.overflow;
		const prevHtmlOverflow = document.documentElement.style.overflow;
		document.body.style.overflow = "hidden";
		document.documentElement.style.overflow = "hidden";
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => {
			document.body.style.overflow = prevBodyOverflow;
			document.documentElement.style.overflow = prevHtmlOverflow;
			window.removeEventListener("keydown", onKeyDown);
		};
	}, [open, onClose]);

	const filteredPreviewCount = useMemo(() => {
		if (!preview) return 0;
		const statusSet = new Set(selectedStatuses);
		const customSet = new Set(
			selectedCustomLists.map((name) => name.trim().toLowerCase()),
		);
		const genreSet = new Set(
			selectedGenres.map((genre) => genre.trim().toLowerCase()),
		);
		const hasListSelection = statusSet.size > 0 || customSet.size > 0;
		if (!hasListSelection) return 0;

		let count = 0;
		for (const item of preview.items) {
			const statusMatch = statusSet.has(item.status);
			const customMatch =
				customSet.size > 0 &&
				item.customLists.some((c) => customSet.has(c.trim().toLowerCase()));
			if (!statusMatch && !customMatch) continue;
			if (genreSet.size > 0) {
				const genreMatch = item.genres.some((g) =>
					genreSet.has(g.trim().toLowerCase()),
				);
				if (!genreMatch) continue;
			}
			count += 1;
		}
		return count;
	}, [preview, selectedCustomLists, selectedGenres, selectedStatuses]);

	if (!open || typeof document === "undefined") return null;

	const translatePreviewStatus = (key: string, fallback: string) => {
		const norm = key.trim().toLowerCase();
		if (norm === "watching" || norm === "current" || norm === "repeating")
			return t("library.status.watching");
		if (norm === "planned" || norm === "planning")
			return t("library.status.planned");
		if (norm === "completed") return t("library.status.completed");
		if (norm === "paused") return t("library.status.paused");
		if (norm === "dropped") return t("library.status.dropped");
		return fallback;
	};

	const handleLookupAnilist = (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = username.trim();
		if (!trimmed) {
			toast.error(t("library.transfer.enterUsername"));
			return;
		}
		setLastReport(null);
		previewAnilist.mutate(trimmed, {
			onSuccess: (data) => {
				setPreview(data);
				setSelectedStatuses(data.statuses.map((s) => s.key));
				setSelectedCustomLists([]);
				setSelectedGenres([]);
				setShowAllGenres(false);
			},
			onError: (err) =>
				toast.error(
					err instanceof Error
						? err.message
						: t("library.transfer.userNotFound"),
				),
		});
	};

	const handleConfirmAnilistImport = () => {
		if (!preview || filteredPreviewCount === 0) return;
		const allStatusesSelected =
			selectedStatuses.length === preview.statuses.length &&
			selectedCustomLists.length === 0;

		importAnilist.mutate(
			{
				username: preview.user.name,
				mode: importMode,
				statuses: allStatusesSelected ? undefined : selectedStatuses,
				customLists: allStatusesSelected ? undefined : selectedCustomLists,
				genres: selectedGenres.length > 0 ? selectedGenres : undefined,
			},
			{
				onSuccess: (report) => {
					setLastReport(report);
					toast.success(
						t("library.transfer.importSummary", {
							imported: report.imported,
							updated: report.updated,
						}),
					);
					if (enableAutoSync && activeProfile?.id) {
						upsertAnilistSync.mutate(
							{
								profileId: activeProfile.id,
								username: preview.user.name,
								enabled: true,
								intervalHours: syncIntervalHours,
								mergeMode: importMode,
								anilistUserId: preview.user.id ?? undefined,
								anilistAvatarUrl: preview.user.avatarUrl ?? undefined,
								anilistSiteUrl: `https://anilist.co/user/${preview.user.name}`,
							},
							{
								onSuccess: () =>
									toast.success(t("library.transfer.autoSyncEnabled")),
							},
						);
					}
				},
				onError: (err) =>
					toast.error(
						err instanceof Error
							? err.message
							: t("library.transfer.importAnilistError"),
					),
			},
		);
	};

	const toggleSelection = (
		value: string,
		setter: React.Dispatch<React.SetStateAction<string[]>>,
	) => {
		setter((prev) =>
			prev.includes(value)
				? prev.filter((item) => item !== value)
				: [...prev, value],
		);
	};

	const handleFileSelected = async (
		event: React.ChangeEvent<HTMLInputElement>,
	) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		try {
			const base64 = await readFileAsBase64(file);
			importFile.mutate(
				{ format: "auto", mode: importMode, contentBase64: base64 },
				{
					onSuccess: (report) => {
						setLastReport(report);
						toast.success(
							t("library.transfer.importSummary", {
								imported: report.imported,
								updated: report.updated,
							}),
						);
					},
					onError: (err) =>
						toast.error(
							err instanceof Error
								? err.message
								: t("library.transfer.importFileError"),
						),
				},
			);
		} catch {
			toast.error(t("library.transfer.readFileError"));
		}
	};

	const handleExport = async (format: ExportFormat) => {
		setExportingFormat(format);
		try {
			const filename = await downloadLibraryExport(format);
			toast.success(t("library.transfer.exportedToast", { filename }));
		} catch (err) {
			toast.error(
				err instanceof Error
					? err.message
					: t("library.transfer.exportError"),
			);
		} finally {
			setExportingFormat(null);
		}
	};

	const handleClearLibrary = () => {
		clearLibrary.mutate(undefined, {
			onSuccess: (res) => {
				setConfirmClear(false);
				setLastReport(null);
				toast.success(
					res.deletedEntries > 0 || res.deletedHistory > 0
						? t("library.transfer.clearedToast", {
								count: res.deletedEntries,
							})
						: t("library.transfer.alreadyEmptyToast"),
				);
			},
			onError: (err) =>
				toast.error(
					err instanceof Error
						? err.message
						: t("library.transfer.clearError"),
				),
		});
	};

	const backup = backupConfigQuery.data;
	const visibleGenres = preview
		? showAllGenres
			? preview.genres
			: preview.genres.slice(0, INITIAL_VISIBLE_GENRES)
		: [];
	const hiddenGenresCount = preview
		? Math.max(0, preview.genres.length - INITIAL_VISIBLE_GENRES)
		: 0;

	return createPortal(
		<div
			className="waluna-library-backdrop fixed inset-0 z-[220] flex items-center justify-center overflow-hidden bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
			onClick={onClose}
			role="dialog"
			aria-modal="true"
			aria-label={t("library.transfer.dialogAria")}
		>
			<div
				onClick={(e) => e.stopPropagation()}
				className={cn(
					"waluna-library-modal relative flex max-h-[calc(100dvh-5rem)] w-full flex-col overflow-hidden rounded-2xl bg-zinc-950 text-zinc-100 shadow-2xl transition-[max-width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
					section === "sync"
						? "max-w-2xl"
						: preview && section === "import"
							? "max-w-lg"
							: "max-w-md",
				)}
			>
				<div className="relative flex items-center justify-center px-6 pt-5 pb-3">
					<h2 className="text-sm font-semibold text-zinc-100">
						{t("library.transfer.title")}
					</h2>
					<button
						type="button"
						onClick={onClose}
						className="absolute right-4 top-4 inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-800/80 hover:text-white"
						aria-label={t("common.close")}
					>
						<X className="size-4" />
					</button>
				</div>

				<div className="flex justify-center px-6 pb-3">
					<div className="inline-flex flex-nowrap items-center justify-center gap-1 rounded-lg bg-zinc-900/70 p-1">
						{(
							[
								{
									id: "import",
									labelKey: "library.transfer.tab.import",
									icon: Upload,
								},
								{
									id: "sync",
									labelKey: "library.transfer.tab.sync",
									icon: ArrowLeftRight,
								},
								{
									id: "backup",
									labelKey: "library.transfer.tab.backup",
									icon: FolderArchive,
								},
							] as const
						).map((tab) => {
							const Icon = tab.icon;
							const active = section === tab.id;
							const hasSyncAlert =
								tab.id === "sync" &&
								((anilistSyncQuery.data?.pendingConflictCount ?? 0) > 0 ||
									anilistSyncQuery.data?.lastStatus === "auth_expired");
							return (
								<button
									key={tab.id}
									type="button"
									onClick={() => setSection(tab.id)}
									className={cn(
										"relative inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors",
										active
											? "bg-zinc-800 text-zinc-100"
											: "text-zinc-500 hover:text-zinc-100",
									)}
								>
									<Icon className="size-3.5 shrink-0" />
									{t(tab.labelKey)}
									{hasSyncAlert && (
										<span
											aria-hidden="true"
											className="size-1.5 rounded-full bg-amber-400"
										/>
									)}
								</button>
							);
						})}
					</div>
				</div>

				<div className="profile-scrollbar flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-6 pt-1 pb-5">
					{section === "import" && (
						<>
							<div className="flex justify-center">
								<div className="inline-flex gap-1 rounded-lg bg-zinc-900/70 p-1">
									<button
										type="button"
										onClick={() => setImportMode("merge")}
										className={cn(
											"h-7 rounded-md px-3 text-xs font-medium transition-colors",
											importMode === "merge"
												? "bg-zinc-800 text-zinc-100"
												: "text-zinc-500 hover:text-zinc-200",
										)}
									>
										{t("library.transfer.mode.merge")}
									</button>
									<button
										type="button"
										onClick={() => setImportMode("overwrite")}
										className={cn(
											"h-7 rounded-md px-3 text-xs font-medium transition-colors",
											importMode === "overwrite"
												? "bg-zinc-800 text-zinc-100"
												: "text-zinc-500 hover:text-zinc-200",
										)}
									>
										{t("library.transfer.mode.overwrite")}
									</button>
								</div>
							</div>

							{!preview ? (
								<>
									<form onSubmit={handleLookupAnilist} className="flex gap-2">
										<div className="relative flex-1">
											<AniListIcon className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
											<input
												ref={anilistInputRef}
												type="text"
												value={username}
												onChange={(e) => setUsername(e.target.value)}
												placeholder={t("library.transfer.anilistPlaceholder")}
												className="h-10 w-full rounded-lg bg-zinc-900/80 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-800/80 focus:bg-zinc-900 focus:outline-none"
											/>
										</div>
										<button
											type="submit"
											disabled={previewAnilist.isPending}
											className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
										>
											{previewAnilist.isPending ? (
												<Loader2 className="size-3.5 animate-spin" />
											) : (
												<Search className="size-3.5" />
											)}
											<span>
												{previewAnilist.isPending
													? t("library.transfer.searching")
													: t("library.transfer.search")}
											</span>
										</button>
									</form>

									<input
										ref={fileInputRef}
										type="file"
										accept=".xml,.gz,.json,application/xml,application/gzip,application/json"
										onChange={handleFileSelected}
										className="hidden"
									/>
									<button
										type="button"
										disabled={importFile.isPending}
										onClick={() => fileInputRef.current?.click()}
										className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-zinc-900/70 px-4 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800/80 hover:text-white disabled:opacity-50"
									>
										<Upload className="size-3.5 text-zinc-400" />
										<span>
											{importFile.isPending
												? t("library.transfer.importing")
												: t("library.transfer.importFileButton")}
										</span>
									</button>
								</>
							) : (
								<div className="waluna-library-popover space-y-4">
									<div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-900/80 p-3">
										<div className="flex min-w-0 items-center gap-3">
											{preview.user.avatarUrl ? (
												<img
													src={preview.user.avatarUrl}
													alt={preview.user.name}
													className="size-11 shrink-0 rounded-full bg-zinc-800 object-cover"
												/>
											) : (
												<div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-200">
													{preview.user.name.slice(0, 1).toUpperCase()}
												</div>
											)}
											<div className="min-w-0">
												<div className="flex items-center gap-1.5">
													<AniListIcon className="size-3 shrink-0 text-zinc-400" />
													<p className="truncate text-sm font-semibold text-zinc-100">
														{preview.user.name}
													</p>
												</div>
												<p className="text-[11px] tabular-nums text-zinc-400">
													{t(
														preview.totalEntries === 1
															? "library.transfer.previewCountOne"
															: "library.transfer.previewCountMany",
														{
															filtered: filteredPreviewCount,
															total: preview.totalEntries,
														},
													)}
												</p>
											</div>
										</div>
										<button
											type="button"
											onClick={() => {
												setPreview(null);
												setLastReport(null);
											}}
											className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
										>
											<X className="size-3.5" />
											{t("library.transfer.changeUser")}
										</button>
									</div>

									{preview.statuses.length > 0 && (
										<div className="space-y-2">
											<div className="flex items-center justify-between">
												<span className="text-[11px] font-semibold text-zinc-400">
													{t("library.transfer.statusHeading")}
												</span>
												<button
													type="button"
													onClick={() => {
														if (
															selectedStatuses.length ===
															preview.statuses.length
														) {
															setSelectedStatuses([]);
														} else {
															setSelectedStatuses(
																preview.statuses.map((s) => s.key),
															);
														}
													}}
													className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
												>
													{selectedStatuses.length === preview.statuses.length
														? t("library.transfer.deselectAll")
														: t("library.transfer.selectAll")}
												</button>
											</div>
											<div className="flex flex-wrap gap-1.5">
												{preview.statuses.map((st) => {
													const active = selectedStatuses.includes(st.key);
													return (
														<button
															key={st.key}
															type="button"
															onClick={() =>
																toggleSelection(st.key, setSelectedStatuses)
															}
															className={cn(
																"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
																active
																	? "bg-zinc-300 text-zinc-950"
																	: "bg-zinc-900/80 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100",
															)}
														>
															<span>
																{translatePreviewStatus(st.key, st.label)}
															</span>
															<span
																className={cn(
																	"tabular-nums",
																	active ? "text-zinc-600" : "text-zinc-500",
																)}
															>
																{st.count}
															</span>
														</button>
													);
												})}
											</div>
										</div>
									)}

									{preview.customLists.length > 0 && (
										<div className="space-y-2">
											<div className="flex items-center justify-between">
												<span className="text-[11px] font-semibold text-zinc-400">
													{t("library.transfer.customLists")}
												</span>
												{selectedCustomLists.length > 0 && (
													<button
														type="button"
														onClick={() => setSelectedCustomLists([])}
														className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
													>
														{t("common.clear")}
													</button>
												)}
											</div>
											<div className="flex flex-wrap gap-1.5">
												{preview.customLists.map((list) => {
													const active = selectedCustomLists.includes(list.key);
													return (
														<button
															key={list.key}
															type="button"
															onClick={() =>
																toggleSelection(
																	list.key,
																	setSelectedCustomLists,
																)
															}
															className={cn(
																"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
																active
																	? "bg-zinc-300 text-zinc-950"
																	: "bg-zinc-900/80 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100",
															)}
														>
															<span>{list.label}</span>
															<span
																className={cn(
																	"tabular-nums",
																	active ? "text-zinc-600" : "text-zinc-500",
																)}
															>
																{list.count}
															</span>
														</button>
													);
												})}
											</div>
										</div>
									)}

									{preview.genres.length > 0 && (
										<div className="space-y-2">
											<div className="flex items-center justify-between">
												<span className="text-[11px] font-semibold text-zinc-400">
													{t("library.transfer.genres")}{" "}
													<span className="font-normal text-zinc-500">
														{selectedGenres.length === 0
															? t("library.transfer.allLower")
															: `(${selectedGenres.length})`}
													</span>
												</span>
												{selectedGenres.length > 0 && (
													<button
														type="button"
														onClick={() => setSelectedGenres([])}
														className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
													>
														{t("library.transfer.selectAll")}
													</button>
												)}
											</div>
											<div className="flex flex-wrap gap-1.5">
												{visibleGenres.map((genre) => {
													const active = selectedGenres.includes(genre.key);
													return (
														<button
															key={genre.key}
															type="button"
															onClick={() =>
																toggleSelection(genre.key, setSelectedGenres)
															}
															className={cn(
																"inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
																active
																	? "bg-zinc-300 text-zinc-950"
																	: "bg-zinc-900/80 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-100",
															)}
														>
															<span>{translateGenre(genre.label)}</span>
															<span
																className={cn(
																	"tabular-nums",
																	active ? "text-zinc-600" : "text-zinc-500",
																)}
															>
																{genre.count}
															</span>
														</button>
													);
												})}
												{hiddenGenresCount > 0 && (
													<button
														type="button"
														onClick={() => setShowAllGenres((prev) => !prev)}
														className="inline-flex h-7 items-center rounded-lg bg-zinc-900/50 px-2.5 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-800/80 hover:text-zinc-200"
													>
														{showAllGenres
															? t("library.transfer.showLess")
															: `+${hiddenGenresCount}`}
													</button>
												)}
											</div>
										</div>
									)}

									<div className="space-y-2.5 rounded-xl bg-zinc-900/60 p-3">
										<div className="flex items-center justify-between gap-2">
											<div>
												<p className="text-xs font-semibold text-zinc-100">
													{t("library.transfer.autoSyncTitle")}
												</p>
												<p className="text-[11px] text-zinc-500">
													{t("library.transfer.autoSyncDesc")}
												</p>
											</div>
											<button
												type="button"
												role="switch"
												aria-checked={enableAutoSync}
												onClick={() => setEnableAutoSync((prev) => !prev)}
												className={cn(
													"relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
													enableAutoSync ? "bg-zinc-300" : "bg-zinc-800",
												)}
											>
												<span
													className={cn(
														"inline-block size-3.5 rounded-full transition-transform",
														enableAutoSync
															? "translate-x-[18px] bg-zinc-950"
															: "translate-x-1 bg-zinc-400",
													)}
												/>
											</button>
										</div>

										{enableAutoSync && (
											<div className="flex flex-wrap items-center gap-1.5 pt-0.5">
												{(
													[
														{ hours: 6, label: "6h" },
														{ hours: 12, label: "12h" },
														{ hours: 24, label: "24h" },
														{
															hours: 72,
															label: t("library.transfer.intervalDays", {
																days: 3,
															}),
														},
													] as const
												).map((opt) => (
													<button
														key={opt.hours}
														type="button"
														onClick={() => setSyncIntervalHours(opt.hours)}
														className={cn(
															"h-6 rounded-md px-2 text-[11px] font-medium transition-colors",
															syncIntervalHours === opt.hours
																? "bg-zinc-300 text-zinc-950"
																: "bg-zinc-950 text-zinc-400 hover:text-zinc-100",
														)}
													>
														{opt.label}
													</button>
												))}
											</div>
										)}
									</div>

									<button
										type="button"
										disabled={
											importAnilist.isPending || filteredPreviewCount === 0
										}
										onClick={handleConfirmAnilistImport}
										className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
									>
										{importAnilist.isPending ? (
											<>
												<Loader2 className="size-3.5 animate-spin" />
												<span>{t("library.transfer.importing")}</span>
											</>
										) : (
											<span>
												{t(
													filteredPreviewCount === 1
														? "library.transfer.importCountOne"
														: "library.transfer.importCountMany",
													{ count: filteredPreviewCount },
												)}
											</span>
										)}
									</button>
								</div>
							)}

							{lastReport && (
								<div className="flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs text-zinc-300 tabular-nums">
									<Check className="size-3.5 text-zinc-100" />
									<span>
										{t("library.transfer.importSummary", {
											imported: lastReport.imported,
											updated: lastReport.updated,
										})}
									</span>
								</div>
							)}
						</>
					)}

					{section === "sync" && activeProfile?.id && (
						<ProfileAnilistSyncPanel profileId={activeProfile.id} />
					)}

					{section === "backup" && (
						<div className="space-y-4">
							<div className="space-y-2">
								<p className="text-center text-[11px] font-medium text-zinc-500">
									{t("library.transfer.exportHeading")}
								</p>
								<div className="grid grid-cols-3 gap-2">
									{(
										[
											{
												format: "mal_xml" as const,
												label: "MAL",
												ext: ".xml",
												Icon: MalIcon,
											},
											{
												format: "mal_xml_gz" as const,
												label: "MAL",
												ext: ".xml.gz",
												Icon: MalIcon,
											},
											{
												format: "anilist_json" as const,
												label: "AniList",
												ext: ".json",
												Icon: AniListIcon,
											},
										] as const
									).map(({ format, label, ext, Icon }) => (
										<button
											key={format}
											type="button"
											disabled={exportingFormat !== null}
											onClick={() => handleExport(format)}
											className="flex flex-col items-center justify-center gap-1 rounded-xl bg-zinc-900/70 px-2.5 py-3 text-center transition-colors hover:bg-zinc-800/80 disabled:opacity-50"
										>
											<span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
												<Icon className="size-3.5 text-zinc-300" />
												{label}
											</span>
											<span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-zinc-500">
												<Download className="size-2.5" />
												{ext}
											</span>
										</button>
									))}
								</div>
							</div>

							<div className="h-px bg-white/[0.06]" />

							<div className="space-y-3">
								{backupConfigQuery.isLoading || !backup ? (
									<p className="py-6 text-center text-xs text-zinc-500">
										{t("library.loadMore.loading")}
									</p>
								) : (
									<>
										<div className="flex items-center justify-between rounded-lg bg-zinc-900/70 px-4 py-3">
											<span className="text-xs font-semibold text-zinc-100">
												{t("library.transfer.autoBackup")}
											</span>
											<button
												type="button"
												role="switch"
												aria-checked={backup.enabled}
												onClick={() =>
													updateBackupConfig.mutate({
														enabled: !backup.enabled,
													})
												}
												className={cn(
													"relative inline-flex h-6 w-10 items-center rounded-full transition-colors",
													backup.enabled ? "bg-zinc-300" : "bg-zinc-800",
												)}
											>
												<span
													className={cn(
														"inline-block size-4 rounded-full transition-[translate,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
														backup.enabled
															? "translate-x-5 bg-zinc-950"
															: "translate-x-1 bg-zinc-400",
													)}
												/>
											</button>
										</div>

										<div className="grid grid-cols-3 gap-2">
											<Select
												value={backup.interval}
												onValueChange={(value) =>
													updateBackupConfig.mutate({
														interval: value as BackupInterval,
													})
												}
											>
												<SelectTrigger
													aria-label={t("library.transfer.frequencyAria")}
													className="h-9 w-full rounded-lg border-0 bg-zinc-900/80 px-2.5 text-xs text-zinc-100 shadow-none hover:bg-zinc-800/80 focus-visible:ring-0"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent
													position="popper"
													className="waluna-library-popover border-0 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-md data-[state=open]:animate-none data-[state=closed]:animate-none"
												>
													<SelectItem
														value="daily"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														{t("library.transfer.daily")}
													</SelectItem>
													<SelectItem
														value="weekly"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														{t("library.transfer.weekly")}
													</SelectItem>
												</SelectContent>
											</Select>

											<Select
												value={backup.format}
												onValueChange={(value) =>
													updateBackupConfig.mutate({
														format: value as BackupFormat,
													})
												}
											>
												<SelectTrigger
													aria-label={t("library.transfer.formatAria")}
													className="h-9 w-full rounded-lg border-0 bg-zinc-900/80 px-2.5 text-xs text-zinc-100 shadow-none hover:bg-zinc-800/80 focus-visible:ring-0"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent
													position="popper"
													className="waluna-library-popover border-0 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-md data-[state=open]:animate-none data-[state=closed]:animate-none"
												>
													<SelectItem
														value="both"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														XML + JSON
													</SelectItem>
													<SelectItem
														value="mal_xml"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														MAL XML
													</SelectItem>
													<SelectItem
														value="anilist_json"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														AniList JSON
													</SelectItem>
												</SelectContent>
											</Select>

											<Select
												value={String(backup.maxFiles)}
												onValueChange={(value) =>
													updateBackupConfig.mutate({
														maxFiles: Number(value),
													})
												}
											>
												<SelectTrigger
													aria-label={t("library.transfer.retentionAria")}
													className="h-9 w-full rounded-lg border-0 bg-zinc-900/80 px-2.5 text-xs text-zinc-100 shadow-none hover:bg-zinc-800/80 focus-visible:ring-0"
												>
													<SelectValue />
												</SelectTrigger>
												<SelectContent
													position="popper"
													className="waluna-library-popover border-0 bg-zinc-950/95 text-zinc-100 shadow-2xl backdrop-blur-md data-[state=open]:animate-none data-[state=closed]:animate-none"
												>
													<SelectItem
														value="5"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														{t("library.transfer.backupCount", { count: 5 })}
													</SelectItem>
													<SelectItem
														value="6"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														{t("library.transfer.backupCount", { count: 6 })}
													</SelectItem>
													<SelectItem
														value="7"
														className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
													>
														{t("library.transfer.backupCount", { count: 7 })}
													</SelectItem>
												</SelectContent>
											</Select>
										</div>

										<button
											type="button"
											disabled={runBackup.isPending}
											onClick={() =>
												runBackup.mutate(undefined, {
													onSuccess: (res) =>
														toast.success(
															res.files.length > 0
																? t("library.transfer.backupSaved", {
																		count: res.files.length,
																	})
																: t("library.transfer.backupDone"),
														),
													onError: () =>
														toast.error(t("library.transfer.backupError")),
												})
											}
											className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
										>
											<RefreshCw
												className={cn(
													"size-3.5",
													runBackup.isPending && "animate-spin",
												)}
											/>
											{t("library.transfer.backupNow")}
										</button>

										<p className="truncate text-center font-mono text-[11px] text-zinc-500">
											{backup.backupsDir}
										</p>

										{backup.files.length > 0 && (
											<div className="profile-scrollbar max-h-28 space-y-1 overflow-y-auto rounded-lg bg-zinc-900/60 p-2">
												{backup.files.map((file) => (
													<div
														key={file.name}
														className="flex items-center justify-between px-2 py-1 text-[11px] text-zinc-400"
													>
														<span className="truncate font-mono text-zinc-300">
															{file.name}
														</span>
														<span className="shrink-0 tabular-nums text-zinc-500">
															{Math.max(1, Math.round(file.sizeBytes / 1024))}{" "}
															KB
														</span>
													</div>
												))}
											</div>
										)}

										{hasItems && (
											<div className="pt-1">
												{!confirmClear ? (
													<div className="flex justify-center">
														<button
															type="button"
															onClick={() => setConfirmClear(true)}
															className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
														>
															<Trash2 className="size-3.5" />
															{t("library.transfer.clearAllButton")}
														</button>
													</div>
												) : (
													<div className="waluna-library-popover flex items-center justify-between gap-2 rounded-xl bg-zinc-900/90 px-3.5 py-2.5">
														<span className="text-xs font-medium text-zinc-200">
															{t("library.transfer.clearConfirmPrompt")}
														</span>
														<div className="flex shrink-0 items-center gap-1.5">
															<button
																type="button"
																disabled={clearLibrary.isPending}
																onClick={() => setConfirmClear(false)}
																className="h-7 rounded-md px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
															>
																{t("common.cancel")}
															</button>
															<button
																type="button"
																disabled={clearLibrary.isPending}
																onClick={handleClearLibrary}
																className="h-7 rounded-md bg-zinc-300 px-3 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
															>
																{clearLibrary.isPending
																	? t("library.transfer.clearing")
																	: t("common.confirm")}
															</button>
														</div>
													</div>
												)}
											</div>
										)}
									</>
								)}
							</div>
						</div>
					)}
				</div>

				{/* Compact AniList Sync Footer Bar (shown when linked & not already on Sync tab) */}
				{section !== "sync" && activeProfile?.id && anilistSyncQuery.data?.linked && (
					<div className="shrink-0 border-t border-white/[0.06] bg-zinc-950/95 px-6 py-4">
						<div className="flex flex-col items-center gap-2 text-center">
							<div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
								<div className="flex min-w-0 items-center gap-2.5">
									<div className="relative shrink-0">
										{anilistSyncQuery.data.anilistAvatarUrl ? (
											<img
												src={anilistSyncQuery.data.anilistAvatarUrl}
												alt=""
												className="size-8 rounded-full bg-zinc-900 object-cover ring-1 ring-white/10"
											/>
										) : (
											<div className="flex size-8 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-zinc-200 ring-1 ring-white/10">
												{(anilistSyncQuery.data.anilistUsername || "A")
													.slice(0, 1)
													.toUpperCase()}
											</div>
										)}
										<span
											aria-hidden="true"
											className={cn(
												"absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-zinc-950",
												anilistSyncQuery.data.lastStatus === "auth_expired" ||
													anilistSyncQuery.data.pendingConflictCount > 0
													? "bg-amber-400"
													: anilistSyncQuery.data.lastStatus === "error" ||
														  anilistSyncQuery.data.lastStatus ===
																"rate_limited"
														? "bg-zinc-500"
														: anilistSyncQuery.data.enabled
															? "bg-zinc-200"
															: "bg-zinc-600",
											)}
										/>
									</div>
									<span className="truncate text-sm font-semibold tracking-tight text-zinc-100">
										{anilistSyncQuery.data.anilistUsername}
									</span>
									{directionSymbol(anilistSyncQuery.data.syncDirection) && (
										<span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
											{directionSymbol(anilistSyncQuery.data.syncDirection)}
										</span>
									)}
								</div>

								<div className="flex shrink-0 items-center justify-center gap-1.5">
									{(anilistSyncQuery.data.pendingConflictCount > 0 ||
										anilistSyncQuery.data.lastStatus === "auth_expired") && (
										<button
											type="button"
											onClick={() => setSection("sync")}
											className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/25 transition hover:bg-amber-500/25"
										>
											<AlertTriangle className="size-3 text-amber-400" />
											<span>
												{anilistSyncQuery.data.lastStatus === "auth_expired"
													? t("library.transfer.reconnect")
													: t(
															anilistSyncQuery.data.pendingConflictCount === 1
																? "library.transfer.conflictOne"
																: "library.transfer.conflictsCount",
															{
																count:
																	anilistSyncQuery.data.pendingConflictCount,
															},
														)}
											</span>
										</button>
									)}
									<button
										type="button"
										onClick={() => setSection("sync")}
										className="h-8 rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/[0.1] hover:text-white"
									>
										{t("library.transfer.configure")}
									</button>
									<button
										type="button"
										disabled={
											runAnilistSync.isPending ||
											anilistSyncQuery.data.lastStatus === "syncing" ||
											anilistSyncQuery.data.syncDirection === "none"
										}
										onClick={() =>
											runAnilistSync.mutate(activeProfile.id, {
												onSuccess: (res) => {
													if (res.rateLimited) {
														toast.error(t("library.transfer.rateLimited"));
													} else if (
														!res.ran &&
														res.cooldownRemainingSecs > 0
													) {
														toast.message(
															t("library.transfer.cooldownWait", {
																minutes: Math.ceil(
																	res.cooldownRemainingSecs / 60,
																),
															}),
														);
													} else if (res.summary) {
														toast.success(
															`↓ ${res.summary.pulled ?? res.summary.added} · ↑ ${res.summary.pushed ?? 0}`,
														);
													}
												},
												onError: (err) =>
													toast.error(
														err instanceof Error
															? err.message
															: t("library.transfer.syncError"),
													),
											})
										}
										title={t("library.transfer.syncNowTitle")}
										className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
									>
										<RefreshCw
											className={cn(
												"size-3",
												(runAnilistSync.isPending ||
													anilistSyncQuery.data.lastStatus === "syncing") &&
													"animate-spin",
											)}
										/>
										<span>{t("library.transfer.syncButton")}</span>
									</button>
									<button
										type="button"
										disabled={deleteAnilistSync.isPending}
										onClick={() =>
											deleteAnilistSync.mutate(activeProfile.id, {
												onSuccess: () =>
													toast.success(t("library.transfer.unlinkedToast")),
											})
										}
										title={t("library.transfer.unlinkAria")}
										aria-label={t("library.transfer.unlinkAria")}
										className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-50"
									>
										<X className="size-3.5" />
									</button>
								</div>
							</div>
							<p className="text-[11px] text-zinc-500">
								{t("library.transfer.lastSync", {
									time: formatRelativeSyncTime(
										anilistSyncQuery.data.lastSyncedAt,
									),
								})}
							</p>
						</div>
					</div>
				)}
			</div>
		</div>,
		document.body,
	);
}

function readFileAsBase64(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === "string") {
				resolve(reader.result);
			} else {
				reject(new Error("Invalid file content"));
			}
		};
		reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
		reader.readAsDataURL(file);
	});
}
