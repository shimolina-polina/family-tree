import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const children = [
  spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  }),
  spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '0.0.0.0'], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  }),
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  children.forEach((child) => {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  });
  setTimeout(() => process.exit(code), 250);
}

children.forEach((child) => {
  child.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });
});
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
