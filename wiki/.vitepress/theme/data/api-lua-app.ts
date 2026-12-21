import { lua, p, r, type ApiEntry } from "./api-types";

export const luaAppEntries: ApiEntry[] = [
	lua({
		slug: "waluna-library-snapshot",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.snapshot",
		title: "Retrato completo da biblioteca",
		signature: "waluna.library.snapshot(): LibrarySnapshot",
		permission: "library:read",
		summary: "Devolve todos os animes e o histórico recente do perfil ativo.",
		behavior:
			"Consulta o SQLite do perfil ativo e monta LibrarySnapshot com anime (todos os itens da biblioteca) e history (até 200 entradas mais recentes). Falhas de leitura viram arrays vazios em vez de lançar erro, então trate um snapshot vazio como ausência de dados ou indisponibilidade momentânea.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Itens da biblioteca do perfil ativo.", "anime"),
			r("array<LibraryHistoryEntry>", "Até 200 registros de histórico ordenados do mais recente para o mais antigo.", "history"),
		],
		example: `local retrato = waluna.library.snapshot()
local em_andamento = #retrato.anime
local ultimo = retrato.history[1]
if ultimo then
  waluna.log.info({ titulo = ultimo.title, episodio = ultimo.episodeNumber })
end`,
		usage:
			"Use em dashboards, relatórios de sessão ou rotinas de exportação que precisam cruzar a biblioteca inteira com o histórico em uma única chamada.",
		integration:
			"Espelha GET /library, que responde { ok: true, data: LibrarySnapshot }. A consulta usa o perfil ativo do ProfileManager e o banco em <data_dir>/data/waluna.db. A implementação fica em core/src/infra/library/manager.rs e o binding Lua em core/src/plugins/lua_runtime/data_api.rs.",
	}),
	lua({
		slug: "waluna-library-list",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.list",
		title: "Listar biblioteca e histórico",
		signature: "waluna.library.list(): LibrarySnapshot",
		permission: "library:read",
		summary: "Alias de waluna.library.snapshot com o mesmo retorno.",
		behavior:
			"Aponta para a mesma função de snapshot: devolve { anime, history } do perfil ativo, com até 200 entradas de histórico e arrays vazios quando a leitura falha.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Itens da biblioteca do perfil ativo.", "anime"),
			r("array<LibraryHistoryEntry>", "Até 200 registros de histórico.", "history"),
		],
		example: `local biblioteca = waluna.library.list()
waluna.log.info({ total = #biblioteca.anime, historico = #biblioteca.history })`,
		usage:
			"Use quando quiser um nome mais próximo do HTTP GET /library ou para manter compatibilidade com plugins que já chamavam list.",
		integration:
			"É literalmente a mesma closure registrada em snapshot no runtime Lua. Não existe diferença de permissão, cache ou formato de retorno.",
		notes: "Registrado como alias de snapshot em core/src/plugins/lua_runtime/data_api.rs.",
		aliases: ["waluna.library.snapshot"],
	}),
	lua({
		slug: "waluna-library-continue-watching",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.continue_watching",
		title: "Listar animes em andamento",
		signature: "waluna.library.continue_watching(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Devolve os itens marcados como continue assistindo no perfil ativo.",
		behavior:
			"Seleciona no SQLite os registros do perfil ativo que entram na faixa de continue watching e converte cada linha para LibraryAnime com progresso, último episódio e posição salva. Em erro de consulta devolve lista vazia.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Animes com progresso em andamento, incluindo progress, currentEpisode e lastPositionMs."),
		],
		example: `local fila = waluna.library.continue_watching()
for _, anime in ipairs(fila) do
  waluna.log.info({ id = anime.anilistId, titulo = anime.title, ep = anime.currentEpisode })
end`,
		usage:
			"Use em widgets de retomada, notificações de próximo episódio ou ações de botão no player que precisam saber o que está em andamento.",
		integration:
			"Equivale a GET /library/continue-watching, que devolve os mesmos registros em data. Respeita o perfil ativo; ao trocar de perfil com profiles.activate, a próxima chamada já lê o novo perfil.",
	}),
	lua({
		slug: "waluna-library-history",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.history",
		title: "Ler histórico de reprodução",
		signature: "waluna.library.history(): array<LibraryHistoryEntry>",
		permission: "library:read",
		summary: "Devolve as entradas recentes do histórico do perfil ativo.",
		behavior:
			"Busca até 200 registros em watch_history para o perfil ativo, dos mais recentes para os mais antigos, e converte para LibraryHistoryEntry com episodeNumber, currentTime, duration, positionMs, durationMs, progressPercent, completed e watchedAt.",
		params: [],
		returns: [
			r("array<LibraryHistoryEntry>", "Histórico recente com dados de episódio e progresso."),
		],
		example: `local historico = waluna.library.history()
local ontem = historico[1]
if ontem and ontem.completed then
  waluna.log.info({ titulo = ontem.title, ep = ontem.episodeNumber })
end`,
		usage:
			"Use para atividades recentes, integração com Discord RPC ou cálculo de estatísticas por período sem carregar os objetos completos da biblioteca.",
		integration:
			"Espelha GET /library/history. Cada registro combina dados do anime com episódio, título do episódio, origem e timestamps em milissegundos.",
	}),
	lua({
		slug: "waluna-library-favorites",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.favorites",
		title: "Listar favoritos",
		signature: "waluna.library.favorites(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Devolve os animes marcados como favoritos no perfil ativo.",
		behavior:
			"Filtra os registros do perfil ativo com a flag favorite ativa e converte para LibraryAnime. Em falha de consulta devolve lista vazia.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Itens favoritados, todos com favorite igual a true."),
		],
		example: `local favoritos = waluna.library.favorites()
waluna.log.info({ total = #favoritos })
if favoritos[1] then
  waluna.log.info({ primeiro = favoritos[1].title })
end`,
		usage:
			"Use em vitrines, sorteios de rewatch ou atalhos de UI que exibem somente títulos favoritos.",
		integration:
			"Equivale a GET /library/favorites. A flag favorite também pode ser alterada por set_favorite, toggle_favorite, patch ou upsert.",
	}),
	lua({
		slug: "waluna-library-planned",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.planned",
		title: "Listar animes planejados",
		signature: "waluna.library.planned(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Devolve os animes com status planejado no perfil ativo.",
		behavior:
			"Filtra os registros do perfil ativo cujo status no banco é PLANNING e converte para LibraryAnime. Itens apenas favoritados sem status planejado não entram aqui.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Itens com status planned (PLANNING no SQLite)."),
		],
		example: `local planejados = waluna.library.planned()
for _, anime in ipairs(planejados) do
  waluna.log.info({ titulo = anime.title, total = anime.totalEpisodes })
end`,
		usage:
			"Use em listas de planejamento, sugestões de maratona ou para escolher o próximo título a exibir em um comando do plugin.",
		integration:
			"Espelha GET /library/planned. O status padrão de novos itens criados por upsert sem status é planned; set_status e patch podem movê-los para outras listas.",
	}),
	lua({
		slug: "waluna-library-get",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.get",
		title: "Buscar anime na biblioteca",
		signature: "waluna.library.get(anilistId: integer): LibraryAnime | nil",
		permission: "library:read",
		summary: "Procura um registro pelo ID do AniList ou pelo ID interno da entrada.",
		behavior:
			"Executa a busca no perfil ativo usando o identificador recebido, aceitando tanto o anilistId quanto o ID interno da linha em library_entries. Devolve a LibraryAnime encontrada ou nil quando não existe registro correspondente.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada na biblioteca.", true),
		],
		returns: [
			r("LibraryAnime | nil", "Registro completo ou nil quando nenhum item corresponde ao ID."),
		],
		example: `local anime = waluna.library.get(154587)
if anime then
  waluna.log.info({ progresso = anime.episodesWatched, status = anime.status })
else
  waluna.log.warn({ motivo = "anime fora da biblioteca", id = 154587 })
end`,
		usage:
			"Use antes de atualizar campos para evitar criar duplicatas ou para exibir estado atual em um botão do player, barra lateral ou notificação.",
		integration:
			"Combina com GET /library/anime/:id. Em erro de leitura do banco o retorno também é nil, então valide com uma listagem quando a ausência do item for crítica.",
	}),
	lua({
		slug: "waluna-library-upsert",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.upsert",
		title: "Criar ou atualizar anime na biblioteca",
		signature: "waluna.library.upsert(anime: UpsertLibraryAnimeRequest): LibraryAnime",
		permission: "library:write",
		summary: "Insere um novo registro ou atualiza o existente pelo AniList ID ou MAL ID.",
		behavior:
			"Procura um registro existente no perfil ativo por anilistId ou malId. Se existir, preserva os campos omitidos e aplica os enviados; se não existir, cria com status planned por padrão. O status aceita os nomes canônicos e aliases; o valor favorite marca a flag sem trocar o status. score é limitado a 0..10 e arredondado em uma casa decimal. startedAt recebe o horário atual quando o status é watching ou há episódios assistidos; completedAt recebe o horário atual quando o status é completed. Retorna a LibraryAnime salva.",
		params: [
			p("anilistId", "integer", "ID do AniList usado como chave principal.", true),
			p("title", "string", "Título do anime.", true),
			p("malId", "integer", "ID do MyAnimeList usado como chave alternativa."),
			p("poster", "string", "URL da capa. Também aparece como coverUrl no retorno."),
			p("banner", "string", "URL do banner."),
			p("totalEpisodes", "integer", "Total de episódios da obra."),
			p("sourceId", "string", "ID da source associada ao anime."),
			p("status", "watching | planned | completed | paused | dropped | favorite", "Status inicial ou novo status."),
			p("favorite", "boolean", "Marca ou desmarca como favorito."),
			p("score", "number", "Nota de 0 a 10, arredondada em uma casa decimal."),
			p("episodesWatched", "integer", "Quantidade de episódios assistidos."),
			p("rewatchCount", "integer", "Número de rewatches."),
			p("notes", "string", "Anotações pessoais. Texto vazio preserva as notas existentes."),
			p("startedAt", "integer", "Timestamp em milissegundos do início."),
			p("completedAt", "integer", "Timestamp em milissegundos da conclusão."),
		],
		returns: [
			r("LibraryAnime", "Registro criado ou atualizado, com timestamps e progresso normalizados."),
		],
		example: `local anime = waluna.library.upsert({
  anilistId = 154587,
  malId = 52991,
  title = "Sousou no Frieren",
  poster = "https://example.invalid/frieren.jpg",
  totalEpisodes = 28,
  status = "watching",
  episodesWatched = 1,
  score = 9.5
})
waluna.log.info({ salvo = anime.anilistId, status = anime.status })`,
		usage:
			"Use para adicionar um anime à biblioteca a partir de um resultado de source ou para sincronizar metadados e status com um comando do plugin.",
		integration:
			"Corresponde a POST /library/anime. O payload precisa usar as chaves camelCase do struct UpsertLibraryAnimeRequest; chaves desconhecidas são ignoradas pelo serde. O perfil ativo recebe o registro em <data_dir>/data/waluna.db.",
	}),
	lua({
		slug: "waluna-library-patch",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.patch",
		title: "Atualizar campos de um anime",
		signature: "waluna.library.patch(anilistId: integer, payload: PatchLibraryAnimeRequest): LibraryAnime",
		permission: "library:write",
		summary: "Aplica alterações parciais em um registro existente da biblioteca.",
		behavior:
			"Localiza o anime pelo AniList ID ou ID interno no perfil ativo e lança o erro de runtime anime not found in library quando não encontra. O runtime Lua aceita exatamente os campos title, poster, banner, totalEpisodes, sourceId, progress, status e favorite. Em progress, watchedEpisodes define progress pelo maior episódio visto, currentEpisode e episodeTitle atualizam o episódio atual, sourceEpisode guarda o ID na source e currentTime e duration são convertidos de segundos para milissegundos. status completed preenche progress até totalEpisodes quando ele estiver menor. Retorna a LibraryAnime atualizada.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada.", true),
			p("payload", "PatchLibraryAnimeRequest", "Objeto com os campos a alterar.", true),
			p("payload.title", "string", "Novo título."),
			p("payload.poster", "string", "Nova URL de capa, gravada em coverUrl."),
			p("payload.banner", "string", "Nova URL de banner."),
			p("payload.totalEpisodes", "integer", "Novo total de episódios."),
			p("payload.sourceId", "string", "Nova source associada."),
			p("payload.progress", "LibraryProgress", "Progresso com watchedEpisodes, currentEpisode, episodeTitle, sourceEpisode, currentTime, duration, completed e started."),
			p("payload.status", "watching | planned | completed | paused | dropped | favorite", "Novo status."),
			p("payload.favorite", "boolean", "Marca ou desmarca como favorito."),
		],
		returns: [
			r("LibraryAnime", "Registro atualizado após o commit da transação."),
		],
		example: `local anime = waluna.library.patch(154587, {
  progress = {
    currentEpisode = 2,
    episodeTitle = "O amanhecer",
    currentTime = 420,
    duration = 1440
  },
  status = "watching",
  favorite = true
})
waluna.log.info({ episodio = anime.currentEpisode, favorito = anime.favorite })`,
		usage:
			"Use para edições pontuais, como salvar o tempo exato de um episódio ou ajustar status e favorito sem reenviar o objeto completo.",
		integration:
			"Espelha PATCH /library/anime/:id, mas o binding Lua mantém o contrato reduzido de PatchLibraryAnimeRequest por compatibilidade. Campos extras do patch HTTP, como score e notes, não são aplicados por esta função; use upsert para mudá-los.",
		notes: "O payload é validado por serde; erros de tipo lançam invalid library patch payload: <detalhe>.",
	}),
	lua({
		slug: "waluna-library-set-status",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.set_status",
		title: "Alterar status do anime",
		signature: "waluna.library.set_status(anilistId: integer, status: string): LibraryAnime",
		permission: "library:write",
		summary: "Muda apenas o status de um registro existente.",
		behavior:
			"Normaliza o status com trim e caixa baixa: watching, planned ou planning, completed ou complete, paused ou pause, dropped ou drop, favorite ou favourite. O valor favorite ativa a flag de favorito sem trocar o status atual. Lança erro invalid library status '<valor>' quando o nome não é reconhecido e anime not found in library quando o registro não existe. Retorna a LibraryAnime atualizada.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada.", true),
			p("status", "string", "Status desejado ou alias aceito pelo parser.", true),
		],
		returns: [
			r("LibraryAnime", "Registro com o novo status."),
		],
		example: `local anime = waluna.library.set_status(154587, "completed")
waluna.log.info({ titulo = anime.title, status = anime.status })`,
		usage:
			"Use em ações rápidas de UI, comandos de voz ou automações que só precisam mover o anime entre listas.",
		integration:
			"Internamente monta um PatchLibraryAnimeRequest com apenas status. Corresponde a PATCH /library/anime/:id com { status } e aproveita as mesmas regras de startedAt, completedAt e progresso de patch.",
		notes: "Aceita planned e planning, completed e complete, paused e pause, dropped e drop, favorite e favourite.",
	}),
	lua({
		slug: "waluna-library-set-favorite",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.set_favorite",
		title: "Definir favorito",
		signature: "waluna.library.set_favorite(anilistId: integer, favorite: boolean): LibraryAnime",
		permission: "library:write",
		summary: "Marca ou desmarca um anime como favorito de forma explícita.",
		behavior:
			"Envia um patch somente com favorite e retorna o registro salvo. Lança anime not found in library se o ID não existir no perfil ativo.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada.", true),
			p("favorite", "boolean", "true marca como favorito, false remove a marcação.", true),
		],
		returns: [
			r("LibraryAnime", "Registro com a flag favorite atualizada."),
		],
		example: `local anime = waluna.library.set_favorite(154587, true)
waluna.log.info({ titulo = anime.title, favorito = anime.favorite })`,
		usage:
			"Use quando o estado final precisa ser idempotente, como sincronizar com um serviço externo ou reaplicar preferências de usuário.",
		integration:
			"Equivale a PATCH /library/anime/:id com { favorite }. Para alternar sem conhecer o estado atual use toggle_favorite.",
	}),
	lua({
		slug: "waluna-library-toggle-favorite",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.toggle_favorite",
		title: "Alternar favorito",
		signature: "waluna.library.toggle_favorite(anilistId: integer): LibraryAnime",
		permission: "library:write",
		summary: "Inverte a flag de favorito do anime.",
		behavior:
			"Lê o registro atual, calcula o oposto de favorite e salva com patch. Se o anime não existir, lança anime not found in library. Retorna a LibraryAnime com a nova flag.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada.", true),
		],
		returns: [
			r("LibraryAnime", "Registro com favorite invertido."),
		],
		example: `local anime = waluna.library.toggle_favorite(154587)
waluna.log.info({ titulo = anime.title, favorito = anime.favorite })`,
		usage:
			"Use em botões de coração ou atalhos do player que alternam o estado a cada acionamento.",
		integration:
			"Faz duas operações no banco, leitura seguida de patch. Para favoritar em lote ou evitar corrida entre ações simultâneas, prefira set_favorite com o valor desejado.",
	}),
	lua({
		slug: "waluna-library-save-progress",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.save_progress",
		title: "Salvar progresso de reprodução",
		signature: "waluna.library.save_progress(progress: LibraryProgressRequest): LibraryAnime",
		permission: "library:write",
		summary: "Atomicamente registra posição, episódio e histórico de reprodução.",
		behavior:
			"Roda o scrobbler em uma transação SQLite. episodeNumber é arredondado para inteiro e assume 1 quando inválido ou menor que 1. positionMs tem prioridade sobre currentTime em segundos; durationMs tem prioridade sobre duration em segundos. O episódio é considerado concluído quando completed é true, quando a posição atinge 85% da duração ou quando a duração passa de 180 segundos e faltam 120 segundos ou menos; nesse caso progress avança para o maior entre o valor atual e o episódio, a posição salva vira 0 e uma entrada de histórico é appended somente se ainda não existia. Sem o gatilho, apenas a posição é atualizada. O status sai de planned para watching e vira completed ao alcançar totalEpisodes. Retorna a LibraryAnime atualizada.",
		params: [
			p("anilistId", "integer", "ID do AniList do anime.", true),
			p("title", "string", "Título do anime.", true),
			p("episodeNumber", "number", "Número do episódio atual.", true),
			p("malId", "integer", "ID do MyAnimeList."),
			p("poster", "string", "URL da capa. Vazio preserva a capa existente."),
			p("banner", "string", "URL do banner."),
			p("totalEpisodes", "integer", "Total de episódios da obra."),
			p("sourceId", "string", "ID da source de onde o episódio veio."),
			p("sourceEpisode", "string", "ID do episódio na source."),
			p("episodeTitle", "string", "Título do episódio."),
			p("currentTime", "number", "Posição em segundos."),
			p("duration", "number", "Duração em segundos."),
			p("positionMs", "integer", "Posição em milissegundos, com prioridade sobre currentTime."),
			p("durationMs", "integer", "Duração em milissegundos, com prioridade sobre duration."),
			p("completed", "boolean", "Força o episódio como concluído."),
		],
		returns: [
			r("LibraryAnime", "Registro atualizado com progresso, status e posição resultantes."),
		],
		example: `local anime = waluna.library.save_progress({
  anilistId = 154587,
  title = "Sousou no Frieren",
  poster = "https://example.invalid/frieren.jpg",
  totalEpisodes = 28,
  sourceId = "animefire",
  sourceEpisode = "154587:1",
  episodeNumber = 1,
  episodeTitle = "A aventura termina",
  currentTime = 1320,
  duration = 1440
})
waluna.log.info({ episodio = anime.currentEpisode, status = anime.status })`,
		usage:
			"Use no hook on_stream_progress ou em eventos periódicos do player para registrar a posição sem duplicar entradas de histórico a cada tick.",
		integration:
			"Corresponde a POST /library/progress e devolve apenas entry, sem o envelope ScrobbleResult usado internamente. O histórico alimenta GET /library/history e o próximo episódio aparece em continue_watching.",
		notes: "A regra de conclusão fica em should_scrobble, em core/src/infra/library/manager.rs.",
	}),
	lua({
		slug: "waluna-library-delete",
		kind: "função",
		module: "waluna.library",
		category: "Biblioteca",
		name: "waluna.library.delete",
		title: "Remover anime da biblioteca",
		signature: "waluna.library.delete(anilistId: integer): boolean",
		permission: "library:write",
		summary: "Exclui um registro da biblioteca do perfil ativo.",
		behavior:
			"Remove a linha correspondente ao AniList ID ou ID interno no perfil ativo e retorna true quando algo foi apagado ou false quando o ID não existe. Erros de banco viram erro de runtime.",
		params: [
			p("anilistId", "integer", "ID do AniList ou ID interno da entrada.", true),
		],
		returns: [
			r("boolean", "true se o registro foi removido, false se não existia."),
		],
		example: `local removido = waluna.library.delete(154587)
if removido then
  waluna.log.info({ evento = "removido", id = 154587 })
end`,
		usage:
			"Use em comandos de limpeza, ao desfazer uma sincronização incorreta ou para permitir que o usuário apague um item pela interface do plugin.",
		integration:
			"Equivale a DELETE /library/anime/:id. A remoção apaga a linha em library_entries; para limpar também o histórico, use os endpoints de manutenção da biblioteca.",
	}),
	lua({
		slug: "waluna-sources-list",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.list",
		title: "Listar todas as sources",
		signature: "waluna.sources.list(): array<SourceInfo>",
		permission: "sources:read",
		summary: "Devolve todos os metadados de sources registradas, habilitadas ou não.",
		behavior:
			"Retorna os SourceInfo carregados em memória, ordenados por priority crescente e depois por name. Cada objeto traz id, name, description, source_type, content_type, status, enabled, priority, flags de mídia e autenticação, endpoints, icon_url, country, language, version, runtime e file.",
		params: [],
		returns: [
			r("array<SourceInfo>", "Todas as sources registradas no gerenciador."),
		],
		example: `local sources = waluna.sources.list()
for _, source in ipairs(sources) do
  waluna.log.info({ id = source.id, habilitada = source.enabled, runtime = source.runtime })
end`,
		usage:
			"Use para montar seletores de source, checar quais scripts existem antes de chamar search ou detectar sources desabilitadas.",
		integration:
			"Espelha GET /sources. Os dados vêm do índice em sources/index.json e dos manifestos carregados; recarregue após editar arquivos com reload.",
	}),
	lua({
		slug: "waluna-sources-list-enabled",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.list_enabled",
		title: "Listar sources habilitadas",
		signature: "waluna.sources.list_enabled(): array<SourceInfo>",
		permission: "sources:read",
		summary: "Devolve apenas as sources com enabled igual a true.",
		behavior:
			"Chama a listagem ordenada por prioridade e nome e filtra somente os itens habilitados. É a mesma coleção que o app usa para buscas unificadas.",
		params: [],
		returns: [
			r("array<SourceInfo>", "Sources habilitadas em ordem de prioridade."),
		],
		example: `local ativas = waluna.sources.list_enabled()
waluna.log.info({ quantidade = #ativas })
if ativas[1] then
  waluna.log.info({ prioridade = ativas[1].priority, id = ativas[1].id })
end`,
		usage:
			"Use em buscas unificadas, listas de escolha ou para validar se alguma source está pronta antes de iniciar uma sincronização.",
		integration:
			"Equivale a GET /sources/enabled. A mesma ordenação por priority e name é usada por list e pela busca agregada.",
	}),
	lua({
		slug: "waluna-sources-get",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get",
		title: "Consultar metadados de uma source",
		signature: "waluna.sources.get(sourceId: string): SourceInfo | nil",
		permission: "sources:read",
		summary: "Procura os metadados de uma source pelo ID.",
		behavior:
			"Consulta o mapa em memória e devolve o SourceInfo correspondente ou nil quando o ID não está registrado. A busca é exata e diferencia maiúsculas de minúsculas.",
		params: [
			p("sourceId", "string", "ID da source conforme declarado no manifesto.", true),
		],
		returns: [
			r("SourceInfo | nil", "Metadados da source ou nil quando o ID não existe."),
		],
		example: `local source = waluna.sources.get("animefire")
if source then
  waluna.log.info({ nome = source.name, tem_auth = source.has_auth })
end`,
		usage:
			"Use para checar capacidades como has_auth, content_type e matching antes de decidir o fluxo de busca ou exibir detalhes na UI.",
		integration:
			"Corresponde a GET /sources/:id. Retorna nil em vez de 404 para IDs ausentes. Os campos seguem o struct SourceInfo em snake_case na conversão para Lua.",
	}),
	lua({
		slug: "waluna-sources-search",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.search",
		title: "Buscar animes em uma source",
		signature: "waluna.sources.search(sourceId: string, query: string, options?: { context?, limit? }): { source, query, count, data }",
		permission: "sources:read",
		summary: "Executa o método search do script QuickJS e devolve os resultados normalizados.",
		behavior:
			"Carrega a source, prepara o contexto de autenticação do perfil ativo, chama o runtime QuickJS e normaliza o retorno para SearchResult com id, title, url, poster, year, aliases, sourceId e raw. O resultado é empacotado em { source, query, count, data }. Se options.limit existir, trunca a lista depois de normalizar. Erros do runtime chegam como erro Lua somente com a mensagem.",
		params: [
			p("sourceId", "string", "ID da source registrada.", true),
			p("query", "string", "Texto de busca enviado ao método search da source.", true),
			p("options.context", "SourceContext", "Contexto opcional com profileId, anilistId, malId, titles, aliases, year, format, episode e season."),
			p("options.limit", "integer", "Limite máximo de itens retornados em data."),
		],
		returns: [
			r("string", "ID da source consultada.", "source"),
			r("string", "Texto de busca usado.", "query"),
			r("integer", "Quantidade de itens em data após aplicar limit.", "count"),
			r("array<SearchResult>", "Resultados normalizados da source.", "data"),
		],
		example: `local resposta = waluna.sources.search("animefire", "frieren", { limit = 5 })
for _, item in ipairs(resposta.data) do
  waluna.log.info({ titulo = item.title, url = item.url, ano = item.year })
end`,
		usage:
			"Use em comandos de busca, telas de vínculo manual entre anime e source ou fluxos de teste de uma source específica.",
		integration:
			"Equivale a POST /sources/:id/search com { query, context }. O SourceManager guarda cache de resultados por source, versão, query e contexto; erros de autenticação detectados no QuickJS viram auth_required e limpam a sessão salva.",
		notes: "limit é opcional e aplicado em memória depois da chamada ao runtime.",
	}),
	lua({
		slug: "waluna-sources-get-anime",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_anime",
		title: "Obter detalhes de um anime na source",
		signature: "waluna.sources.get_anime(sourceId: string, anime: any, options?: { context? }): any",
		permission: "sources:read",
		summary: "Chama o método getAnime do QuickJS com o objeto escolhido.",
		behavior:
			"Serializa o objeto anime para JSON, prepara o contexto com sessão e auth do perfil ativo e invoca getAnime no runtime da source. O retorno é o JSON bruto devolvido pelo script, sem normalização adicional, e pode ser um objeto de detalhes ou null.",
		params: [
			p("sourceId", "string", "ID da source registrada.", true),
			p("anime", "any", "Objeto do anime, normalmente o raw de um SearchResult ou o payload montado pelo plugin.", true),
			p("options.context", "SourceContext", "Contexto opcional de correspondência e perfil."),
		],
		returns: [
			r("any", "JSON bruto retornado pelo método getAnime da source."),
		],
		example: `local busca = waluna.sources.search("animefire", "frieren", { limit = 1 })
local item = busca.data[1]
if item then
  local detalhes = waluna.sources.get_anime("animefire", item.raw)
  if detalhes then
    waluna.log.info({ sinopse = detalhes.synopsis })
  end
end`,
		usage:
			"Use quando a source expõe metadados adicionais que não cabem em SearchResult, como sinopse, gêneros ou lista de episódios embutida.",
		integration:
			"Faz parte do mesmo fluxo de POST /sources/:id/info, que chama o método getInfo. getAnime devolve o valor bruto do script, então guarde ou inspecione o formato esperado pela source antes de consumir os campos.",
	}),
	lua({
		slug: "waluna-sources-get-episodes",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_episodes",
		title: "Listar episódios de um anime na source",
		signature: "waluna.sources.get_episodes(sourceId: string, anime: any, options?: { context? }): array<EpisodeResult>",
		permission: "sources:read",
		summary: "Invoca getEpisodes e normaliza a lista de episódios.",
		behavior:
			"Prepara o contexto com sessão do perfil ativo e chama getEpisodes no runtime. Aceita array de objetos, objeto com data, episodes ou results, ou mapa de número para URL. Normaliza cada item para EpisodeResult com id, number, title, url, season, poster, airDate e raw, ordena por number crescente e descarta itens sem número. Usa cache em memória e pode servir cache antigo se a source falhar depois de já ter respondido. Em auth_required limpa a sessão e propaga o erro.",
		params: [
			p("sourceId", "string", "ID da source registrada.", true),
			p("anime", "any", "Objeto do anime aceito pelo método getEpisodes da source.", true),
			p("options.context", "SourceContext", "Contexto opcional com perfil e dados de match."),
		],
		returns: [
			r("array<EpisodeResult>", "Episódios normalizados e ordenados por número."),
		],
		example: `local busca = waluna.sources.search("animefire", "frieren", { limit = 1 })
local item = busca.data[1]
if item then
  local episodios = waluna.sources.get_episodes("animefire", item.raw)
  waluna.log.info({ total = #episodios, primeiro = episodios[1].title })
end`,
		usage:
			"Use para montar seletores de episódio, salvar mapeamentos de episódio ou testar a fonte antes de pedir streams.",
		integration:
			"Equivale a POST /sources/:id/episodes. O cache é indexado por source, versão, payload do anime e contexto; episódios de um mesmo anime não repetem a chamada ao QuickJS enquanto o cache estiver válido.",
	}),
	lua({
		slug: "waluna-sources-get-streams",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_streams",
		title: "Resolver streams de um episódio",
		signature: "waluna.sources.get_streams(sourceId: string, episode: any, options?: { context? }): array<StreamResult>",
		permission: "sources:read",
		summary: "Invoca getStreams e devolve as opções de reprodução normalizadas.",
		behavior:
			"Chama getStreams no runtime com o episódio serializado e o contexto preparado. O retorno pode ser um objeto com qualities, um mapa de qualidade para URL ou uma lista de URLs e objetos. Normaliza para StreamResult com id, url, streamType, quality, resolution, title, headers, subtitles e raw; classifica URLs limpas e descarta URLs conhecidas como não reproduzíveis. Em auth_required limpa a sessão salva e propaga o erro.",
		params: [
			p("sourceId", "string", "ID da source registrada.", true),
			p("episode", "any", "Objeto do episódio, normalmente o raw de um EpisodeResult ou o payload montado pelo plugin.", true),
			p("options.context", "SourceContext", "Contexto opcional de perfil e correspondência."),
		],
		returns: [
			r("array<StreamResult>", "Streams normalizados com url, qualidade, headers e legendas quando presentes."),
		],
		example: `local episodios = waluna.sources.get_episodes("animefire", { id = "154587" })
local primeiro = episodios[1]
if primeiro then
  local streams = waluna.sources.get_streams("animefire", primeiro.raw)
  for _, stream in ipairs(streams) do
    waluna.log.info({ qualidade = stream.quality, url = stream.url })
  end
end`,
		usage:
			"Use em fluxos de reprodução alternativa, diagnóstico de qualidade ou quando o plugin precisar escolher uma URL de stream antes de abrir o player.",
		integration:
			"Espelha POST /sources/:id/streams. A URL devolvida pode ser direta ou passar pelo proxy de mídia do core; os headers normalizados servem para requisições autenticadas no player.",
	}),
	lua({
		slug: "waluna-sources-reload",
		kind: "função",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.reload",
		title: "Recarregar índice de sources",
		signature: "waluna.sources.reload(): array<SourceInfo>",
		permission: "sources:write",
		summary: "Relê manifestos e scripts do índice e devolve a lista atualizada.",
		behavior:
			"Reler o arquivo de índice de sources, valida cada manifesto e reconstrói o mapa de sources em memória. Scripts invalidados passam a usar novas versões e um ID pode ser removido ou adicionado. Retorna a coleção de SourceInfo recarregada ou lança erro quando o manifesto está inválido. Exige sources:write, diferente das consultas.",
		params: [],
		returns: [
			r("array<SourceInfo>", "Sources disponíveis após o reload, ordenadas por prioridade e nome."),
		],
		example: `waluna.sources.reload()
local ativas = waluna.sources.list_enabled()
waluna.log.info({ sources_ativas = #ativas })`,
		usage:
			"Use após editar index.json ou scripts em desenvolvimento, ou em um plugin de administração que atualiza fontes sem reiniciar o core.",
		integration:
			"Corresponde a POST /sources/reload. O índice fica em sources/index.json dentro do diretório de dados ou em core/bundled/sources/index.json no primeiro start do desktop.",
		notes: "Permissão de escrita porque altera o estado global de sources em memória.",
	}),
	lua({
		slug: "waluna-downloads-list",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.list",
		title: "Listar downloads ativos",
		signature: "waluna.downloads.list(): { count, data }",
		permission: "downloads:read",
		summary: "Devolve o envelope com todos os downloads rastreados pelo cliente torrent.",
		behavior:
			"Consulta o cliente librqbit em memória e empacota { count, data }. Cada DownloadInfo traz download_id, magnet_url, progress, status, downloaded, total, name, download_speed, upload_speed, uploaded_total, peers, peers_seen, peers_queued, peers_dead, estimated_seeders, estimated_leechers, age_secs e eta.",
		params: [],
		returns: [
			r("integer", "Quantidade de downloads na lista.", "count"),
			r("array<DownloadInfo>", "Itens ativos e em seed com métricas de transferência.", "data"),
		],
		example: `local resposta = waluna.downloads.list()
for _, download in ipairs(resposta.data) do
  waluna.log.info({ id = download.download_id, status = download.status, progresso = download.progress })
end`,
		usage:
			"Use em painéis de atividade, widgets de velocidade ou para localizar o download_id antes de pausar ou remover.",
		integration:
			"Espelha GET /torrent/list, cujo JSON traz downloads e count além de ok. O estado vem do cliente em core/src/infra/torrent/client.rs e é restaurado da sessão persistida ao iniciar.",
	}),
	lua({
		slug: "waluna-downloads-status",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.status",
		title: "Consultar progresso de um download",
		signature: "waluna.downloads.status(id: string): DownloadInfo",
		permission: "downloads:read",
		summary: "Retorna o estado atual de um download pelo ID.",
		behavior:
			"Normaliza o ID para minúsculas quando necessário e busca no mapa de downloads ativos. Atualiza a informação do torrent antes de responder e persiste o cache quando algo mudou. Lança erro quando o ID não está ativo ou não existe.",
		params: [
			p("id", "string", "ID do download, normalmente o info hash ou o valor devolvido por downloads.start.", true),
		],
		returns: [
			r("DownloadInfo", "Progresso, velocidades, pares, tamanhos e ETA do download."),
		],
		example: `local estado = waluna.downloads.status("0123456789abcdef0123456789abcdef01234567")
if estado.progress >= 1 then
  waluna.log.info({ pronto = estado.name, taxa = estado.download_speed })
end`,
		usage:
			"Use em polling de UI ou para anunciar a conclusão de um download sem carregar a lista inteira.",
		integration:
			"Corresponde a GET /torrent/status?id=<id>. downloads.start devolve downloadId no mesmo formato aceito aqui.",
	}),
	lua({
		slug: "waluna-downloads-start",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.start",
		title: "Iniciar download por magnet",
		signature: "waluna.downloads.start(payload: { magnet | url, selectFiles? }): { ok, downloadId, magnet }",
		permission: "downloads:control",
		summary: "Adiciona um magnet ao cliente torrent e devolve o ID criado.",
		behavior:
			"Lê magnet ou, na falta dele, url; remove espaços das pontas e exige string não vazia. selectFiles ou select_files igual a true inicia o download com seleção vazia de arquivos para a UI escolher depois; o padrão false baixa todos os arquivos. Gera downloadId pelo info hash do magnet, registra o torrent e inicia o monitoramento de progresso. Retorna { ok: true, downloadId, magnet }.",
		params: [
			p("payload.magnet", "string", "Link magnet:? a baixar.", true),
			p("payload.url", "string", "Alternativa a magnet quando o link vem nessa chave."),
			p("payload.selectFiles", "boolean", "Quando true, inicia aguardando seleção de arquivos. Também aceita select_files."),
		],
		returns: [
			r("boolean", "Sempre true quando o torrent é aceito.", "ok"),
			r("string", "ID do download criado, derivado do info hash.", "downloadId"),
			r("string", "Magnet normalizado com trim.", "magnet"),
		],
		example: `local inicio = waluna.downloads.start({
  magnet = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
  selectFiles = false
})
waluna.log.info({ download = inicio.downloadId })`,
		usage:
			"Use ao receber um stream do tipo torrent de uma source ou em um comando de download manual da UI do plugin.",
		integration:
			"Equivale a POST /torrent/start. O cliente librqbit adiciona trackers públicos e UPnP, inicia DHT e tenta criar regra de firewall no Windows. Para bibliotecas torrent, o HTTP também aceita only_files para baixar somente arquivos escolhidos.",
		notes: "Erro download magnet is required quando nem magnet nem url têm texto.",
	}),
	lua({
		slug: "waluna-downloads-pause",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.pause",
		title: "Pausar download",
		signature: "waluna.downloads.pause(id: string): boolean",
		permission: "downloads:control",
		summary: "Pausa um torrent ativo pelo ID.",
		behavior:
			"Resolve o torrent pelo download_id, info hash ou ID numérico e chama pause na sessão librqbit. Retorna true quando a operação conclui; erro de resolução ou da sessão vira erro de runtime.",
		params: [
			p("id", "string", "ID do download ou identificador aceito pela sessão.", true),
		],
		returns: [
			r("boolean", "true quando o torrent foi pausado."),
		],
		example: `local pausado = waluna.downloads.pause("0123456789abcdef0123456789abcdef01234567")
waluna.log.info({ pausado = pausado })`,
		usage:
			"Use em botões de pausa da fila de downloads ou quando a rede estiver saturada e o plugin precisar priorizar streaming.",
		integration:
			"Corresponde a POST /torrents/:id/pause, cuja resposta traz { ok: true, downloadId }. Ao pausar, peers e velocidades ficam zerados até resume.",
	}),
	lua({
		slug: "waluna-downloads-resume",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.resume",
		title: "Retomar download",
		signature: "waluna.downloads.resume(id: string): boolean",
		permission: "downloads:control",
		summary: "Retoma um torrent pausado pelo ID.",
		behavior:
			"Resolve o torrent e remove a pausa na sessão librqbit. Retorna true em sucesso e lança erro quando o ID não existe ou a sessão rejeita a operação.",
		params: [
			p("id", "string", "ID do download ou identificador aceito pela sessão.", true),
		],
		returns: [
			r("boolean", "true quando o torrent foi retomado."),
		],
		example: `local retomado = waluna.downloads.resume("0123456789abcdef0123456789abcdef01234567")
waluna.log.info({ retomado = retomado })`,
		usage:
			"Use depois de pausas temporárias ou para retomar downloads restaurados de uma sessão anterior.",
		integration:
			"Corresponde a POST /torrents/:id/start. Se o torrent foi restaurado da sessão persistida, o ID pode ser o info hash exibido em downloads.list.",
	}),
	lua({
		slug: "waluna-downloads-remove",
		kind: "função",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.remove",
		title: "Remover download",
		signature: "waluna.downloads.remove(id: string, trash?: boolean): boolean",
		permission: "downloads:control",
		summary: "Para e remove o torrent, opcionalmente apagando os arquivos baixados.",
		behavior:
			"Chama stop_download no cliente. O cliente tenta resolver o identificador como ID numérico, depois como hash ou identificador direto e por fim pelo nome do torrent na sessão, removendo o estado ativo e limpezas pendentes. trash true descarta os arquivos de mídia baixados; false preserva. Retorna true em sucesso e lança erro quando nada é encontrado.",
		params: [
			p("id", "string", "ID do download, hash ou nome do torrent.", true),
			p("trash", "boolean", "Quando true, remove os arquivos baixados. Padrão false."),
		],
		returns: [
			r("boolean", "true quando o download foi encerrado."),
		],
		example: `local removido = waluna.downloads.remove("0123456789abcdef0123456789abcdef01234567", true)
waluna.log.info({ removido = removido })`,
		usage:
			"Use em botões de remoção da fila ou para limpar downloads concluídos que o usuário não quer manter no disco.",
		integration:
			"Corresponde a POST /torrent/stop com { id, trash }. Também limpa o cache de pré-buffer de streaming e notifica o hub WebSocket sobre a remoção enquanto o cliente estiver ativo.",
		notes: "Trash é opcional e assume false quando omitido.",
	}),
	lua({
		slug: "waluna-settings-get",
		kind: "função",
		module: "waluna.settings",
		category: "Configurações",
		name: "waluna.settings.get",
		title: "Ler configuração por caminho",
		signature: "waluna.settings.get(path?: string): any",
		permission: "settings:read",
		summary: "Lê um valor de configuração usando caminho com pontos ou o objeto inteiro.",
		behavior:
			"Carrega as configurações mesclando os padrões do app com o valor persistido na chave waluna_settings_v2. Sem argumento devolve o objeto inteiro. Com path, percorre os segmentos separados por ponto e devolve o valor encontrado ou null quando algum segmento não existe.",
		params: [
			p("path", "string", "Caminho pontuado, como content.preferredAudio ou playback.autoplay."),
		],
		returns: [
			r("any", "Valor no caminho informado, o objeto completo ou null quando ausente."),
		],
		example: `local audio = waluna.settings.get("content.preferredAudio")
local autoplay = waluna.settings.get("playback.autoplay")
waluna.log.info({ audio = audio, autoplay = autoplay })`,
		usage:
			"Use para reagir a preferências do usuário antes de montar URLs, escolher trilha de áudio ou decidir se um player deve iniciar automaticamente.",
		integration:
			"Compartilha a mesma linha da tabela settings usada por GET /app/settings. Os padrões incluem content.hideAdultContent, content.preferredAudio, content.enableStreaming, playback.autoplay, playback.trailerPreviews e torrent.provider.",
	}),
	lua({
		slug: "waluna-settings-all",
		kind: "função",
		module: "waluna.settings",
		category: "Configurações",
		name: "waluna.settings.all",
		title: "Ler todas as configurações",
		signature: "waluna.settings.all(): object",
		permission: "settings:read",
		summary: "Devolve o objeto completo de configurações efetivas.",
		behavior:
			"Carrega os padrões e aplica o JSON persistido em waluna_settings_v2. O retorno é um objeto Lua com todas as seções content, playback e torrent.",
		params: [],
		returns: [
			r("object", "Objeto completo de configurações efetivas."),
		],
		example: `local config = waluna.settings.all()
waluna.log.info({ audio = config.content.preferredAudio, autoplay = config.playback.autoplay })`,
		usage:
			"Use quando o plugin precisa inspecionar várias seções de uma vez, como uma tela de diagnóstico ou um comando que exporta a configuração atual.",
		integration:
			"Equivale a chamar get sem path. O formato acompanha o retorno de GET /app/settings e as mesmas chaves usadas pelo frontend.",
	}),
	lua({
		slug: "waluna-settings-patch",
		kind: "função",
		module: "waluna.settings",
		category: "Configurações",
		name: "waluna.settings.patch",
		title: "Mesclar configurações",
		signature: "waluna.settings.patch(payload: object): object",
		permission: "settings:write",
		summary: "Faz merge profundo do patch sobre as configurações e persiste o resultado.",
		behavior:
			"Carrega as configurações atuais, aplica deep_merge recursivo nos objetos e substitui valores primitivos ou arrays, grava o JSON em waluna_settings_v2 e devolve o objeto completo resultante. Diferente do HTTP PATCH /app/settings, o binding Lua não limita as chaves a content e playback.",
		params: [
			p("payload", "object", "Objeto parcial a mesclar nas configurações atuais.", true),
		],
		returns: [
			r("object", "Configuração completa após o merge e a persistência."),
		],
		example: `local config = waluna.settings.patch({
  playback = { autoplay = false },
  content = { preferredAudio = "dub" }
})
waluna.log.info({ autoplay = config.playback.autoplay })`,
		usage:
			"Use em telas de preferências do plugin ou para ajustar configurações em lote quando várias chaves mudam juntas.",
		integration:
			"O resultado fica visível para GET /app/settings e para outros plugins na próxima leitura. Como não há whitelist no runtime Lua, valide os tipos e valores antes de chamar patch.",
		notes: "Erro de serialização ou de escrita no SQLite vira erro de runtime.",
	}),
	lua({
		slug: "waluna-settings-set",
		kind: "função",
		module: "waluna.settings",
		category: "Configurações",
		name: "waluna.settings.set",
		title: "Definir valor em caminho",
		signature: "waluna.settings.set(path: string, value: any): object",
		permission: "settings:write",
		summary: "Grava um único valor em caminho pontuado.",
		behavior:
			"Divide path por pontos, ignora segmentos vazios e exige ao menos um segmento válido. Cria objetos intermediários quando faltam e substitui o segmento final pelo valor informado. Se um nível intermediário não for objeto, ele é substituído por um objeto vazio. Persiste e devolve o objeto completo atualizado.",
		params: [
			p("path", "string", "Caminho pontuado da chave a definir.", true),
			p("value", "any", "Novo valor JSON serializável.", true),
		],
		returns: [
			r("object", "Configuração completa após a gravação."),
		],
		example: `local config = waluna.settings.set("playback.trailerPreviews", false)
waluna.log.info({ trailers = config.playback.trailerPreviews })`,
		usage:
			"Use para alternar uma preferência específica sem montar o objeto aninhado inteiro.",
		integration:
			"Equivale a um patch em um único caminho. Caminho vazio lança settings path is required; um segmento intermediário que não seja objeto é recriado como objeto.",
		notes: "A gravação persiste o JSON completo em waluna_settings_v2 na tabela settings do SQLite.",
	}),
	lua({
		slug: "waluna-profiles-list",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.list",
		title: "Listar perfis",
		signature: "waluna.profiles.list(): array<UserProfile>",
		permission: "profiles:read",
		summary: "Devolve todos os perfis cadastrados em ordem de criação.",
		behavior:
			"Consulta a tabela profiles ordenando por created_at crescente e converte cada linha para UserProfile com id, name, avatar, accentColor, createdAt, updatedAt, preferences e playback. Em erro de consulta devolve lista vazia.",
		params: [],
		returns: [
			r("array<UserProfile>", "Perfis cadastrados, incluindo o perfil default."),
		],
		example: `local perfis = waluna.profiles.list()
for _, perfil in ipairs(perfis) do
  waluna.log.info({ id = perfil.id, nome = perfil.name, avatar = perfil.avatar })
end`,
		usage:
			"Use para montar seletores de perfil, exibir quem está ativo ou escolher um ID antes de chamar activate.",
		integration:
			"Espelha GET /profiles, que também devolve activeProfileId e isFirstEntry. Os dados ficam na tabela profiles de <data_dir>/data/waluna.db.",
	}),
	lua({
		slug: "waluna-profiles-get-active",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.get_active",
		title: "Obter perfil ativo",
		signature: "waluna.profiles.get_active(): UserProfile | nil",
		permission: "profiles:read",
		summary: "Devolve o perfil atualmente selecionado ou nil se ausente.",
		behavior:
			"Lê o active_profile_id em memória, busca a linha correspondente e devolve o UserProfile. Se o perfil ativo não existir mais no banco, devolve nil.",
		params: [],
		returns: [
			r("UserProfile | nil", "Perfil ativo ou nil quando o registro não é encontrado."),
		],
		example: `local ativo = waluna.profiles.get_active()
if ativo then
  waluna.log.info({ perfil = ativo.name, idioma = ativo.preferences.language })
end`,
		usage:
			"Use para descobrir o perfil atual antes de consultar biblioteca, preferências de playback ou exibir o ícone de avatar na sua própria UI.",
		integration:
			"Corresponde a GET /profiles/active, que responde 404 quando não há perfil ativo. A troca feita com activate reflete imediatamente na próxima chamada.",
	}),
	lua({
		slug: "waluna-profiles-create",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.create",
		title: "Criar perfil",
		signature: "waluna.profiles.create(payload: CreateProfileRequest): UserProfile",
		permission: "profiles:write",
		summary: "Cadastra um novo perfil com nome, avatar e preferências opcionais.",
		behavior:
			"Valida o nome trimado com 1 a 32 caracteres, gera um ID único a partir do nome em minúsculas com letras, números, hífen e underscore limitado a 16 caracteres e adiciona sufixo numérico quando o ID já existe. Se accentColor não for enviado, escolhe a primeira cor da paleta ainda não usada. Preferências e playback ausentes usam os padrões do app. Retorna o UserProfile gravado.",
		params: [
			p("payload.name", "string", "Nome do perfil, de 1 a 32 caracteres.", true),
			p("payload.avatar", "string", "ID ou URL do avatar."),
			p("payload.accentColor", "string", "Cor de destaque em oklch ou CSS."),
			p("payload.preferences", "ProfilePreferences", "Idioma, legendas, áudio, autoplay, skipIntro e matureContent."),
			p("payload.playback", "ProfilePlayback", "Qualidade, player e estilo de legenda preferidos."),
		],
		returns: [
			r("UserProfile", "Perfil criado com id, timestamps e padrões aplicados."),
		],
		example: `local perfil = waluna.profiles.create({
  name = "Maratona",
  avatar = "waluna://avatar/default",
  preferences = { language = "pt-BR", autoplay = true, skipIntro = true }
})
waluna.log.info({ criado = perfil.id, cor = perfil.accentColor })`,
		usage:
			"Use em fluxos de onboarding ou quando um plugin de perfil compartilhado precisa provisionar um perfil para um convidado.",
		integration:
			"Equivale a POST /profiles. O perfil criado não vira ativo automaticamente; chame activate com o id retornado. Nomes vazios ou com mais de 32 caracteres lançam erro.",
		notes: "O request é convertido com lua.from_value e aceita as chaves camelCase de CreateProfileRequest.",
	}),
	lua({
		slug: "waluna-profiles-update",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.update",
		title: "Atualizar perfil",
		signature: "waluna.profiles.update(id: string, payload: UpdateProfileRequest): UserProfile",
		permission: "profiles:write",
		summary: "Aplica alterações parciais a um perfil existente.",
		behavior:
			"Busca o perfil pelo ID e atualiza apenas os campos presentes no payload. name é validado com a mesma regra de 1 a 32 caracteres. Para limpar avatar ou accentColor, envie null explicitamente na chave. preferences e playback, quando presentes, substituem o objeto inteiro. Atualiza updatedAt e persiste. Lança erro se o perfil não existir.",
		params: [
			p("id", "string", "ID do perfil a atualizar.", true),
			p("payload.name", "string", "Novo nome do perfil."),
			p("payload.avatar", "string | null", "Novo avatar ou null para limpar."),
			p("payload.accentColor", "string | null", "Nova cor de destaque ou null para limpar."),
			p("payload.preferences", "ProfilePreferences", "Novo objeto completo de preferências."),
			p("payload.playback", "ProfilePlayback", "Novo objeto completo de playback."),
		],
		returns: [
			r("UserProfile", "Perfil atualizado com updatedAt renovado."),
		],
		example: `local perfil = waluna.profiles.update("maratona", {
  name = "Sessão de domingo",
  accentColor = "oklch(0.72 0.14 252)"
})
waluna.log.info({ id = perfil.id, nome = perfil.name })`,
		usage:
			"Use em telas de edição de perfil ou para sincronizar preferências de idioma e reprodução com ajustes externos.",
		integration:
			"Corresponde a PATCH /profiles/:id. Envie o objeto preferences ou playback completo quando quiser mudá-lo, pois não há merge interno desses subobjetos.",
		notes: "Erro invalid profile update payload: <detalhe> quando o payload não casa com UpdateProfileRequest.",
	}),
	lua({
		slug: "waluna-profiles-activate",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.activate",
		title: "Ativar perfil",
		signature: "waluna.profiles.activate(id: string): UserProfile",
		permission: "profiles:write",
		summary: "Define o perfil informado como ativo e persiste a escolha.",
		behavior:
			"Confirma que o perfil existe, troca o ID ativo em memória e grava active_profile_id na tabela settings. Retorna o UserProfile ativado. A partir daí, biblioteca, sessões de source e consultas ao perfil passam a usar esse ID.",
		params: [
			p("id", "string", "ID do perfil a ativar.", true),
		],
		returns: [
			r("UserProfile", "Perfil que passou a ser o ativo."),
		],
		example: `local perfil = waluna.profiles.activate("maratona")
waluna.log.info({ ativo = perfil.name, id = perfil.id })`,
		usage:
			"Use em troca rápida de perfil, perfis por criança ou perfis separados para testes e uso diário.",
		integration:
			"Equivale a POST /profiles/:id/activate. A preferência sobrevive a reinícios via chave active_profile_id e também é usada para resolver sessões de source e biblioteca.",
	}),
	lua({
		slug: "waluna-profiles-delete",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.delete",
		title: "Excluir perfil",
		signature: "waluna.profiles.delete(id: string): boolean",
		permission: "profiles:write",
		summary: "Remove um perfil, impedindo a exclusão do perfil default.",
		behavior:
			"Rejeita id igual a default com o erro Cannot delete default profile. Remove a linha do perfil e retorna true quando havia registro ou false quando o ID não existia. Se o perfil removido era o ativo, escolhe o perfil mais antigo restante e atualiza active_profile_id; se não sobrar nenhum, volta o ativo para default.",
		params: [
			p("id", "string", "ID do perfil a excluir.", true),
		],
		returns: [
			r("boolean", "true se o perfil existia e foi removido, false se não existia."),
		],
		example: `local removido = waluna.profiles.delete("convidado")
if removido then
  local ativo = waluna.profiles.get_active()
  waluna.log.info({ ativo = ativo and ativo.id or "default" })
end`,
		usage:
			"Use em telas de gerenciamento de perfis ou em rotinas de limpeza de perfis temporários criados por plugins.",
		integration:
			"Corresponde a DELETE /profiles/:id. Perfis são removidos de profiles, mas os dados de biblioteca e histórico ligados ao ID continuam no banco e voltam a aparecer se um perfil com o mesmo ID for recriado.",
		notes: "Excluir default lança erro de runtime, não retorna false.",
	}),
	lua({
		slug: "waluna-profiles-register-avatar-manifest",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.register_avatar_manifest",
		title: "Registrar manifesto de avatares",
		signature: "waluna.profiles.register_avatar_manifest(file?: string): integer",
		permission: "profiles:avatars",
		summary: "Lê um JSON de avatares dentro da pasta do plugin e registra os grupos.",
		behavior:
			"Usa file ou avatars.json como padrão, valida que o caminho é relativo e permanece dentro da pasta do plugin, lê e faz parsing do JSON. Aceita tanto uma lista de grupos, um objeto { groups: [...] } ou o conteúdo tratado como grupos. Normaliza títulos e avatares, preenche sourcePlugin com o ID do plugin, remove grupos sem título ou sem avatares e substitui os grupos anteriores do plugin no registry. Retorna o total de avatares registrados.",
		params: [
			p("file", "string", "Caminho relativo do manifesto dentro da pasta do plugin. Padrão avatars.json."),
		],
		returns: [
			r("integer", "Quantidade total de avatares válidos registrados pelo plugin."),
		],
		example: `local total = waluna.profiles.register_avatar_manifest("avatars.json")
waluna.log.info({ avatares = total })`,
		usage:
			"Use no on_app_start de plugins de tema ou pacote de avatares para disponibilizar opções personalizadas na seleção de perfil.",
		integration:
			"Os grupos registrados aparecem em GET /profiles/avatars e em list_avatar_groups. O registry vive em memória e é limpo quando o plugin é descarregado; assets de avatar referenciados como avatars/arquivo.png são reescritos para /plugins/<id>/avatars/arquivo.png.",
		notes: "Caminhos absolutos ou com .. são rejeitados com avatar manifest must be a file inside the plugin directory.",
	}),
	lua({
		slug: "waluna-profiles-register-avatar-pack",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.register_avatar_pack",
		title: "Registrar pacote de avatares",
		signature: "waluna.profiles.register_avatar_pack(file?: string): integer",
		permission: "profiles:avatars",
		summary: "Alias de register_avatar_manifest para pacotes de avatares.",
		behavior:
			"Aponta para a mesma função de register_avatar_manifest: lê file ou avatars.json na pasta do plugin, valida o manifesto, normaliza os grupos e devolve a contagem de avatares registrados.",
		params: [
			p("file", "string", "Caminho relativo do manifesto dentro da pasta do plugin. Padrão avatars.json."),
		],
		returns: [
			r("integer", "Quantidade total de avatares válidos registrados pelo plugin."),
		],
		example: `local total = waluna.profiles.register_avatar_pack("avatares/pack.json")
waluna.log.info({ registrados = total })`,
		usage:
			"Use quando o plugin organizar os arquivos como um pacote de avatares e o nome register_avatar_pack fizer mais sentido no código.",
		integration:
			"É a mesma closure de register_avatar_manifest, exposta com outro nome em waluna.profiles. Não há diferença de permissão, validação ou armazenamento.",
		notes: "Alias registrado em core/src/plugins/lua_runtime/data_api.rs.",
		aliases: ["waluna.profiles.register_avatar_manifest"],
	}),
	lua({
		slug: "waluna-profiles-register-avatar-groups",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.register_avatar_groups",
		title: "Registrar grupos de avatares em memória",
		signature: "waluna.profiles.register_avatar_groups(payload: object | array): integer",
		permission: "profiles:avatars",
		summary: "Registra grupos de avatares a partir de uma tabela Lua já montada.",
		behavior:
			"Converte payload para JSON e aceita um array de grupos, um objeto com a chave groups ou um único grupo. Cada grupo precisa de title e avatars; cada avatar precisa de id, name e accent, com sourcePlugin preenchido automaticamente. O payload substitui os grupos anteriormente registrados por este plugin. Retorna o total de avatares válidos.",
		params: [
			p("payload", "object | array", "Grupo único, lista de grupos ou objeto { groups = { ... } }.", true),
			p("payload.title", "string", "Título do grupo.", true),
			p("payload.avatars", "array<{ id, name, accent }>", "Avatares do grupo; id e name são obrigatórios, accent tem padrão oklch(0.74 0.13 32).", true),
		],
		returns: [
			r("integer", "Quantidade total de avatares válidos registrados."),
		],
		example: `local total = waluna.profiles.register_avatar_groups({
  title = "Clássicos",
  avatars = {
    { id = "avatars/estrela.svg", name = "Estrela", accent = "oklch(0.74 0.13 32)" },
    { id = "avatars/lua.svg", name = "Lua", accent = "oklch(0.72 0.14 252)" }
  }
})
waluna.log.info({ avatares = total })`,
		usage:
			"Use quando os grupos de avatar forem gerados dinamicamente pelo plugin, sem depender de um arquivo JSON estático.",
		integration:
			"Alimenta o mesmo registry de register_avatar_manifest e aparece em list_avatar_groups e GET /profiles/avatars. IDs com prefixo avatars/ são convertidos para /plugins/<id>/avatars/<arquivo>; URLs absolutas e waluna:// são preservadas.",
		notes: "Payload inválido lança invalid avatar groups: <detalhe> ou invalid avatar group: <detalhe>.",
	}),
	lua({
		slug: "waluna-profiles-list-avatar-groups",
		kind: "função",
		module: "waluna.profiles",
		category: "Perfis",
		name: "waluna.profiles.list_avatar_groups",
		title: "Listar grupos de avatares registrados",
		signature: "waluna.profiles.list_avatar_groups(): array<ProfileAvatarGroup>",
		permission: "profiles:read ou profiles:avatars",
		summary: "Devolve todos os grupos de avatares fornecidos por plugins.",
		behavior:
			"Percorre o registry em memória ordenando por ID de plugin e concatena os grupos de cada plugin. Cada grupo traz title, avatars e sourcePlugin. Exige profiles:read ou profiles:avatars; sem nenhuma das duas permissões lança missing plugin permission 'profiles:read'.",
		params: [],
		returns: [
			r("array<ProfileAvatarGroup>", "Grupos de avatares de todos os plugins carregados."),
		],
		example: `local grupos = waluna.profiles.list_avatar_groups()
for _, grupo in ipairs(grupos) do
  waluna.log.info({ titulo = grupo.title, origem = grupo.sourcePlugin, total = #grupo.avatars })
end`,
		usage:
			"Use para validar se o seu pacote de avatares foi registrado, montar uma galeria própria ou escolher um avatar antes de criar um perfil.",
		integration:
			"Espelha GET /profiles/avatars. O registry só mantém grupos de plugins carregados na sessão atual; os avatares são servidos pela rota /plugins/:id/avatars/*path.",
		notes: "A checagem de permissão aceita profiles:read ou profiles:avatars, mas reporta profiles:read na mensagem de erro.",
	}),
];
