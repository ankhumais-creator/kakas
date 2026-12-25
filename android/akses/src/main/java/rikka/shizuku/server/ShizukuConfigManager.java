package rikka.shizuku.server;

import android.system.Os;
import android.util.AtomicFile;

import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import rikka.hidden.compat.PackageManagerApis;

/**
 * Daftar izin per uid. Ini satu-satunya sumber kebenaran: izin Android API_V23 sengaja tidak dibaca
 * (lihat ServerConstants.PERMISSION).
 */
public class ShizukuConfigManager extends ConfigManager {

    private static final AtomicFile FILE = new AtomicFile(new File("/data/user_de/0/com.android.shell/kakas-akses.json"));

    private final List<ShizukuConfig.PackageEntry> entries = new ArrayList<>();

    public ShizukuConfigManager() {
        try {
            JSONArray packages = new JSONObject(new String(FILE.readFully(), StandardCharsets.UTF_8)).getJSONArray("packages");
            for (int i = 0; i < packages.length(); i++) {
                JSONObject o = packages.getJSONObject(i);
                ShizukuConfig.PackageEntry entry = new ShizukuConfig.PackageEntry(o.getInt("uid"), o.getInt("flags"));
                JSONArray names = o.getJSONArray("packages");
                for (int j = 0; j < names.length(); j++) entry.packages.add(names.getString(j));
                entries.add(entry);
            }
        } catch (FileNotFoundException e) {
            LOGGER.i("no existing config file; starting empty");
        } catch (Throwable tr) {
            LOGGER.w(tr, "load config");
        }
        prune();
    }

    /** Buang izin milik aplikasi yang sudah dicopot, supaya uid yang dipakai ulang tidak mewarisinya. */
    public synchronized void prune() {
        boolean changed = entries.removeIf(entry ->
                Collections.disjoint(entry.packages, PackageManagerApis.getPackagesForUidNoThrow(entry.uid)));
        if (changed) save();
    }

    /** Kakas dicopot: izin lama tidak boleh hidup lagi kalau nanti dipasang ulang. */
    static void deleteAll() {
        FILE.delete();
    }

    private void save() {
        FileOutputStream stream = null;
        try {
            JSONArray packages = new JSONArray();
            for (ShizukuConfig.PackageEntry entry : entries) {
                packages.put(new JSONObject()
                        .put("uid", entry.uid)
                        .put("flags", entry.flags)
                        .put("packages", new JSONArray(entry.packages)));
            }
            stream = FILE.startWrite();
            Os.fchmod(stream.getFD(), 0600);
            stream.write(new JSONObject().put("packages", packages).toString().getBytes(StandardCharsets.UTF_8));
            FILE.finishWrite(stream);
        } catch (Throwable tr) {
            LOGGER.w(tr, "can't save config");
            FILE.failWrite(stream);
        }
    }

    @Nullable
    @Override
    public synchronized ShizukuConfig.PackageEntry find(int uid) {
        for (ShizukuConfig.PackageEntry entry : entries) {
            if (uid == entry.uid) return entry;
        }
        return null;
    }

    @Override
    public synchronized void update(int uid, List<String> packages, int mask, int values) {
        ShizukuConfig.PackageEntry entry = find(uid);
        if (entry == null) {
            entry = new ShizukuConfig.PackageEntry(uid, 0);
            entries.add(entry);
        }
        entry.flags = (entry.flags & ~mask) | (mask & values);
        for (String name : packages) {
            if (!entry.packages.contains(name)) entry.packages.add(name);
        }
        save();
    }

    @Override
    public synchronized void remove(int uid) {
        if (entries.removeIf(entry -> entry.uid == uid)) save();
    }
}
