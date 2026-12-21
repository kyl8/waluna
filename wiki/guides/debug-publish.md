# Debug, Testes Locais e Publicação

Você não precisa recompilar o Waluna para testar um plugin Lua ou uma source JS. O core invalida o cache por `(len, mtime)` e expõe endpoints para recarregar arquivos, disparar hooks e ler logs na hora.

## 1. Bancada de endpoints

Escolha uma operação na lista, troque entre cURL, PowerShell e JavaScript e clique em Executar para ver o formato da resposta. Os dados são simulados no navegador, mas seguem os mesmos caminhos e formatos do core local em `http://127.0.0.1:8080`.

<ApiPlayground />

## 2. Recarregar tudo pelo terminal

Depois de editar um plugin em `<data_dir>/data/plugins/<id>/` (ou `<cache_dir>/plugins/<id>/` no modo web) ou uma source em `core/bundled/sources/` (ou `<data_dir>/sources/` no desktop instalado), os arquivos podem ser recarregados sem fechar o app:

::: code-group
```bash [Bash]
curl -sS -X POST http://127.0.0.1:8080/plugins/reload
curl -sS -X POST http://127.0.0.1:8080/sources/reload
curl -sS -X POST http://127.0.0.1:8080/sources/minha-source/search \
  -H "Content-Type: application/json" \
  -d '{"query":"frieren"}'
```
```powershell [PowerShell]
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/sources/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/sources/minha-source/search `
  -ContentType "application/json" `
  -Body '{"query":"frieren"}'
```
:::

## 3. Erros padronizados de sources

| Código | Causa comum |
| --- | --- |
| `manifest_invalid` | Campo obrigatório ausente ou JSON malformado em `index.json` |
| `method_missing` | Função esperada (`search`, `getEpisodes`, `getStreams`) não exportada |
| `timeout` | Execução passou do `timeoutMs`, que por padrão é `20000ms` |
| `auth_required` | O script lançou um erro com `AUTH_REQUIRED` ou `requires login` |
| `js_error` | Exceção não tratada dentro do QuickJS |

## 4. Logs do core

O log principal fica em `<data_dir>/logs/waluna.log.YYYY-MM-DD`, com rotação de 14 dias e limite de 256 MB. No desktop, os logs individuais de plugins ficam em `<data_dir>/logs/plugins/` e podem ser lidos pela rota `GET /plugins/:id/logs`. Erros de runtime Lua, falhas do QuickJS e requisições do proxy de mídia aparecem com nível `DEBUG` ou `WARN`.

## 5. Checklist de publicação

### Plugin

- `plugin.json` válido, com `id` estável, `version` semântica e só as permissões que o plugin usa de verdade.
- `on_plugin_disabled` limpa estilos com `clear_style`, cursores com `clear_native_cursors`, schedules e Rich Presence.
- Assets referenciados por caminhos relativos dentro da pasta do plugin em `<data_dir>/data/plugins/<id>/`, nunca por caminhos absolutos.

### Source

- Funciona sem bibliotecas Node ou DOM e respeita o limite de `timeoutMs`.
- Streams protegidos informam `headers` (como `referer`) e o `streamType` correto: `hls`, `direct`, `magnet`, `torrent` ou `embed`.
- Erros de sessão retornam `AUTH_REQUIRED: ...` com uma mensagem clara em português.
