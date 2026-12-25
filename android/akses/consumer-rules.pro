# Dijalankan app_process lewat namanya.
-keep class rikka.shizuku.server.ShizukuService {
    public static void main(java.lang.String[]);
}
-keep class moe.shizuku.starter.ServiceStarter {
    public static void main(java.lang.String[]);
}

# Nama kelas Parcelable ikut terkirim ke aplikasi klien.
-keepnames class moe.shizuku.api.BinderContainer
-keepclassmembers class moe.shizuku.api.BinderContainer {
    public static final ** CREATOR;
}

# Dipanggil sistem lewat android.app.IProcessObserver / IUidObserver yang tidak ada di SDK.
-keepclassmembers class rikka.hidden.compat.adapter.ProcessObserverAdapter {
    <methods>;
}
-keepclassmembers class rikka.hidden.compat.adapter.UidObserverAdapter {
    <methods>;
}

# Kelas dalam Android: ada di HP, tidak ada di SDK.
-dontwarn android.app.ActivityManagerNative
-dontwarn android.app.ActivityThread
-dontwarn android.app.ContentProviderHolder
-dontwarn android.app.ContextImpl
-dontwarn android.app.IActivityManager$ContentProviderHolder
-dontwarn android.app.IActivityManager$Stub
-dontwarn android.app.IActivityManager
-dontwarn android.app.IApplicationThread
-dontwarn android.app.IProcessObserver$Stub
-dontwarn android.app.IProcessObserver
-dontwarn android.app.IUidObserver$Stub
-dontwarn android.app.IUidObserver
-dontwarn android.app.ProfilerInfo
-dontwarn android.content.IContentProvider
-dontwarn android.content.pm.ILauncherApps
-dontwarn android.content.pm.IPackageManager
-dontwarn android.content.pm.ParceledListSlice
-dontwarn android.content.pm.UserInfo
-dontwarn android.ddm.DdmHandleAppName
-dontwarn android.hardware.display.IDisplayManager
-dontwarn android.os.IBatteryPropertiesRegistrar
-dontwarn android.os.IDeviceIdleController
-dontwarn android.os.IUserManager
-dontwarn android.os.SELinux
-dontwarn android.os.ServiceManager
-dontwarn android.os.SystemProperties
-dontwarn android.permission.IPermissionManager
-dontwarn android.view.IWindowManager
-dontwarn com.android.internal.app.IAppOpsService
