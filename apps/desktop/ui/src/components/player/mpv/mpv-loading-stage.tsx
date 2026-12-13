import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LunaTopControls } from "../luna/luna-top-controls";
import type { ResumePrompt } from "../player-contract";

const mascotLoading = "/brand/loading.webp";

export function useMpvLoadingImage(key: string, enabled: boolean) {
	const [selected, setSelected] = useState<{ key: string; src?: string }>();
	useEffect(() => {
		if (!enabled) return;
		const controller = new AbortController();
		async function chooseImage() {
			try {
				const response = await fetch("/loading-assets.json", {
					cache: "no-store",
					signal: controller.signal,
				});
				if (!response.ok) return;
				const files: unknown = await response.json();
				if (!Array.isArray(files) || controller.signal.aborted) return;
				const paths = files.filter(
					(item): item is string =>
						typeof item === "string" &&
						/^\/brand\/emotes\/[a-z0-9-]+\.webp$/.test(item),
				);
				setSelected({
					key,
					src: paths[Math.floor(Math.random() * paths.length)],
				});
			} catch {
				// The artwork is optional; playback doesn't wait for it.
			}
		}
		void chooseImage();
		return () => controller.abort();
	}, [key, enabled]);
	return enabled && selected?.key === key ? selected.src : undefined;
}

export function MpvLoadingIndicator({
	className,
	imageSrc,
}: {
	className?: string;
	imageSrc?: string;
}) {
	const [failedSrc, setFailedSrc] = useState<string>();
	const [mascotFailed, setMascotFailed] = useState(false);
	const custom = imageSrc && imageSrc !== failedSrc ? imageSrc : undefined;
	const src = custom ?? (!mascotFailed ? mascotLoading : undefined);

	return (
		<output
			className={cn(
				"flex flex-col items-center gap-3 text-sm font-medium text-zinc-100",
				className,
			)}
		>
			<div className="grid size-28 max-h-[35dvh] max-w-[35dvh] shrink-0 place-items-center sm:size-32">
				{src ? (
					<picture className="block size-full min-h-0 min-w-0">
						{custom && (
							<source
								media="(prefers-reduced-motion: reduce)"
								srcSet={mascotLoading}
							/>
						)}
						<img
							src={src}
							width={112}
							height={112}
							alt=""
							onError={(event) => {
								if (custom) setFailedSrc(custom);
								if (
									!custom ||
									event.currentTarget.currentSrc.endsWith(mascotLoading)
								) {
									setMascotFailed(true);
								}
							}}
							className="block size-full rounded-xl object-contain object-center"
						/>
					</picture>
				) : (
					<Loader2
						aria-hidden="true"
						className="size-7 animate-spin text-zinc-400 motion-reduce:animate-none"
					/>
				)}
			</div>
			<span>Carregando vídeo…</span>
		</output>
	);
}

export function MpvLoadingStage({
	onBack,
	imageSrc,
	resumePrompt,
}: {
	onBack?: () => void;
	imageSrc?: string;
	resumePrompt?: ResumePrompt | null;
}) {
	const titleId = useId();
	const descriptionId = useId();
	const continueButton = useRef<HTMLButtonElement>(null);
	const choosingResume = Boolean(resumePrompt);
	useEffect(() => {
		if (choosingResume) continueButton.current?.focus();
	}, [choosingResume]);

	return createPortal(
		<section
			data-desktop-mpv-loading
			aria-label="Player de vídeo"
			className="fixed inset-0 z-[200] grid place-items-center overflow-auto bg-zinc-950 px-4 py-16 text-zinc-100"
		>
			<LunaTopControls
				visible
				hasEpisodes={false}
				showEpisodes={false}
				onBack={onBack}
				onToggleEpisodes={() => {}}
			/>
			{resumePrompt ? (
				<section
					aria-labelledby={titleId}
					aria-describedby={descriptionId}
					className="w-full max-w-sm rounded-xl bg-zinc-900 p-5 text-center sm:p-6"
				>
					<h2 id={titleId} className="text-xl font-semibold tracking-tight">
						Continuar assistindo?
					</h2>
					<p id={descriptionId} className="mt-2 text-sm text-zinc-400">
						Você parou em{" "}
						<span className="font-semibold tabular-nums text-zinc-100">
							{resumePrompt.timeLabel}
						</span>
						.
					</p>
					<div className="mt-6 flex flex-wrap justify-center gap-2">
						<Button
							type="button"
							variant="secondary"
							className="h-11 grow bg-zinc-800 text-zinc-100 hover:bg-zinc-700 focus-visible:ring-zinc-400"
							onClick={resumePrompt.onStartOver}
						>
							Do começo
						</Button>
						<Button
							ref={continueButton}
							type="button"
							className="h-11 grow bg-zinc-100 text-zinc-950 hover:bg-zinc-200 focus-visible:ring-zinc-400"
							onClick={resumePrompt.onResume}
						>
							Continuar de onde parei
						</Button>
					</div>
				</section>
			) : (
				<MpvLoadingIndicator imageSrc={imageSrc} />
			)}
		</section>,
		document.body,
	);
}
