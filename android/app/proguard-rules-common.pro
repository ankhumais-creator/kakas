# Kodok Bridge Common ProGuard / R8 Rules
-dontobfuscate
-keepattributes Signature,InnerClasses,EnclosingMethod,Exceptions,*Annotation*

-keep class id.kodok.bridge.** { *; }

# Keep libadb-android and Conscrypt classes used via reflection/JNI
-keep class io.github.muntashirakon.** { *; }
-keep class org.conscrypt.** { *; }
-dontwarn org.conscrypt.**

# AndroidX WebKit & Chromium Boundary Interfaces
-keep class androidx.webkit.** { *; }
-keep class org.chromium.support_lib_boundary.** { *; }
