export function InAppSpinner({ className = "" }: { className?: string }) {
	return (
		<span
			className={`inline-block size-8 animate-spin rounded-full border-2 border-zinc-800 border-t-[oklch(0.74_0.09_245)] ${className}`}
			aria-hidden="true"
		/>
	);
}

export function RouteLoadingFallback({
	label = "Carregando",
}: {
	label?: string;
}) {
	return (
		<div className="flex min-h-dvh w-full items-center justify-center bg-background text-foreground">
			<InAppSpinner />
			<span className="sr-only">{label}</span>
		</div>
	);
}
