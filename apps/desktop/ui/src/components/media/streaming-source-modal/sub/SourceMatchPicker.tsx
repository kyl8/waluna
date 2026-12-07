import { Button } from "@/components/ui/button";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { SourceCandidate, SourceInfo } from "@/server/sources";
import {
	sourceAnimeIdFromCandidate,
	sourceCandidatePoster,
	sourceCandidateTitle,
} from "../utils/source-candidate-utils";
import { EpisodeErrorState } from "./EpisodeErrorState";

const LOADING_CANDIDATES = ["one", "two", "three", "four", "five"];

export function SourceMatchPicker({
	source,
	candidates,
	loading,
	error,
	saving,
	onChoose,
	onCancel,
}: {
	source: SourceInfo;
	candidates: SourceCandidate[];
	loading: boolean;
	error?: string;
	saving: boolean;
	onChoose: (candidate: SourceCandidate) => void;
	onCancel: () => void;
}) {
	const showImages = source.has_images !== false;

	if (loading) {
		return (
			<div
				className="mx-auto flex w-[88%] max-w-[560px] flex-col gap-2 pt-1 pb-4"
				aria-busy="true"
			>
				{LOADING_CANDIDATES.map((slot) => (
					<div
						key={slot}
						className="flex min-h-[82px] items-center gap-3 rounded-xl border border-zinc-900 bg-zinc-950 px-3 py-3"
					>
						{showImages && <Skeleton width={40} height={56} borderRadius={6} />}
						<p className="min-w-0 flex-1 text-sm font-semibold leading-snug">
							<Skeleton width="72%" />
						</p>
						<Skeleton width={92} height={36} borderRadius={6} />
					</div>
				))}
			</div>
		);
	}

	return (
		<div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
			{error && (
				<div className="flex min-h-0 flex-1 items-center justify-center">
					<EpisodeErrorState type="error" message={error} />
				</div>
			)}

			{!error && candidates.length === 0 && (
				<div className="flex min-h-0 flex-1 items-center justify-center">
					<EpisodeErrorState
						type="empty"
						message={`Nenhum candidato encontrado no ${source.name}.`}
					/>
				</div>
			)}

			{!error && candidates.length > 0 && (
				<div className="episode-source-scrollbar min-h-0 flex-1 overflow-y-auto">
					<div className="mx-auto flex w-[88%] max-w-[560px] flex-col gap-2 pt-1 pb-4">
						{candidates.map((candidate) => (
							<div
								key={
									sourceAnimeIdFromCandidate(candidate, source) ||
									sourceCandidateTitle(candidate)
								}
								className="flex min-h-[82px] w-full items-center justify-between gap-4 rounded-xl border border-zinc-900 bg-zinc-950 px-3 py-3 transition hover:border-zinc-800 hover:bg-zinc-900/70"
							>
								<div className="flex min-w-0 flex-1 items-center gap-3">
									{showImages && sourceCandidatePoster(candidate) && (
										<OptimizedImage
											src={sourceCandidatePoster(candidate)}
											alt=""
											variant="poster"
											className="h-14 w-10 shrink-0 rounded-md"
										/>
									)}

									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-semibold leading-snug text-zinc-100">
											{sourceCandidateTitle(candidate)}
										</p>
									</div>
								</div>

								<Button
									size="sm"
									className="h-9 w-[92px] shrink-0 rounded-md bg-white px-4 text-black hover:bg-white/90"
									disabled={saving}
									onClick={() => onChoose(candidate)}
								>
									Escolher
								</Button>
							</div>
						))}
					</div>
				</div>
			)}

			<div className="sticky bottom-0 z-10 shrink-0 border-t border-zinc-900/70 bg-zinc-950 px-5 py-3">
				<Button
					variant="ghost"
					className="rounded-md text-zinc-400 hover:bg-zinc-900 hover:text-white"
					onClick={onCancel}
				>
					Cancelar
				</Button>
			</div>
		</div>
	);
}
