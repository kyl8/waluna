---
aside: false
pageClass: wide-page
title: Debug & Testing
description: Test local endpoints, hot-reload plugins and sources without restarting, and validate before publishing.
---

# Debug & Testing

Test Lua plugins and QuickJS sources without restarting Waluna.

## Endpoint workbench

Pick an operation, switch between cURL, PowerShell, or JavaScript, and click **Run** to inspect the real response format from the local server at `http://127.0.0.1:8080`.

<ApiPlayground />

## Reload from terminal

::: code-group
```bash [Bash]
curl -sS -X POST http://127.0.0.1:8080/plugins/reload
curl -sS -X POST http://127.0.0.1:8080/sources/reload
curl -sS -X POST http://127.0.0.1:8080/sources/my-source/search \
  -H "Content-Type: application/json" \
  -d '{"query":"frieren"}'
```
```powershell [PowerShell]
Invoke-RestMethod -Method Post http://127.0.0.1:8080/plugins/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/sources/reload
Invoke-RestMethod -Method Post http://127.0.0.1:8080/sources/my-source/search `
  -ContentType "application/json" `
  -Body '{"query":"frieren"}'
```
:::

## Standardized source errors

| Code | Cause |
| --- | --- |
| `manifest_invalid` | Missing required field or invalid JSON |
| `method_missing` | Expected function (`search`, `getEpisodes`, `getStreams`) not exported |
| `timeout` | Execution exceeded `timeoutMs` (default `20000 ms`) |
| `auth_required` | Thrown error containing `AUTH_REQUIRED` or `requires login` |
| `js_error` | Unhandled exception inside QuickJS |
