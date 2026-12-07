# Native JNI playback engines (libmpv & libVLC)
-keep class dev.jdtech.mpv.** { *; }
-keep class org.videolan.libvlc.** { *; }
-dontwarn org.videolan.libvlc.**
-dontwarn dev.jdtech.mpv.**

# Kotlinx Serialization models & navigation routes
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod
-keep,includedescriptorclasses class dev.kyl8.waluna.mobile.domain.model.** { *; }
-keep,includedescriptorclasses class dev.kyl8.waluna.mobile.player.** { *; }
-keep,includedescriptorclasses class dev.kyl8.waluna.mobile.core.network.** { *; }
-keep,includedescriptorclasses class dev.kyl8.waluna.mobile.ui.app.** { *; }
-keepclassmembers class * {
    kotlinx.serialization.KSerializer serializer(...);
}

# Ktor / OkHttp / Glide
-keep class io.ktor.** { *; }
-dontwarn io.ktor.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn com.bumptech.glide.**
-keep public class * extends com.bumptech.glide.module.AppGlideModule
-keep public class * implements com.bumptech.glide.module.GlideModule
