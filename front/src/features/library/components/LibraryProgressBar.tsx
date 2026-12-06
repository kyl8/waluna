export function LibraryProgressBar({ value }: { value: number }) {
	if (value <= 0) return null;

	return (
		<div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-900/80">
			<div
				className="library-progress-fill h-full bg-zinc-100"
				style={{ width: `${value}%` }}
			/>
		</div>
	);
}
