import { lua, p, r, type ApiEntry } from "./api-types";

export const luaRuntimeEntries: ApiEntry[] = [
	lua({
		slug: "waluna-plugin",
		kind: "tabela",
		module: "waluna.plugin",
		category: "Metadados",
		name: "waluna.plugin",
		title: "Identidade do plugin",
		signature: "waluna.plugin: { id, name, version }",
		permission: "Nenhuma (sempre disponível)",
		summary: "Tabela somente leitura com os dados básicos do plugin carregado.",
		behavior:
			"O runtime preenche a tabela com id, name e version vindos de plugin.json. Os namespaces que exigem permissão continuam expostos como proxies que lançam missing plugin permission '<perm>' quando chamados sem a permissão correspondente.",
		params: [],
		returns: [
			r("string", "ID do plugin definido em plugin.json.", "id"),
			r("string", "Nome de exibição do plugin.", "name"),
			r("string", "Versão semântica declarada no manifesto.", "version"),
		],
		example: `local plugin = waluna.plugin
local identificador = plugin.id
local versao = plugin.version`,
		usage:
			"Use para montar IDs de slot, chaves de storage ou mensagens de log sem repetir strings do manifesto.",
		integration:
			"Fica disponível antes de qualquer hook ser chamado e não aparece no arquivo de log nem no storage. O ID também nomeia a pasta em plugin-storage e o arquivo em logs/plugins.",
	}),
	lua({
		slug: "waluna-log-debug",
		kind: "função",
		module: "waluna.log",
		category: "Metadados",
		name: "waluna.log.debug",
		title: "Registrar log de depuração",
		signature: "waluna.log.debug(value: any): nil",
		permission: "log:write",
		summary: "Grava uma linha de nível DEBUG no log do plugin.",
		behavior:
			"O valor recebido é convertido para JSON e anexado como linha no arquivo do plugin. Valores que não podem ser serializados viram o objeto de fallback com a chave message. O arquivo é compactado automaticamente ao passar do limite configurado, 256 KiB por padrão.",
		params: [p("value", "any", "Valor Lua convertido para JSON e gravado na linha.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.log.debug({ etapa = "busca", tentativa = 1 })`,
		usage:
			"Bom para detalhes temporários de fluxo, como o payload recebido ou o resultado de uma chamada antes de normalizar dados.",
		integration:
			"Aparece no log do plugin em logs/plugins/<plugin_id>.log e na rota GET /plugins/:id/logs. O nível DEBUG fica visível no app quando a visualização de logs do plugin está aberta.",
	}),
	lua({
		slug: "waluna-log-info",
		kind: "função",
		module: "waluna.log",
		category: "Metadados",
		name: "waluna.log.info",
		title: "Registrar log informativo",
		signature: "waluna.log.info(value: any): nil",
		permission: "log:write",
		summary: "Grava uma linha de nível INFO no log do plugin.",
		behavior:
			"Converte o valor para JSON e anexa ao log do plugin com o timestamp atual. É o nível usado pelos exemplos de inicialização e de ciclo de vida.",
		params: [p("value", "any", "Valor Lua convertido para JSON e gravado na linha.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.log.info({ evento = "plugin_carregado", versao = waluna.plugin.version })`,
		usage:
			"Use em on_app_start, on_settings_change e em transições importantes de estado para facilitar o diagnóstico pelo log.",
		integration:
			"A linha entra em logs/plugins/<plugin_id>.log e pode ser lida pela bancada em GET /plugins/:id/logs. Mantém o mesmo formato JSON por linha do storage.",
	}),
	lua({
		slug: "waluna-log-warn",
		kind: "função",
		module: "waluna.log",
		category: "Metadados",
		name: "waluna.log.warn",
		title: "Registrar log de aviso",
		signature: "waluna.log.warn(value: any): nil",
		permission: "log:write",
		summary: "Grava uma linha de nível WARN no log do plugin.",
		behavior:
			"Serializa o valor em JSON e anexa ao log do plugin. Use quando uma condição inesperada foi contornada sem interromper o hook.",
		params: [p("value", "any", "Valor Lua convertido para JSON e gravado na linha.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.log.warn({ etapa = "sync", motivo = "resposta vazia" })`,
		usage:
			"Indicado para dados ausentes, respostas HTTP não ideais ou fallbacks aplicados durante a execução.",
		integration:
			"Fica no mesmo arquivo logs/plugins/<plugin_id>.log que os demais níveis e é exposto por GET /plugins/:id/logs filtrado por linhas.",
	}),
	lua({
		slug: "waluna-log-error",
		kind: "função",
		module: "waluna.log",
		category: "Metadados",
		name: "waluna.log.error",
		title: "Registrar log de erro",
		signature: "waluna.log.error(value: any): nil",
		permission: "log:write",
		summary: "Grava uma linha de nível ERROR no log do plugin.",
		behavior:
			"Serializa o valor em JSON e anexa ao log do plugin. Diferente de lançar um erro, apenas registra a falha e deixa o hook continuar ou retornar normalmente.",
		params: [p("value", "any", "Valor Lua convertido para JSON e gravado na linha.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.log.error({ etapa = "player", erro = "faixa de áudio ausente" })`,
		usage:
			"Use ao capturar falhas de integrações ou validações que precisam ficar registradas sem derrubar a inicialização do plugin.",
		integration:
			"O conteúdo vai para logs/plugins/<plugin_id>.log e aparece em GET /plugins/:id/logs. Falhas não tratadas no próprio runtime também geram linhas no mesmo arquivo.",
	}),
	lua({
		slug: "waluna-time-now",
		kind: "função",
		module: "waluna.time",
		category: "Metadados",
		name: "waluna.time.now",
		title: "Hora atual em segundos Unix",
		signature: "waluna.time.now(): integer",
		permission: "time:read",
		summary: "Retorna o timestamp atual em segundos desde 1970 em UTC.",
		behavior:
			"Lê o relógio do sistema no instante da chamada e devolve um inteiro em segundos Unix, sem milissegundos.",
		params: [],
		returns: [r("integer", "Timestamp Unix em segundos.")],
		example: `local agora = waluna.time.now()
waluna.storage.set("ultimo_acesso", agora)`,
		usage:
			"Use para carimbar sessões, medir intervalos simples e preencher startTimestamp de atividades do Discord RPC.",
		integration:
			"Combina com os timestamps createdAt dos eventos de UI e com os campos updatedAt e createdAt da biblioteca e das schedules.",
	}),
	lua({
		slug: "waluna-storage-get",
		kind: "função",
		module: "waluna.storage",
		category: "Metadados",
		name: "waluna.storage.get",
		title: "Ler valor do storage do plugin",
		signature: "waluna.storage.get(key: string): any",
		permission: "storage:read",
		summary: "Lê um valor JSON persistido no storage privado do plugin.",
		behavior:
			"A chave é sanitizada e vira o arquivo <storage_dir>/<chave>.json. Apenas caracteres A-Z, a-z, 0-9, hífen, underscore e ponto são mantidos; o restante vira underscore. Chaves vazias ou formadas por pontos e sequências de dois pontos são rejeitadas. Arquivo ausente ou JSON inválido retorna nil.",
		params: [p("key", "string", "Chave do valor no storage do plugin.", true)],
		returns: [r("any | nil", "Valor JSON convertido para Lua ou nil quando a chave ainda não existe.")],
		example: `local estado = waluna.storage.get("session") or { count = 0 }
local total = estado.count`,
		usage:
			"Use para manter estado entre execuções de hooks, como contadores, preferências locais e marcadores de sincronização.",
		integration:
			"Os arquivos ficam em plugin-storage/<plugin_id>/ e aparecem em GET /plugins/:id/storage. O storage é separado de plugin.json e não é servido como asset estático.",
	}),
	lua({
		slug: "waluna-storage-set",
		kind: "função",
		module: "waluna.storage",
		category: "Metadados",
		name: "waluna.storage.set",
		title: "Gravar valor no storage do plugin",
		signature: "waluna.storage.set(key: string, value: any): nil",
		permission: "storage:write",
		summary: "Persiste um valor JSON no storage privado do plugin.",
		behavior:
			"Converte o valor para JSON, cria o diretório do plugin em storage se necessário e grava <storage_dir>/<chave>.json. A mesma sanitização de chave de storage.get é aplicada.",
		params: [
			p("key", "string", "Chave do arquivo JSON dentro do storage do plugin.", true),
			p("value", "any", "Valor Lua serializável em JSON.", true),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.storage.set("session", {
  count = 2,
  lastKey = "154587:1",
  updatedAt = waluna.time.now()
})`,
		usage:
			"Grave dados pequenos e serializáveis. Para dados grandes ou binários use waluna.assets.write_bytes dentro da pasta do plugin.",
		integration:
			"O arquivo aparece em plugin-storage/<plugin_id>/<chave>.json e pode ser conferido em GET /plugins/:id/storage. Escritas no hook on_plugin_disabled continuam disponíveis até o fim da chamada.",
	}),
	lua({
		slug: "waluna-ui-toast",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.toast",
		title: "Exibir toast no app",
		signature: "waluna.ui.toast(options: ToastOptions): { id, createdAt }",
		permission: "ui:toast",
		summary: "Publica um toast na interface e devolve os dados do evento criado.",
		behavior:
			"Exige message string não vazia? A chave message é obrigatória e precisa ser string. title é opcional. kind aceita info, success, warning ou error; qualquer outro valor cai em info. durationMs ou duration_ms define a duração em milissegundos; o padrão é 4000. O payload é validado contra o limite de bytes do barramento de eventos e o evento ui.toast é publicado.",
		params: [
			p("message", "string", "Texto principal do toast.", true),
			p("title", "string", "Título opcional exibido acima da mensagem."),
			p("kind", "info | success | warning | error", "Estilo visual do toast. Valor inválido vira info."),
			p("durationMs | duration_ms", "integer", "Duração em milissegundos. Padrão 4000."),
		],
		returns: [
			r("string", "ID do evento de toast publicado.", "id"),
			r("integer", "Timestamp Unix em milissegundos da criação do evento.", "createdAt"),
		],
		example: `waluna.ui.toast({
  title = "Meta atingida",
  message = "3 episódios nesta sessão.",
  kind = "success",
  durationMs = 4000
})`,
		usage:
			"Use em confirmações rápidas de ações do usuário ou quando o plugin quiser avisar sobre um marco sem abrir modal.",
		integration:
			"O toast nasce do evento ui.toast no barramento do PluginManager e é consumido pela UI. O payload respeita o limite de 16 KiB por evento por padrão.",
	}),
	lua({
		slug: "waluna-ui-emit",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.emit",
		title: "Emitir evento de UI",
		signature: "waluna.ui.emit(eventName: string, payload?: any): { id, createdAt }",
		permission: "ui:event",
		summary: "Publica um evento customizado no barramento da interface.",
		behavior:
			"O nome é removido de espaços nas pontas, não pode ficar vazio e respeita o limite configurado de 96 caracteres. O payload opcional é convertido para JSON; nil vira null. O tamanho serializado não pode passar do limite de 16 KiB do barramento. Publica ui.event com o nome e o payload.",
		params: [
			p("eventName", "string", "Nome do evento, com até 96 caracteres por padrão.", true),
			p("payload", "any", "Carga JSON opcional. nil é enviado como null."),
		],
		returns: [
			r("string", "ID do evento publicado.", "id"),
			r("integer", "Timestamp Unix em milissegundos da criação.", "createdAt"),
		],
		example: `waluna.ui.emit("session-tracker:meta", { count = 3, goal = 3 })`,
		usage:
			"Use para disparar ações da interface associadas a botões de player, itens de sidebar ou ações de anime registrados pelo plugin.",
		integration:
			"O evento ui.event fica no ring buffer de eventos do PluginManager e pode ser lido em GET /plugins/events. É o mesmo canal usado por command e event de slots.",
	}),
	lua({
		slug: "waluna-ui-add-sidebar-item",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_sidebar_item",
		title: "Adicionar item à sidebar",
		signature: "waluna.ui.add_sidebar_item(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registra um item de sidebar pertencente ao plugin.",
		behavior:
			"Valida id como identificador de até 80 caracteres com A-Z, a-z, 0-9, hífen, underscore e ponto. label é obrigatório. Aceita title, icon, route, command, event, placement, badge e payload. Registra o slot com kind sidebar.item e devolve o slot normalizado com pluginId.",
		params: [
			p("id", "string", "Identificador estável do slot.", true),
			p("label", "string", "Texto exibido no item.", true),
			p("title", "string", "Tooltip ou título auxiliar."),
			p("icon", "string", "Nome do ícone usado pela UI."),
			p("route", "string", "Rota interna aberta ao clicar."),
			p("command", "string", "Comando enviado ao app ao clicar."),
			p("event", "string", "Evento emitido ao clicar."),
			p("placement", "string", "Região sugerida para encaixe do item."),
			p("badge", "string", "Texto curto do badge."),
			p("payload", "any", "Dados extras anexados ao slot."),
		],
		returns: [
			r("string", "ID do slot.", "id"),
			r("string", "ID do plugin dono do slot.", "pluginId"),
			r("string", "Tipo registrado, sempre sidebar.item.", "kind"),
			r("string", "Texto exibido no item.", "label"),
			r("object", "Campos opcionais normalizados e payload.", "campos"),
		],
		example: `waluna.ui.add_sidebar_item({
  id = "session-tracker-badge",
  label = "Sessão",
  icon = "clock",
  route = "/library",
  badge = "0"
})`,
		usage:
			"Use para dar um ponto de entrada fixo ao plugin. Combine com waluna.ui.set_badge para atualizar o contador sem recriar o item.",
		integration:
			"Os slots ficam no UiRegistry em memória e são expostos à UI junto com os eventos do plugin. Registre no on_app_start; recarregar o plugin limpa os slots antigos.",
	}),
	lua({
		slug: "waluna-ui-add-player-button",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_player_button",
		title: "Adicionar botão ao player",
		signature: "waluna.ui.add_player_button(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registra um botão na barra de controles do player.",
		behavior:
			"Usa as mesmas validações de slot de add_sidebar_item e grava o slot com kind player.button. Aceita id, label, title, icon, route, command, event, placement, badge e payload.",
		params: [
			p("id", "string", "Identificador estável do botão.", true),
			p("label", "string", "Texto e rótulo acessível do botão.", true),
			p("title", "string", "Tooltip do botão."),
			p("icon", "string", "Nome do ícone."),
			p("route", "string", "Rota interna acionada pelo botão."),
			p("command", "string", "Comando enviado ao app."),
			p("event", "string", "Evento emitido ao clicar."),
			p("placement", "string", "Grupo ou posição sugerida."),
			p("badge", "string", "Badge opcional."),
			p("payload", "any", "Dados extras do slot."),
		],
		returns: [
			r("string", "ID do slot.", "id"),
			r("string", "ID do plugin dono.", "pluginId"),
			r("string", "Tipo registrado, sempre player.button.", "kind"),
			r("string", "Rótulo do botão.", "label"),
			r("object", "Campos opcionais normalizados e payload.", "campos"),
		],
		example: `waluna.ui.add_player_button({
  id = "session-tracker-mark",
  label = "Marcar",
  icon = "bookmark",
  event = "session-tracker:marcar"
})`,
		usage:
			"Indicado para ações ligadas ao episódio em reprodução, como marcar como visto, favoritar ou abrir um painel auxiliar.",
		integration:
			"O botão aparece quando a UI do player está ativa e o clique chega pelo event ou command declarado. O slot é removido quando o plugin é desligado ou recarregado.",
	}),
	lua({
		slug: "waluna-ui-add-anime-action",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.add_anime_action",
		title: "Adicionar ação de anime",
		signature: "waluna.ui.add_anime_action(options: SlotOptions): PluginUiSlot",
		permission: "ui:slot",
		summary: "Registra uma ação extra na página de detalhes de um anime.",
		behavior:
			"Valida os mesmos campos de slot e registra com kind anime.action. A UI usa o slot em menus de contexto e ações do anime, disparando route, command ou event conforme o campo preenchido.",
		params: [
			p("id", "string", "Identificador estável da ação.", true),
			p("label", "string", "Texto da ação.", true),
			p("title", "string", "Descrição ou tooltip."),
			p("icon", "string", "Nome do ícone."),
			p("route", "string", "Rota interna aberta pela ação."),
			p("command", "string", "Comando enviado ao app."),
			p("event", "string", "Evento emitido pela ação."),
			p("placement", "string", "Contexto de exibição."),
			p("badge", "string", "Badge opcional."),
			p("payload", "any", "Dados extras do slot."),
		],
		returns: [
			r("string", "ID do slot.", "id"),
			r("string", "ID do plugin dono.", "pluginId"),
			r("string", "Tipo registrado, sempre anime.action.", "kind"),
			r("string", "Rótulo da ação.", "label"),
			r("object", "Campos opcionais normalizados e payload.", "campos"),
		],
		example: `waluna.ui.add_anime_action({
  id = "session-tracker-abrir",
  label = "Abrir sessão",
  icon = "sparkles",
  route = "/library"
})`,
		usage:
			"Use para adicionar atalhos no contexto de um anime, como abrir um painel do plugin ou chamar um comando do Waluna.",
		integration:
			"Segue o mesmo ciclo de vida dos demais slots no UiRegistry. O payload fica disponível para a UI interpretar junto com o anime atual.",
	}),
	lua({
		slug: "waluna-ui-set-badge",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_badge",
		title: "Atualizar badge de um slot",
		signature: "waluna.ui.set_badge(id: string, badge: string | nil): boolean",
		permission: "ui:slot",
		summary: "Define ou remove o badge de um slot do próprio plugin.",
		behavior:
			"Localiza o slot pelo ID dentro dos slots do plugin atual. Quando badge é string, substitui o texto; quando é nil, remove o badge. Retorna true se algum slot do plugin foi alterado e false se o ID não existir.",
		params: [
			p("id", "string", "ID do slot registrado pelo plugin.", true),
			p("badge", "string | nil", "Novo texto do badge ou nil para limpar.", true),
		],
		returns: [r("boolean", "true quando o slot foi encontrado e atualizado; false caso contrário.")],
		example: `waluna.ui.set_badge("session-tracker-badge", "4")
waluna.ui.set_badge("session-tracker-badge", nil)`,
		usage:
			"Atualize contadores em tempo real dentro de on_stream_started ou on_plugin_disabled sem recriar o item de sidebar.",
		integration:
			"Só afeta slots do mesmo plugin; IDs de outros plugins são ignorados. A UI recebe a atualização pelo estado de slots do PluginManager.",
	}),
	lua({
		slug: "waluna-ui-open-modal",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.open_modal",
		title: "Abrir modal",
		signature: "waluna.ui.open_modal(options: ModalOptions): { id, createdAt }",
		permission: "ui:modal",
		summary: "Publica o evento de abertura de um modal controlado pelo plugin.",
		behavior:
			"Converte a tabela de opções para JSON e publica ui.modal.open no barramento. O payload costuma trazer id, title e body ou campos próprios que a UI do plugin interpreta. Devolve o ID e o horário do evento criado.",
		params: [p("options", "table", "Dados do modal, incluindo id e conteúdo a exibir.", true)],
		returns: [
			r("string", "ID do evento ui.modal.open.", "id"),
			r("integer", "Timestamp Unix em milissegundos.", "createdAt"),
		],
		example: `waluna.ui.open_modal({
  id = "session-tracker-detalhes",
  title = "Sessão atual",
  body = "2 episódios assistidos"
})`,
		usage:
			"Use para abrir painéis informativos ou pequenos formulários quando o plugin precisa de mais espaço do que um toast.",
		integration:
			"O modal é renderizado pela UI a partir do evento. Feche com waluna.ui.close_modal usando o mesmo id para liberar o estado da interface.",
	}),
	lua({
		slug: "waluna-ui-close-modal",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.close_modal",
		title: "Fechar modal",
		signature: "waluna.ui.close_modal(id?: string): nil",
		permission: "ui:modal",
		summary: "Publica o evento de fechamento de um modal.",
		behavior:
			"Publica ui.modal.close com o payload { id }. Quando o id é omitido, o campo vai como null e a UI pode fechar o modal ativo do plugin. Retorna nil.",
		params: [p("id", "string", "ID do modal a fechar. Opcional.")],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.ui.close_modal("session-tracker-detalhes")
waluna.ui.close_modal()`,
		usage:
			"Chame depois de concluir uma ação iniciada por open_modal ou no on_plugin_disabled para garantir que nenhum modal fique aberto.",
		integration:
			"O fechamento também é coordenado pelo evento no barramento do PluginManager. O ID deve ser o mesmo usado em open_modal quando o fechamento for direcionado.",
	}),
	lua({
		slug: "waluna-ui-set-style",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_style",
		title: "Injetar CSS do plugin",
		signature: "waluna.ui.set_style(id: string, css: string): boolean",
		permission: "ui:style ou ui:theme",
		summary: "Registra uma folha de estilo do plugin e publica a atualização.",
		behavior:
			"O id vira um identificador normalizado de até 80 caracteres e o CSS é limitado a 256 KiB. O estilo é guardado no UiRegistry e o evento ui.style.updated é publicado com o CSS novo. Retorna true quando o estilo é aplicado.",
		params: [
			p("id", "string", "ID do bloco de estilo dentro do plugin.", true),
			p("css", "string", "Texto CSS com até 256 KiB.", true),
		],
		returns: [r("boolean", "true quando o estilo foi registrado.")],
		example: `waluna.ui.set_style("session-tracker-tema", \`:root {
  --session-tracker-accent: #61afef;
}\`)`,
		usage:
			"Use para temas leves ou realces visuais ligados às configurações do plugin. Prefira escopos claros e variáveis CSS para não afetar o restante da interface.",
		integration:
			"Os estilos aparecem na UI enquanto o plugin está ativo. Remova no on_plugin_disabled com waluna.ui.clear_style. A permissão ui:theme funciona como alias de ui:style.",
	}),
	lua({
		slug: "waluna-ui-clear-style",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.clear_style",
		title: "Remover CSS do plugin",
		signature: "waluna.ui.clear_style(id?: string): boolean",
		permission: "ui:style ou ui:theme",
		summary: "Remove um estilo registrado pelo plugin ou limpa o estilo padrão.",
		behavior:
			"Sem argumento, usa o ID default. Remove o bloco do UiRegistry, publica ui.style.updated com css null quando algo foi removido e devolve true se existia um estilo com aquele ID. Caso contrário devolve false.",
		params: [p("id", "string", "ID do estilo. Padrão: default.")],
		returns: [r("boolean", "true quando um estilo foi removido; false quando não existia.")],
		example: `waluna.ui.set_style("default", "body { background: #0c0c0e; }")
waluna.ui.clear_style()
waluna.ui.clear_style("session-tracker-tema")`,
		usage:
			"Use no on_plugin_disabled e ao desligar uma opção visual nas configurações do plugin.",
		integration:
			"A remoção publica o mesmo evento ui.style.updated com css null para a UI retirar a tag de estilo. A permissão aceita é ui:style ou ui:theme.",
	}),
	lua({
		slug: "waluna-ui-register-settings",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.register_settings",
		title: "Registrar tela de configurações",
		signature: "waluna.ui.register_settings(schema: PluginSettingsSchema): PluginSettingsSchema",
		permission: "ui:settings",
		summary: "Declara o esquema de configurações exibido na tela do plugin.",
		behavior:
			"O schema aceita title, description, livePreview e fields. Cada field tem id identificador de até 80 caracteres, type entre boolean, select, text, number e range, label obrigatório e opcionais description, default, layout, placeholder, min, max e step. Opções de select usam { value, label, description?, badge?, preview? }. O título padrão é Configurações e o schema normalizado é devolvido.",
		params: [
			p("schema.title", "string", "Título da tela de configurações. Padrão: Configurações."),
			p("schema.description", "string", "Descrição exibida no topo."),
			p("schema.livePreview", "boolean", "Indica se a UI pode aplicar mudanças enquanto edita."),
			p("schema.fields", "array", "Lista de campos com id, type, label e opções específicas do tipo.", true),
		],
		returns: [
			r("object", "Schema normalizado com title, description, livePreview e fields.", "schema"),
		],
		example: `waluna.ui.register_settings({
  title = "Session Tracker",
  description = "Configure o alerta de maratona.",
  fields = {
    { id = "goal", type = "number", label = "Meta de episódios", default = 3, min = 1, max = 24, step = 1 },
    { id = "notify", type = "boolean", label = "Exibir toast", default = true },
    { id = "modo", type = "select", label = "Modo", default = "a", options = { { value = "a", label = "A" } } }
  }
})`,
		usage:
			"Registre uma vez no on_app_start. Os valores salvos pelo usuário podem ser lidos depois com waluna.ui.get_settings.",
		integration:
			"O schema fica no UiRegistry e a UI salva os valores em plugin-storage/<plugin_id>/settings.json. O hook on_settings_change recebe o payload com os valores atualizados.",
	}),
	lua({
		slug: "waluna-ui-get-settings",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.get_settings",
		title: "Ler configurações do plugin",
		signature: "waluna.ui.get_settings(): table",
		permission: "ui:settings",
		summary: "Retorna os valores atuais das configurações do plugin.",
		behavior:
			"Carrega os defaults declarados no schema registrado e aplica por cima os valores do objeto JSON salvo em <storage_dir>/settings.json. O resultado é uma tabela Lua pronta para leitura.",
		params: [],
		returns: [r("table", "Mapa com os valores das configurações do plugin.")],
		example: `local cfg = waluna.ui.get_settings()
local meta = tonumber(cfg.goal) or 3
if cfg.notify then
  waluna.log.info({ meta = meta })
end`,
		usage:
			"Use dentro de hooks para respeitar as escolhas do usuário sem manter estado próprio de configuração.",
		integration:
			"Os valores vêm do schema em memória mais settings.json em plugin-storage/<plugin_id>/. Se o schema ainda não foi registrado, o retorno pode ficar vazio.",
	}),
	lua({
		slug: "waluna-ui-set-native-cursors",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.set_native_cursors",
		title: "Aplicar cursores nativos",
		signature: "waluna.ui.set_native_cursors(options: NativeCursorsOptions): NativeCursorsProfile",
		permission: "ui:cursor",
		summary: "Troca os cursores nativos do desktop no Windows.",
		behavior:
			"Recebe size (padrão 32, limitado entre 16 e 96) e um mapa cursors ou roles de papel para caminho relativo dentro da pasta do plugin. As chaves de papel são convertidas para minúsculas. Só aceita extensões .cur, .ani e .ico, exige que o arquivo exista e rejeita caminhos que escapem da pasta do plugin. Registra o perfil e devolve { pluginId, size, roles }.",
		params: [
			p("size", "integer", "Tamanho do cursor entre 16 e 96. Padrão 32."),
			p("cursors", "table", "Mapa papel -> caminho relativo de arquivo .cur, .ani ou .ico."),
			p("roles", "table", "Alias de cursors aceito pelo runtime."),
		],
		returns: [
			r("string", "ID do plugin.", "pluginId"),
			r("integer", "Tamanho aplicado.", "size"),
			r("table", "Mapa final de papéis para caminhos.", "roles"),
		],
		example: `waluna.ui.set_native_cursors({
  size = 32,
  cursors = {
    default = "pack/normal.cur",
    pointer = "pack/link.ani"
  }
})`,
		usage:
			"Use em plugins visuais de tema no desktop Windows. Os arquivos precisam estar empacotados dentro da pasta do plugin.",
		integration:
			"O perfil é aplicado pela camada nativa do desktop e limpo com waluna.ui.clear_native_cursors. No Android e nas builds sem suporte nativo a chamada não altera o browser do sistema.",
	}),
	lua({
		slug: "waluna-ui-clear-native-cursors",
		kind: "função",
		module: "waluna.ui",
		category: "Interface",
		name: "waluna.ui.clear_native_cursors",
		title: "Restaurar cursores nativos",
		signature: "waluna.ui.clear_native_cursors(): boolean",
		permission: "ui:cursor",
		summary: "Remove o perfil de cursores nativos do plugin.",
		behavior:
			"Apaga o perfil registrado para o plugin no serviço de cursores e devolve true quando havia algo para remover. Em seguida o desktop volta aos cursores padrão do sistema.",
		params: [],
		returns: [r("boolean", "true quando o perfil existia e foi removido.")],
		example: `local removed = waluna.ui.clear_native_cursors()
waluna.log.info({ cursores_removidos = removed })`,
		usage:
			"Chame no on_plugin_disabled e quando o usuário desativar o tema de cursores nas configurações.",
		integration:
			"Complementa set_native_cursors e mantém o desktop limpo ao recarregar ou desinstalar o plugin.",
	}),
	lua({
		slug: "waluna-player-get-state",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.get_state",
		title: "Ler estado do player",
		signature: "waluna.player.get_state(): PlayerState",
		permission: "player:read",
		summary: "Retorna o snapshot atual do player com mídia e reprodução.",
		behavior:
			"Prefere o snapshot mais recente enviado pelo provedor de estado do player e usa o contexto do hook como fallback. Devolve available, snapshot, player, anime, episode e stream. player e snapshot carregam o estado de reprodução disponível no momento.",
		params: [],
		returns: [
			r("boolean", "Indica se há estado de player disponível.", "available"),
			r("any", "Snapshot bruto do provedor, quando existir.", "snapshot"),
			r("object | nil", "Estado de reprodução atual.", "player"),
			r("object | nil", "Anime em reprodução.", "anime"),
			r("object | nil", "Episódio atual.", "episode"),
			r("object | nil", "Stream atual.", "stream"),
		],
		example: `local state = waluna.player.get_state()
if state.available then
  waluna.log.info({ anime = state.anime and state.anime.title })
end`,
		usage:
			"Use em hooks de player quando o plugin precisa saber o que está tocando sem esperar o payload específico do hook.",
		integration:
			"Os dados vêm do player_state provider alimentado pelo contexto enviado a POST /plugins/context/update e pelos hooks de reprodução.",
	}),
	lua({
		slug: "waluna-player-get-tracks",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.get_tracks",
		title: "Ler faixas disponíveis",
		signature: "waluna.player.get_tracks(): { subtitles, audio, qualities }",
		permission: "player:read",
		summary: "Lista legendas, faixas de áudio e qualidades do player.",
		behavior:
			"Lê as faixas disponíveis no estado atual do player e devolve as listas normalizadas em subtitles, audio e qualities. Listas ausentes retornam vazias.",
		params: [],
		returns: [
			r("array", "Legendas disponíveis.", "subtitles"),
			r("array", "Faixas de áudio disponíveis.", "audio"),
			r("array", "Qualidades disponíveis.", "qualities"),
		],
		example: `local tracks = waluna.player.get_tracks()
waluna.log.info({ legendas = #tracks.subtitles, audios = #tracks.audio })`,
		usage:
			"Use em botões de player ou hooks de troca de faixa para montar seletores ou aplicar uma preferência do usuário.",
		integration:
			"O estado das faixas chega pelo mesmo canal de contexto do player. Alterar faixas exige player:control com set_subtitle_track ou set_audio_track.",
	}),
	lua({
		slug: "waluna-player-play",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.play",
		title: "Iniciar reprodução",
		signature: "waluna.player.play(): nil",
		permission: "player:control",
		summary: "Envia o comando playback.play ao player.",
		behavior:
			"Empurra um comando fire-and-forget para o player_state provider com o nome playback.play e payload null. O comando chega à UI/player de forma assíncrona e a função não espera confirmação.",
		params: [],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.play()`,
		usage:
			"Use em automações ou botões que precisam retomar a reprodução depois de um evento do usuário.",
		integration:
			"O comando é consumido pelo desktop ou Android via estado do player. Combine com player.get_state para decidir entre play e pause.",
	}),
	lua({
		slug: "waluna-player-pause",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.pause",
		title: "Pausar reprodução",
		signature: "waluna.player.pause(): nil",
		permission: "player:control",
		summary: "Envia o comando playback.pause ao player.",
		behavior:
			"Empurra playback.pause com payload null no provedor de estado do player. Retorna nil imediatamente.",
		params: [],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.pause()`,
		usage:
			"Use para pausar quando o plugin detectar perda de foco, fim de sessão ou uma regra própria de pausa.",
		integration:
			"O player responde de forma assíncrona e dispara os hooks de pausa de volta ao PluginManager, como on_player_pause.",
	}),
	lua({
		slug: "waluna-player-next-episode",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.next_episode",
		title: "Ir para o próximo episódio",
		signature: "waluna.player.next_episode(): nil",
		permission: "player:control",
		summary: "Envia o comando playback.next_episode ao player.",
		behavior:
			"Empurra playback.next_episode com payload null no provedor de estado do player. Retorna nil sem aguardar a troca.",
		params: [],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.next_episode()`,
		usage:
			"Use em botões de player ou quando um episódio terminar e o plugin quiser adiantar a sequência.",
		integration:
			"A navegação efetiva depende da lista de episódios atual no app e gera os eventos normais de troca de episódio.",
	}),
	lua({
		slug: "waluna-player-previous-episode",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.previous_episode",
		title: "Voltar ao episódio anterior",
		signature: "waluna.player.previous_episode(): nil",
		permission: "player:control",
		summary: "Envia o comando playback.previous_episode ao player.",
		behavior:
			"Empurra playback.previous_episode com payload null no provedor de estado do player. Retorna nil sem aguardar a resposta.",
		params: [],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.previous_episode()`,
		usage:
			"Use em atalhos ou botões personalizados de navegação entre episódios.",
		integration:
			"O comando chega ao player pelo mesmo canal dos demais comandos playback.* e respeita os limites do episódio atual.",
	}),
	lua({
		slug: "waluna-player-seek",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.seek",
		title: "Buscar posição no vídeo",
		signature: "waluna.player.seek(seconds: number): nil",
		permission: "player:control",
		summary: "Envia o comando playback.seek com o tempo desejado.",
		behavior:
			"Empurra playback.seek com payload { seconds } no provedor de estado do player. O número pode ser fracionário para posições em milissegundos.",
		params: [p("seconds", "number", "Posição de destino em segundos.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.seek(120.5)`,
		usage:
			"Use para pular aberturas, voltar alguns segundos ou aplicar um marcador salvo pelo plugin.",
		integration:
			"O seek real acontece no player nativo, via libmpv no desktop ou libmpv/libVLC no Android, e atualiza o estado de tempo pelos eventos de player.",
	}),
	lua({
		slug: "waluna-player-set-volume",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.set_volume",
		title: "Ajustar volume",
		signature: "waluna.player.set_volume(volume: number): nil",
		permission: "player:control",
		summary: "Envia o comando playback.set_volume ao player.",
		behavior:
			"Empurra playback.set_volume com payload { volume } no provedor de estado do player. O valor é repassado ao player nativo.",
		params: [p("volume", "number", "Volume desejado, normalmente entre 0 e 1.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.set_volume(0.8)`,
		usage:
			"Use em perfis de áudio, atalhos de volume ou restauração de preferência do usuário.",
		integration:
			"Volume fora da escala esperada pode ser limitado pelo player. O valor final aparece no snapshot de estado quando o player publicar a confirmação.",
	}),
	lua({
		slug: "waluna-player-set-speed",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.set_speed",
		title: "Ajustar velocidade",
		signature: "waluna.player.set_speed(speed: number): nil",
		permission: "player:control",
		summary: "Envia o comando playback.set_speed ao player.",
		behavior:
			"Empurra playback.set_speed com payload { speed } no provedor de estado do player. A velocidade é aplicada de forma assíncrona pelo player.",
		params: [p("speed", "number", "Fator de velocidade, como 1.0 ou 1.5.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.set_speed(1.5)`,
		usage:
			"Use em plugins de estudo, atalhos de velocidade ou restauração de preferência por perfil.",
		integration:
			"A troca efetiva gera o hook on_player_speed_changed e atualiza o estado de reprodução nos próximos snapshots.",
	}),
	lua({
		slug: "waluna-player-set-subtitle-track",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.set_subtitle_track",
		title: "Selecionar faixa de legenda",
		signature: "waluna.player.set_subtitle_track(track: any): nil",
		permission: "player:control",
		summary: "Envia o comando playback.set_subtitle_track ao player.",
		behavior:
			"Converte track para JSON e empurra playback.set_subtitle_track com payload { track }. O valor pode ser um índice numérico, um ID textual ou um objeto aceito pelo player.",
		params: [p("track", "number | string | object", "Identificador da faixa de legenda escolhida.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.set_subtitle_track(1)
waluna.player.set_subtitle_track("pt-BR")`,
		usage:
			"Use em seletores de legenda personalizados ou para aplicar a legenda preferida do perfil.",
		integration:
			"Os candidatos podem ser lidos com player.get_tracks em subtitles. A confirmação chega pelo hook on_player_track_changed.",
	}),
	lua({
		slug: "waluna-player-set-audio-track",
		kind: "função",
		module: "waluna.player",
		category: "Player e contexto",
		name: "waluna.player.set_audio_track",
		title: "Selecionar faixa de áudio",
		signature: "waluna.player.set_audio_track(track: any): nil",
		permission: "player:control",
		summary: "Envia o comando playback.set_audio_track ao player.",
		behavior:
			"Converte track para JSON e empurra playback.set_audio_track com payload { track }. Aceita índice, ID ou objeto interpretado pelo player.",
		params: [p("track", "number | string | object", "Identificador da faixa de áudio escolhida.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.player.set_audio_track(2)
waluna.player.set_audio_track({ id = "jpn", label = "Japonês" })`,
		usage:
			"Use para alternar entre áudio original e dublado em ações do plugin ou preferências de idioma.",
		integration:
			"As faixas disponíveis vêm de player.get_tracks em audio. A troca é refletida no estado do player e no evento de mudança de faixa.",
	}),
	lua({
		slug: "waluna-anime-get-current",
		kind: "função",
		module: "waluna.anime",
		category: "Player e contexto",
		name: "waluna.anime.get_current",
		title: "Anime atual",
		signature: "waluna.anime.get_current(): table | nil",
		permission: "anime:read",
		summary: "Retorna o anime em exibição no player.",
		behavior:
			"Lê o anime do snapshot mais recente do provedor de player. Quando não há snapshot, usa o campo anime do contexto do hook. Retorna nil se nenhum anime estiver ativo.",
		params: [],
		returns: [r("table | nil", "Objeto do anime atual.")],
		example: `local anime = waluna.anime.get_current()
if anime then
  waluna.log.info({ titulo = anime.title or anime.titles and anime.titles[1] })
end`,
		usage:
			"Use em hooks genéricos de app para descobrir o anime atual sem depender de campos específicos do payload.",
		integration:
			"Os dados vêm do contexto de reprodução enviado pelo app. O campo pode conter id, título, capa e metadados adicionais conforme o provedor.",
	}),
	lua({
		slug: "waluna-episode-get-current",
		kind: "função",
		module: "waluna.episode",
		category: "Player e contexto",
		name: "waluna.episode.get_current",
		title: "Episódio atual",
		signature: "waluna.episode.get_current(): table | nil",
		permission: "episode:read",
		summary: "Retorna o episódio em exibição no player.",
		behavior:
			"Prefere o episódio do snapshot do provedor de player e cai para o contexto do hook quando necessário. Devolve nil quando o player não está em um episódio.",
		params: [],
		returns: [r("table | nil", "Objeto do episódio atual.")],
		example: `local ep = waluna.episode.get_current()
if ep then
  waluna.log.info({ numero = ep.number, titulo = ep.title })
end`,
		usage:
			"Use para contar episódios, montar chaves de deduplicação ou atualizar o estado do plugin em eventos de player.",
		integration:
			"Combina com waluna.anime.get_current para identificar o par anime e episódio. O número pode vir como number e o título pode ser nulo.",
	}),
	lua({
		slug: "waluna-stream-get-current",
		kind: "função",
		module: "waluna.stream",
		category: "Player e contexto",
		name: "waluna.stream.get_current",
		title: "Stream atual",
		signature: "waluna.stream.get_current(): table | nil",
		permission: "stream:read",
		summary: "Retorna o stream selecionado para o episódio atual.",
		behavior:
			"Lê o stream do snapshot mais recente e usa o contexto do hook como fallback. Devolve nil quando não há stream ativo.",
		params: [],
		returns: [r("table | nil", "Objeto do stream atual.")],
		example: `local stream = waluna.stream.get_current()
if stream then
  waluna.log.debug({ qualidade = stream.quality, tipo = stream.streamType })
end`,
		usage:
			"Use em plugins de diagnóstico ou de interface para exibir qualidade, URL e tipo de stream ativo.",
		integration:
			"Os campos seguem o formato normalizado de stream e podem incluir quality, resolution, streamType e url. O proxy de mídia pode reescrever a URL final antes da reprodução.",
	}),
	lua({
		slug: "waluna-page-get-current",
		kind: "função",
		module: "waluna.page",
		category: "Player e contexto",
		name: "waluna.page.get_current",
		title: "Página atual",
		signature: "waluna.page.get_current(): any",
		permission: "page:read",
		summary: "Retorna a página ou rota atual do app.",
		behavior:
			"Lê o campo page do provedor de estado do player. Quando o provedor não existe ou ainda não recebeu contexto, devolve null.",
		params: [],
		returns: [r("any", "Valor atual da página, normalmente uma rota ou objeto de tela.")],
		example: `local pagina = waluna.page.get_current()
if pagina then
  waluna.log.info({ pagina = pagina.route or pagina.path or tostring(pagina) })
end`,
		usage:
			"Use para adaptar o comportamento do plugin à tela aberta, como mostrar um atalho só na biblioteca ou no player.",
		integration:
			"A página é atualizada pelo app e também chega no payload do hook on_page_changed. O valor pode ser string ou objeto conforme a versão da UI.",
	}),
	lua({
		slug: "waluna-context-snapshot",
		kind: "função",
		module: "waluna.context",
		category: "Player e contexto",
		name: "waluna.context.snapshot",
		title: "Snapshot completo do contexto",
		signature: "waluna.context.snapshot(): ContextSnapshot",
		permission: "context:read",
		summary: "Reúne app, plugin, perfil, player e configurações num único objeto.",
		behavior:
			"Monta um objeto com app, plugin, profile, page, playback, player, anime, episode, stream e settings. O bloco plugin traz id, name, version, permissions e hooks. profile vem do perfil ativo, settings do serviço global e os campos de mídia do snapshot do player.",
		params: [],
		returns: [
			r("object", "Versão do app e flags do cliente.", "app"),
			r("object", "ID, nome, versão, permissões e hooks do plugin.", "plugin"),
			r("object | nil", "Perfil ativo do usuário.", "profile"),
			r("any", "Página atual.", "page"),
			r("object | nil", "Estado de reprodução.", "playback"),
			r("object | nil", "Mesmo estado de reprodução em player.", "player"),
			r("object | nil", "Anime atual.", "anime"),
			r("object | nil", "Episódio atual.", "episode"),
			r("object | nil", "Stream atual.", "stream"),
			r("object", "Configurações globais do Waluna.", "settings"),
		],
		example: `local ctx = waluna.context.snapshot()
waluna.log.info({
  app = ctx.app and ctx.app.version,
  perfil = ctx.profile and ctx.profile.name,
  genero = ctx.settings and ctx.settings.language
})`,
		usage:
			"Use quando o plugin precisa de uma visão consistente do ambiente antes de tomar decisões, como ao montar um relatório de sessão ou um modal de diagnóstico.",
		integration:
			"É a chamada mais ampla da API de contexto e exige context:read. Para dados pontuais prefira anime, episode, stream, page ou player.get_state.",
	}),
	lua({
		slug: "waluna-navigation-go",
		kind: "função",
		module: "waluna.navigation",
		category: "Navegação",
		name: "waluna.navigation.go",
		title: "Navegar para uma rota",
		signature: "waluna.navigation.go(payload: any): nil",
		permission: "navigation:control",
		summary: "Empurra o comando navigation.go para a UI.",
		behavior:
			"Converte payload para JSON e envia o comando navigation.go ao provedor de estado do player. A UI interpreta a rota ou o objeto de destino. Retorna nil imediatamente.",
		params: [p("payload", "string | table", "Rota ou objeto de navegação aceito pela UI.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.navigation.go("/library")
waluna.navigation.go({ route = "/library", tab = "watching" })`,
		usage:
			"Use em itens de sidebar, ações de anime ou confirmações de toast para levar o usuário a uma tela específica.",
		integration:
			"O comando é consumido pelo roteador do cliente. Rotas inválidas são tratadas pela própria UI sem derrubar o plugin.",
	}),
	lua({
		slug: "waluna-navigation-open-external",
		kind: "função",
		module: "waluna.navigation",
		category: "Navegação",
		name: "waluna.navigation.open_external",
		title: "Abrir link externo",
		signature: "waluna.navigation.open_external(payload: any): nil",
		permission: "navigation:control",
		summary: "Pede ao app que abra uma URL fora da interface.",
		behavior:
			"Converte payload para JSON e empurra navigation.open_external. Normalmente o payload é uma string com a URL, mas a função repassa qualquer valor aceito pela UI.",
		params: [p("payload", "string | table", "URL ou objeto com a URL a abrir.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.navigation.open_external("https://github.com/kyl8/waluna")`,
		usage:
			"Use para abrir páginas de documentação, páginas de login de sources ou links de comunidades a partir de botões do plugin.",
		integration:
			"Quem abre a URL é o cliente desktop ou Android. Valide o esquema antes de repassar dados vindos de configurações do usuário.",
	}),
	lua({
		slug: "waluna-navigation-open-anime",
		kind: "função",
		module: "waluna.navigation",
		category: "Navegação",
		name: "waluna.navigation.open_anime",
		title: "Abrir página de um anime",
		signature: "waluna.navigation.open_anime(anilistId: integer | number | string): nil",
		permission: "navigation:control",
		summary: "Abre o anime pelo ID do AniList.",
		behavior:
			"Aceita inteiro, número fracionário ou string, converte para texto e empurra navigation.open_anime com payload { id }. Qualquer outro tipo lança erro pedindo um ID do AniList. Retorna nil.",
		params: [p("anilistId", "integer | number | string", "ID do anime no AniList.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.navigation.open_anime(154587)
waluna.navigation.open_anime("154587")`,
		usage:
			"Use em recomendações, histórico ou ações de biblioteca que precisam levar o usuário à página de detalhes do anime.",
		integration:
			"O ID é repassado ao roteador do app. Se o anime não estiver em cache, a página de detalhes busca os metadados pelos serviços do núcleo.",
	}),
	lua({
		slug: "waluna-navigation-open-watch",
		kind: "função",
		module: "waluna.navigation",
		category: "Navegação",
		name: "waluna.navigation.open_watch",
		title: "Abrir tela de reprodução",
		signature: "waluna.navigation.open_watch(payload: any): nil",
		permission: "navigation:control",
		summary: "Solicita ao app abrir um anime ou episódio para assistir.",
		behavior:
			"Converte payload para JSON e empurra navigation.open_watch. O payload pode carregar animeId, episode e outros campos esperados pelo fluxo de reprodução. Retorna nil.",
		params: [p("payload", "table", "Dados do anime e episódio a reproduzir.", true)],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.navigation.open_watch({
  animeId = 154587,
  episode = 1,
  title = "Sousou no Frieren"
})`,
		usage:
			"Use em atalhos de continuar assistindo ou em ações que iniciam um episódio diretamente.",
		integration:
			"O fluxo de watch combina com a seleção de source e o proxy de mídia. AnimeId e episode precisam existir no catálogo ou no contexto atual.",
	}),
	lua({
		slug: "waluna-assets-url",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.url",
		title: "Gerar URL de asset",
		signature: "waluna.assets.url(path: string): string",
		permission: "assets:read",
		summary: "Devolve a URL pública de um arquivo da pasta assets do plugin.",
		behavior:
			"Valida path como caminho relativo seguro dentro de assets/ e monta a URL /plugins/<plugin_id>/assets/<path>. Rejeita caminhos absolutos e tentativas de subir diretórios.",
		params: [p("path", "string", "Caminho relativo dentro da pasta assets/ do plugin.", true)],
		returns: [r("string", "URL pública do asset no formato /plugins/<id>/assets/<path>.")],
		example: `local url = waluna.assets.url("avatars/akira.png")
waluna.ui.emit("session-tracker:avatar", { url = url })`,
		usage:
			"Use para apontar ícones, capas e arquivos de áudio usados por slots, modais ou manifestos de avatar.",
		integration:
			"O arquivo precisa existir em <plugin_dir>/assets/. O servidor do núcleo entrega /plugins/:id/assets/* a partir dessa pasta.",
	}),
	lua({
		slug: "waluna-assets-list",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.list",
		title: "Listar arquivos de assets",
		signature: "waluna.assets.list(path?: string): AssetEntry[]",
		permission: "assets:read",
		summary: "Lista o conteúdo de assets/ ou de uma subpasta.",
		behavior:
			"Resolve o prefixo relativo dentro de assets/ e lê o diretório. Devolve uma lista com name, path relativo a assets/ e isDirectory. Pasta inexistente ou vazia resulta em lista vazia.",
		params: [p("path", "string", "Subpasta relativa dentro de assets/. Opcional.")],
		returns: [
			r("string", "Nome do arquivo ou pasta.", "name"),
			r("string", "Caminho relativo dentro de assets/.", "path"),
			r("boolean", "Indica se a entrada é um diretório.", "isDirectory"),
		],
		example: `local itens = waluna.assets.list("packs")
for _, item in ipairs(itens) do
  waluna.log.debug({ nome = item.name, diretorio = item.isDirectory })
end`,
		usage:
			"Use para descobrir packs, temas ou arquivos de imagem empacotados sem fixar nomes no código Lua.",
		integration:
			"Equivale a inspecionar <plugin_dir>/assets/<path>. Não lista arquivos fora de assets/; para o restante da pasta do plugin use list_files.",
	}),
	lua({
		slug: "waluna-assets-read-json",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_json",
		title: "Ler JSON de assets",
		signature: "waluna.assets.read_json(path: string): any",
		permission: "assets:read",
		summary: "Lê e faz parse de um arquivo JSON dentro de assets/.",
		behavior:
			"Valida o caminho relativo dentro de assets/, lê o arquivo como texto e converte o JSON para valores Lua. Arquivo ausente ou JSON inválido lança erro.",
		params: [p("path", "string", "Caminho relativo do arquivo JSON dentro de assets/.", true)],
		returns: [r("any", "Conteúdo JSON convertido para Lua.")],
		example: `local manifesto = waluna.assets.read_json("avatares.json")
local total = #manifesto.grupos`,
		usage:
			"Use para carregar catálogos, disponibilizar dados de tema ou ler manifestos de avatar empacotados junto com o plugin.",
		integration:
			"A leitura é confinada a <plugin_dir>/assets/. O arquivo precisa usar JSON válido; para outros diretórios do plugin use waluna.assets.read_json_file.",
	}),
	lua({
		slug: "waluna-assets-exists",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.exists",
		title: "Verificar existência de arquivo",
		signature: "waluna.assets.exists(path: string): boolean",
		permission: "assets:read",
		summary: "Diz se um caminho existe dentro da pasta do plugin.",
		behavior:
			"Valida path como caminho relativo seguro da pasta do plugin e devolve true se o arquivo ou diretório existir. Caminhos que escapam da pasta do plugin são rejeitados.",
		params: [p("path", "string", "Caminho relativo a partir da pasta do plugin.", true)],
		returns: [r("boolean", "true quando o caminho existe.")],
		example: `if waluna.assets.exists("assets/pack/cursor.cur") then
  waluna.log.info({ cursor = "disponivel" })
end`,
		usage:
			"Use antes de aplicar estilos, cursores ou ícones opcionais para evitar erros em instalações parciais.",
		integration:
			"Assim como list_files e read_file, opera a partir da raiz do plugin, inclusive assets/, mas nunca fora dela.",
	}),
	lua({
		slug: "waluna-assets-list-files",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.list_files",
		title: "Listar arquivos do plugin",
		signature: "waluna.assets.list_files(path?: string): AssetEntry[]",
		permission: "assets:read",
		summary: "Lista arquivos e pastas a partir da raiz do plugin.",
		behavior:
			"Resolve o caminho relativo a partir da pasta do plugin e lê o diretório. Devolve entradas com name, path relativo à raiz e isDirectory. Caminhos absolutos e escapes são rejeitados.",
		params: [p("path", "string", "Subpasta relativa à raiz do plugin. Opcional.")],
		returns: [
			r("string", "Nome da entrada.", "name"),
			r("string", "Caminho relativo à raiz do plugin.", "path"),
			r("boolean", "Indica se é diretório.", "isDirectory"),
		],
		example: `local arquivos = waluna.assets.list_files("assets/pack")
for _, arquivo in ipairs(arquivos) do
  waluna.log.debug({ caminho = arquivo.path })
end`,
		usage:
			"Use para varrer a pasta de assets ou pastas de dados do próprio plugin quando não quer depender apenas de nomes fixos.",
		integration:
			"A raiz permitida é a pasta do plugin em plugins/<plugin_id>/. A listagem inclui plugin.json e scripts, mas a escrita nesses arquivos é bloqueada.",
	}),
	lua({
		slug: "waluna-assets-read-file",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_file",
		title: "Ler arquivo texto do plugin",
		signature: "waluna.assets.read_file(path: string): string",
		permission: "assets:read",
		summary: "Lê um arquivo de texto dentro da pasta do plugin.",
		behavior:
			"Valida o caminho relativo à raiz do plugin, lê o arquivo como string UTF-8 e devolve o conteúdo. Caminhos fora da pasta do plugin são rejeitados.",
		params: [p("path", "string", "Caminho relativo de um arquivo na pasta do plugin.", true)],
		returns: [r("string", "Conteúdo do arquivo como texto.")],
		example: `local inf = waluna.assets.read_file("assets/pack/Install.inf")
waluna.log.debug({ linhas = #inf })`,
		usage:
			"Use para ler manifestos de cursores, arquivos CSS ou listas de dados empacotadas junto com o plugin.",
		integration:
			"A leitura acontece em <plugin_dir>/<path>. Para JSON já convertido use read_json_file; para bytes use read_bytes.",
	}),
	lua({
		slug: "waluna-assets-read-bytes",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_bytes",
		title: "Ler bytes de arquivo do plugin",
		signature: "waluna.assets.read_bytes(path: string): string",
		permission: "assets:read",
		summary: "Lê o conteúdo binário de um arquivo do plugin.",
		behavior:
			"Valida o caminho relativo à raiz do plugin e devolve os bytes crus como string Lua. Pode ser usado para arquivos .cur, imagens e dados binários.",
		params: [p("path", "string", "Caminho relativo do arquivo binário.", true)],
		returns: [r("string", "Conteúdo binário do arquivo em bytes.")],
		example: `local bytes = waluna.assets.read_bytes("assets/pack/normal.cur")
waluna.log.debug({ tamanho = #bytes })`,
		usage:
			"Use para calcular hashes, copiar arquivos entre pastas do plugin ou inspecionar cabeçalhos binários.",
		integration:
			"Para gravar de volta use waluna.assets.write_bytes. O acesso é confinado a <plugin_dir>/<path>.",
	}),
	lua({
		slug: "waluna-assets-read-json-file",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.read_json_file",
		title: "Ler JSON da pasta do plugin",
		signature: "waluna.assets.read_json_file(path: string): any",
		permission: "assets:read",
		summary: "Lê e faz parse de um JSON em qualquer subpasta do plugin.",
		behavior:
			"Valida o caminho relativo à raiz do plugin, lê o arquivo e converte JSON para valores Lua. Diferente de read_json, não fica restrito à pasta assets/.",
		params: [p("path", "string", "Caminho relativo de um arquivo JSON na pasta do plugin.", true)],
		returns: [r("any", "Conteúdo JSON convertido para Lua.")],
		example: `local dados = waluna.assets.read_json_file("packs/inf.json")
waluna.log.info({ total = #dados })`,
		usage:
			"Use para arquivos de dados do plugin que ficam fora de assets/ ou para ler de volta arquivos gravados com write_json.",
		integration:
			"Opera em <plugin_dir>/<path> e bloqueia escapes com .. ou caminhos absolutos. JSON inválido lança erro no hook.",
	}),
	lua({
		slug: "waluna-assets-write",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write",
		title: "Escrever arquivo texto",
		signature: "waluna.assets.write(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Grava um arquivo de texto dentro da pasta do plugin.",
		behavior:
			"Valida o caminho de escrita relativo à raiz do plugin, cria diretórios pai e grava content como UTF-8. São proibidos plugin.json, o arquivo de entrada do plugin, arquivos .lua e .luau, componentes ocultas e segmentos com ponto. Caminhos absolutos e escapes são rejeitados.",
		params: [
			p("path", "string", "Caminho relativo do arquivo a gravar.", true),
			p("content", "string", "Conteúdo de texto.", true),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.assets.write("cache/relatorio.txt", "sessao atualizada")`,
		usage:
			"Use para caches de texto, arquivos temporários ou relatórios pequenos. Para dados estruturados prefira write_json e para binários write_bytes ou write_base64.",
		integration:
			"Os arquivos ficam dentro de plugins/<plugin_id>/ e são servidos se estiverem em assets/. Nunca sobrescreve o manifesto nem scripts Lua do plugin.",
	}),
	lua({
		slug: "waluna-assets-write-base64",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_base64",
		title: "Escrever arquivo a partir de base64",
		signature: "waluna.assets.write_base64(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Decodifica base64 e grava os bytes na pasta do plugin.",
		behavior:
			"Valida o caminho com as mesmas regras de write, decodifica content como base64 padrão, cria diretórios pai e grava os bytes. Base64 inválido lança erro.",
		params: [
			p("path", "string", "Caminho relativo do arquivo de destino.", true),
			p("content", "string", "Conteúdo codificado em base64.", true),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.assets.write_base64("cache/avatar.png", "iVBORw0KGgo=")`,
		usage:
			"Use para gravar imagens e binários recebidos por HTTP ou embutidos em configurações do plugin.",
		integration:
			"Cria pastas intermediárias automaticamente dentro de plugins/<plugin_id>/. As mesmas extensões e arquivos protegidos de write são bloqueados.",
	}),
	lua({
		slug: "waluna-assets-write-bytes",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_bytes",
		title: "Escrever bytes crus",
		signature: "waluna.assets.write_bytes(path: string, content: string): nil",
		permission: "assets:write",
		summary: "Grava uma string Lua como bytes crus dentro do plugin.",
		behavior:
			"Valida o caminho de escrita, cria diretórios pai e grava os bytes da string sem conversão de texto. Aceita conteúdo vindo de read_bytes ou montado pelo script.",
		params: [
			p("path", "string", "Caminho relativo do arquivo de destino.", true),
			p("content", "string", "Bytes crus em uma string Lua.", true),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `local bytes = waluna.assets.read_bytes("assets/origem.bin")
waluna.assets.write_bytes("cache/copia.bin", bytes)`,
		usage:
			"Use para copiar arquivos binários, gerar caches ou persistir respostas binárias baixadas via waluna.http.download.",
		integration:
			"Segue as mesmas restrições de write: sem plugin.json, entrada ou scripts Lua, apenas caminhos relativos dentro do plugin.",
	}),
	lua({
		slug: "waluna-assets-write-json",
		kind: "função",
		module: "waluna.assets",
		category: "Assets",
		name: "waluna.assets.write_json",
		title: "Gravar JSON na pasta do plugin",
		signature: "waluna.assets.write_json(path: string, value: any): nil",
		permission: "assets:write",
		summary: "Serializa um valor Lua em JSON e grava no plugin.",
		behavior:
			"Converte value para JSON, valida o caminho de escrita, cria diretórios pai e grava JSON indentado. Bloqueia os mesmos arquivos protegidos de write.",
		params: [
			p("path", "string", "Caminho relativo do arquivo JSON.", true),
			p("value", "any", "Valor Lua serializável em JSON.", true),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.assets.write_json("cache/sessao.json", {
  count = 2,
  lastKey = "154587:1"
})`,
		usage:
			"Use para cache estruturado ou arquivos de dados do plugin que não precisam ir para o storage privado.",
		integration:
			"O JSON fica em plugins/<plugin_id>/<path> e pode ser lido com waluna.assets.read_json_file. O storage privado continua sendo a opção recomendada para estado simples.",
	}),
	lua({
		slug: "waluna-schedule-every",
		kind: "função",
		module: "waluna.schedule",
		category: "Agendamento",
		name: "waluna.schedule.every",
		title: "Agendar hook recorrente",
		signature: "waluna.schedule.every(options: ScheduleOptions): PluginScheduleStatus",
		permission: "schedule:write",
		summary: "Registra uma tarefa periódica que chama um hook do plugin.",
		behavior:
			"Exige id identificador de até 80 caracteres e hook com até 120 caracteres usando A-Z, a-z, 0-9, hífen, underscore e ponto. O intervalo pode vir em every, intervalSeconds, every_seconds, seconds ou na forma textual com unidades s, sec, secs, second, seconds, m, min, mins, minute, minutes, h, hr, hrs, hour, hours, d, day, days, w, week, weeks, mo, month, months, mes ou meses. O mínimo é 60 segundos e o máximo é 366 dias, equivalente a 31622400 segundos. runOnRegister é booleano e padrão false. Devolve o status normalizado e persiste em __schedules.json no storage do plugin.",
		params: [
			p("id", "string", "Identificador da schedule com até 80 caracteres.", true),
			p("hook", "string", "Nome do hook do plugin chamado a cada execução.", true),
			p("every | intervalSeconds | every_seconds | seconds", "string | integer", "Intervalo entre 60s e 366d. Texto aceita unidades como 30m, 2h, 1d e 1mo."),
			p("runOnRegister", "boolean", "Executa o hook imediatamente no registro. Padrão false."),
		],
		returns: [
			r("string", "ID da schedule.", "id"),
			r("string", "Hook chamado.", "hook"),
			r("integer", "Intervalo em segundos.", "intervalSeconds"),
			r("boolean", "Se roda no registro.", "runOnRegister"),
			r("integer", "Timestamp de criação.", "registeredAt"),
			r("integer", "Timestamp da última alteração.", "updatedAt"),
			r("integer | nil", "Próxima execução prevista.", "nextRunAt"),
			r("integer | nil", "Última execução.", "lastRunAt"),
			r("integer | nil", "Último sucesso.", "lastSuccessAt"),
			r("integer | nil", "Último erro.", "lastErrorAt"),
			r("string | nil", "Mensagem do último erro.", "lastError"),
			r("integer", "Total de execuções.", "runCount"),
			r("integer", "Execuções com sucesso.", "successCount"),
			r("integer", "Execuções com falha.", "failureCount"),
			r("boolean", "Indica execução em andamento.", "running"),
		],
		example: `waluna.schedule.every({
  id = "sync",
  hook = "on_sync_tick",
  every = "30m",
  runOnRegister = false
})`,
		usage:
			"Use para sincronizações periódicas, limpeza de cache do plugin ou atualização de dados externos que não devem rodar a cada evento do app.",
		integration:
			"O scheduler do PluginManager chama o hook mesmo que o app esteja ocioso e persiste o estado em plugin-storage/<plugin_id>/__schedules.json. Limpe no on_plugin_disabled com schedule.clear.",
	}),
	lua({
		slug: "waluna-schedule-register",
		kind: "alias",
		module: "waluna.schedule",
		category: "Agendamento",
		name: "waluna.schedule.register",
		title: "Alias de schedule.every",
		signature: "waluna.schedule.register(options: ScheduleOptions): PluginScheduleStatus",
		permission: "schedule:write",
		summary: "Alias com o mesmo comportamento de waluna.schedule.every.",
		behavior:
			"Aponta para a mesma função Lua registrada em every. Aceita os mesmos campos id, hook, intervalo e runOnRegister e devolve o mesmo status persistido em __schedules.json.",
		params: [
			p("id", "string", "Identificador da schedule com até 80 caracteres.", true),
			p("hook", "string", "Nome do hook chamado na execução.", true),
			p("every | intervalSeconds | every_seconds | seconds", "string | integer", "Intervalo entre 60s e 366d.", true),
			p("runOnRegister", "boolean", "Executa imediatamente ao registrar. Padrão false."),
		],
		returns: [
			r("object", "Mesmo PluginScheduleStatus devolvido por every.", "status"),
		],
		example: `waluna.schedule.register({
  id = "limpeza",
  hook = "on_cleanup_tick",
  every = "1d"
})`,
		usage:
			"Use se o código do plugin já adota register como nome padrão. Os dois nomes convivem sem criar schedules duplicados desde que o id seja o mesmo.",
		integration:
			"É literalmente a mesma função de every no runtime. O estado compartilhado fica em plugin-storage/<plugin_id>/__schedules.json.",
		aliases: ["waluna.schedule.every"],
	}),
	lua({
		slug: "waluna-schedule-status",
		kind: "função",
		module: "waluna.schedule",
		category: "Agendamento",
		name: "waluna.schedule.status",
		title: "Consultar status de schedules",
		signature: "waluna.schedule.status(id?: string): PluginScheduleStatus | PluginScheduleStatus[] | nil",
		permission: "schedule:read",
		summary: "Retorna o status de uma schedule ou de todas as schedules do plugin.",
		behavior:
			"Com id, devolve o status correspondente ou nil se não existir. Sem id, devolve um array com todas as schedules do plugin ordenadas por id.",
		params: [p("id", "string", "ID de uma schedule específica. Opcional.")],
		returns: [
			r("object | array | nil", "Status único, lista de status ou nil."),
		],
		example: `local status = waluna.schedule.status("sync")
local todas = waluna.schedule.status()
waluna.log.info({ total = #todas, rodando = status and status.running })`,
		usage:
			"Use em modais de diagnóstico ou antes de recriar uma schedule para conferir contadores e último erro.",
		integration:
			"Os dados vêm do scheduler em memória e refletem o que está persistido em __schedules.json no storage do plugin.",
	}),
	lua({
		slug: "waluna-schedule-clear",
		kind: "função",
		module: "waluna.schedule",
		category: "Agendamento",
		name: "waluna.schedule.clear",
		title: "Remover schedule",
		signature: "waluna.schedule.clear(id: string): boolean",
		permission: "schedule:write",
		summary: "Remove uma schedule registrada pelo plugin.",
		behavior:
			"Remove a schedule pelo ID do plugin atual e devolve true quando ela existia. A remoção também atualiza o arquivo __schedules.json.",
		params: [p("id", "string", "ID da schedule a remover.", true)],
		returns: [r("boolean", "true quando a schedule foi encontrada e removida.")],
		example: `waluna.schedule.clear("sync")`,
		usage:
			"Chame no on_plugin_disabled e quando o usuário desativar uma sincronização periódica nas configurações do plugin.",
		integration:
			"A remoção impede novas execuções do hook agendado. Execuções já em andamento terminam normalmente antes de a schedule sumir.",
	}),
	lua({
		slug: "waluna-http-request",
		kind: "função",
		module: "waluna.http",
		category: "Integrações",
		name: "waluna.http.request",
		title: "Requisição HTTP",
		signature: "waluna.http.request(options: HttpRequestOptions): HttpResponse",
		permission: "http:request",
		summary: "Faz uma requisição HTTP pelo cliente Rust do núcleo.",
		behavior:
			"url é obrigatória e precisa começar com http:// ou https://. method é opcional e vira GET quando omitido, sempre em maiúsculas. headers aceita mapa de strings. body string é enviado como está; qualquer outro valor JSON é serializado e recebe content-type application/json. timeoutMs ou timeout_ms usa 15000 por padrão e é limitado entre 500 e 30000 ms. A resposta é limitada a 16 MiB e devolve ok booleano para status 2xx, status, headers, body como UTF-8 com perda e json convertido ou nil.",
		params: [
			p("url", "string", "URL http ou https de destino.", true),
			p("method", "string", "Método HTTP. Padrão GET."),
			p("headers", "table<string, string>", "Cabeçalhos da requisição."),
			p("body", "string | table | any", "Corpo como texto ou valor JSON."),
			p("timeoutMs | timeout_ms", "integer", "Timeout entre 500 e 30000 ms. Padrão 15000."),
		],
		returns: [
			r("boolean", "true quando o status está entre 200 e 299.", "ok"),
			r("integer", "Status HTTP numerico.", "status"),
			r("table", "Cabeçalhos da resposta.", "headers"),
			r("string", "Corpo em texto UTF-8 com perda.", "body"),
			r("any | nil", "Corpo JSON convertido ou nil quando não há JSON válido.", "json"),
		],
		example: `local res = waluna.http.request({
  url = "https://api.exemplo.invalid/status",
  method = "GET",
  headers = { ["user-agent"] = "WalunaPlugin/1.0" },
  timeoutMs = 15000
})
if res.ok then
  waluna.log.info({ resposta = res.json })
end`,
		usage:
			"Use para integrar APIs externas de metadados, notificações ou sincronização sem expor o sistema de arquivos ao Lua.",
		integration:
			"A requisição sai do processo Rust e não usa o proxy de mídia. O limite de 16 MiB protege a memória da VM Lua, que tem 4 MiB por padrão. Guarde credenciais fora do código fonte.",
	}),
	lua({
		slug: "waluna-http-download",
		kind: "função",
		module: "waluna.http",
		category: "Integrações",
		name: "waluna.http.download",
		title: "Baixar arquivo binário",
		signature: "waluna.http.download(options: HttpDownloadOptions): DownloadResponse",
		permission: "http:request",
		summary: "Baixa um arquivo por GET e devolve os bytes em base64.",
		behavior:
			"Sempre usa GET. url precisa começar com http:// ou https://. headers é opcional. timeoutMs ou timeout_ms usa 30000 por padrão e é limitado entre 500 e 120000 ms. O corpo é limitado a 16 MiB e devolve ok, status, headers, bytes com o tamanho em bytes e bodyBase64 com o conteúdo codificado.",
		params: [
			p("url", "string", "URL http ou https do arquivo.", true),
			p("headers", "table<string, string>", "Cabeçalhos opcionais."),
			p("timeoutMs | timeout_ms", "integer", "Timeout entre 500 e 120000 ms. Padrão 30000."),
		],
		returns: [
			r("boolean", "true para status 2xx.", "ok"),
			r("integer", "Status HTTP.", "status"),
			r("table", "Cabeçalhos da resposta.", "headers"),
			r("integer", "Tamanho do corpo em bytes.", "bytes"),
			r("string", "Conteúdo binário em base64.", "bodyBase64"),
		],
		example: `local arquivo = waluna.http.download({
  url = "https://exemplo.invalid/icone.png",
  timeoutMs = 30000
})
if arquivo.ok then
  waluna.assets.write_base64("cache/icone.png", arquivo.bodyBase64)
end`,
		usage:
			"Use para baixar imagens, cursores ou arquivos de dados que serão salvos com waluna.assets.write_base64.",
		integration:
			"Combina com write_base64 para persistir no plugin e com assets.url para servir o arquivo. O timeout máximo maior que o de request acomoda downloads lentos sem travar a VM.",
	}),
	lua({
		slug: "waluna-discord-set-activity",
		kind: "função",
		module: "waluna.discord",
		category: "Integrações",
		name: "waluna.discord.set_activity",
		title: "Definir Rich Presence no Discord",
		signature: "waluna.discord.set_activity(options: DiscordActivityInput): nil",
		permission: "discord:rpc",
		summary: "Publica a atividade atual do Waluna no Discord RPC.",
		behavior:
			"Os campos seguem camelCase: name, activityType, statusDisplayType, details, detailsUrl, state, stateUrl, largeImageKey, largeImageText, largeImageUrl, smallImageKey, smallImageText, smallImageUrl, startTimestamp e endTimestamp em inteiros de 64 bits, partyId, partyCurrentSize e partyMaxSize em inteiros de 32 bits, joinSecret, spectateSecret, matchSecret e buttons com itens { label, url }. A conexão exige WALUNA_DISCORD_APP_ID, conecta de forma preguiçosa e tenta reconectar uma vez se a primeira falha. Erros do serviço viram erro Lua.",
		params: [
			p("details", "string", "Linha principal exibida no Discord."),
			p("state", "string", "Linha secundária da atividade."),
			p("activityType", "string", "Tipo de atividade aceito pelo RPC."),
			p("statusDisplayType", "string", "Forma de exibição do status."),
			p("detailsUrl | stateUrl", "string", "Links associados às linhas."),
			p("largeImageKey | smallImageKey", "string", "Chaves ou URLs das imagens."),
			p("largeImageText | smallImageText", "string", "Textos alternativos das imagens."),
			p("startTimestamp | endTimestamp", "integer", "Timestamps em segundos."),
			p("partyId | partyCurrentSize | partyMaxSize", "string | integer", "Dados de party."),
			p("joinSecret | spectateSecret | matchSecret", "string", "Segredos opcionais do RPC."),
			p("buttons", "array<{label, url}>", "Botões exibidos no cartão."),
		],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.discord.set_activity({
  activityType = "watching",
  details = "Sousou no Frieren",
  state = "Episódio 1",
  largeImageKey = "frieren",
  startTimestamp = waluna.time.now(),
  buttons = {
    { label = "Waluna", url = "https://github.com/kyl8/waluna" }
  }
})`,
		usage:
			"Use no on_stream_started para atualizar a atividade e em on_player_pause para refletir pausa ou estado parado.",
		integration:
			"O plugin discord-rpc empacotado em core/bundled/plugins/discord-rpc/ é a referência de uso. Limpe a atividade no on_plugin_disabled com clear_activity e trate erro de conexão sem derrubar o hook.",
	}),
	lua({
		slug: "waluna-discord-clear-activity",
		kind: "função",
		module: "waluna.discord",
		category: "Integrações",
		name: "waluna.discord.clear_activity",
		title: "Limpar Rich Presence",
		signature: "waluna.discord.clear_activity(): nil",
		permission: "discord:rpc",
		summary: "Remove a atividade atual do Discord RPC.",
		behavior:
			"Pede ao serviço que limpe a atividade. Quando o Discord não está configurado ou já está desconectado, a chamada termina sem erro. Retorna nil.",
		params: [],
		returns: [r("nil", "Sem retorno.")],
		example: `waluna.discord.clear_activity()`,
		usage:
			"Chame em on_plugin_disabled, ao pausar a reprodução se o plugin quiser esconder a atividade ou quando o usuário desativar o RPC.",
		integration:
			"Não depende de reconectar: se o cliente RPC não estiver ativo, a limpeza é silenciosa. O plugin ainda precisa ter discord:rpc declarada no manifesto.",
	}),
];
