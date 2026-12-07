import { Link } from "@tanstack/react-router";
import { ArrowLeft, Home, SearchX } from "lucide-react";

export function NotFound() {
	return (
		<div className="waluna-page-gutter flex min-h-dvh items-center bg-background text-foreground">
			<section className="w-full max-w-2xl py-16">
				<div className="flex items-center gap-3 text-muted-foreground">
					<div className="flex size-10 items-center justify-center rounded-lg border border-border bg-card">
						<SearchX className="size-5" />
					</div>
					<span className="text-xs font-bold uppercase tracking-[0.24em]">
						404
					</span>
				</div>

				<div className="mt-8 space-y-3">
					<h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
						Página não encontrada
					</h1>
					<p className="max-w-xl text-sm leading-6 text-muted-foreground">
						Este endereço não existe ou foi movido. Volte para a tela anterior
						ou vá para o início.
					</p>
				</div>

				<div className="mt-8 flex flex-wrap items-center gap-3">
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
						className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 active:scale-[0.98]"
					>
						<Home className="size-4" />
						Ir para o início
					</Link>
				</div>
			</section>
		</div>
	);
}
