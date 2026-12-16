---
layout: doc
title: Documentação Técnica
outline: false
---

# Waluna Wiki

Referência técnica direta para desenvolver **Plugins (Lua 5.4)**, **Sources (QuickJS)** e entender o núcleo do **Waluna**.

Todas as assinaturas, permissões, hooks e limites desta documentação refletem diretamente o código-fonte do repositório (`core/src/plugins/` e `core/src/infra/sources/`).

## Navegação Rápida

| Seção | O que cobre |
| --- | --- |
| [Arquitetura do Waluna](/architecture) | Fluxo `core` (Rust/Axum/SQLite) → Player (`libmpv` GPU / Android) → Plugins Lua e Sources QuickJS. |
| [Sistema de Plugins](/plugins/overview) | Runtime Lua 5.4 sandboxed, manifesto `plugin.json`, permissões e ciclo de vida dos hooks. |
| [Desenvolvendo um Plugin](/plugins/guide) | Exemplo real completo com configurações, storage, toasts, slots de UI e cleanup. |
| [Desenvolvendo uma Source](/sources/guide) | Exemplo real completo com `index.json`, `search`, `getEpisodes`, `getStreams`, HLS/magnet, auth e `ctx.browser.inspect`. |
| [Referência de APIs](/reference/apis) | Assinaturas exatas de `waluna.*` (Lua) e `ctx.*` / globals (QuickJS). |
| [Debug, Testes e Publicação](/guides/debug-publish) | Hot-reload sem recompilar, `POST /plugins/:id/test-hook`, logs, limites da sandbox e empacotamento. |
