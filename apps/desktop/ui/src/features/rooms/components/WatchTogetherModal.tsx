import {
	Check,
	Copy,
	Link2,
	Loader2,
	LogOut,
	MessageSquare,
	Radio,
	Users,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { extractValidRoomTicket } from "@/server/rooms";
import { useWatchTogether } from "../context/watch-together-context";

type ModalTab = "create" | "join";

export function WatchTogetherModal() {
	const { t } = useI18n();
	const wt = useWatchTogether();
	const [tab, setTab] = useState<ModalTab>("create");
	const [ticketInput, setTicketInput] = useState("");
	const [copied, setCopied] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (!wt?.modalOpen) return;
		if (wt.prefillTicket) {
			setTab("join");
			setTicketInput(wt.prefillTicket);
		} else {
			setTab("create");
		}
	}, [wt?.modalOpen, wt?.prefillTicket]);

	useEffect(() => {
		if (!wt?.modalOpen) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				wt.closeModal();
			}
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [wt]);

	useEffect(() => {
		if (wt?.modalOpen && tab === "join" && !wt.room) {
			const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
			return () => window.clearTimeout(timer);
		}
	}, [wt?.modalOpen, wt?.room, tab]);

	if (!wt?.modalOpen || typeof document === "undefined") return null;

	const validTicket = extractValidRoomTicket(ticketInput);
	const showTicketError = ticketInput.trim().length > 0 && !validTicket;

	const handleCopyInvite = async () => {
		if (!wt.room) return;
		try {
			await navigator.clipboard.writeText(wt.room.inviteUri);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1800);
		} catch {
			// Ignore clipboard failures
		}
	};

	const handleJoinSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!validTicket || wt.busy) return;
		await wt.joinRoom(validTicket);
		setTicketInput("");
	};

	return createPortal(
		<div
			role="dialog"
			aria-modal="true"
			aria-label={t("wt.title")}
			data-waluna-no-window-drag="true"
			onKeyDown={(e) => e.stopPropagation()}
			onWheel={(e) => e.stopPropagation()}
			className="waluna-overlay-font fixed inset-0 z-[360] flex items-center justify-center bg-black/72 p-4 backdrop-blur-md animate-in fade-in duration-150"
			onClick={(event) => {
				if (event.target === event.currentTarget) wt.closeModal();
			}}
		>
			<div className="w-full max-w-[356px] rounded-2xl bg-[#0c0c0f]/96 p-5 text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.85)] backdrop-blur-2xl">
				{/* Header */}
				<div className="mb-4 flex items-center justify-between gap-2">
					<div className="flex min-w-0 items-center gap-2">
						<Users className="size-4 shrink-0 text-zinc-200" />
						<h2 className="text-[14.5px] font-semibold tracking-tight text-white">
							{t("wt.title")}
						</h2>
						{wt.room && (
							<span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300 tabular-nums">
								<span className="size-1.5 rounded-full bg-emerald-400" />
								{wt.room.peers.length}
								{wt.room.isHost ? ` · ${t("wt.host")}` : ""}
							</span>
						)}
					</div>
					<button
						type="button"
						aria-label={t("common.close")}
						onClick={wt.closeModal}
						className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.07] hover:text-zinc-100"
					>
						<X className="size-4" />
					</button>
				</div>

				{wt.room ? (
					<div className="space-y-3">
						{/* Invite row */}
						<div className="flex items-center gap-1.5 rounded-xl bg-white/[0.04] p-1.5">
							<input
								id="wt-invite-uri"
								aria-label={t("wt.inviteAria")}
								type="text"
								readOnly
								value={wt.room.inviteUri}
								onFocus={(e) => e.currentTarget.select()}
								className="h-8 min-w-0 flex-1 bg-transparent px-2 font-mono text-[11px] text-zinc-300 focus:outline-none"
							/>
							<button
								type="button"
								onClick={() => void handleCopyInvite()}
								className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white active:scale-[0.98]"
							>
								{copied ? (
									<>
										<Check className="size-3.5" />
										{t("common.copied")}
									</>
								) : (
									<>
										<Copy className="size-3.5" />
										{t("common.copy")}
									</>
								)}
							</button>
						</div>

						{/* Primary actions */}
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() => {
									wt.setPanelOpen(true);
									wt.closeModal();
								}}
								className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.07] text-xs font-medium text-zinc-100 transition-colors hover:bg-white/[0.12] active:scale-[0.99]"
							>
								<MessageSquare className="size-3.5" />
								{t("wt.openChat")}
							</button>
							<button
								type="button"
								disabled={wt.busy}
								onClick={() => {
									void wt.leaveRoom().then(() => wt.closeModal());
								}}
								className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-red-500/14 hover:text-red-300 disabled:opacity-50"
							>
								<LogOut className="size-3.5" />
								{t("wt.leave")}
							</button>
						</div>
					</div>
				) : (
					<div className="space-y-3.5">
						{/* Mode switcher */}
						<div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1">
							<button
								type="button"
								onClick={() => setTab("create")}
								className={cn(
									"flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors",
									tab === "create"
										? "bg-white/[0.11] text-white"
										: "text-zinc-400 hover:text-zinc-200",
								)}
							>
								<Radio className="size-3.5" />
								{t("wt.createRoom")}
							</button>
							<button
								type="button"
								onClick={() => setTab("join")}
								className={cn(
									"flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors",
									tab === "join"
										? "bg-white/[0.11] text-white"
										: "text-zinc-400 hover:text-zinc-200",
								)}
							>
								<Link2 className="size-3.5" />
								{t("wt.join")}
							</button>
						</div>

						{tab === "create" ? (
							<button
								type="button"
								disabled={wt.busy}
								onClick={() => void wt.createRoom()}
								className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 text-[13px] font-semibold text-zinc-950 transition-colors hover:bg-white active:scale-[0.99] disabled:opacity-50"
							>
								{wt.busy ? (
									<Loader2 className="size-4 animate-spin" />
								) : (
									<Radio className="size-4" />
								)}
								{wt.busy ? t("wt.creating") : t("wt.createRoom")}
							</button>
						) : (
							<form
								onSubmit={(e) => void handleJoinSubmit(e)}
								className="space-y-3"
							>
								<div className="space-y-1.5">
									<input
										ref={inputRef}
										id="wt-join-ticket"
										aria-label={t("wt.ticketAria")}
										type="text"
										autoComplete="off"
										spellCheck={false}
										placeholder="waluna://room/..."
										value={ticketInput}
										onChange={(e) => setTicketInput(e.target.value)}
										className={cn(
											"h-10 w-full rounded-xl bg-white/[0.045] px-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 transition-colors focus:bg-white/[0.07] focus:outline-none",
											showTicketError && "bg-red-500/12 focus:bg-red-500/15",
										)}
									/>
									{showTicketError && (
										<p className="px-1 text-[11px] text-red-400">
											{t("wt.invalidTicket")}
										</p>
									)}
								</div>

								<button
									type="submit"
									disabled={!validTicket || wt.busy}
									className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 text-[13px] font-semibold text-zinc-950 transition-colors hover:bg-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
								>
									{wt.busy ? (
										<Loader2 className="size-4 animate-spin" />
									) : (
										<Link2 className="size-4" />
									)}
									{wt.busy ? t("wt.connecting") : t("wt.join")}
								</button>
							</form>
						)}
					</div>
				)}
			</div>
		</div>,
		document.body,
	);
}
