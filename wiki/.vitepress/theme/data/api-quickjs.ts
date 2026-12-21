import { js, p, r, type ApiEntry } from "./api-types";

export const quickjsEntries: ApiEntry[] = [
	js({
		slug: "quickjs-console",
		kind: "objeto",
		module: "globalThis",
		category: "Globais",
		name: "console",
		title: "Registrar logs da source",
		signature:
			"console.log(...itens) | console.info(...itens) | console.warn(...itens) | console.error(...itens) | console.debug(...itens)",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Envia mensagens da source para o log do core.",
		behavior:
			"console é um objeto congelado com os métodos log, info, warn, error e debug. Cada argumento é formatado antes de virar texto: strings passam direto, Error usa stack ou message e os demais valores passam por JSON.stringify com fallback para String. Os itens formatados são unidos por espaço. log e info chegam ao core como INFO, debug também cai em INFO, warn vira WARN e error vira WARN com a mensagem de contexto QuickJS source error. Todos os métodos devolvem undefined.",
		params: [
			p("...itens", "any[]", "Valores variádicos para formatar e registrar.", true),
		],
		returns: [r("void", "Nenhum valor é devolvido.")],
		example: `globalThis.source = {
  async search(query) {
    console.info("Buscando na source", query);
    console.warn("Resposta pequena", { query });
    return [];
  },
};`,
		usage:
			"Use para acompanhar buscas e decisões de parsing durante o desenvolvimento. Evite registrar cookies, tokens ou dados pessoais nos logs.",
		integration:
			"A ponte __walunaLog em core/src/infra/sources/quickjs_runtime.rs envia as mensagens ao tracing do core com o source_id. As linhas aparecem em <data_dir>/logs/waluna.log.YYYY-MM-DD.",
	}),
	js({
		slug: "quickjs-fetch",
		kind: "função",
		module: "globalThis",
		category: "Globais",
		name: "fetch",
		title: "Requisição HTTP direta",
		signature: "fetch(url: string, options?: FetchOptions): FetchResponse",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Faz requisições HTTP pelo cliente Rust do core e devolve uma resposta compatível com await.",
		behavior:
			"A bridge aceita apenas URLs http ou https e usa GET por padrão, convertendo options.method para maiúsculas. headers é um objeto simples de pares nome e valor. body em string é enviado como está; qualquer outro valor JSON é serializado. auth aceita boolean e aciona a sessão da source quando o manifesto declara hasAuth. timeoutMs define o limite da requisição e timeout_ms também é aceito como apelido. O retorno traz ok, status, statusText, url final, headers com get e entries, text(), json() e body. text() e json() são funções síncronas que devolvem valor direto, então await continua funcionando. Respostas 4xx e 5xx não lançam erro; verifique ok. Falhas de rede, URL inválida, timeout, corpo acima de 16 MiB ou sessão ausente com hasAuth lançam Error.",
		params: [
			p("url", "string", "URL http ou https de destino.", true),
			p("options.method", "string", "Verbo HTTP; padrão GET."),
			p("options.headers", "Record<string, string>", "Headers extras enviados na requisição."),
			p("options.body", "string | any", "Corpo textual ou valor serializável em JSON."),
			p("options.auth", "boolean", "Aplica cookies, headers salvos e Bearer token da sessão."),
			p("options.timeoutMs", "integer", "Timeout em milissegundos, ajustado para 500 a 45000."),
			p("options.timeout_ms", "integer", "Apelido aceito para timeoutMs."),
		],
		returns: [
			r("boolean", "true para status 2xx.", "ok"),
			r("integer", "Código HTTP da resposta.", "status"),
			r("string", "Frase de status canônica do servidor.", "statusText"),
			r("string", "URL final depois de redirects.", "url"),
			r("object", "Headers em minúsculas com get(chave) e entries().", "headers"),
			r("function", "Devolve o corpo como texto.", "text"),
			r("function", "Interpreta o corpo como JSON ou devolve null quando vazio.", "json"),
			r("string", "Mesmo texto do corpo, como propriedade.", "body"),
		],
		example: `globalThis.source = {
  async search(query) {
    const url = "https://api.exemplo.invalid/animes?q=" + encodeURIComponent(query);
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      timeoutMs: 8000,
    });
    if (!res.ok) throw new Error("HTTP " + res.status + " ao buscar " + query);
    const payload = await res.json();
    return payload.items || [];
  },
};`,
		usage:
			"Prefira fetch em endpoints públicos e em integrações que precisam do objeto de resposta completo. Para atalhos de GET e POST com json() já acoplado, use ctx.http.",
		integration:
			"Usa o cliente reqwest compartilhado em core/src/infra/sources/quickjs_runtime.rs, com user-agent Chrome, accept */*, origin e referer derivados da URL, até 10 redirects e timeout de conexão de 1,5s. O request é rastreado pelo RequestTracker quando a chamada tem __waluna_operation_id no contexto.",
		notes:
			"headers.get normaliza a chave para minúsculas. json() lança erro de sintaxe se o corpo não for JSON válido.",
	}),
	js({
		slug: "quickjs-url",
		kind: "classe",
		module: "globalThis",
		category: "Globais",
		name: "URL",
		title: "Manipular URLs com base opcional",
		signature: "new URL(input: string, base?: string): WalunaURL",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Interpreta URLs usando o parser Rust do core e expõe campos e searchParams.get.",
		behavior:
			"URL é a classe WalunaURL instalada no bootstrap. O construtor chama __walunaParseUrl com input e base opcional; quando base é omitida ou vazia, input precisa ser uma URL absoluta, e quando base existe, URLs relativas são resolvidas contra ela. O resultado expõe href, protocol com dois-pontos, hostname, host com porta quando houver, port, pathname, search com ponto de interrogação quando houver query, hash com cerquilha, origin e searchParams. searchParams oferece apenas get(key), que devolve string ou null; quando a query repete uma chave, o último valor prevalece no mapa. toString() devolve href. Entradas inválidas lançam Error com Invalid URL.",
		params: [
			p("input", "string", "URL absoluta ou relativa a ser interpretada.", true),
			p("base", "string", "URL base usada para resolver input relativo."),
		],
		returns: [
			r("string", "URL completa serializada.", "href"),
			r("string", "Esquema com dois-pontos, como https:.", "protocol"),
			r("string", "Host sem porta.", "hostname"),
			r("string", "Host com porta quando presente.", "host"),
			r("string", "Porta como texto ou string vazia.", "port"),
			r("string", "Caminho da URL.", "pathname"),
			r("string", "Query com prefixo de interrogação ou string vazia.", "search"),
			r("string", "Fragmento com prefixo de cerquilha ou string vazia.", "hash"),
			r("string", "Origem no formato esquema e host.", "origin"),
			r("object", "Objeto com apenas get(chave).", "searchParams"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const url = new URL("/busca", "https://exemplo.invalid");
    if (ctx.year) url.searchParams.get("ano");
    console.info(url.hostname, url.pathname, url.searchParams.get("q"));
    return [];
  },
};`,
		usage:
			"Use para montar ou inspecionar endpoints com query string. Como searchParams só tem get, monte parâmetros novos com encodeURIComponent em uma string ou array.",
		integration:
			"O bootstrap chama __walunaParseUrl, que usa a crate url em Rust e serializa o resultado para JSON antes de preencher a instância. A implementação fica em core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"searchParams não tem set, append, delete, keys, values, entries nem Symbol.iterator.",
	}),
	js({
		slug: "quickjs-btoa",
		kind: "função",
		module: "globalThis",
		category: "Globais",
		name: "btoa",
		title: "Codificar texto Latin1 em base64",
		signature: "btoa(input: string): string",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Codifica uma string Latin1 em base64 para headers e payloads.",
		behavior:
			"Percorre a string em blocos de três caracteres e devolve base64 com padding de canto igual. A implementação cobre apenas Latin1, ou seja, cada caractere precisa ter código até 255. Qualquer caractere acima de 255 lança Error com a mensagem btoa: character out of Latin1 range. Não há etapa UTF-8 embutida.",
		params: [
			p("input", "string", "Texto Latin1 a codificar.", true),
		],
		returns: [r("string", "Conteúdo codificado em base64.")],
		example: `const credencial = btoa("usuario:senha");
const headers = { authorization: "Basic " + credencial };
console.info(headers.authorization);`,
		usage:
			"Use para Basic Auth, tokens simples ou payloads cujo conteúdo já esteja em Latin1. Para texto UTF-8 com acentos ou emoji, converta o texto em bytes UTF-8 antes de codificar.",
		integration:
			"Instalada no bootstrap QuickJS em core/src/infra/sources/quickjs_runtime.rs, sem dependência do navegador.",
		notes:
			"O erro btoa: character out of Latin1 range acontece com caracteres como emoji ou símbolos fora do bloco Latin1.",
	}),
	js({
		slug: "quickjs-atob",
		kind: "função",
		module: "globalThis",
		category: "Globais",
		name: "atob",
		title: "Decodificar base64 para texto binário",
		signature: "atob(input: string): string",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Decodifica base64 devolvendo uma string binária Latin1.",
		behavior:
			"Remove tabs, quebras de linha, form feed, retorno e espaços, além de retirar os sinais de igual do final. Se o tamanho restante deixar resto 1 na divisão por 4, lança Error com atob: invalid base64 string. Qualquer caractere fora do alfabeto base64 lança Error com atob: invalid character. A saída é uma string binária com um caractere por byte; não há decodificação UTF-8 automática.",
		params: [
			p("input", "string", "Texto base64 com ou sem espaços e padding.", true),
		],
		returns: [r("string", "Bytes decodificados como string Latin1.")],
		example: `const resposta = "eyJvayI6dHJ1ZX0=";
const texto = atob(resposta);
const dados = JSON.parse(texto);
console.info(dados.ok);`,
		usage:
			"Use para ler payloads base64 de APIs ou inspecionar cookies e tokens. Para JSON com acentos, trate os bytes UTF-8 antes de JSON.parse.",
		integration:
			"Instalada no bootstrap QuickJS em core/src/infra/sources/quickjs_runtime.rs, com remoção de espaços antes da validação.",
		notes:
			"Não valida todos os bits de padding: apenas remove iguais finais e confere tamanho e alfabeto.",
	}),
	js({
		slug: "quickjs-settimeout",
		kind: "função",
		module: "globalThis",
		category: "Globais",
		name: "setTimeout",
		title: "Pausar a execução antes de chamar o callback",
		signature:
			"setTimeout(callback: (...args: any[]) => void, delay?: number, ...args: any[]): number",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Dorme de forma síncrona no QuickJS e chama o callback uma única vez.",
		behavior:
			"Normaliza delay com Number(delay) e corta para o intervalo de 0 a 8000ms; undefined, NaN e negativos viram 0. O bootstrap chama __walunaSleep, que bloqueia a thread do QuickJS, e em seguida invoca o callback de forma síncrona repassando ...args quando ele é função. O retorno é sempre 0. O host limita a espera pelo tempo restante do deadline da chamada, que sai do timeoutMs do manifesto e tem padrão de 20000ms; se o deadline já acabou, lança QuickJS source execution timed out. Não há fila de timers nem execução em segundo plano.",
		params: [
			p("callback", "function", "Função executada após a pausa.", true),
			p("delay", "number", "Milissegundos de espera; padrão 0 e máximo 8000."),
			p("...args", "any[]", "Argumentos repassados ao callback."),
		],
		returns: [r("number", "Sempre 0; não identifica um timer cancelável.")],
		example: `function pausa(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

globalThis.source = {
  async search(query) {
    await pausa(120);
    return [{ id: "ok", title: query }];
  },
};`,
		usage:
			"Use com Promise para backoff entre tentativas de HTTP ou para simular latência em testes. Mantenha pausas curtas para não estourar o timeout da source.",
		integration:
			"O bootstrap define setTimeout e o host expõe __walunaSleep em core/src/infra/sources/quickjs_runtime.rs. A pausa real é limitada pelo deadline total de execução da source, cujo padrão vem de timeoutMs no manifesto e é ajustado entre 500 e 90000ms.",
		notes:
			"Como a pausa bloqueia a thread, chamadas encadeadas somam tempo no timeout total da source.",
	}),
	js({
		slug: "quickjs-cleartimeout",
		kind: "função",
		module: "globalThis",
		category: "Globais",
		name: "clearTimeout",
		title: "Cancelar timer agendado",
		signature: "clearTimeout(id?: number): void",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Função vazia mantida por compatibilidade com código de navegador.",
		behavior:
			"clearTimeout não guarda timers nem interrompe pausas. Como setTimeout executa callback de forma síncrona antes de retornar, não existe timer pendente para cancelar. A função aceita qualquer argumento e devolve undefined.",
		params: [
			p("id", "number", "Identificador devolvido por setTimeout; ignorado."),
		],
		returns: [r("void", "Nenhum valor é devolvido.")],
		example: `const id = setTimeout(() => {
  console.info("executou");
}, 10);
clearTimeout(id);`,
		usage:
			"Use apenas ao reaproveitar código escrito para navegador. Em sources novas, dispense clearTimeout porque a pausa já terminou quando setTimeout retorna.",
		integration:
			"Definida no bootstrap QuickJS em core/src/infra/sources/quickjs_runtime.rs como função sem efeito.",
		notes:
			"Chamar clearTimeout não impede que um callback já agendado seja executado.",
	}),
	js({
		slug: "quickjs-setinterval",
		kind: "alias",
		module: "globalThis",
		category: "Globais",
		name: "setInterval",
		title: "Alias de setTimeout",
		signature:
			"setInterval(callback: (...args: any[]) => void, delay?: number, ...args: any[]): number",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Aponta para setTimeout e executa o callback uma única vez.",
		behavior:
			"setInterval é uma referência direta a setTimeout no bootstrap. Ele dorme o delay normalizado entre 0 e 8000ms, chama o callback uma vez de forma síncrona e devolve 0. Não existe repetição periódica, nem estado que continue ativo entre chamadas da source.",
		params: [
			p("callback", "function", "Função executada após a pausa.", true),
			p("delay", "number", "Milissegundos de espera; padrão 0 e máximo 8000."),
			p("...args", "any[]", "Argumentos repassados ao callback."),
		],
		returns: [r("number", "Sempre 0.")],
		example: `globalThis.source = {
  async search(query) {
    setInterval(() => {
      console.info("uma execução apenas", query);
    }, 30);
    return [];
  },
};`,
		usage:
			"Use somente para compatibilidade com trechos de navegador. Para polling dentro da source, prefira um laço com condição de parada e setTimeout com Promise.",
		integration:
			"É atribuído como globalThis.setInterval = globalThis.setTimeout no bootstrap de core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"Não é um intervalo recorrente. Cada chamada agenda uma única execução bloqueante.",
	}),
	js({
		slug: "quickjs-clearinterval",
		kind: "alias",
		module: "globalThis",
		category: "Globais",
		name: "clearInterval",
		title: "Alias de clearTimeout",
		signature: "clearInterval(id?: number): void",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Alias sem efeito de clearTimeout.",
		behavior:
			"clearInterval referencia a mesma função vazia de clearTimeout. Aceita qualquer argumento, não cancela nada e devolve undefined, já que setInterval também executa de forma síncrona.",
		params: [
			p("id", "number", "Identificador de intervalo; ignorado."),
		],
		returns: [r("void", "Nenhum valor é devolvido.")],
		example: `const id = setInterval(() => {
  console.info("executou");
}, 20);
clearInterval(id);`,
		usage:
			"Use só para compatibilidade ao portar código do navegador. Em código novo, não há timer recorrente para limpar.",
		integration:
			"É atribuído como globalThis.clearInterval = globalThis.clearTimeout no bootstrap de core/src/infra/sources/quickjs_runtime.rs.",
	}),
	js({
		slug: "quickjs-blocked-globals",
		kind: "ambiente",
		module: "globalThis",
		category: "Globais",
		name: "Globais bloqueados",
		title: "APIs de Node e sistema ausentes",
		signature:
			"require, process, fs, child_process, Deno, Bun, Buffer, __dirname, __filename: undefined",
		permission: "Sem permissão de plugin; bloqueado em toda source",
		summary: "O bootstrap fixa APIs de Node e runtimes externos como undefined e não graváveis.",
		behavior:
			"Os nomes require, process, fs, child_process, Deno, Bun, Buffer, __dirname e __filename são definidos em globalThis com value undefined, writable false e configurable false. Por isso typeof process, typeof require e typeof fs devolvem undefined e tentar redefinir esses nomes falha. A sandbox não tem DOM, então window, document, DOMParser e APIs de navegador também não existem. Só há sintaxe de script comum, com a exceção de export default, que é reescrito antes da execução. Nenhum acesso ao sistema de arquivos ou a processos é exposto.",
		params: [],
		returns: [
			r("undefined", "Todos os nomes bloqueados avaliam para undefined."),
		],
		example: `globalThis.source = {
  async search() {
    console.info(typeof require, typeof process, typeof document);
    return [];
  },
};`,
		usage:
			"Considere a sandbox como JavaScript puro de rede: sem Node, sem DOM e sem disco. Para HTML, baixe o texto e extraia os dados com expressões regulares ou funções de string.",
		integration:
			"Definido no bloco inicial de QUICKJS_BOOTSTRAP em core/src/infra/sources/quickjs_runtime.rs. O script da source é avaliado com ctx.eval em um runtime rquickjs com 64 MiB de memória e 1 MiB de stack.",
		notes:
			"import e export nomeado não são suportados; apenas a linha export default é convertida para globalThis.source = antes do carregamento.",
	}),
	js({
		slug: "quickjs-string-normalize",
		kind: "polyfill",
		module: "globalThis",
		category: "Globais",
		name: "String.prototype.normalize",
		title: "Fallback para normalização Unicode",
		signature: "String.prototype.normalize(form?: string): string",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Garante que strings tenham normalize, com fallback que devolve a própria string sem alterar.",
		behavior:
			"O bootstrap só define String.prototype.normalize quando ele não existe no runtime. Nesse caso instala uma função que ignora o argumento form e devolve String(this), sem fazer decomposição ou composição Unicode. Em builds do QuickJS que já trazem normalize nativo, o método original permanece ativo. Não há propriedades enumeráveis nem alteração de writable ou configurable no fallback.",
		params: [
			p("form", "string", "Forma Unicode como NFC ou NFD, ignorada pelo fallback."),
		],
		returns: [
			r("string", "String normalizada ou a própria string convertida com String(this)."),
		],
		example: `function chaveDeBusca(texto) {
  return String(texto).normalize("NFD").toLowerCase().trim();
}

console.info(chaveDeBusca("  Frieren  "));`,
		usage:
			"Use normalize para comparações de títulos, mas teste acentos no ambiente real. Se o fallback estiver ativo, normalize não remove diacríticos.",
		integration:
			"O polyfill condicional fica em QUICKJS_BOOTSTRAP, em core/src/infra/sources/quickjs_runtime.rs, e só é aplicado quando typeof String.prototype.normalize não é function.",
		notes:
			"O fallback não substitui acentos. Para busca tolerante, compare também títulos e aliases recebidos em ctx.titles e ctx.aliases.",
	}),
	js({
		slug: "quickjs-array-at",
		kind: "polyfill",
		module: "globalThis",
		category: "Globais",
		name: "Array.prototype.at",
		title: "Fallback para acesso por índice relativo",
		signature: "Array.prototype.at(index: number): any",
		permission: "Sem permissão de plugin; disponível em toda source habilitada",
		summary: "Garante Array.prototype.at com suporte a índices negativos.",
		behavior:
			"Se Array.prototype.at não existir, o bootstrap instala um método que resolve índice negativo somando length e devolve this[resolved]. Índices fora da faixa resultam em undefined e o array não é modificado. Quando o runtime já oferece at nativo, ele é mantido. O polyfill cobre arrays; strings não recebem at.",
		params: [
			p("index", "number", "Índice relativo; valores negativos contam a partir do fim.", true),
		],
		returns: [r("any", "Elemento na posição resolvida ou undefined.")],
		example: `const qualidades = ["480p", "720p", "1080p"];
const melhor = qualidades.at(-1);
const ausente = qualidades.at(9);
console.info(melhor, ausente);`,
		usage:
			"Use at(-1) para pegar o último episódio, stream ou item de uma lista sem calcular length - 1.",
		integration:
			"Definido condicionalmente em QUICKJS_BOOTSTRAP, em core/src/infra/sources/quickjs_runtime.rs, somente se typeof Array.prototype.at não for function.",
		notes:
			"Não há polyfill equivalente para String.prototype.at; em strings use slice(-1) ou charAt.",
	}),
	js({
		slug: "quickjs-ctx",
		kind: "objeto",
		module: "ctx",
		category: "Contexto",
		name: "ctx",
		title: "Contexto de execução da source",
		signature: "ctx: SourceContext & { auth, http, browser, log }",
		permission: "Injetado em todo método chamado pelo core",
		summary: "Objeto congelado recebido como último argumento dos métodos da source.",
		behavior:
			"Antes de cada chamada, o SourceManager prepara um SourceContext com o perfil ativo, sourceId, sourceAuth, metadados de match e chaves opcionais de API. O bootstrap cria createRuntimeContext: espalha os campos do contexto base, garante sourceId a partir de baseContext.sourceId ou sourceAuth.sourceId, define profileId a partir do contexto ou de sourceAuth.profileId com fallback default, e anexa auth, http, browser e log. O objeto final é congelado. Campos opcionais sem valor podem chegar como null, listas vazias ou objeto extra vazio. sourceAuth carrega profileId, sourceId da sessão (que pode ser diferente por causa de authSessionSource), hasAuth, auth opcional, sourceAuthDir, sessionPath e cacheBaseDir.",
		params: [],
		returns: [
			r("string", "ID da source em execução.", "sourceId"),
			r("string", "ID do perfil ativo.", "profileId"),
			r("object", "Dados de autenticação e caminhos da sessão.", "sourceAuth"),
			r("object", "Sessão da source com hasAuth, getSession, getCookieHeader, getBearerToken e refreshSession.", "auth"),
			r("object", "HTTP do core com request, get e post.", "http"),
			r("object", "Inspetor de player com inspect.", "browser"),
			r("function", "Atalho para log em nível info.", "log"),
			r("integer | null", "ID do AniList quando a chamada veio do app.", "anilistId"),
			r("integer | null", "ID do MyAnimeList quando disponível.", "malId"),
			r("string[]", "Títulos conhecidos para busca.", "titles"),
			r("string[]", "Títulos alternativos e sinônimos.", "aliases"),
			r("integer | null", "Ano do anime.", "year"),
			r("string | null", "Formato como TV ou MOVIE.", "format"),
			r("number | null", "Número do episódio em contexto de reprodução.", "episode"),
			r("integer | null", "Temporada.", "season"),
			r("string | null", "Preferência de áudio, como sub, dub ou auto.", "audioPreference"),
			r("object", "Valores extras da chamada, incluindo chaves de API injetadas quando houver.", "extra"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const titulos = [query, ...(ctx.titles || []), ...(ctx.aliases || [])];
    console.info("perfil", ctx.profileId, "source", ctx.sourceId, titulos.length);
    return [];
  },
};`,
		usage:
			"Use ctx em todos os métodos para adaptar a busca a títulos alternativos, ano, preferência de áudio e sessão do perfil, sem variáveis globais compartilhadas.",
		integration:
			"prepare_runtime_context em core/src/infra/sources/manager.rs monta o contexto e injeta tmdbApiKey e fanartTvApiKey a partir de WALUNA_USER_KEYS_FILE quando faltam. O bootstrap em core/src/infra/sources/quickjs_runtime.rs cria o objeto congelado e __walunaInvoke passa ctx como último argumento.",
		notes:
			"ctx é congelado, ou seja, atribuir ctx.anilistId lança TypeError em modo estrito ou falha silenciosamente. Guarde estado local em variáveis da função.",
	}),
	js({
		slug: "quickjs-ctx-log",
		kind: "função",
		module: "ctx",
		category: "Contexto",
		name: "ctx.log",
		title: "Log rápido em nível info",
		signature: "ctx.log(...itens: any[]): void",
		permission: "Sem permissão de plugin; disponível em todo ctx",
		summary: "Atalho para registrar mensagens em nível info a partir do contexto.",
		behavior:
			"ctx.log recebe itens variádicos, aplica a mesma formatação do console e chama __walunaLog com nível info. É equivalente a console.info(...itens) e devolve undefined.",
		params: [
			p("...itens", "any[]", "Valores para formatar e registrar.", true),
		],
		returns: [r("void", "Nenhum valor é devolvido.")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    ctx.log("validando sessão", ctx.auth.hasAuth);
    return { ok: ctx.auth.hasAuth };
  },
};`,
		usage:
			"Use para diagnósticos rápidos sem importar console. Prefira console.warn para avisos e console.error para falhas que merecem destaque no log.",
		integration:
			"Definido em createRuntimeContext, em core/src/infra/sources/quickjs_runtime.rs, e ligado a __walunaLog com source_id no tracing do core.",
	}),
	js({
		slug: "quickjs-ctx-http",
		kind: "objeto",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http",
		title: "Cliente HTTP do contexto",
		signature: "ctx.http: { request, get, post }",
		permission: "Sem permissão de plugin; auth depende de hasAuth e sessão",
		summary: "Expõe request, get e post com resposta já normalizada e json() síncrono.",
		behavior:
			"createRuntimeContext cria um objeto novo por invocação com três métodos: request(url, options), get(url, options) e post(url, options). Todos chamam __walunaHttpRequest com opções serializadas em JSON e passam a resposta por makeResponse, que devolve ok, status, statusText, headers em minúsculas, text, body, url e a função json(). json() já devolve o valor parseado, sem Promise, e retorna null para corpo vazio. As regras de transporte são as mesmas de fetch: apenas http e https, timeout padrão de 10s ajustado entre 500 e 45000ms e limitado ao deadline da source, até 10 redirects, resposta máxima de 16 MiB, headers padrão accept, user-agent, origin e referer, e status 4xx ou 5xx sem exceção.",
		params: [],
		returns: [
			r("function", "Faz uma requisição com método e opções arbitrários.", "request"),
			r("function", "atalho que força method GET.", "get"),
			r("function", "Atalho que força method POST.", "post"),
		],
		example: `globalThis.source = {
  async getInfo(result, ctx) {
    const res = await ctx.http.get(result.url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  },
};`,
		usage:
			"Use ctx.http em praticamente todo acesso HTTP da source. get e post deixam o código mais curto e json() evita repetir JSON.parse(res.text).",
		integration:
			"É montado em createRuntimeContext, em core/src/infra/sources/quickjs_runtime.rs, usando o mesmo cliente reqwest e o mesmo rastreamento de requisições de fetch. O objeto ctx.http não é congelado, mas é recriado a cada chamada e não persiste entre métodos.",
		notes:
			"Erros de transporte chegam como Error com prefixo ctx.http.METHOD URL failed: motivo. Respostas HTTP de erro não lançam, apenas retornam ok false.",
	}),
	js({
		slug: "quickjs-ctx-http-request",
		kind: "método",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.request",
		title: "Requisição HTTP com controle total",
		signature:
			"ctx.http.request(url: string, options?: HttpRequestOptions): HttpResponse",
		permission: "Sem permissão de plugin; auth true exige manifesto com hasAuth e sessão salva",
		summary: "Executa requisições HTTP com método, headers, body, timeout e sessão configuráveis.",
		behavior:
			"options.method usa GET quando ausente, é convertido para maiúsculas e rejeitado se inválido. headers aceita um objeto de strings. body em string é enviado cru; outros valores JSON são serializados. timeoutMs tem padrão de 10000ms, com ajuste para o intervalo de 500 a 45000ms e corte pelo deadline total da source. Com auth true, se o manifesto tem hasAuth e existe sessão, o core injeta headers salvos, Cookie e Authorization Bearer, renova a sessão quando expiresAt está a menos de 20 minutos e repete a requisição uma vez após 401 ou 403 forçando refresh. Se hasAuth é true e falta sessão, o erro AUTH_REQUIRED é lançado e convertido para auth_required. Se hasAuth é false, auth true não aplica credenciais e não falha. Set-Cookie de respostas bem-sucedidas atualiza a sessão salva; 401 ou 403 removem a sessão quando o refresh não funciona. Respostas de erro HTTP não lançam exceção.",
		params: [
			p("url", "string", "URL http ou https de destino.", true),
			p("options.method", "string", "Verbo HTTP, como GET, POST, PUT ou DELETE."),
			p("options.headers", "Record<string, string>", "Headers extras; sobrescrevem os headers salvos quando têm o mesmo nome."),
			p("options.body", "string | any", "String crua ou valor serializável em JSON."),
			p("options.auth", "boolean", "Usa a sessão da source na requisição."),
			p("options.timeoutMs", "integer", "Timeout em milissegundos entre 500 e 45000."),
		],
		returns: [
			r("boolean", "true quando o status final está em 2xx.", "ok"),
			r("integer", "Código HTTP final.", "status"),
			r("string", "Frase canônica do status.", "statusText"),
			r("Record<string, string>", "Headers da resposta em minúsculas; valores repetidos viram lista separada por vírgula.", "headers"),
			r("string", "Corpo como texto.", "text"),
			r("string", "Apelido de text.", "body"),
			r("function", "Pede o JSON do corpo e devolve o valor já parseado.", "json"),
			r("string", "URL final após redirects.", "url"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const res = await ctx.http.request("https://api.exemplo.invalid/busca", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
      timeoutMs: 12000,
    });
    if (!res.ok) throw new Error("Busca falhou com HTTP " + res.status);
    const dados = await res.json();
    return dados.items || [];
  },
};`,
		usage:
			"Use request quando precisar de verbos diferentes de GET e POST, de corpo cru ou de controle explícito de headers e timeout. Para uso autenticado, passe auth true em vez de montar Cookie manualmente.",
		integration:
			"O host chama perform_http_request em core/src/infra/sources/quickjs_runtime.rs. Sessões são lidas e gravadas via ProfileManager, e a renovação usa renewUrl e renewHeaders do manifesto. Cada requisição entra no RequestTracker com source_id e operation_id quando existe correlação de player.",
		notes:
			"O retry depois de 401 ou 403 só acontece uma vez. Se o refresh falhar, a sessão salva é removida e a resposta 401 ou 403 original é devolvida.",
	}),
	js({
		slug: "quickjs-ctx-http-get",
		kind: "método",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.get",
		title: "Atalho para GET",
		signature:
			'ctx.http.get(url: string, options?: Omit<HttpRequestOptions, "method">): HttpResponse',
		permission: "Sem permissão de plugin; auth true exige manifesto com hasAuth e sessão salva",
		summary: "Monta uma requisição GET e devolve a resposta normalizada.",
		behavior:
			"http.get espalha options e aplica method GET depois do espalhamento, então qualquer options.method enviado é ignorado. O restante é idêntico a ctx.http.request: headers, body, auth true e timeoutMs, resposta com json() síncrono, tratamento de sessão e renovação automática.",
		params: [
			p("url", "string", "URL http ou https de destino.", true),
			p("options.headers", "Record<string, string>", "Headers extras."),
			p("options.auth", "boolean", "Usa a sessão da source."),
			p("options.timeoutMs", "integer", "Timeout entre 500 e 45000ms."),
		],
		returns: [
			r("boolean", "true para status 2xx.", "ok"),
			r("integer", "Código HTTP.", "status"),
			r("string", "Corpo textual.", "text"),
			r("function", "Interpreta o corpo como JSON.", "json"),
		],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const res = await ctx.http.get("https://api.exemplo.invalid/me", {
      auth: true,
    });
    return { ok: res.ok, status: res.status };
  },
};`,
		usage:
			"Use para endpoints de leitura, páginas HTML e validações de sessão com auth true.",
		integration:
			"Implementado no bootstrap como http.get = (url, options = {}) => http.request(url, { ...(options || {}), method: \"GET\" }). A resposta segue o payload de core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"options.method não tem efeito aqui, porque GET é aplicado por último.",
	}),
	js({
		slug: "quickjs-ctx-http-post",
		kind: "método",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.post",
		title: "Atalho para POST",
		signature:
			'ctx.http.post(url: string, options?: Omit<HttpRequestOptions, "method">): HttpResponse',
		permission: "Sem permissão de plugin; auth true exige manifesto com hasAuth e sessão salva",
		summary: "Monta uma requisição POST e devolve a resposta normalizada.",
		behavior:
			"http.post espalha options e aplica method POST por último, ignorando options.method. body string vai cru; objetos e arrays são serializados em JSON. Normalmente combine com headers content-type application/json. O restante do transporte, sessão e retorno segue ctx.http.request.",
		params: [
			p("url", "string", "URL http ou https de destino.", true),
			p("options.headers", "Record<string, string>", "Headers extras, como content-type."),
			p("options.body", "string | any", "Corpo textual ou dado serializável em JSON."),
			p("options.auth", "boolean", "Usa a sessão da source."),
			p("options.timeoutMs", "integer", "Timeout entre 500 e 45000ms."),
		],
		returns: [
			r("boolean", "true para status 2xx.", "ok"),
			r("integer", "Código HTTP.", "status"),
			r("string", "Corpo textual.", "text"),
			r("function", "Interpreta o corpo como JSON.", "json"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const res = await ctx.http.post("https://api.exemplo.invalid/busca", {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const dados = await res.json();
    return dados.items || [];
  },
};`,
		usage:
			"Use em APIs de busca que aceitam corpo JSON, formulários e endpoints de login que recebem credenciais no corpo.",
		integration:
			"Implementado no bootstrap como http.post = (url, options = {}) => http.request(url, { ...(options || {}), method: \"POST\" }). O tracking e o cliente reqwest ficam em core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"options.method não tem efeito aqui, porque POST é aplicado por último.",
	}),
	js({
		slug: "quickjs-ctx-auth",
		kind: "objeto",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth",
		title: "Acesso à sessão da source",
		signature:
			"ctx.auth: { hasAuth, getSession, getCookieHeader, getBearerToken, refreshSession }",
		permission: "Manifesto com hasAuth para dados de sessão; sempre presente em ctx",
		summary: "Objeto congelado com leitura, inspeção e renovação da sessão do perfil ativo.",
		behavior:
			"createRuntimeContext monta ctx.auth congelado a partir de baseContext.sourceAuth e de funções nativas do host. hasAuth é um booleano fixo vindo do manifesto. getSession, getCookieHeader e getBearerToken leem a sessão do perfil ativo para o authSessionSource, aplicando renovação automática quando o token expira em menos de 20 minutos e há renewUrl e refreshToken. Sem hasAuth, getSession devolve null e os getters de texto devolvem string vazia. refreshSession força uma tentativa de renovação e devolve boolean. Erros de banco ou de transporte podem virar exceções JS; ausência de sessão normalmente vira null ou string vazia.",
		params: [],
		returns: [
			r("boolean", "Indica se o manifesto declara autenticação.", "hasAuth"),
			r("function", "Devolve a sessão em camelCase ou null.", "getSession"),
			r("function", "Devolve o valor do header Cookie ou string vazia.", "getCookieHeader"),
			r("function", "Devolve o access token ou string vazia.", "getBearerToken"),
			r("function", "Força refresh e devolve true em sucesso.", "refreshSession"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    if (ctx.auth.hasAuth && !ctx.auth.getBearerToken()) {
      throw new Error("AUTH_REQUIRED: faça login para buscar");
    }
    return [];
  },
};`,
		usage:
			"Use ctx.auth para decidir se exige login, inspecionar a sessão e montar fluxos de renovação. Em requisições comuns, prefira auth true em ctx.http ou fetch para que o core injete e renove tudo sozinho.",
		integration:
			"As funções chamam __walunaAuthGetSession, __walunaAuthGetCookieHeader, __walunaAuthGetBearerToken e __walunaAuthRefresh em core/src/infra/sources/quickjs_runtime.rs, que operam com ProfileManager e o manifesto da source. O authSessionSource permite compartilhar a sessão com outra source.",
		notes:
			"ctx.auth é congelado. Guardar o token em variável local não o renova entre chamadas da source.",
	}),
	js({
		slug: "quickjs-ctx-auth-has-auth",
		kind: "propriedade",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth.hasAuth",
		title: "Indicador de source autenticada",
		signature: "ctx.auth.hasAuth: boolean",
		permission: "Disponível em todo ctx; reflete hasAuth do manifesto",
		summary: "Diz se o manifesto declara que a source tem fluxo de login.",
		behavior:
			"O booleano é fixado no bootstrap a partir de Boolean(baseContext.sourceAuth?.hasAuth). O SourceManager preenche sourceAuth.hasAuth com source.manifest.has_auth, então o valor acompanha o campo hasAuth do manifesto, e não a existência de uma sessão salva. Use getSession ou getBearerToken para saber se há credenciais.",
		params: [],
		returns: [r("boolean", "true quando o manifesto declara hasAuth.")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    if (!ctx.auth.hasAuth) return { ok: true, status: "public" };
    const res = await ctx.http.get("https://api.exemplo.invalid/me", { auth: true });
    return { ok: res.ok };
  },
};`,
		usage:
			"Use para caminhos públicos sem login e para decidir se testAuth deve chamar o endpoint de validação.",
		integration:
			"Vem de RuntimeSourceAuthContext.has_auth preenchido em prepare_runtime_context, em core/src/infra/sources/manager.rs, e é congelado em createRuntimeContext no QuickJS.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-session",
		kind: "método",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth.getSession",
		title: "Ler a sessão salva",
		signature: "ctx.auth.getSession(): SourceSession | null",
		permission: "Sessão do perfil ativo; depende de hasAuth no manifesto",
		summary: "Devolve a sessão da source em camelCase ou null quando ausente.",
		behavior:
			"Lê a sessão do perfil ativo para o authSessionSource. Se hasAuth é false, devolve null sem consultar o banco. Quando existe sessão e há token com expiração próxima, aplica renovação automática antes de devolver. O objeto resultante tem profileId, sourceId, cookies, rawCookie, accessToken, refreshToken, headers, expiresAt e metadata. Cookies trazem name, value, domain, path, expiresAt, httpOnly, secure e sameSite; metadata traz createdAt, updatedAt, lastRenewAttempt, renewFailures e lastSuccessfulRequest. Campos opcionais ausentes são omitidos pelo serde.",
		params: [],
		returns: [
			r("SourceSession | null", "Sessão persistida com cookies, tokens e metadados, ou null."),
		],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const sessao = ctx.auth.getSession();
    if (!sessao) return { ok: false, hasSession: false };
    return {
      ok: true,
      hasSession: true,
      expiraEm: sessao.expiresAt || null,
      cookies: sessao.cookies.length,
    };
  },
};`,
		usage:
			"Use para checar expiração, contar cookies ou inspecionar metadados de renovação sem expor o token em logs.",
		integration:
			"Chama read_renewed_session e serializa SourceSession em core/src/infra/sources/quickjs_runtime.rs. Os dados ficam por perfil e source via ProfileManager e podem ser vistos nos endpoints /sources/:id/auth/session, /sources/:id/auth/test e /sources/auth.",
		notes:
			"A serialização da sessão não usa skip para todos os campos opcionais, então rawCookie, accessToken, refreshToken, headers e expiresAt podem não aparecer quando são None. Trate-os como opcionais.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-cookie-header",
		kind: "método",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth.getCookieHeader",
		title: "Obter header Cookie montado",
		signature: "ctx.auth.getCookieHeader(): string",
		permission: "Sessão do perfil ativo; depende de hasAuth no manifesto",
		summary: "Devolve os cookies da sessão já serializados no formato de header.",
		behavior:
			"Se hasAuth é false ou não há sessão, devolve string vazia. Caso contrário lê a sessão com renovação automática e monta o header: usa rawCookie quando presente e não vazio; senão junta cookies com nome não vazio e não expirados no formato nome=valor separados por ponto e vírgula e espaço.",
		params: [],
		returns: [r("string", "Valor pronto para o header Cookie ou string vazia.")],
		example: `globalThis.source = {
  async search(query, ctx) {
    const cookie = ctx.auth.getCookieHeader();
    const headers = { accept: "application/json" };
    if (cookie) headers.cookie = cookie;
    const res = await ctx.http.get("https://api.exemplo.invalid/busca?q=" + encodeURIComponent(query), { headers });
    return res.ok ? await res.json() : [];
  },
};`,
		usage:
			"Use quando a API exigir o header Cookie em um pedido que não deve usar auth true, como requisições a um host diferente do configurado na sessão. Para o fluxo normal, auth true já injeta o cookie.",
		integration:
			"Chama get_cookie_header no host de core/src/infra/sources/quickjs_runtime.rs, que usa serialize_cookies ou rawCookie da sessão do perfil ativo. Um cookie expirado é filtrado pela data expiresAt.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-bearer-token",
		kind: "método",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth.getBearerToken",
		title: "Obter access token",
		signature: "ctx.auth.getBearerToken(): string",
		permission: "Sessão do perfil ativo; depende de hasAuth no manifesto",
		summary: "Devolve o access token da sessão sem o prefixo Bearer.",
		behavior:
			"Com hasAuth false ou sem sessão, devolve string vazia. Quando existe sessão, aplica renovação automática se o token está perto de expirar e devolve session.accessToken ou string vazia. O valor bruto não inclui o prefixo Bearer.",
		params: [],
		returns: [r("string", "Access token ou string vazia.")],
		example: `globalThis.source = {
  async search(query, ctx) {
    const token = ctx.auth.getBearerToken();
    const headers = { authorization: "Bearer " + token };
    const res = await ctx.http.get("https://api.exemplo.invalid/busca?q=" + encodeURIComponent(query), { headers });
    return res.ok ? await res.json() : [];
  },
};`,
		usage:
			"Use quando precisar repassar o token a um serviço diferente ou validar manualmente a presença de login. Evite registrar o token em log.",
		integration:
			"Chama get_bearer_token em core/src/infra/sources/quickjs_runtime.rs, que lê a sessão renovada do perfil ativo via ProfileManager. O accessToken é extraído do login OAuth, JWT ou cookies Supabase conforme o manifesto.",
	}),
	js({
		slug: "quickjs-ctx-auth-refresh-session",
		kind: "método",
		module: "ctx.auth",
		category: "Autenticação",
		name: "ctx.auth.refreshSession",
		title: "Forçar renovação de sessão",
		signature: "ctx.auth.refreshSession(): boolean",
		permission: "Sessão do perfil ativo e configuração renewUrl no manifesto",
		summary: "Tenta renovar o token agora e informa se a sessão foi atualizada.",
		behavior:
			"Retorna false imediatamente quando hasAuth é false, quando não existe sessão, quando o auth config não tem renewUrl ou quando falta refreshToken. Caso contrário faz POST JSON com refresh_token para renewUrl, usando renewHeaders e, se esses headers não definirem authorization, o accessToken atual como Bearer. Em resposta 2xx lê access_token, refresh_token, expires_at em segundos ou expires_in em segundos, sincroniza cookies Supabase quando aplicável, zera renewFailures, salva a sessão e retorna true. Se a resposta falhar mas outra requisição já tiver trocado o refresh token ou o access token, adota a sessão nova e retorna true. Em falha real incrementa renewFailures, salva os metadados e retorna false.",
		params: [],
		returns: [r("boolean", "true quando a sessão foi renovada ou atualizada por outra chamada.")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const renovado = ctx.auth.refreshSession();
    const res = await ctx.http.get("https://api.exemplo.invalid/me", { auth: true });
    return { ok: res.ok, renovado };
  },
};`,
		usage:
			"Use em recuperação explícita após erro de autenticação ou em um botão de revalidar sessão. O uso normal de ctx.http com auth true já faz refresh preventivo e retry automático.",
		integration:
			"Chama force_refresh_session e renew_session_if_needed em core/src/infra/sources/quickjs_runtime.rs. O auth config vem do manifesto ou da source referenciada por authSessionSource; os campos renewUrl e renewHeaders ficam em auth no manifesto.",
		notes:
			"A renovação usa timeout fixo de 10000ms e envia accept e content-type application/json.",
	}),
	js({
		slug: "quickjs-ctx-browser",
		kind: "objeto",
		module: "ctx.browser",
		category: "Browser",
		name: "ctx.browser",
		title: "Inspetor de players em WebView oculta",
		signature: "ctx.browser: { inspect }",
		permission: "Sem permissão de plugin; inspetor disponível no desktop com WebView configurada",
		summary: "Permite abrir uma página de player em navegador oculto e coletar URLs reproduzíveis.",
		behavior:
			"ctx.browser é um objeto congelado com apenas inspect(url, options). A chamada delega ao SourceBrowserInspector registrado no core. No desktop, o inspetor usa uma WebView Tauri oculta e filtra anúncios. Em ambientes sem inspetor, como o core standalone ou chamadas fora do app desktop, inspect devolve o resultado padrão com available false, blocked false, adInterstitial false, urls vazio e error null. O objeto é recriado a cada invocação e seus métodos são síncronos na visão do JavaScript.",
		params: [],
		returns: [
			r("function", "Inspeciona uma URL de player e devolve URLs encontradas.", "inspect"),
		],
		example: `globalThis.source = {
  async getStreams(episode, ctx) {
    const pagina = episode && episode.embedUrl;
    if (!pagina) return [];
    const achado = ctx.browser.inspect(pagina, { referer: "https://exemplo.invalid/" });
    if (!achado.available) return [];
    return (achado.urls || []).map((item) => ({ url: item.url, quality: "Auto" }));
  },
};`,
		usage:
			"Use como último recurso para players que montam o stream em JavaScript e não expõem URL direta no HTML. Mantenha fallback quando available for false.",
		integration:
			"Criado em createRuntimeContext, em core/src/infra/sources/quickjs_runtime.rs, e ligado a __walunaBrowserInspect. No desktop, TauriBrowserInspector em apps/desktop/native/src/source_browser.rs é injetado com with_browser_inspector em core/src/core.rs.",
		notes:
			"É uma chamada cara: reserva uma WebView oculta, pode demorar segundos e depende do app desktop estar rodando com o inspetor.",
	}),
	js({
		slug: "quickjs-ctx-browser-inspect",
		kind: "método",
		module: "ctx.browser",
		category: "Browser",
		name: "ctx.browser.inspect",
		title: "Inspecionar página de player",
		signature:
			"ctx.browser.inspect(url: string, options?: { referer?: string, timeoutMs?: number }): BrowserInspectResult",
		permission: "Sem permissão de plugin; depende do inspetor de browser do desktop",
		summary: "Carrega uma URL de player em WebView oculta e devolve URLs candidatas e sinalizações.",
		behavior:
			"Valida que url é http ou https. Os argumentos são serializados para o host junto com options; referer é repassado ao inspetor e timeoutMs é ajustado entre 1000 e 20000ms, com padrão de 10000ms, além de ser limitado pelo deadline da source. Sem inspetor configurado, retorna available false sem erro. Com inspetor, o resultado bem-sucedido recebe available true e segue com blocked, adInterstitial, urls e error opcional. Cada item de urls tem url e referrerPolicy. Timeout ou falha do inspetor viram Error JS, como Browser player inspection timed out. Como a opção é espalhada depois de url no objeto montado, não passe options.url por engano.",
		params: [
			p("url", "string", "URL http ou https do player a inspecionar.", true),
			p("options.referer", "string", "Referer enviado pela WebView ao carregar a página."),
			p("options.timeoutMs", "integer", "Timeout entre 1000 e 20000ms; padrão 10000."),
		],
		returns: [
			r("boolean", "true quando um inspetor real executou a captura.", "available"),
			r("boolean", "Indica bloqueio de anúncio ou desafio.", "blocked"),
			r("boolean", "Indica página intermediária de anúncio.", "adInterstitial"),
			r("Array<{ url, referrerPolicy }>", "URLs de mídia observadas na página.", "urls"),
			r("string", "Mensagem de erro opcional do inspetor.", "error"),
		],
		example: `globalThis.source = {
  async getStreams(episode, ctx) {
    const resultado = ctx.browser.inspect(episode.playerUrl, {
      referer: "https://exemplo.invalid/episodio/1",
      timeoutMs: 12000,
    });
    if (!resultado.available || resultado.blocked) return [];
    return resultado.urls.map((achado) => ({
      url: achado.url,
      headers: { referer: "https://exemplo.invalid/episodio/1" },
    }));
  },
};`,
		usage:
			"Use para extrair master playlists HLS ou arquivos MP4 de players embutidos depois que o JS da página monta o vídeo. Sempre trate available false, blocked true e urls vazias.",
		integration:
			"Passa por __walunaBrowserInspect e QuickJsHost.browser_inspect em core/src/infra/sources/quickjs_runtime.rs. O timeout do host soma 500ms de folga na espera pelo inspetor e nunca passa do deadline da execução.",
		notes:
			"Se options.url for informado, ele sobrescreve a URL passada como primeiro argumento por causa da ordem do espalhamento no bootstrap. Evite essa chave.",
	}),
	js({
		slug: "quickjs-export-default",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "export default",
		title: "Exportar o objeto da source",
		signature: "export default { id, name, version, search, getAnime?, getInfo?, getEpisodes, getStreams, testAuth? }",
		permission: "Obrigatório em todo script de source",
		summary: "Define o objeto que o runtime expõe como globalThis.source.",
		behavior:
			"QuickJS avalia o arquivo como script comum e não como módulo ES, então o carregador aplica uma substituição por expressão regular: qualquer linha que comece com export default, com espaços opcionais antes, vira globalThis.source =. Você também pode escrever globalThis.source = { ... } diretamente. O valor precisa ser um objeto com os métodos exigidos. Se globalThis.source não existir ou não for objeto, __walunaInvoke lança Source did not assign globalThis.source. Se o método chamado não for função, lança Source '<id>' does not implement '<método>' com código method_missing. O id do objeto deve bater com o id do manifesto em index.json.",
		params: [],
		returns: [
			r("object", "Objeto da source publicado em globalThis.source."),
		],
		example: `export default {
  id: "minha-source",
  name: "Minha Source",
  version: "1.0.0",
  async search(query) {
    return [{ id: "a1", title: query }];
  },
  async getEpisodes() {
    return [{ id: "e1", number: 1, title: "Episódio 1" }];
  },
  async getStreams() {
    return [{ url: "https://exemplo.invalid/video.mp4", quality: "720p", streamType: "direct" }];
  },
};`,
		usage:
			"Use export default no rodapé do arquivo para manter o padrão dos scripts do repositório. Os métodos podem ser async ou funções auxiliares declaradas no topo e reunidas no objeto final.",
		integration:
			"strip_esm_export e load_source_script em core/src/infra/sources/quickjs_runtime.rs removem export default antes de ctx.eval. O arquivo da source precisa estar dentro do diretório sources canônico, indicado por file no manifesto; scripts fora da pasta são recusados.",
		notes:
			"Somente export default é reescrito. export nomeado e import não funcionam.",
	}),
	js({
		slug: "quickjs-contract-search",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "search",
		title: "Buscar títulos na source",
		signature: "search(query: string, ctx: SourceContext): SearchResult[] | Promise<SearchResult[]>",
		permission: "Método obrigatório do objeto da source",
		summary: "Recebe o texto de busca e devolve a lista de títulos encontrados.",
		behavior:
			"O SourceManager chama search com query e ctx, usando o timeout ajustado do manifesto entre 500 e 90000ms. O retorno pode ser um array, um objeto com data, episodes ou results, um único objeto ou null. Cada item precisa ter um título em title, anime_title, animeTitle, name ou anime_name; itens sem título são descartados. O core normaliza id com fallback para url, url, poster (ou image, img_src, imgSrc, thumbnail_url, thumbnailUrl), year ou releaseYear, aliases e preenche sourceId com o id da source. O objeto original fica em raw. O resultado é cacheado em memória por source, versão do manifesto, query e contexto. Erro de autenticação detectado no runtime vira auth_required e limpa a sessão salva; outros erros não usam cache.",
		params: [
			p("query", "string", "Texto de busca informado pelo app ou pelo plugin.", true),
			p("ctx", "SourceContext", "Contexto de execução preparado pelo core.", true),
		],
		returns: [
			r("array<SearchResult>", "Lista de resultados normalizados pelo core."),
			r("SearchResult", "Campos id, title, url, poster, year, aliases, sourceId e raw."),
		],
		example: `export default {
  id: "minha-source",
  async search(query, ctx) {
    const variantes = [query, ...(ctx.titles || []), ...(ctx.aliases || [])];
    const termo = encodeURIComponent(variantes.find(Boolean) || "");
    const res = await ctx.http.get("https://api.exemplo.invalid/search?q=" + termo);
    if (!res.ok) throw new Error("Busca falhou com HTTP " + res.status);
    const dados = await res.json();
    return (dados.items || []).map((item) => ({
      id: String(item.id),
      title: item.title,
      url: item.url,
      poster: item.poster,
      year: item.year,
      raw: item,
    }));
  },
};`,
		usage:
			"Use ctx.titles, ctx.aliases e ctx.year para montar variações de consulta e melhorar o match. Devolva raw sempre que getEpisodes e getStreams precisarem de dados que não estão no resultado normalizado.",
		integration:
			"Chamado por SourceManager.search em core/src/infra/sources/manager.rs e exposto via POST /sources/:id/search com corpo { query, context?, limit? }. A resposta HTTP traz ok, source, query, count e data. Plugins Lua acessam pelo waLuna.sources.search. A normalização fica em normalize_search_results.",
		notes:
			"search_with_limit também usa este método para buscas agregadas. O cache é invalidado por reload, mudança de versão ou clear_runtime_cache.",
	}),
	js({
		slug: "quickjs-contract-get-anime",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "getAnime",
		title: "Carregar detalhes de um anime",
		signature: "getAnime(anime: any, ctx: SourceContext): any | Promise<any>",
		permission: "Método opcional do objeto da source",
		summary: "Recebe o objeto do anime e devolve dados brutos adicionais da source.",
		behavior:
			"O core serializa anime em JSON, prepara ctx e chama getAnime. O valor retornado é repassado sem normalização: pode ser objeto, array, string ou null. Se getAnime não existir, a chamada termina com method_missing. Ele não tem rota HTTP direta; o app e os plugins chegam a ele por waluna.sources.get_anime e por fluxos internos que precisam de detalhes antes de episódios ou streams. Erros lançados viram js_error com a mensagem do script.",
		params: [
			p("anime", "any", "Objeto do anime, normalmente o raw de um SearchResult ou um objeto montado pelo chamador.", true),
			p("ctx", "SourceContext", "Contexto de execução preparado pelo core.", true),
		],
		returns: [
			r("any", "JSON bruto devolvido pelo script, como sinopse, gêneros ou IDs extras."),
		],
		example: `export default {
  id: "minha-source",
  async getAnime(anime, ctx) {
    const id = typeof anime === "string" ? anime : anime.id || anime.url;
    const res = await ctx.http.get("https://api.exemplo.invalid/anime/" + encodeURIComponent(id));
    if (!res.ok) throw new Error("Detalhes falharam com HTTP " + res.status);
    return await res.json();
  },
};`,
		usage:
			"Use quando a busca retorna só um resumo e o app precisa de sinopse, gêneros ou temporadas. Retorne null se o ID não corresponder a nada.",
		integration:
			"SourceManager.get_anime em core/src/infra/sources/manager.rs chama o runtime sem normalizar. O binding Lua waluna.sources.get_anime em core/src/plugins/lua_runtime/data_api.rs expõe o mesmo caminho aos plugins.",
		notes:
			"Para metadados usados pelo player, getInfo é o método ligado a POST /sources/:id/info. getAnime atende fluxos de plugins e chamadas diretas do SourceManager.",
	}),
	js({
		slug: "quickjs-contract-get-info",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "getInfo",
		title: "Obter informações extras do conteúdo",
		signature: "getInfo(result: any, ctx: SourceContext): any | Promise<any>",
		permission: "Método opcional do objeto da source",
		summary: "Recebe um resultado de busca e devolve metadados do conteúdo para o app.",
		behavior:
			"O SourceManager serializa result, prepara ctx e chama getInfo. O retorno JSON do script é repassado como está. Quando o método não existe, o runtime responde method_missing. A rota HTTP retorna { ok: true, source, data } em sucesso ou { ok: false, source, error, code } em falha. Erros de sessão com AUTH_REQUIRED viram auth_required e removem a sessão; o timeout segue o timeoutMs do manifesto.",
		params: [
			p("result", "any", "Objeto do anime ou resultado de busca a detalhar.", true),
			p("ctx", "SourceContext", "Contexto de execução preparado pelo core.", true),
		],
		returns: [
			r("any", "Metadados devolvidos pela source, sem normalização do core."),
		],
		example: `export default {
  id: "minha-source",
  async getInfo(result, ctx) {
    const res = await ctx.http.get("https://api.exemplo.invalid/info/" + encodeURIComponent(result.id));
    if (!res.ok) throw new Error("Info falhou com HTTP " + res.status);
    const dados = await res.json();
    return {
      synopsis: dados.synopsis || "",
      genres: dados.genres || [],
      totalEpisodes: dados.episodes || null,
    };
  },
};`,
		usage:
			"Use para enriquecer a página de detalhes com sinopse, gêneros, estúdio ou total de episódios que não cabem no resultado de busca.",
		integration:
			"Chamado por SourceManager.get_content_info e pela rota POST /sources/:id/info em core/src/api/handlers/sources/registry.rs com corpo { result, context? }. A fonte da chamada é o handler get_content_source_info.",
		notes:
			"Diferente de getAnime, getInfo tem rota HTTP própria. Se o script não implementar getInfo, a rota responde ok false com código method_missing.",
	}),
	js({
		slug: "quickjs-contract-get-episodes",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "getEpisodes",
		title: "Listar episódios do anime",
		signature: "getEpisodes(anime: any, ctx: SourceContext): EpisodeResult[] | Promise<EpisodeResult[]>",
		permission: "Método obrigatório do objeto da source",
		summary: "Recebe o objeto do anime e devolve os episódios disponíveis na source.",
		behavior:
			"O core chama getEpisodes com anime e ctx. O retorno pode ser um mapa de número para URL ou um array. Mapa com chaves numéricas e valores de URL vira episódios com id igual ao número, título Episodio N e raw com number e url. Em arrays ou objetos com data, episodes ou results, cada item precisa de número em number, episode_number, episodeNumber, ep_number ou epNumber; itens sem número são descartados. O id cai para o número quando ausente; o título padrão é Episodio N; url, season, poster e airDate são extraídos de campos equivalentes; raw guarda o item original. A lista é ordenada por número crescente. O resultado fica em cache por source, anime e contexto; em falha não relacionada a autenticação, o core pode servir um cache antigo se existir. auth_required limpa a sessão e propaga o erro.",
		params: [
			p("anime", "any", "Objeto do anime aceito pela source.", true),
			p("ctx", "SourceContext", "Contexto de execução preparado pelo core.", true),
		],
		returns: [
			r("array<EpisodeResult>", "Episódios normalizados e ordenados por number."),
			r("EpisodeResult", "Campos id, number, title, url, season, poster, airDate e raw."),
		],
		example: `export default {
  id: "minha-source",
  async getEpisodes(anime, ctx) {
    const id = typeof anime === "string" ? anime : anime.id || anime.url;
    const res = await ctx.http.get("https://api.exemplo.invalid/anime/" + encodeURIComponent(id) + "/episodios");
    if (!res.ok) throw new Error("Episódios falharam com HTTP " + res.status);
    const lista = await res.json();
    return (lista.episodes || []).map((ep) => ({
      id: String(ep.id),
      number: Number(ep.number),
      title: ep.title || "Episódio " + ep.number,
      url: ep.url,
      poster: ep.thumbnail,
      raw: ep,
    }));
  },
};`,
		usage:
			"Use para devolver a lista de episódios em ordem. Guarde em raw tudo o que getStreams precisa, como IDs internos, tokens de página ou caminhos de player.",
		integration:
			"Chamado por SourceManager.get_episodes em core/src/infra/sources/manager.rs e exposto por POST /sources/:id/episodes com corpo { anime?, animeTitle?, aliases?, context? }. A resposta HTTP traz animeTitle, matched, count, episodes e data. O endpoint HTTP também aceita animeTitle e resolve o melhor match por busca interna.",
		notes:
			"O cache é por source, valor JSON do anime e contexto. Use POST /sources/:id/cache com DELETE para limpar o cache de uma source.",
	}),
	js({
		slug: "quickjs-contract-get-streams",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "getStreams",
		title: "Resolver streams de um episódio",
		signature: "getStreams(episode: any, ctx: SourceContext): StreamResult[] | Promise<StreamResult[]>",
		permission: "Método obrigatório do objeto da source",
		summary: "Recebe o episódio e devolve URLs reproduzíveis com qualidade, tipo e headers.",
		behavior:
			"O core chama getStreams com episode e ctx. O retorno pode ser um objeto com qualities mapeando qualidade para URL, um array de strings ou de objetos, um único item ou um objeto com data, episodes ou results. Em qualities, cada URL vira um stream com id, quality e resolution iguais à chave e streamType inferido. Em itens, a URL é lida de url, file, src ou magnet; strings também viram stream sem qualidade. URLs conhecidas como não reproduzíveis, como animefire.io/download sem extensão de mídia, são descartadas. O tipo é lido de streamType, stream_type ou type e, quando ausente, inferido: magnet para magnet:, torrent para .torrent, hls para .m3u8 e direct para o restante. headers viram um mapa de strings e raw guarda o item. O campo subtitles não é copiado na normalização atual. Em auth_required a sessão é limpa e o erro propagado.",
		params: [
			p("episode", "any", "Objeto do episódio, normalmente o raw de getEpisodes.", true),
			p("ctx", "SourceContext", "Contexto de execução preparado pelo core.", true),
		],
		returns: [
			r("array<StreamResult>", "Streams normalizados para o player e o proxy de mídia."),
			r("StreamResult", "Campos id, url, streamType, quality, resolution, title, headers, subtitles e raw."),
		],
		example: `export default {
  id: "minha-source",
  async getStreams(episode, ctx) {
    const pagina = episode.url || episode.id;
    const res = await ctx.http.get(pagina);
    if (!res.ok) throw new Error("Player falhou com HTTP " + res.status);
    const html = res.text;
    const match = html.match(/https:[^"']+\\.m3u8[^"']*/);
    if (!match) return [];
    return [
      {
        id: "auto",
        url: match[0],
        streamType: "hls",
        quality: "Auto",
        headers: { referer: "https://exemplo.invalid/" },
      },
    ];
  },
};`,
		usage:
			"Use para resolver HLS, MP4, torrents ou embeds de um episódio. Informe headers como referer e origin quando o servidor exigir e use streamType correto para o proxy de mídia escolher o tratamento adequado.",
		integration:
			"Chamado por SourceManager.get_streams em core/src/infra/sources/manager.rs e exposto por POST /sources/:id/streams com corpo { episode?, animeTitle?, episodeNumber?, aliases?, audioPreference?, context? }. A rota passa os streams pelo proxify_source_streams de core/src/api/handlers/sources/registry/media_proxy.rs quando aplicável, gera qualities e bestStream e devolve streams e data.",
		notes:
			"O proxy de mídia reescreve playlists HLS e aplica headers privados. Subtitles devolvidos pelo script não são preservados pelo normalizador atual; trate legendas pelo player ou de outra camada.",
	}),
	js({
		slug: "quickjs-contract-test-auth",
		kind: "contrato",
		module: "source",
		category: "Contrato",
		name: "testAuth",
		title: "Validar a sessão salva",
		signature: "testAuth(ctx: SourceContext): any | Promise<any>",
		permission: "Método obrigatório quando o manifesto declara hasAuth true",
		summary: "Confere se a sessão do perfil ativo ainda funciona para a source.",
		behavior:
			"Quando hasAuth é false, o SourceManager nem chama o script e devolve { ok: true, status: public, message: Source pública não requer login }. Quando hasAuth é true, chama testAuth com ctx e timeout do manifesto. Qualquer retorno JSON conta como execução bem-sucedida, e o manager marca last_successful_request na sessão e zera renewFailures. Se o script lançar erro contendo AUTH_REQUIRED, requires login, auth missing ou connect the source, o runtime converte para auth_required, remove a sessão salva e devolve erro. Outras exceções viram js_error.",
		params: [
			p("ctx", "SourceContext", "Contexto de execução com ctx.auth e ctx.http.", true),
		],
		returns: [
			r("any", "Resultado JSON do teste, normalmente { ok: boolean }."),
		],
		example: `export default {
  id: "minha-source",
  async testAuth(ctx) {
    if (!ctx.auth.getSession()) {
      throw new Error("AUTH_REQUIRED: faça login para validar a sessão");
    }
    const res = await ctx.http.get("https://api.exemplo.invalid/me", { auth: true });
    if (res.status === 401 || res.status === 403) {
      throw new Error("AUTH_REQUIRED: sessão expirada");
    }
    return { ok: res.ok, status: res.status };
  },
};`,
		usage:
			"Use um endpoint leve protegido para confirmar que os cookies ou o Bearer token continuam válidos. Lance AUTH_REQUIRED quando o servidor rejeitar a sessão.",
		integration:
			"SourceManager.test_source_auth em core/src/infra/sources/manager.rs chama o método e é exposto por POST /sources/:id/auth/test, que responde { ok: true, source, data } ou { ok: false, source, error, code }. O teste também aparece no fluxo de conexão de source do desktop em core/src/api/handlers/sources/registry.rs.",
		notes:
			"O método não é chamado para sources com hasAuth false. Nesse caso a rota já responde com status public.",
	}),
	js({
		slug: "quickjs-auth-error-contract",
		kind: "convenção",
		module: "source",
		category: "Contrato",
		name: "Erro AUTH_REQUIRED",
		title: "Sinalizar login necessário",
		signature: 'throw new Error("AUTH_REQUIRED: mensagem")',
		permission: "Disponível em qualquer método da source",
		summary: "Converte uma exceção do script em auth_required e abre o fluxo de login.",
		behavior:
			"O host inspeciona exceções do QuickJS em busca de mensagens que contenham auth_required, requires login, auth missing ou connect the source, sem diferenciar maiúsculas. Ao encontrar, o erro vira SourceErrorCode.AuthRequired com mensagem localizada indicando qual source precisa de login no perfil. Em search, getEpisodes, getStreams e testAuth, o manager também remove a sessão salva daquela source para forçar novo login. Erros sem esses marcadores viram js_error, e stack trace do script é anexado à mensagem do core.",
		params: [
			p("mensagem", "string", "Texto do Error com um dos marcadores aceitos.", true),
		],
		returns: [
			r("Error", "Exceção ponte que vira erro auth_required no core."),
		],
		example: `export default {
  id: "minha-source",
  async search(query, ctx) {
    const res = await ctx.http.get("https://api.exemplo.invalid/busca?q=" + encodeURIComponent(query));
    if (res.status === 401 || res.status === 403) {
      throw new Error("AUTH_REQUIRED: faça login para continuar");
    }
    return [];
  },
};`,
		usage:
			"Use em qualquer resposta 401 ou 403 de endpoints protegidos, em testAuth e quando faltar token no início de um método.",
		integration:
			"map_auth_required_error e map_quickjs_error em core/src/infra/sources/quickjs_runtime.rs fazem a tradução. As respostas HTTP incluem code auth_required, e o desktop usa esse código para abrir o fluxo de autenticação da source.",
		notes:
			"O texto não precisa começar com AUTH_REQUIRED, mas usar esse prefixo deixa a intenção explícita e evita falsos positivos.",
	}),
];
