---
title: Solução Rápida de Problemas
description: Respostas diretas para os problemas mais comuns de rede, Cloudflare, player e extensões.
---

# Solução Rápida de Problemas

Algo não funcionou como esperado? A maioria dos problemas se resolve em poucos cliques.

## Sites com proteção Cloudflare não carregam

Algumas sources precisam resolver desafios de navegador (Cloudflare) para buscar episódios.

1. No **Waluna Desktop**, abra **Configurações → Navegador / Cloudflare**.
2. Verifique se um navegador compatível (Chrome, Edge ou Brave) foi detectado automaticamente — ou selecione o executável manualmente.
3. Ative a opção de navegador auxiliar e tente abrir a source novamente.

::: tip Cache automático de sessão
Depois que o desafio é resolvido uma vez, o Waluna guarda os cookies válidos em cache para aquele domínio, deixando os próximos acessos muito mais rápidos.
:::

## O celular não encontra o PC na rede local

- Confirme se o **Acesso na Rede Local (LAN)** está ativado nas configurações do Waluna Desktop.
- Verifique se o computador e o celular estão no mesmo Wi-Fi (evite redes "Convidado" que isolam dispositivos).
- No Windows, permita o Waluna no **Firewall do Windows** para redes privadas.
- Se a descoberta automática estiver bloqueada pelo roteador, vá em **Configurações → Servidores** no app Android e adicione o endereço manualmente (ex: `http://192.168.1.10:8080`).

## A porta 8080 já está em uso

Se outro programa estiver usando a porta `8080`:

- No **Waluna Desktop**, altere a porta nas configurações de rede e reinicie.
- No **Waluna Server (Android)**, toque no ícone de configurações no topo da tela, escolha outra porta (como `8081` ou `8090`) e inicie o servidor novamente.

## Uma source parou de retornar episódios

Sites de anime mudam o layout com frequência. Antes de tudo:

1. Abra **Extensões → Instalados** e clique em **Verificar atualizações**.
2. Se a source exigir login (ícone de chave), desconecte e conecte sua conta novamente para renovar a sessão.
3. Caso o problema continue, você pode ver os logs detalhados na tela de **Extensões** ou reportar na página de issues do repositório [`waluna-extensions`](https://github.com/kyl8/waluna-extensions/issues).

## Imagens ou capas não aparecem corretamente

- Em **Configurações → Armazenamento**, use a opção **Limpar cache de imagens** e recarregue a tela.
- No Android, certifique-se de que o servidor conectado (Desktop ou Waluna Server) está online na barra de status.
