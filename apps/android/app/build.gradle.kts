plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

val mpvNativeRuntime = configurations.create("mpvNativeRuntime")
dependencies.add(mpvNativeRuntime.name, "dev.jdtech.mpv:libmpv:1.0.0@aar")
val mpvNativeArchive = mpvNativeRuntime.elements.map { elements -> elements.single().asFile }
val walunaTargetAbi = providers.gradleProperty("walunaTargetAbi").orElse("arm64-v8a").get()
val supportedTargetAbis = setOf("arm64-v8a", "armeabi-v7a", "x86", "x86_64", "universal")
require(walunaTargetAbi in supportedTargetAbis) {
    "walunaTargetAbi must be one of ${supportedTargetAbis.joinToString()}"
}

val extractMpvCppRuntime by tasks.registering(Sync::class) {
    from(mpvNativeArchive.map(::zipTree)) {
        include("jni/**/libc++_shared.so")
        eachFile { path = path.removePrefix("jni/") }
        includeEmptyDirs = false
    }
    into(layout.buildDirectory.dir("generated/mpv-jni-libs"))
}

android {
    namespace = "dev.kyl8.waluna.mobile"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.kyl8.waluna.mobile"
        minSdk = 26
        targetSdk = 36
        versionCode = 10
        versionName = "0.1.18"
        ndk {
            if (walunaTargetAbi != "universal") {
                abiFilters += walunaTargetAbi
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    packaging {
        jniLibs.pickFirsts += "**/libc++_shared.so"
    }

    sourceSets.getByName("main").jniLibs.srcDir(layout.buildDirectory.dir("generated/mpv-jni-libs"))
}

composeCompiler {
    stabilityConfigurationFiles.add(layout.projectDirectory.file("compose_stability.conf"))
}

tasks.configureEach {
    if (name.startsWith("merge") && name.endsWith("JniLibFolders")) {
        dependsOn(extractMpvCppRuntime)
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.05.00"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.browser:browser:1.9.0")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.10.0")
    implementation("androidx.navigation:navigation-compose:2.9.8")
    implementation("androidx.datastore:datastore-preferences:1.2.1")
    implementation("androidx.profileinstaller:profileinstaller:1.4.1")
    implementation("io.insert-koin:koin-android:4.1.1")
    implementation("io.insert-koin:koin-androidx-compose:4.1.1")
    implementation("io.insert-koin:koin-androidx-compose-navigation:4.1.1")
    implementation("io.ktor:ktor-client-okhttp:3.5.2")
    implementation("io.ktor:ktor-client-content-negotiation:3.5.2")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.5.2")
    implementation("io.ktor:ktor-client-logging:3.5.2")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
    // Coil 3: 100% Compose-native image loader with hardware bitmaps, size-aware downsampling, and zero-jank cache hits.
    implementation("io.coil-kt.coil3:coil-compose:3.1.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.1.0")
    implementation("io.coil-kt.coil3:coil-gif:3.1.0")
    implementation("dev.jdtech.mpv:libmpv:1.0.0")
    // Keep libmpv first: both engines bundle libc++_shared, while mpv requires the newer ABI.
    implementation("org.videolan.android:libvlc-all:3.6.5")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
