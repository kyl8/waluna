import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Home, RefreshCw } from "lucide-react";

export function ErrorView({
	error,
	reset,
}: {
	error?: unknown;
	reset?: () => void;
}) {
	const message = getErrorMessage(error);

	return (
		<div className="waluna-page-gutter flex min-h-dvh items-center bg-background text-foreground">
			<section className="w-full max-w-2xl py-16">
				<div className="flex items-center gap-3 text-muted-foreground">
					<div className="flex size-10 items-center justify-center rounded-lg border border-border bg-card">
						<AlertTriangle className="size-5" />
					</div>
					<span className="text-xs font-bold uppercase tracking-[0.24em]">
						Erro
					</span>
				</div>

				<div className="mt-8 space-y-3">
					<h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
						Algo deu errado
					</h1>
					<p className="max-w-xl text-sm leading-6 text-muted-foreground">
						A tela atual falhou ao carregar. Tente novamente ou volte para um
						ponto estável.
					</p>
				</div>

				{message && (
					<details className="mt-6 rounded-lg border border-border bg-muted/55 p-4 text-left">
						<summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
							Detalhes técnicos
						</summary>
						<pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-foreground/80">
							{message}
						</pre>
					</details>
				)}

				<div className="mt-8 flex flex-wrap items-center gap-3">
					{reset ? (
						<button
							type="button"
							onClick={() => reset()}
							className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 active:scale-[0.98]"
						>
							<RefreshCw className="size-4" />
							Tentar novamente
						</button>
					) : null}

					<button
						type="button"
						onClick={() => window.history.back()}
						className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition hover:bg-accent active:scale-[0.98]"
					>
						<ArrowLeft className="size-4" />
						Voltar
					</button>

					<Link
						to="/"
						className="inline-flex h-10 items-center gap-2 rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition hover:bg-accent active:scale-[0.98]"
					>
						<Home className="size-4" />
						Início
					</Link>
				</div>
			</section>
		</div>
	);
}

function getErrorMessage(error: unknown) {
	if (!error) return "";
	if (error instanceof globalThis.Error) return error.message;
	if (typeof error === "string") return error;
	return "Unknown error captured.";
}
