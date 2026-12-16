# Debug, Testes Locais e Publicação

Você não precisa recompilar o Waluna para desenvolver plugins Lua ou sources JS. O core mantém caches invalidados por `(len, mtime)` e oferece endpoints de reload imediato.

## 1. Hot-Reload e Inspeção de Plugins

```powershell
# Listar plugins carregados e seus status
Invoke-RestMethod http://127.0.0.1:8080/plugins

# Recarregar manifestos e scripts Lua do disco
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/reload

# Disparar um hook manualmente com payload de teste
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/meu-plugin/test-hook `
  -ContentType "application/json" `
  -Body '{"hook":"on_stream_started","payload":{"anime":{"id":154587,"title":"Frieren"},"episode":{"number":1}}}'

# Ler logs do plugin (JSON lines, cap padrão 256 KiB)
Invoke-RestMethod http://127.0.0.1:8080/plugins/meu-plugin/logs

# Inspecionar storage salvo
Invoke-RestMethod http://127.0.0.1:8080/plugins/meu-plugin/storage
```

Se seu plugin registra tarefas agendadas via `waluna.schedule.every`, você pode forçar uma execução imediata sem esperar o intervalo:

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/meu-plugin/schedules/sync/run
```

## 2. Hot-Reload e Testes de Sources

Para desenvolver sem alterar `core/bundled/sources/index.json`, crie `core/bundled/sources/index.local.json` (ignorado pelo git) com o manifesto da sua source.

```powershell
# Recarregar sources do disco
Invoke-RestMethod -Method Post http://127.0.0.1:8080/sources/reload

# Testar busca diretamente
Invoke-RestMethod "http://127.0.0.1:8080/sources/minha-source/search?q=frieren"
```

### Códigos de Erro Padronizados de Sources

| Código | Causa comum |
| --- | --- |
| `manifest_invalid` | Campo obrigatório ausente ou JSON malformado em `index.json` |
| `method_missing` | Função esperada (`search`, `getEpisodes`, `getStreams`) não exportada |
| `timeout` | Execução ultrapassou `timeoutMs` (padrão `20000ms`) |
| `auth_required` | Script lançou erro contendo `AUTH_REQUIRED` ou `requires login` |
| `js_error` | Exceção não tratada dentro do QuickJS |

## 3. Logs do Core

O log principal do aplicativo fica em `<data_dir>/logs/waluna.log.YYYY-MM-DD` (com rotação de 14 dias e limite de 256 MB). Erros de runtime Lua, falhas de QuickJS e requisições do proxy de mídia aparecem com nível `DEBUG`/`WARN`.

## 4. Checklist de Publicação

### Plugin
- `plugin.json` válido com `id` estável, `version` semântica e apenas as permissões mínimas necessárias.
- `on_plugin_disabled` limpa estilos (`clear_style`), cursores (`clear_native_cursors`), schedules e Rich Presence.
- Assets referenciados via caminhos relativos dentro da pasta do plugin (nunca caminhos absolutos).

### Source
- Funciona sem bibliotecas Node/DOM e respeita o limite de `timeoutMs`.
- Streams protegidos informam `headers` (ex.: `referer`) e `streamType` correto (`hls`, `direct`, `magnet`, `embed`).
- Erros de sessão retornam `AUTH_REQUIRED: ...` com mensagem clara em português.
