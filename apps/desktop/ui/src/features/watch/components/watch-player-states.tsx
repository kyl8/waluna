import {
	AlertTriangle,
	AppWindow,
	Loader2,
	LogIn,
	RotateCcw,
	ShieldCheck,
} from "lucide-react";
import type { ResumePrompt } from "@/components/player/player-contract";
import { PlayerLoadingSpinner } from "@/components/player/ui/player-overlays";
import type { WatchSourceAuthState } from "../hooks/use-watch-source-auth";

export function ResolvingStreamState({
	sourceLabel,
	message,
	progress,
}: {
	sourceLabel?: string;
	message?: string | null;
	progress?: number | null;
}) {
	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90">
			<PlayerLoadingSpinner
				progress={progress == null ? null : progress * 100}
				size="large"
			/>
			<div className="space-y-1 text-center">
				<p className="font-semibold text-zinc-100">
					{message || "Resolvendo episodio"}
				</p>
				{sourceLabel && (
					<p className="text-xs text-zinc-500">Source: {sourceLabel}</p>
				)}
			</div>
		</div>
	);
}

function formatExternalStreamError(error?: string | null) {
	const raw = String(error || "").trim();
	if (!raw) {
		return "Nenhum stream válido foi encontrado para este episódio nesta fonte. Tente outro episódio ou outra fonte.";
	}
	const cleaned = raw
		.replace(/^QuickJS source '[^']+' method '[^']+' failed:\s*/i, "")
		.split(/\r?\n/)[0]
		?.trim();
	return cleaned || raw;
}

export function ExternalStreamErrorState({
	error,
	sourceLabel: _sourceLabel,
	onRetry,
}: {
	error?: string | null;
	sourceLabel?: string;
	onRetry?: () => Promise<unknown> | unknown;
}) {
	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center">
			<div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center">
				<AlertTriangle className="w-6 h-6 text-zinc-400" />
			</div>
			<div className="space-y-1 max-w-xl">
				<p className="font-semibold text-foreground">
					Não deu para resolver o stream
				</p>
				<p className="text-sm text-muted-foreground max-h-16 overflow-hidden">
					{formatExternalStreamError(error)}
				</p>
			</div>
			{onRetry && (
				<button
					type="button"
					onClick={() => void onRetry()}
					className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.1]"
				>
					<RotateCcw className="w-4 h-4" />
					Tentar novamente
				</button>
			)}
		</div>
	);
}

export function WatchSourceAuthPanel({
	auth,
	onRetry,
}: {
	auth: WatchSourceAuthState;
	onRetry?: () => Promise<unknown> | unknown;
}) {
	const busy = auth.starting || auth.checking;

	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center">
			<div className="w-12 h-12 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300">
				{busy || auth.started ? (
					<Loader2 className="w-5 h-5 animate-spin" />
				) : (
					<ShieldCheck className="w-5 h-5" />
				)}
			</div>
			<div className="space-y-1 max-w-md">
				<p className="font-semibold text-foreground">
					Conectar {auth.sourceName} para assistir
				</p>
				<p className="text-sm text-muted-foreground">
					{auth.error
						? auth.error
						: auth.started
							? auth.isDesktop
								? "Conclua o login na janela aberta. O episódio vai carregar automaticamente."
								: "Conclua o login na aba aberta e clique em verificar se não atualizar."
							: `Sua sessão em ${auth.sourceName} precisa de login${auth.isDiscord ? " via Discord" : ""} para liberar este episódio.`}
				</p>
			</div>
			<div className="flex flex-wrap items-center justify-center gap-2">
				{auth.isDesktop && auth.started ? (
					<button
						type="button"
						onClick={auth.focusWindow}
						disabled={busy}
						className="inline-flex items-center gap-2 rounded-lg bg-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-60"
					>
						<AppWindow className="w-4 h-4" />
						Focar janela de login
					</button>
				) : (
					<button
						type="button"
						onClick={auth.start}
						disabled={busy}
						className="inline-flex items-center gap-2 rounded-lg bg-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-60"
					>
						<LogIn className="w-4 h-4" />
						{auth.starting
							? "Abrindo..."
							: auth.isDiscord
								? `Entrar no ${auth.sourceName} via Discord`
								: `Conectar ${auth.sourceName}`}
					</button>
				)}
				{auth.started ? (
					<button
						type="button"
						onClick={auth.verify}
						disabled={busy}
						className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.1] disabled:opacity-60"
					>
						<RotateCcw className="w-4 h-4" />
						Verificar conexão
					</button>
				) : (
					onRetry && (
						<button
							type="button"
							onClick={() => void onRetry()}
							disabled={busy}
							className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.1] disabled:opacity-60"
						>
							<RotateCcw className="w-4 h-4" />
							Tentar novamente
						</button>
					)
				)}
			</div>
		</div>
	);
}

export function ResumeCheckingState() {
	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center">
			<PlayerLoadingSpinner />
			<div className="space-y-1">
				<p className="font-semibold text-zinc-100">Carregando ponto salvo</p>
				<p className="text-sm text-zinc-500">
					O player vai abrir assim que o Waluna confirmar se existe progresso
					neste episódio.
				</p>
			</div>
		</div>
	);
}

export function ResumePromptState({ prompt }: { prompt: ResumePrompt }) {
	return (
		<div className="w-full aspect-video flex items-center justify-center bg-black/90 px-4">
			<div className="w-full max-w-md rounded-xl border border-transparent bg-zinc-950 p-5 text-center shadow-2xl">
				<p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
					Continuar assistindo
				</p>
				<h3 className="mt-2 text-lg font-semibold text-zinc-100">
					Voltar para {prompt.timeLabel}?
				</h3>
				<p className="mt-2 text-sm text-zinc-400">
					O Waluna salvou seu ponto neste episódio.
				</p>
				<div className="mt-5 flex justify-center gap-2">
					<button
						type="button"
						onClick={prompt.onStartOver}
						className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
					>
						Do começo
					</button>
					<button
						type="button"
						onClick={prompt.onResume}
						className="rounded-lg bg-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
					>
						Continuar
					</button>
				</div>
			</div>
		</div>
	);
}
