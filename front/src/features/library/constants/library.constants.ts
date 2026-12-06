import type { LibraryTab, LibraryTabCopy } from "../types/library.types";

export const tabCopy: Record<LibraryTab, LibraryTabCopy> = {
	favorites: {
		badge: "Guardados",
		title: "Títulos que valem voltar.",
		copy: "Favoritos ficam à mão sem parecer uma coleção separada do resto da experiência.",
		emptyTitle: "Nenhum favorito ainda",
		emptyCopy:
			"Use o coração na página de info para guardar títulos importantes.",
		heroAction: "Abrir",
	},
	planned: {
		badge: "Planejados",
		title: "Fila de espera organizada.",
		copy: "Tudo o que você quer ver depois, sem ruído extra ou hierarquia falsa.",
		emptyTitle: "Lista planejada vazia",
		emptyCopy: "Adicione animes que você quer assistir depois.",
		heroAction: "Abrir",
	},
	history: {
		badge: "Retomar",
		title: "Retomar e rever, no mesmo lugar.",
		copy: "Acompanhe seu progresso e retome facilmente de onde parou, sem complicações.",
		emptyTitle: "Nada recente",
		emptyCopy:
			"Episódios em andamento e assistidos aparecem aqui automaticamente.",
		heroAction: "Continuar",
	},
};
