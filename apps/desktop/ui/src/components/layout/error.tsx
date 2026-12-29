import { Link } from "@tanstack/react-router";
import {
	ArrowLeft,
	Check,
	ChevronDown,
	Copy,
	Home,
	RefreshCw,
} from "lucide-react";
import { useState } from "react";
import { t, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function ErrorView({
	error,
	reset,
}: {
	error?: unknown;
	reset?: () => void;
}) {
	const { t: tr } = useI18n();
	const message = getErrorMessage(error);
	const [detailsOpen, setDetailsOpen] = useState(false);
	const [copied, setCopied] = useState(false);
	const [mascotSrc, setMascotSrc] = useState("/brand/emotes/sad.webp");

	async function handleCopy() {
		if (!message) return;
		try {
			await navigator.clipboard.writeText(message);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			// Ignore clipboard failures in restricted contexts
		}
	}

	return (
		<div className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden bg-[#050506] px-6 py-12 text-center text-zinc-100 select-none">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0"
				style={{
					backgroundImage:
						"radial-gradient(circle at 50% 42%, rgba(255,255,255,0.045), transparent 52%)",
				}}
			/>

			<section className="relative z-10 flex w-full max-w-md flex-col items-center">
				<div className="relative mb-5 flex items-center justify-center">
					<img
						src={mascotSrc}
						alt={tr("layout.error.mascotAlt")}
						width={168}
						height={168}
						draggable={false}
						onError={() => {
							if (mascotSrc !== "/brand/emotes/uneasy.webp") {
								setMascotSrc("/brand/emotes/uneasy.webp");
							}
						}}
						className="size-36 object-contain drop-shadow-[0_18px_36px_rgba(0,0,0,0.85)] sm:size-44"
					/>
				</div>

				<h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[28px]">
					{tr("layout.error.title")}
				</h1>

				<p className="mt-2 max-w-xs text-xs leading-relaxed text-zinc-400 sm:text-sm">
					{tr("layout.error.description")}
				</p>

				<div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
					{reset ? (
						<button
							type="button"
							onClick={() => reset()}
							className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 active:scale-[0.98]"
						>
							<RefreshCw className="size-3.5" />
							{tr("layout.error.retry")}
						</button>
					) : null}

					<button
						type="button"
						onClick={() => window.history.back()}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white active:scale-[0.98]"
					>
						<ArrowLeft className="size-3.5" />
						{tr("common.back")}
					</button>

					<Link
						to="/"
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.06] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.11] hover:text-white active:scale-[0.98]"
					>
						<Home className="size-3.5" />
						{tr("layout.error.home")}
					</Link>
				</div>

				{message && (
					<div className="mt-7 w-full">
						<button
							type="button"
							onClick={() => setDetailsOpen((prev) => !prev)}
							aria-expanded={detailsOpen}
							className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-white/[0.04] hover:text-zinc-300"
						>
							<span>{tr("layout.error.technicalDetails")}</span>
							<ChevronDown
								className={cn(
									"size-3.5 transition-transform duration-150",
									detailsOpen && "rotate-180",
								)}
							/>
						</button>

						{detailsOpen && (
							<div className="mt-2.5 overflow-hidden rounded-xl bg-white/[0.03] p-3.5 text-left select-text">
								<div className="mb-2 flex items-center justify-between gap-2">
									<span className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
										{tr("layout.error.logHeader")}
									</span>
									<button
										type="button"
										onClick={() => void handleCopy()}
										className="inline-flex h-6 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[10.5px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.12] hover:text-white"
									>
										{copied ? (
											<Check className="size-3 text-zinc-100" />
										) : (
											<Copy className="size-3" />
										)}
										{copied ? tr("layout.error.copied") : tr("layout.error.copy")}
									</button>
								</div>
								<pre className="player-settings-scrollbar max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-zinc-400">
									{message}
								</pre>
							</div>
						)}
					</div>
				)}
			</section>
		</div>
	);
}

function getErrorMessage(error: unknown) {
	if (!error) return "";
	if (error instanceof globalThis.Error) {
		return error.stack && error.stack !== error.message
			? `${error.message}\n\n${error.stack}`
			: error.message;
	}
	if (typeof error === "string") return error;
	return t("layout.error.unknown");
}
