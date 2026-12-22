import { Check, Loader2, X, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBytes, formatTime } from "../luna/luna-player-utils";
import type { PlayerScrobbleTelemetry } from "../player-contract";
import {
	PlayerStatsOverlay,
	type PlayerStatsSection,
	useDraggableOverlayFrame,
} from "../ui/player-overlays";
import { FRAME_HEIGHT, FRAME_WIDTH, type MpvState } from "./use-mpv-playback";

const missing = "—";
const fixed = (value: number | null | undefined, unit = "", digits = 0) =>
	value != null && Number.isFinite(value)
		? `${value.toFixed(digits)}${unit}`
		: missing;
const size = (value: number | null | undefined, suffix = "") =>
	value != null && Number.isFinite(value) && value >= 0
		? `${formatBytes(value)}${suffix}`
		: missing;
const bitrate = (value: number | undefined) =>
	fixed(value == null ? null : value / 1000, " kb/s");
const yesNo = (value?: string) =>
	value === "yes" ? "Sim" : value === "no" ? "Não" : missing;
const row = (label: string, value?: string | null) => ({
	label,
	value: value || missing,
});

const formatClock = (epochMs: number | null) => {
	if (!epochMs) return null;
	const date = new Date(epochMs);
	if (Number.isNaN(date.getTime())) return null;
	return date.toLocaleTimeString("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
};

const formatLibraryStatus = (status: string | null) => {
	const value = String(status ?? "").trim().toLowerCase();
	if (value === "watching") return "Assistindo";
	if (value === "completed") return "Completo";
	if (value === "planned" || value === "planning") return "Planejado";
	if (value === "paused") return "Pausado";
	if (value === "dropped") return "Dropado";
	return null;
};

function buildScrobbleSection(
	state: MpvState,
	scrobbleTelemetry: PlayerScrobbleTelemetry,
): { section: PlayerStatsSection; percentNow: number | null; targetPercent: number } {
	const duration = state.duration > 0 ? state.duration : 0;
	const percentNow =
		duration > 0
			? Math.max(0, Math.min(100, Math.round((state.time / duration) * 100)))
			: null;
	const pctTarget =
		duration > 0 ? duration * (scrobbleTelemetry.thresholdPercent / 100) : null;
	const remTarget =
		duration > scrobbleTelemetry.minDurationForRemaining
			? Math.max(0, duration - scrobbleTelemetry.thresholdRemainingSeconds)
			: null;
	const effectiveTarget =
		pctTarget !== null && remTarget !== null
			? Math.min(pctTarget, remTarget)
			: (pctTarget ?? remTarget);
	const effectiveTargetPercent =
		duration > 0 && effectiveTarget !== null
			? Math.round((effectiveTarget / duration) * 100)
			: scrobbleTelemetry.thresholdPercent;

	const scrobbleStateLabel = (() => {
		if (scrobbleTelemetry.state === "scrobbled") return "Scrobble concluído";
		if (scrobbleTelemetry.state === "saving") return "Salvando…";
		if (scrobbleTelemetry.state === "unavailable") return "Indisponível";
		if (scrobbleTelemetry.state === "error") return "Erro ao salvar";
		return state.paused ? "Monitorando (pausado)" : "Monitorando";
	})();

	const epLabel = scrobbleTelemetry.totalEpisodes
		? `Ep. ${scrobbleTelemetry.episodeNumber} / ${scrobbleTelemetry.totalEpisodes}`
		: `Ep. ${scrobbleTelemetry.episodeNumber}`;

	const triggerLabel = (() => {
		if (scrobbleTelemetry.state === "unavailable") return missing;
		const targetText =
			effectiveTarget !== null
				? `${effectiveTargetPercent}% (${formatTime(effectiveTarget)})`
				: `${scrobbleTelemetry.thresholdPercent}% ou <2m`;
		if (scrobbleTelemetry.state === "scrobbled") {
			return `Atingido · alvo ${targetText}`;
		}
		return percentNow !== null
			? `${percentNow}% · dispara em ${targetText}`
			: `Dispara em ${targetText}`;
	})();

	const lastSyncClock = formatClock(scrobbleTelemetry.lastSavedAt);
	const lastSyncLabel =
		scrobbleTelemetry.lastSavedPosition !== null && lastSyncClock
			? `${formatTime(scrobbleTelemetry.lastSavedPosition)} · ${lastSyncClock}`
			: "Aguardando reprodução";

	const scrobbledClock = formatClock(scrobbleTelemetry.scrobbledAt);
	const scrobbledMomentLabel =
		scrobbleTelemetry.scrobbledPosition !== null && scrobbledClock
			? `${formatTime(scrobbleTelemetry.scrobbledPosition)}${scrobbleTelemetry.scrobbledPercent !== null ? ` (${scrobbleTelemetry.scrobbledPercent}%)` : ""} · ${scrobbledClock}`
			: scrobbleTelemetry.state === "scrobbled"
				? "Concluído nesta sessão"
				: "Ainda não atingido";

	const statusText = formatLibraryStatus(scrobbleTelemetry.libraryStatus);
	const watchedText =
		scrobbleTelemetry.libraryProgress !== null
			? scrobbleTelemetry.totalEpisodes
				? `${scrobbleTelemetry.libraryProgress}/${scrobbleTelemetry.totalEpisodes} vistos`
				: `${scrobbleTelemetry.libraryProgress} vistos`
			: null;
	const librarySummary =
		[statusText, watchedText].filter(Boolean).join(" · ") || missing;

	const scrobbleRows = [
		row("Estado", scrobbleStateLabel),
		row("Episódio monitorado", epLabel),
		row("Gatilho", triggerLabel),
		row("Último sync de posição", lastSyncLabel),
		row("Momento do scrobble", scrobbledMomentLabel),
		row("Biblioteca local", librarySummary),
	];
	if (scrobbleTelemetry.lastError) {
		scrobbleRows.push(row("Erro", scrobbleTelemetry.lastError));
	} else if (scrobbleTelemetry.reason) {
		scrobbleRows.push(row("Detalhe", scrobbleTelemetry.reason));
	}

	return {
		section: { title: "Scrobbling", rows: scrobbleRows },
		percentNow,
		targetPercent: effectiveTargetPercent,
	};
}

const SCROBBLE_FRAME_STORAGE_KEY = "waluna-scrobble-frame-v1";
const SCROBBLE_INITIAL_FRAME = {
	x: 16,
	y: 12,
	width: 348,
	height: 296,
};

export function MpvScrobbleOverlay({
	state,
	scrobbleTelemetry,
	onForceScrobble,
	onClose,
}: {
	state: MpvState;
	scrobbleTelemetry: PlayerScrobbleTelemetry;
	onForceScrobble?: () => void;
	onClose: () => void;
}) {
	const {
		overlayRef,
		scrollContainerRef,
		frame,
		isDragging,
		beginPointerOperation,
		movePointerOperation,
		endPointerOperation,
	} = useDraggableOverlayFrame({
		storageKey: SCROBBLE_FRAME_STORAGE_KEY,
		initialFrame: SCROBBLE_INITIAL_FRAME,
		minWidth: 280,
		minHeight: 224,
	});
	const { section, percentNow, targetPercent } = buildScrobbleSection(
		state,
		scrobbleTelemetry,
	);
	const isScrobbled = scrobbleTelemetry.state === "scrobbled";
	const isSaving = scrobbleTelemetry.state === "saving";
	const isUnavailable = scrobbleTelemetry.state === "unavailable";
	const isError = scrobbleTelemetry.state === "error";
	const barFill = isScrobbled ? 100 : (percentNow ?? 0);

	return (
		<div
			ref={overlayRef}
			role="dialog"
			aria-label="Monitor de Scrobbling"
			data-waluna-no-window-drag
			onMouseDown={(event) => event.stopPropagation()}
			onPointerDown={(event) => beginPointerOperation(event, "move")}
			onPointerMove={movePointerOperation}
			onPointerUp={endPointerOperation}
			onPointerCancel={endPointerOperation}
			className={cn(
				"waluna-overlay-font waluna-library-popover pointer-events-auto absolute z-[62] flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-950/90 text-zinc-100 shadow-2xl backdrop-blur-md select-none touch-none",
				isDragging ? "cursor-grabbing" : "cursor-grab",
			)}
			style={{
				left: frame.x,
				top: frame.y,
				width: frame.width,
				height: frame.height,
			}}
		>
			<div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
				<div className="flex items-center gap-2">
					<span
						className={cn(
							"size-2 rounded-full",
							isUnavailable
								? "bg-zinc-500"
								: isError
									? "bg-red-400"
									: isScrobbled
										? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]"
										: "animate-pulse bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.55)]",
						)}
					/>
					<h3 className="text-xs font-semibold tracking-tight text-zinc-100">
						Scrobbling
					</h3>
				</div>
				<button
					type="button"
					data-no-overlay-drag
					onClick={onClose}
					onMouseDown={(event) => event.stopPropagation()}
					onPointerDown={(event) => event.stopPropagation()}
					aria-label="Fechar painel de scrobbling"
					className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
				>
					<X size={14} />
				</button>
			</div>

			<div
				ref={scrollContainerRef}
				className="player-settings-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3"
			>
				<div className="relative mb-3.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
					<div
						className={cn(
							"h-full rounded-full transition-[width,background-color] duration-300 ease-out",
							isScrobbled ? "bg-emerald-400" : "bg-zinc-300",
						)}
						style={{ width: `${Math.max(0, Math.min(100, barFill))}%` }}
					/>
					<div
						className="absolute top-0 bottom-0 w-0.5 bg-emerald-300/80"
						style={{ left: `${Math.max(0, Math.min(100, targetPercent))}%` }}
						title={`Gatilho em ${targetPercent}%`}
					/>
				</div>

				<dl className="space-y-1.5 text-[11px] leading-snug">
					{section.rows.map(({ label, value }) => (
						<div
							key={label}
							className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-x-2"
						>
							<dt className="font-normal text-zinc-400">{label}</dt>
							<dd className="break-words text-right font-medium tabular-nums text-zinc-100">
								{value}
							</dd>
						</div>
					))}
				</dl>
			</div>

			{onForceScrobble && (
				<div className="px-4 pb-3.5 pt-1">
					<button
						type="button"
						data-no-overlay-drag
						disabled={isUnavailable || isSaving}
						onClick={onForceScrobble}
						onMouseDown={(event) => event.stopPropagation()}
						onPointerDown={(event) => event.stopPropagation()}
						className={cn(
							"flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[11px] font-semibold transition-colors disabled:opacity-40",
							isScrobbled
								? "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
								: "bg-zinc-300 text-zinc-950 hover:bg-zinc-200",
						)}
					>
						{isSaving ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								<span>Salvando…</span>
							</>
						) : isScrobbled ? (
							<>
								<Check className="size-3.5 text-emerald-400" />
								<span>Forçar scrobble novamente</span>
							</>
						) : (
							<>
								<Zap className="size-3.5" />
								<span>
									Forçar scrobble (Ep. {scrobbleTelemetry.episodeNumber})
								</span>
							</>
						)}
					</button>
				</div>
			)}

			<button
				type="button"
				data-no-overlay-drag
				aria-label="Redimensionar painel de scrobbling"
				className="absolute bottom-0 right-0 size-5 cursor-se-resize touch-none"
				onMouseDown={(event) => event.stopPropagation()}
				onPointerDown={(event) => {
					event.stopPropagation();
					beginPointerOperation(event, "resize");
				}}
				onPointerMove={movePointerOperation}
				onPointerUp={endPointerOperation}
				onPointerCancel={endPointerOperation}
			>
				<span
					aria-hidden="true"
					className="absolute bottom-1 right-1 size-2.5 border-b border-r border-white/35"
				/>
			</button>
		</div>
	);
}

