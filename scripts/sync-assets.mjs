import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'web', 'dist-app');
const dstDir = path.join(rootDir, 'android', 'app', 'src', 'full', 'assets', 'web');
const legacyMainWebDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'assets', 'web');

if (!fs.existsSync(path.join(srcDir, 'app.html'))) {
  console.error(`Build app belum ada: ${path.join(srcDir, 'app.html')}. Jalankan "npm run build:web:app" dulu.`);
  process.exit(1);
}

// Aset lama di src/main tidak boleh ikut masuk APK.
if (fs.existsSync(legacyMainWebDir)) {
  fs.rmSync(legacyMainWebDir, { recursive: true, force: true });
  console.log(`Removed legacy shared web assets at ${legacyMainWebDir}`);
}

fs.rmSync(dstDir, { recursive: true, force: true });
fs.cpSync(srcDir, dstDir, { recursive: true });
// WebView memuat index.html.
fs.renameSync(path.join(dstDir, 'app.html'), path.join(dstDir, 'index.html'));

let fileCount = 0;
function countFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) countFiles(path.join(dir, entry.name));
    else fileCount++;
  }
}
countFiles(dstDir);
console.log(`Synced ${fileCount} files from ${srcDir} -> ${dstDir}`);
