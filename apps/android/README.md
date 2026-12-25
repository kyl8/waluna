# Waluna Mobile & Waluna Server (Android)

Este diretório contém dois módulos Gradle independentes:

- **`:app` (`dev.kyl8.waluna.mobile`)** — **Waluna** (cliente Android nativo em Jetpack Compose + `libmpv` / `libVLC`, descoberta multi-servidor automática por menor latência e OAuth/cookies para sources).
- **`:server-app` (`app.waluna.server`)** — **Waluna Server** (APK separado para rodar o core Rust `libwaluna_mobile.so` diretamente no celular em segundo plano com `ForegroundService` + `WifiLock` + descoberta LAN).

---

## 1. Compilar o core nativo Rust (`libwaluna_mobile.so`)

Pré-requisitos:
- Rust com target Android: `rustup target add aarch64-linux-android`
- Android NDK (`ANDROID_NDK_HOME` apontando para o NDK, ex: `D:\Android\ndk\27.2.12479018`)
- `cargo-ndk` (`cargo install cargo-ndk`)

Na raiz do repositório:

```bash
cargo ndk -t arm64-v8a -o apps/android/server-app/src/main/jniLibs \
  build --manifest-path core/mobile-jni/Cargo.toml --release
```

Isso gera `apps/android/server-app/src/main/jniLibs/arm64-v8a/libwaluna_mobile.so` (sem `mlua` e sem `discord-rich-presence`, usando `rustls-tls` puro sem OpenSSL).

> **Windows sem `cargo-ndk`:** aponte `CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER`, `CC_aarch64_linux_android` e `CXX_aarch64_linux_android` para `aarch64-linux-android26-clang.cmd` no NDK, `LIBCLANG_PATH` para a pasta `bin` do LLVM, e `BINDGEN_EXTRA_CLANG_ARGS="--sysroot=<NDK>/sysroot --target=aarch64-linux-android26 -isystem <NDK>/lib/clang/<ver>/include"`, executando `cargo build --manifest-path core/mobile-jni/Cargo.toml --target aarch64-linux-android --release` e copiando `core/mobile-jni/target/aarch64-linux-android/release/libwaluna_mobile.so` para `apps/android/server-app/src/main/jniLibs/arm64-v8a/`.

---

## 2. Compilar os dois APKs

Dentro de `apps/android/`:

### Debug
```bash
./gradlew :app:assembleDebug :server-app:assembleDebug
```

### Release (otimizado com R8)
```bash
./gradlew :app:assembleRelease :server-app:assembleRelease
```

### Testes unitários
```bash
./gradlew :app:testDebugUnitTest
```

### Saídas geradas
- Cliente Debug: `app/build/outputs/apk/debug/app-debug.apk`
- Cliente Release: `app/build/outputs/apk/release/app-release.apk`
- Servidor Debug: `server-app/build/outputs/apk/debug/server-app-debug.apk`
- Servidor Release: `server-app/build/outputs/apk/release/server-app-release.apk`
