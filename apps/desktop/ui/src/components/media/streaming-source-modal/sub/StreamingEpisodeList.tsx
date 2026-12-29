import { useVirtualizer } from "@tanstack/react-virtual";
import {
	AppWindow,
	Check,
	ExternalLink,
	Loader2,
	Play,
	Shield,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import type { SourceInfo } from "@/server/sources";
import type { SourceEpisodeItem } from "@/server/streams";
import { useStreamingEpisodeListState } from "../hooks/useStreamingEpisodeListState";
import {
	episodeKey,
	episodeRowCopy,
	isDirectoryEpisode,
} from "../utils/streaming-episode-utils";
import { DismissedSourceMatchState } from "./DismissedSourceMatchState";
import { EpisodeErrorState } from "./EpisodeErrorState";
import { EpisodeRow } from "./EpisodeRow";
import { SourceMatchPicker } from "./SourceMatchPicker";
import {
	DirectoryBackButton,
	StreamingEpisodeToolbar,
} from "./StreamingEpisodeToolbar";

const LOADING_EPISODES = ["one", "two", "three", "four", "five", "six"];

export function StreamingEpisodeList({
	source,
	animeTitle,
	animeRomajiTitle,
	aliases,
	sourceAnime,
	infoSource,
	animeId,
	selectedEpisodeNumber,
	onPlayEpisode,
}: {
	source: SourceInfo;
	animeTitle: string;
	animeRomajiTitle?: string;
	aliases?: string[];
	sourceAnime?: Record<string, unknown>;
	infoSource?: string;
	animeId?: string;
	selectedEpisodeNumber: number;
	onPlayEpisode: (episodeNumber: number, episode: SourceEpisodeItem) => void;
}) {
	const { t } = useI18n();
	const state = useStreamingEpisodeListState({
		source,
		animeTitle,
		animeRomajiTitle,
		aliases,
		sourceAnime,
		infoSource,
		animeId,
		selectedEpisodeNumber,
	});

	if (state.authLogin.shouldShow) {
		return (
			<SourceAuthLoginState
				sourceName={state.authLogin.sourceName}
				message={state.authLogin.message}
				error={state.authLogin.error}
				started={state.authLogin.started}
				starting={state.authLogin.starting}
				capturing={state.authLogin.capturing}
				canCapture={state.authLogin.canCapture}
				isDesktop={state.authLogin.isDesktop}
				onStart={state.authLogin.start}
				onFocusWindow={state.authLogin.focusWindow}
				onCapture={state.authLogin.capture}
				onCancel={state.authLogin.cancel}
			/>
		);
	}

	if (state.matchPicker.shouldShow) {
		return (
			<SourceMatchPicker
				source={source}
				candidates={state.matchPicker.visibleCandidates}
				loading={state.matchPicker.loading}
				error={state.candidatesError}
				saving={state.matchPicker.saving}
				onCancel={state.matchPicker.cancel}
				onChoose={state.matchPicker.choose}
			/>
		);
	}

	if (state.showDismissedMatchState) {
		return (
			<DismissedSourceMatchState
				sourceName={source.name}
				onChoose={state.requestMatchPicker}
			/>
		);
	}

	const directoryBar = state.selectedDirectory && (
		<DirectoryBackButton
			title={String(state.selectedDirectory.title ?? "")}
			onClick={state.resetDirectory}
		/>
	);
	if (state.isInitialLoading) {
		return (
			<div>
				{directoryBar}
				<div aria-busy="true">
					{LOADING_EPISODES.map((slot) => (
						<EpisodeRow key={slot} loading />
					))}
				</div>
			</div>
		);
	}

	if (!state.episodesData?.ok) {
		return (
			<div>
				{directoryBar}
				<EpisodeErrorState
					type="error"
					message={
						state.episodesData?.error || t("streamingModal.error.fetchFailed")
					}
				/>
			</div>
		);
	}

	if (state.episodes.length === 0 && !state.selectedDirectory)
		return <EpisodeErrorState type="empty" />;
	const folderCount = state.episodes.filter(isDirectoryEpisode).length;
	const episodeCount = state.episodes.length - folderCount;
	const selected = state.selectedEpisode;

	return (
		<div className="flex h-full min-h-0 flex-col">
			<StreamingEpisodeToolbar
				folderCount={folderCount}
				episodeCount={episodeCount}
				savedMatch={state.canUseSourceMatch ? state.savedMatch : null}
				seasons={state.seasons}
				selectedSeason={state.selectedSeason}
				onSelectSeason={state.setSelectedSeason}
				onChangeMatch={state.requestMatchPicker}
				onRemoveMatch={state.removeSavedMatch}
			/>

			{directoryBar}

			{state.episodes.length > 0 ? (
				<StreamingEpisodeRows
					key={`${String(state.selectedDirectory?.id ?? "root")}:s${state.selectedSeason}`}
					episodes={state.episodes}
					activeEpisodeKey={state.activeEpisodeKey}
					onSelect={state.selectEpisode}
				/>
			) : (
				<EpisodeErrorState type="empty" />
			)}
			{episodeCount > 0 && (
				<div className="shrink-0 pt-3">
					{selected ? (
						<Button
							type="button"
							onClick={() => onPlayEpisode(selected.number, selected)}
							className="h-10 w-full gap-2 rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.99]"
						>
							<Play aria-hidden="true" className="size-3.5 fill-current" />
							{t("streamingModal.watchEpisode", { number: selected.number })}
						</Button>
					) : (
						<p className="px-1 py-1.5 text-xs text-zinc-500">
							{t("streamingModal.selectEpisodeHint")}
						</p>
					)}
				</div>
			)}
		</div>
	);
}

const EPISODE_VIRTUALIZATION_THRESHOLD = 80;

function StreamingEpisodeRows({
	episodes,
	activeEpisodeKey,
	onSelect,
}: {
	episodes: SourceEpisodeItem[];
	activeEpisodeKey: string;
	onSelect: (episode: SourceEpisodeItem) => void;
}) {
	const scrollRef = useRef<HTMLDivElement>(null);
	const shouldVirtualize = episodes.length > EPISODE_VIRTUALIZATION_THRESHOLD;
	const virtualizer = useVirtualizer({
		count: episodes.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => 48,
		overscan: 6,
		enabled: shouldVirtualize,
	});
	useEffect(() => {
		if (!activeEpisodeKey) return;
		if (shouldVirtualize) {
			const index = episodes.findIndex(
				(episode) => episodeKey(episode) === activeEpisodeKey,
			);
			if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
		} else {
			scrollRef.current
				?.querySelector("[aria-pressed='true']")
				?.scrollIntoView?.({ block: "nearest" });
		}
	}, [activeEpisodeKey, episodes, shouldVirtualize, virtualizer]);

	return (
		<div
			ref={scrollRef}
			className="player-settings-scrollbar min-h-0 flex-1 overflow-y-auto pr-1"
			data-virtualized-episodes={shouldVirtualize ? "true" : "false"}
		>
			{shouldVirtualize ? (
				<div
					className="relative w-full"
					style={{ height: `${virtualizer.getTotalSize()}px` }}
				>
					{virtualizer.getVirtualItems().map((virtualRow) => {
						const episode = episodes[virtualRow.index];
						if (!episode) return null;
						return (
							<div
								key={episodeKey(episode)}
								ref={virtualizer.measureElement}
								data-index={virtualRow.index}
								className="absolute left-0 top-0 w-full"
								style={{ transform: `translateY(${virtualRow.start}px)` }}
							>
								<StreamingEpisodeRow
									episode={episode}
									activeEpisodeKey={activeEpisodeKey}
									onSelect={onSelect}
								/>
							</div>
						);
					})}
				</div>
			) : (
				episodes.map((episode) => (
					<StreamingEpisodeRow
						key={episodeKey(episode)}
						episode={episode}
						activeEpisodeKey={activeEpisodeKey}
						onSelect={onSelect}
					/>
				))
			)}
		</div>
	);
}

function StreamingEpisodeRow({
	episode,
	activeEpisodeKey,
	onSelect,
}: {
	episode: SourceEpisodeItem;
	activeEpisodeKey: string;
	onSelect: (episode: SourceEpisodeItem) => void;
}) {
	const { locale } = useI18n();
	const copy = episodeRowCopy(episode, locale);
	return (
		<EpisodeRow
			number={episode.number}
			title={copy.title}
			detail={copy.detail}
			fileName={copy.title !== episode.title ? episode.title : undefined}
			selected={episodeKey(episode) === activeEpisodeKey}
			isDirectory={isDirectoryEpisode(episode)}
			onSelect={() => onSelect(episode)}
		/>
	);
}

function SourceAuthLoginState({
	sourceName,
	message,
	error,
	started,
	starting,
	capturing,
	canCapture,
	isDesktop,
	onStart,
	onFocusWindow,
	onCapture,
	onCancel,
}: {
	sourceName: string;
	message: string;
	error?: string | null;
	started: boolean;
	starting: boolean;
	capturing: boolean;
	canCapture: boolean;
	isDesktop: boolean;
	onStart: () => void;
	onFocusWindow: () => void;
	onCapture: () => void;
	onCancel: () => void;
}) {
	const { t } = useI18n();
	const busy = starting || capturing;

	return (
		<div className="flex h-full min-h-0 flex-col items-center justify-center px-6 py-10 text-center">
			<div className="flex h-12 w-12 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300">
				{busy || started ? (
					<Loader2 className="h-5 w-5 animate-spin" />
				) : (
					<Shield className="h-5 w-5" />
				)}
			</div>
			<h3 className="mt-4 text-sm font-semibold text-zinc-100">{sourceName}</h3>
			<p
				className={`mt-2 max-w-md text-sm ${error ? "text-red-300" : "text-zinc-400"}`}
			>
				{message}
			</p>
			<p className="mt-1 max-w-md text-xs text-zinc-600">
				{started
					? isDesktop
						? t("streamingModal.auth.desktopHint")
						: t("streamingModal.auth.browserHint")
					: t("streamingModal.auth.connectHint")}
			</p>

			<div className="mt-5 flex w-full max-w-md flex-wrap items-center justify-center gap-2">
				<Button
					type="button"
					variant="ghost"
					className="h-10 rounded-md border border-zinc-900 bg-zinc-950 px-4 text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
					onClick={onCancel}
					disabled={busy}
				>
					{t("common.cancel")}
				</Button>
				{isDesktop && started ? (
					<Button
						type="button"
						className="h-10 rounded-md bg-zinc-300 px-5 font-bold text-zinc-950 hover:bg-zinc-200"
						onClick={onFocusWindow}
						disabled={busy}
					>
						<AppWindow className="h-4 w-4" />
						{t("streamingModal.auth.focusWindow")}
					</Button>
				) : (
					<Button
						type="button"
						className="h-10 rounded-md bg-zinc-300 px-5 font-bold text-zinc-950 hover:bg-zinc-200"
						onClick={onStart}
						disabled={busy}
					>
						{starting ? (
							<Loader2 className="h-4 w-4 animate-spin" />
						) : isDesktop ? (
							<AppWindow className="h-4 w-4" />
						) : (
							<ExternalLink className="h-4 w-4" />
						)}
						{started
							? t("streamingModal.auth.reopen")
							: t("streamingModal.auth.connect")}
					</Button>
				)}
				{canCapture && (
					<Button
						type="button"
						className="h-10 rounded-md bg-zinc-300 px-5 font-bold text-zinc-950 hover:bg-zinc-200"
						onClick={onCapture}
						disabled={busy}
					>
						{capturing ? (
							<Loader2 className="h-4 w-4 animate-spin" />
						) : (
							<Check className="h-4 w-4" />
						)}
						{t("streamingModal.auth.verifyLogin")}
					</Button>
				)}
			</div>
		</div>
	);
}
