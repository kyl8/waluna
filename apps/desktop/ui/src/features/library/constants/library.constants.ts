import type { LibraryTab, LibraryTabCopy } from "../types/library.types";

export const tabCopy: Record<LibraryTab, LibraryTabCopy> = {
	continue: {
		badge: "Continuar",
		title: "Retome exatamente de onde parou.",
		copy: "Episódios em andamento e próximos da fila derivados automaticamente do seu progresso.",
		emptyTitle: "Nada em andamento",
		emptyCopy:
			"Comece a assistir um episódio para acompanhar aqui sua fila de retomada.",
		heroAction: "Continuar",
	},
	watching: {
		badge: "Assistindo",
		title: "Obras em acompanhamento.",
		copy: "Tudo o que está ativo na sua rotação atual, com progresso e nota em um só lugar.",
		emptyTitle: "Nenhum anime em Assistindo",
		emptyCopy:
			"Animes que você começar a assistir aparecem automaticamente aqui.",
		heroAction: "Continuar",
	},
	planned: {
		badge: "Planejados",
		title: "Fila de espera organizada.",
		copy: "Tudo o que você quer ver depois, sem ruído extra ou hierarquia falsa.",
		emptyTitle: "Lista planejada vazia",
		emptyCopy: "Adicione animes que você quer assistir depois.",
		heroAction: "Abrir",
	},
	completed: {
		badge: "Completos",
		title: "Jornadas concluídas.",
		copy: "Animes finalizados, notas registradas e rewatches preservados no histórico.",
		emptyTitle: "Nenhum anime completo ainda",
		emptyCopy:
			"Ao concluir o último episódio, a obra é movida automaticamente para cá.",
		heroAction: "Abrir",
	},
	paused: {
		badge: "Pausados",
		title: "Em pausa para voltar depois.",
		copy: "Obras que você pausou temporariamente sem perder o episódio atual.",
		emptyTitle: "Nenhum anime pausado",
		emptyCopy:
			"Use o editor rápido em qualquer card para mover um título para Pausados.",
		heroAction: "Abrir",
	},
	dropped: {
		badge: "Dropados",
		title: "Títulos encerrados antes do fim.",
		copy: "Mantidos no registro caso você decida dar uma segunda chance no futuro.",
		emptyTitle: "Nenhum anime dropado",
		emptyCopy: "Animes marcados como abandonados aparecerão aqui.",
		heroAction: "Abrir",
	},
	favorites: {
		badge: "Favoritos",
		title: "Títulos que valem voltar.",
		copy: "Favoritos independentes do status, sempre à mão na sua coleção.",
		emptyTitle: "Nenhum favorito ainda",
		emptyCopy:
			"Use o coração em qualquer obra para destacar seus títulos preferidos.",
		heroAction: "Abrir",
	},
	history: {
		badge: "Histórico",
		title: "Linha do tempo de episódios.",
		copy: "Registro cronológico de cada episódio concluído ou assistido recentemente.",
		emptyTitle: "Histórico vazio",
		emptyCopy:
			"Episódios assistidos e scrobbled são registrados aqui automaticamente.",
		heroAction: "Reassistir",
	},
	stats: {
		badge: "Estatísticas",
		title: "Resumo da sua biblioteca.",
		copy: "Visão geral das obras, episódios assistidos e tempo acumulado.",
		emptyTitle: "Sem estatísticas ainda",
		emptyCopy:
			"Os gráficos e métricas detalhadas da sua biblioteca aparecerão aqui.",
		heroAction: "Explorar catálogo",
	},
};
