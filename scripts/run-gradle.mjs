import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const androidDir = path.resolve(__dirname, '..', 'android');
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error('Usage: node scripts/run-gradle.mjs <gradle-task...>');
  process.exit(1);
}

const isWin = process.platform === 'win32';
const cmd = isWin ? 'cmd.exe' : './gradlew';
const spawnArgs = isWin ? ['/d', '/s', '/c', '.\\gradlew.bat', ...args] : args;

const result = spawnSync(cmd, spawnArgs, {
  cwd: androidDir,
  stdio: 'inherit',
  shell: false,
});

if (result.error) {
  console.error(`Failed to launch Gradle (${cmd}): ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
