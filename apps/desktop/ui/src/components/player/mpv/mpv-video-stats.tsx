import { formatBytes, formatTime } from "../luna/luna-player-utils";
import {
	PlayerStatsOverlay,
	type PlayerStatsSection,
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

export function MpvVideoStats({
	state,
	skipStatus,
	onClose,
}: {
	state: MpvState;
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

	return <PlayerStatsOverlay nativeSections={sections} onClose={onClose} />;
}
