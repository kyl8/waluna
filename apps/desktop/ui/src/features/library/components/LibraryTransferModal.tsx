import { Check, Download, FolderArchive, RefreshCw, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	useImportAnilistLibrary,
	useImportLibraryFile,
	useLibraryBackupConfig,
	useRunLibraryBackup,
	useUpdateLibraryBackupConfig,
} from "@/hooks/useLibrary";
import { cn } from "@/lib/utils";
import {
	type BackupFormat,
	type BackupInterval,
	downloadLibraryExport,
	type ExportFormat,
	type ImportMode,
	type ImportReport,
} from "@/server/library";

type ModalSection = "import" | "export" | "backup";

interface LibraryTransferModalProps {
	open: boolean;
	onClose: () => void;
}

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
	onClose,
}: LibraryTransferModalProps) {
	const [section, setSection] = useState<ModalSection>("import");
	const [username, setUsername] = useState("");
	const [importMode, setImportMode] = useState<ImportMode>("merge");
	const [lastReport, setLastReport] = useState<ImportReport | null>(null);
	const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
		null,
	);
	const fileInputRef = useRef<HTMLInputElement>(null);

	const importAnilist = useImportAnilistLibrary();
	const importFile = useImportLibraryFile();
	const backupConfigQuery = useLibraryBackupConfig(open);
	const updateBackupConfig = useUpdateLibraryBackupConfig();
	const runBackup = useRunLibraryBackup();

	useEffect(() => {
		if (!open) return;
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

	if (!open || typeof document === "undefined") return null;

	const handleAnilistImport = (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = username.trim();
		if (!trimmed) {
			toast.error("Informe um usuário do AniList");
			return;
		}
		importAnilist.mutate(
			{ username: trimmed, mode: importMode },
			{
				onSuccess: (report) => {
					setLastReport(report);
					toast.success(
						`${report.imported} novos · ${report.updated} atualizados`,
					);
				},
				onError: (err) =>
					toast.error(
						err instanceof Error ? err.message : "Erro ao importar do AniList",
					),
			},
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
							`${report.imported} novos · ${report.updated} atualizados`,
						);
					},
					onError: (err) =>
						toast.error(
							err instanceof Error ? err.message : "Erro ao importar arquivo",
						),
				},
			);
		} catch {
			toast.error("Não foi possível ler o arquivo");
		}
	};

	const handleExport = async (format: ExportFormat) => {
		setExportingFormat(format);
		try {
			const filename = await downloadLibraryExport(format);
			toast.success(`Exportado: ${filename}`);
		} catch (err) {
			toast.error(
				err instanceof Error ? err.message : "Erro ao exportar biblioteca",
			);
		} finally {
			setExportingFormat(null);
		}
	};

	const backup = backupConfigQuery.data;

	return createPortal(
		<div
			className="waluna-library-backdrop fixed inset-0 z-[220] flex items-center justify-center overflow-hidden bg-black/75 px-4 pt-12 pb-6 backdrop-blur-sm"
			onClick={onClose}
			role="dialog"
			aria-modal="true"
			aria-label="Importar e Backup"
		>
			<div
				onClick={(e) => e.stopPropagation()}
				className="waluna-library-modal relative flex max-h-[calc(100dvh-5rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-zinc-950 text-zinc-100 shadow-2xl"
			>
				<div className="relative flex items-center justify-center px-6 pt-5 pb-3">
					<h2 className="text-sm font-semibold text-zinc-100">
						Importar & Backup
					</h2>
					<button
						type="button"
						onClick={onClose}
						className="absolute right-4 top-4 inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-800/80 hover:text-white"
						aria-label="Fechar"
					>
						<X className="size-4" />
					</button>
				</div>

				<div className="flex justify-center px-6 pb-3">
					<div className="inline-flex gap-1 rounded-lg bg-zinc-900/70 p-1">
						{(
							[
								{ id: "import", label: "Importar", icon: Upload },
								{ id: "export", label: "Exportar", icon: Download },
								{ id: "backup", label: "Backup", icon: FolderArchive },
							] as const
						).map((tab) => {
							const Icon = tab.icon;
							const active = section === tab.id;
							return (
								<button
									key={tab.id}
									type="button"
									onClick={() => setSection(tab.id)}
									className={cn(
										"inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
										active
											? "bg-zinc-800 text-zinc-100"
											: "text-zinc-500 hover:text-zinc-100",
									)}
								>
									<Icon className="size-3.5" />
									{tab.label}
								</button>
							);
						})}
					</div>
				</div>

				<div className="flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-6 pt-1 pb-6">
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
										Mesclar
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
										Sobrescrever
									</button>
								</div>
							</div>

							<form onSubmit={handleAnilistImport} className="flex gap-2">
								<div className="relative flex-1">
									<AniListIcon className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
									<input
										type="text"
										value={username}
										onChange={(e) => setUsername(e.target.value)}
										placeholder="Usuário do AniList"
										className="h-10 w-full rounded-lg bg-zinc-900/80 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-800/80 focus:bg-zinc-900 focus:outline-none"
									/>
								</div>
								<button
									type="submit"
									disabled={importAnilist.isPending}
									className="h-10 shrink-0 rounded-lg bg-zinc-100 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
								>
									{importAnilist.isPending ? "..." : "Importar"}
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
										? "Importando..."
										: "Arquivo (.xml · .xml.gz · .json)"}
								</span>
							</button>

							{lastReport && (
								<div className="flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs text-zinc-300 tabular-nums">
									<Check className="size-3.5 text-zinc-100" />
									<span>
										{lastReport.imported} novos · {lastReport.updated}{" "}
										atualizados
									</span>
								</div>
							)}
						</>
					)}

					{section === "export" && (
						<div className="space-y-2">
							{(
								[
									{
										format: "mal_xml" as const,
										label: "MyAnimeList",
										ext: ".xml",
										Icon: MalIcon,
									},
									{
										format: "mal_xml_gz" as const,
										label: "MyAnimeList",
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
									className="flex h-12 w-full items-center justify-between rounded-lg bg-zinc-900/70 px-4 text-left transition-colors hover:bg-zinc-800/80 disabled:opacity-50"
								>
									<span className="flex items-center gap-2.5 text-xs font-semibold text-zinc-100">
										<Icon className="size-4 text-zinc-300" />
										<span>{label}</span>
										<span className="font-mono text-[11px] font-normal text-zinc-500">
											{ext}
										</span>
									</span>
									<Download className="size-4 text-zinc-400" />
								</button>
							))}
						</div>
					)}

					{section === "backup" && (
						<div className="space-y-3">
							{backupConfigQuery.isLoading || !backup ? (
								<p className="py-6 text-center text-xs text-zinc-500">
									Carregando...
								</p>
							) : (
								<>
									<div className="flex items-center justify-between rounded-lg bg-zinc-900/70 px-4 py-3">
										<span className="text-xs font-semibold text-zinc-100">
											Backup automático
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
												backup.enabled ? "bg-zinc-100" : "bg-zinc-800",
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
												aria-label="Frequência"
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
													Diário
												</SelectItem>
												<SelectItem
													value="weekly"
													className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
												>
													Semanal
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
												aria-label="Formato"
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
												aria-label="Retenção"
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
													5 backups
												</SelectItem>
												<SelectItem
													value="6"
													className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
												>
													6 backups
												</SelectItem>
												<SelectItem
													value="7"
													className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
												>
													7 backups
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
															? `Backup salvo (${res.files.length})`
															: "Backup concluído",
													),
												onError: () =>
													toast.error("Não foi possível executar o backup"),
											})
										}
										className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-zinc-100 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
									>
										<RefreshCw
											className={cn(
												"size-3.5",
												runBackup.isPending && "animate-spin",
											)}
										/>
										Fazer backup agora
									</button>

									<p className="truncate text-center font-mono text-[11px] text-zinc-500">
										{backup.backupsDir}
									</p>

									{backup.files.length > 0 && (
										<div className="max-h-28 space-y-1 overflow-y-auto rounded-lg bg-zinc-900/60 p-2">
											{backup.files.map((file) => (
												<div
													key={file.name}
													className="flex items-center justify-between px-2 py-1 text-[11px] text-zinc-400"
												>
													<span className="truncate font-mono text-zinc-300">
														{file.name}
													</span>
													<span className="shrink-0 tabular-nums text-zinc-500">
														{Math.max(1, Math.round(file.sizeBytes / 1024))} KB
													</span>
												</div>
											))}
										</div>
									)}
								</>
							)}
						</div>
					)}
				</div>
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