export function MpvVideoStats({
	state,
	scrobbleTelemetry,
	skipStatus,
	onClose,
}: {
	state: MpvState;
	scrobbleTelemetry?: PlayerScrobbleTelemetry | null;
	skipStatus: string;
	onClose: () => void;
}) {
	const stats = state.stats;
	const isWid = state.renderMode === "wid" || stats?.renderMode === "wid";
	const detail = (key: string) => stats?.details?.[key];
	const numeric = (key: string) => {
		const value = detail(key);
		return value !== undefined && Number.isFinite(Number(value))
			? Number(value)
			: undefined;
	};
	const track = (kind: "audio" | "sub") => {
		const current = state.tracks.find(
			(track) => track.kind === kind && track.selected,
		);
		if (!current) return state.loaded && kind === "sub" ? "Desligada" : missing;
		return [`#${current.id}`, current.label, current.language, current.codec]
			.filter(Boolean)
			.join(" · ");
	};
	const sections: PlayerStatsSection[] = [
		{
			title: "Vídeo",
			rows: [
				row("Resolução do vídeo", stats?.resolution),
				row(
					isWid ? "Saída de vídeo" : "Saída para o canvas",
					isWid
						? "GPU nativa (D3D11 · wid)"
						: `${FRAME_WIDTH}×${FRAME_HEIGHT} · RGB`,
				),
				row("Codec", stats?.videoCodec),
				row(
					"Perfil / decoder",
					[
						detail("current-tracks/video/codec-profile"),
						detail("current-tracks/video/decoder"),
					]
						.filter(Boolean)
						.join(" · "),
				),
				row(
					"Decodificação",
					stats?.hardwareDecoder === "no" ? "Software" : stats?.hardwareDecoder,
				),
				row("Bitrate de vídeo", bitrate(numeric("video-bitrate"))),
				row("Formato de pixels", detail("video-params/pixelformat")),
				row(
					"Proporção / rotação",
					`${fixed(numeric("video-params/aspect"), ":1", 2)} · ${fixed(numeric("video-params/rotate"), "°")}`,
				),
				row(
					"Matriz / faixa de cor",
					[
						detail("video-params/colormatrix"),
						detail("video-params/colorlevels"),
					]
						.filter(Boolean)
						.join(" · "),
				),
				row(
					"Primárias / transferência",
					[detail("video-params/primaries"), detail("video-params/gamma")]
						.filter(Boolean)
						.join(" · "),
				),
				row("Pico do sinal", fixed(numeric("video-params/sig-peak"), "", 2)),
			],
		},
		{
			title: "Reprodução e quadros",
			rows: [
				row(
					"Estado",
					state.ended
						? "Finalizado"
						: state.buffering
							? "Bufferizando"
							: !state.loaded
								? "Carregando"
								: detail("seeking") === "yes"
									? "Buscando"
									: state.paused
										? "Pausado"
										: "Reproduzindo",
				),
				row(
					"Posição / duração",
					`${formatTime(state.time)} / ${state.duration ? formatTime(state.duration) : missing}`,
				),
				row("Velocidade", fixed(state.speed, "×", 2)),
				row("FPS da fonte", fixed(stats?.sourceFps, " fps", 2)),
				row(
					"FPS da cadeia de vídeo",
					fixed(numeric("estimated-vf-fps"), " fps", 2),
				),
				...(!isWid
					? [
							row(
								"FPS desenhado no WebView",
								fixed(
									state.paused || state.buffering || state.ended
										? null
										: state.presentedFps,
									" fps",
									1,
								),
							),
							row("Quadros desenhados", fixed(state.presentedFrames)),
						]
					: []),
				row("Descartes na saída", fixed(stats?.voDrops)),
				row("Descartes no decoder", fixed(stats?.decoderDrops)),
				row(
					"Quadros fora de sincronia / atrasados",
					`${fixed(numeric("mistimed-frame-count"))} / ${fixed(numeric("vo-delayed-frame-count"))}`,
				),
				row(
					"Transporte do quadro",
					isWid || state.frameDelivery === "wid"
						? "Superfície nativa GPU (wid)"
						: state.frameDelivery === "shared"
							? "Memória compartilhada"
							: state.frameDelivery === "ipc"
								? "IPC binário"
								: missing,
				),
				row("Marcadores de abertura e encerramento", skipStatus),
				row("Capítulos do arquivo", fixed(state.chapters?.length)),
			],
		},
		{
			title: "Áudio e legendas",
			rows: [
				row("Faixa de áudio", track("audio")),
				row("Codec de áudio", stats?.audioCodec),
				row("Bitrate de áudio", bitrate(numeric("audio-bitrate"))),
				row(
					"Entrada · frequência / canais",
					`${fixed(numeric("audio-params/samplerate"), " Hz")} · ${detail("audio-params/hr-channels") ?? missing}`,
				),
				row(
					"Saída · frequência / canais",
					`${fixed(numeric("audio-out-params/samplerate"), " Hz")} · ${detail("audio-out-params/hr-channels") ?? missing}`,
				),
				row("Formato de amostra", detail("audio-params/format")),
				row("Volume", state.muted ? "Mudo" : fixed(state.volume * 100, "%")),
				row(
					"Diferença A/V",
					fixed((numeric("avsync") ?? NaN) * 1000, " ms", 1),
				),
				row(
					"Correção A/V acumulada",
					fixed((numeric("total-avsync-change") ?? NaN) * 1000, " ms", 1),
				),
				row("Atraso de áudio", fixed(numeric("audio-delay"), " s", 3)),
				row("Faixa de legenda", track("sub")),
				row("Atraso da legenda", fixed(numeric("sub-delay"), " s", 3)),
			],
		},
		{
			title: "Entrada e buffer",
			rows: [
				row("Contêiner", detail("file-format")),
				row("Tamanho da mídia", size(numeric("file-size"))),
				row("Posição de leitura", size(numeric("stream-pos"))),
				row("Busca disponível", yesNo(detail("seekable"))),
				row("Taxa de leitura", size(stats?.inputBytesPerSecond, "/s")),
				row("Duração do buffer", fixed(stats?.bufferSeconds, " s", 1)),
				row("Tamanho do buffer", size(stats?.bufferBytes)),
				row("Dados à frente", size(numeric("demuxer-cache-state/fw-bytes"))),
				row("Buffer até", fixed(numeric("demuxer-cache-time"), " s", 1)),
				row(
					"Preenchimento para retomar",
					fixed(numeric("cache-buffering-state"), "%"),
				),
				row("Leitura em espera", yesNo(detail("demuxer-cache-idle"))),
				row(
					"Fim da mídia no cache",
					yesNo(detail("demuxer-cache-state/eof-cached")),
				),
			],
		},
	];

	if (scrobbleTelemetry) {
		sections.unshift(buildScrobbleSection(state, scrobbleTelemetry).section);
	}

	return <PlayerStatsOverlay nativeSections={sections} onClose={onClose} />;
}
