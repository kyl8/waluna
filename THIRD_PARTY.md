# Componentes de reprodução

O instalador Windows distribui o libmpv 0.42.0 (build LGPL x64) como uma
DLL separada e inclui a licença em `mpv/LICENSE.LGPL`.

- [Binário e código-fonte do mpv v0.42.0](https://github.com/mpv-player/mpv/releases/tag/v0.42.0) — o arquivo distribuído é `libmpv-v0.42.0-x86_64-w64-mingw32-lgpl.zip`.
- [Workflow e scripts do build upstream](https://github.com/mpv-player/mpv/tree/v0.42.0/.github/workflows).

Para substituir a DLL no Windows sem modificar o Waluna, aponte
`WALUNA_LIBMPV` para uma versão binariamente compatível.

No Android, o Gradle declara as versões de VLC e mpv incluídas no APK em
[`apps/android/app/build.gradle.kts`](apps/android/app/build.gradle.kts).
