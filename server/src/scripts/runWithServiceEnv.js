import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Railway's browser Console shell can omit node/npm from PATH. This launcher
// uses the running Node process and its environment to run one approved,
// one-time setup script without printing database credentials or passwords.
const allowedScripts = new Set(['initSchema.js', 'seedAdmin.js']);
const scriptName = process.argv[2];

if (!allowedScripts.has(scriptName)) {
  console.error('Usage: /proc/1/exe /app/server/src/scripts/runWithServiceEnv.js initSchema.js|seedAdmin.js');
  process.exit(1);
}

const serviceEnvironment = Object.fromEntries(
  readFileSync('/proc/1/environ', 'utf8')
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf('=');
      return [entry.slice(0, separator), entry.slice(separator + 1)];
    })
);

const scriptPath = fileURLToPath(new URL(`./${scriptName}`, import.meta.url));
const result = spawnSync('/proc/1/exe', [scriptPath], {
  cwd: '/app',
  env: serviceEnvironment,
  stdio: 'inherit'
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
