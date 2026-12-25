---
aside: false
pageClass: wide-page
title: Debug e Testes
description: Teste endpoints locais, recarregue plugins e sources sem reiniciar e valide antes de publicar.
---

# Debug e Testes

Teste plugins Lua e sources QuickJS sem reiniciar o Waluna.

## Bancada de endpoints

Escolha uma operação, alterne entre cURL, PowerShell ou JavaScript e clique em **Executar** para inspecionar o formato real de resposta do servidor local em `http://127.0.0.1:8080`.

<ApiPlayground />

## Recarregar pelo terminal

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

## Erros padronizados de sources

| Código | Causa |
| --- | --- |
| `manifest_invalid` | Campo obrigatório ausente ou JSON inválido |
| `method_missing` | Função esperada (`search`, `getEpisodes`, `getStreams`) não exportada |
| `timeout` | Execução ultrapassou `timeoutMs` (padrão `20000 ms`) |
| `auth_required` | Erro lançado contendo `AUTH_REQUIRED` ou `requires login` |
| `js_error` | Exceção não tratada dentro do QuickJS |
