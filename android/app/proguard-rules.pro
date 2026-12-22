# Keep attributes required for Capacitor annotations and reflection
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Capacitor core bridge and WebView JavascriptInterface methods
-keep class com.getcapacitor.** { *; }
-keep class com.bitm.ridex.ApkInstallerPlugin { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keep @com.getcapacitor.NativePlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.getcapacitor.MessageHandler {
    public <methods>;
}

# Installed Capacitor plugins (App, Browser, Filesystem, Geolocation, KeepAwake, ML Kit Barcode, Capgo Updater, Background Geolocation, Push Notifications)
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.capacitorjs.plugins.filesystem.** { *; }
-keep class com.capacitorjs.plugins.pushnotifications.** { *; }
-keep class com.getcapacitor.community.keepawake.** { *; }
-keep class com.equimaps.capacitor_background_geolocation.** { *; }
-keep class io.capawesome.capacitorjs.plugins.mlkit.** { *; }
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class com.google.firebase.** { *; }
-keep class com.google.firebase.messaging.** { *; }
-dontwarn com.google.firebase.**

# ML Kit Barcode Scanning, Google Play Services, and native Barhopper JNI bindings
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.** { *; }
-keep class com.google.android.libraries.barhopper.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
-dontwarn org.codehaus.mojo.animal_sniffer.**

# AndroidX SplashScreen
-keep class androidx.core.splashscreen.** { *; }
