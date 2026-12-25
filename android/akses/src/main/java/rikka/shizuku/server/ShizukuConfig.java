package rikka.shizuku.server;

import java.util.ArrayList;
import java.util.List;

public class ShizukuConfig {

    public static class PackageEntry extends ConfigPackageEntry {

        public final int uid;
        public int flags;
        public final List<String> packages = new ArrayList<>();

        public PackageEntry(int uid, int flags) {
            this.uid = uid;
            this.flags = flags;
        }

        @Override
        public boolean isAllowed() {
            return (flags & ConfigManager.FLAG_ALLOWED) != 0;
        }

        @Override
        public boolean isDenied() {
            return (flags & ConfigManager.FLAG_DENIED) != 0;
        }
    }
}
