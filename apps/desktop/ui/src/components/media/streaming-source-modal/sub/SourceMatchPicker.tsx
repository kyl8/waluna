import { Button } from "@/components/ui/button";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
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
	const { t, locale } = useI18n();
	const showImages = source.has_images !== false;

	if (loading) {
		return (
			<div className="flex flex-col gap-1.5 pb-3" aria-busy="true">
				{LOADING_CANDIDATES.map((slot) => (
					<div
						key={slot}
						className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5"
					>
						{showImages && <Skeleton width={36} height={48} borderRadius={6} />}
						<p className="min-w-0 flex-1 text-sm font-medium leading-snug">
							<Skeleton width="68%" />
						</p>
						<Skeleton width={82} height={32} borderRadius={8} />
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
						message={t("streamingModal.match.noResults", {
							source: source.name,
						})}
					/>
				</div>
			)}

			{!error && candidates.length > 0 && (
				<div className="player-settings-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
					<div className="flex flex-col gap-1.5 pb-2">
						{candidates.map((candidate) => (
							<div
								key={
									sourceAnimeIdFromCandidate(candidate, source) ||
									sourceCandidateTitle(candidate, locale)
								}
								className="flex w-full items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5 transition-[background-color] duration-150 hover:bg-white/[0.06]"
							>
								<div className="flex min-w-0 flex-1 items-center gap-3">
									{showImages && sourceCandidatePoster(candidate) && (
										<OptimizedImage
											src={sourceCandidatePoster(candidate)}
											alt=""
											variant="poster"
											className="h-12 w-9 shrink-0 rounded-md"
										/>
									)}

									<p className="min-w-0 flex-1 truncate text-[13px] font-medium leading-snug text-zinc-100">
										{sourceCandidateTitle(candidate, locale)}
									</p>
								</div>

								<Button
									size="sm"
									className="h-8 min-w-[82px] shrink-0 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98]"
									disabled={saving}
									onClick={() => onChoose(candidate)}
								>
									{t("streamingModal.match.select")}
								</Button>
							</div>
						))}
					</div>
				</div>
			)}

			<div className="shrink-0 pt-2.5">
				<Button
					variant="ghost"
					size="sm"
					className="h-8 rounded-lg px-2.5 text-xs font-medium text-zinc-500 transition-[color,background-color] duration-150 hover:bg-white/[0.06] hover:text-zinc-100"
					onClick={onCancel}
				>
					{t("common.cancel")}
				</Button>
			</div>
		</div>
	);
}
