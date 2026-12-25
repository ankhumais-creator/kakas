package rikka.shizuku.server;

public class ServerConstants {

    public static final int MANAGER_APP_NOT_FOUND = 50;

    /**
     * Cuma penanda "aplikasi ini mau pakai akses ADB" (dibaca dari requestedPermissions).
     * JANGAN pernah dicek dengan checkPermission: Kakas tidak mendeklarasikan izin ini, jadi aplikasi lain
     * bisa mendeklarasikannya sendiri lalu otomatis "diberi". Yang berlaku hanya ShizukuConfigManager.
     */
    public static final String PERMISSION = "moe.shizuku.manager.permission.API_V23";
    public static final String MANAGER_APPLICATION_ID = "id.kodok.bridge";
    public static final String REQUEST_PERMISSION_ACTION = MANAGER_APPLICATION_ID + ".intent.action.REQUEST_PERMISSION";
}
