# Waluna Mobile nativo

Cliente Android do Waluna implementado em Kotlin e Jetpack Compose. O aplicativo
usa o Waluna Desktop configurado pelo usuário como servidor de dados e mídia; não
carrega o frontend web nem usa WebView.

## Arquitetura

```text
Compose UI
  -> ViewModel / StateFlow
  -> repositories
  -> Ktor Client
  -> Waluna Desktop API

DataStore -> servidor, cookie de pareamento e engine do player
Glide     -> imagens
Koin      -> clients, repositories, ViewModels e engines
```

Catálogo AniList e sources externas, biblioteca, calendário, perfis, plugins,
downloads, seleção de torrent/arquivo e configurações usam diretamente a API do
servidor via Ktor. Não há segunda implementação web dentro do APK.

O player possui uma única interface Compose e dois adapters intercambiáveis:

```text
PlayerScreen -> PlayerViewModel -> PlayerManager -> libVLC | libmpv
```

Nenhuma UI fornecida pelos engines é exibida. Faixas, buffering, progresso,
velocidade, PiP, seek, gestos e erros chegam à UI pelo `PlaybackState` comum.

## Conectar

O endereço é persistido com DataStore e pode ser trocado sem recompilar:

```text
192.168.1.12
192.168.1.12:3000
http://192.168.1.12:3000
https://waluna.local:3000
```

Também é aceito o QR de pareamento `waluna.kyl8.dev/pair#...`. O fragmento é
interpretado somente no dispositivo, e o app se conecta diretamente ao IP LAN.

## Executar

```powershell
cd WalunaMobile
.\gradlew.bat :app:assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

O APK padrão contém somente binários ARM64 (`arm64-v8a`), usados pela maioria
dos aparelhos atuais. Para gerar manualmente um APK universal de diagnóstico:

```powershell
.\gradlew.bat :app:assembleDebug -PwalunaTargetAbi=universal
```

O servidor Waluna deve estar acessível pela mesma rede local. O Android permite
HTTP sem TLS porque servidores LAN normalmente usam `http://`; o parser do app
aceita somente IPs privados, `10.0.2.2` ou hostnames `.local`.

O APK `release` gerado localmente é não assinado. Para distribuição, configure a
assinatura da aplicação ou gere um Android App Bundle para que a loja entregue
automaticamente a ABI necessária. libVLC e libmpv tornam o APK universal muito
maior que os pacotes específicos por arquitetura.

## Inventário de paridade

O mapa auditado de telas, componentes, tokens, endpoints e estados fica em
[`MIGRATION_INVENTORY.md`](MIGRATION_INVENTORY.md).
