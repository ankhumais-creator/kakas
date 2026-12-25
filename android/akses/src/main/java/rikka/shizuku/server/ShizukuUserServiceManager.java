package rikka.shizuku.server;

import android.content.pm.PackageInfo;
import android.util.ArrayMap;

import java.io.File;
import java.util.HashMap;
import java.util.Collections;
import java.util.Map;

import moe.shizuku.starter.ServiceStarter;
import rikka.hidden.compat.PackageManagerApis;
import rikka.hidden.compat.UserManagerApis;

public class ShizukuUserServiceManager extends UserServiceManager {

    private final Map<UserServiceRecord, String> recordPackages = Collections.synchronizedMap(new ArrayMap<>());

    @Override
    public String getUserServiceStartCmd(
            UserServiceRecord record, String key, String token, String packageName,
            String classname, String processNameSuffix, int callingUid, boolean use32Bits, boolean debug) {

        String appProcess = "/system/bin/app_process";
        if (use32Bits && new File("/system/bin/app_process32").exists()) {
            appProcess = "/system/bin/app_process32";
        }
        return ServiceStarter.commandForUserService(
                appProcess,
                ShizukuService.getManagerApplicationInfo().sourceDir,
                token, packageName, classname, processNameSuffix, callingUid, debug);
    }

    @Override
    public void onUserServiceRecordCreated(UserServiceRecord record, PackageInfo packageInfo) {
        recordPackages.put(record, packageInfo.packageName);
    }

    @Override
    public void onUserServiceRecordRemoved(UserServiceRecord record) {
        recordPackages.remove(record);
    }

    /** Hentikan layanan milik aplikasi yang sudah dicopot. */
    void prune() {
        for (Map.Entry<UserServiceRecord, String> e : new HashMap<>(recordPackages).entrySet()) {
            boolean installed = false;
            for (int userId : UserManagerApis.getUserIdsNoThrow()) {
                installed |= PackageManagerApis.getPackageInfoNoThrow(e.getValue(), 0, userId) != null;
            }
            if (!installed) e.getKey().removeSelf();
        }
    }
}
