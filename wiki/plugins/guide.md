# Desenvolvendo um Plugin

Este guia cria um plugin funcional completo (**Session Tracker**) que registra uma tela de configurações nativa no Waluna, conta quantos episódios você iniciou na sessão, exibe um badge na sidebar e envia um toast discreto ao atingir uma meta de maratona.

## 1. Estrutura de pastas

Crie a pasta `<data_dir>/plugins/session-tracker/`:

```text
session-tracker/
├── plugin.json
└── plugin.lua
```

## 2. Manifesto (`plugin.json`)

```json
{
  "id": "session-tracker",
  "name": "Session Tracker",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Conta episódios assistidos na sessão e avisa ao bater a meta.",
  "author": "Waluna Dev",
  "enabled": true,
  "permissions": [
    "log:write",
    "time:read",
    "storage:read",
    "storage:write",
    "ui:settings",
    "ui:slot",
    "ui:toast"
  ],
  "hooks": [
    "on_app_start",
    "on_stream_started",
    "on_settings_change",
    "on_plugin_disabled"
  ]
}
```

## 3. Código (`plugin.lua`)

```lua
local SLOT_ID = "session-tracker-badge"

local function register_ui()
  waluna.ui.register_settings({
    title = "Session Tracker",
    description = "Configure o alerta discreto de maratona.",
    fields = {
      {
        id = "goal",
        type = "number",
        label = "Meta de episódios por sessão",
        default = 3,
        min = 1,
        max = 24,
        step = 1
      },
      {
        id = "notify",
        type = "boolean",
        label = "Exibir toast ao atingir a meta",
        default = true
      }
    }
  })

  local state = waluna.storage.get("session") or { count = 0 }
  waluna.ui.add_sidebar_item({
    id = SLOT_ID,
    label = "Sessão",
    icon = "clock",
    route = "/library",
    badge = tostring(state.count or 0)
  })
end

function on_app_start(ctx, payload)
  register_ui()
  waluna.log.info("Session Tracker ativo no Waluna " .. tostring(ctx.app.version))
end

function on_settings_change(ctx, payload)
  waluna.log.info("Configurações atualizadas: goal=" .. tostring(payload.settings.goal))
end

function on_stream_started(ctx, payload)
  local settings = waluna.ui.get_settings()
  local state = waluna.storage.get("session") or { count = 0, lastKey = "" }

  local anime = payload.anime or ctx.anime or {}
  local ep = payload.episode or ctx.episode or {}
  local key = tostring(anime.id or anime.title or "unknown") .. ":" .. tostring(ep.number or 0)

  if state.lastKey == key then
    return
  end

  state.count = (state.count or 0) + 1
  state.lastKey = key
  state.updatedAt = waluna.time.now()
  waluna.storage.set("session", state)
  waluna.ui.set_badge(SLOT_ID, tostring(state.count))

  local goal = tonumber(settings.goal) or 3
  if settings.notify and state.count == goal then
    waluna.ui.toast({
      title = "Meta atingida",
      message = tostring(state.count) .. " episódios nesta sessão.",
      kind = "info",
      durationMs = 4000
    })
  end
end

function on_plugin_disabled(ctx, payload)
  waluna.ui.set_badge(SLOT_ID, nil)
  waluna.log.info("Session Tracker desativado")
end
```

## 4. Testando sem recompilar

Depois de salvar os arquivos, recarregue os plugins e teste um hook direto pela API local:

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/session-tracker/test-hook `
  -ContentType "application/json" `
  -Body '{"hook":"on_app_start","payload":{}}'
```

Para ver mais exemplos reais do repositório, consulte `core/bundled/plugins/discord-rpc/plugin.lua` e `core/bundled/plugins/custom-cursors/plugin.lua`.
