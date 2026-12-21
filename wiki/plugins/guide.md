# Desenvolvendo um Plugin

Neste guia você monta o **Session Tracker**, um plugin completo que registra uma tela de configurações, conta os episódios iniciados na sessão, mostra um badge na sidebar e solta um toast quando a meta de maratona é atingida.

## 1. Estrutura de pastas

Crie a pasta `session-tracker` dentro de `<data_dir>/data/plugins/` no desktop, ou dentro de `<cache_dir>/plugins/` no modo web, com dois arquivos: `plugin.json` e `plugin.lua`. O explorador abaixo é interativo: abra e feche as pastas e clique em cada arquivo para ver ou copiar o conteúdo.

<InteractiveFiles variant="plugin" />

## 2. O que cada arquivo faz

O `plugin.json` define a identidade do plugin, as permissões usadas em runtime e a lista de hooks que o Waluna pode chamar.

O `plugin.lua` concentra a lógica. `register_ui()` monta a tela de configurações e cria o item na sidebar. `on_app_start` registra essa interface quando o app sobe. `on_settings_change` guarda no log quando o usuário mexe na meta. `on_stream_started` usa `lastKey` para não contar o mesmo episódio duas vezes, atualiza o storage, troca o badge e dispara o toast ao bater a meta. Por fim, `on_plugin_disabled` remove o badge.

Os dados do contador ficam em `waluna.storage.get("session")` e são salvos com `waluna.storage.set("session", state)`, sempre em JSON.

## 3. Testando sem recompilar

Depois de salvar os arquivos, recarregue os plugins e dispare um hook pela API local:

::: code-group
```bash [Bash]
curl -sS -X POST http://127.0.0.1:8080/plugins/reload
curl -sS -X POST http://127.0.0.1:8080/plugins/session-tracker/test-hook \
  -H "Content-Type: application/json" \
  -d '{"hook":"on_app_start","payload":{}}'
```
```powershell [PowerShell]
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/session-tracker/test-hook `
  -ContentType "application/json" `
  -Body '{"hook":"on_app_start","payload":{}}'
```
:::

Para ver o que o plugin escreveu, consulte os logs e o storage em `http://127.0.0.1:8080/plugins/session-tracker/logs` e `http://127.0.0.1:8080/plugins/session-tracker/storage`. A página [Debug, Testes e Publicação](/guides/debug-publish) tem uma bancada interativa com essas e outras operações.

Quer comparar com plugins reais do repositório? Leia `core/bundled/plugins/discord-rpc/plugin.lua` e `core/bundled/plugins/custom-cursors/plugin.lua`. Para distribuir um plugin com o app, coloque a pasta dele em `core/bundled/plugins/`; no primeiro start o desktop copia os plugins embutidos que ainda não existem em `<data_dir>/data/plugins/`.
