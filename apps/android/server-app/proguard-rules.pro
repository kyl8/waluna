-keep class app.waluna.server.WalunaNativeBridge { *; }
-keep class app.waluna.server.ServerStatusDto { *; }
-keep class app.waluna.server.ServerLogEntry { *; }
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod
-keepclassmembers class * {
    kotlinx.serialization.KSerializer serializer(...);
}
