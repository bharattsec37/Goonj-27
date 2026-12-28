import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');

function readBackendPort() {
  if (process.env.PORT) return process.env.PORT;
  const envPath = path.join(backendDir, '.env');
  if (fs.existsSync(envPath)) {
    const match = fs.readFileSync(envPath, 'utf8').match(/^\s*PORT\s*=\s*(\d+)\s*$/m);
    if (match) return match[1];
  }
  return '4000';
}

function resolveViteEntry() {
  const frontendRequire = createRequire(path.join(frontendDir, 'package.json'));
  const vitePkgPath = frontendRequire.resolve('vite/package.json');
  const vitePkg = JSON.parse(fs.readFileSync(vitePkgPath, 'utf8'));
  const binRel = typeof vitePkg.bin === 'string' ? vitePkg.bin : vitePkg.bin.vite;
  return path.resolve(path.dirname(vitePkgPath), binRel);
}

const backendPort = readBackendPort();
const frontendPort = process.env.FRONTEND_PORT || '5173';
const backendEntry = path.join(backendDir, 'src', 'server.js');
const viteEntry = resolveViteEntry();

process.stdout.write(
  `\nBackend: http://localhost:${backendPort}\n` +
    `Frontend: http://localhost:${frontendPort}\n\n`,
);

let shuttingDown = false;
let restartingBackend = false;
let finalExitCode = 0;
let backendProc = null;
let frontendProc = null;
let watcher = null;

function isAlive(proc) {
  return Boolean(proc && proc.exitCode === null && !proc.killed);
}

function stopWatcher() {
  if (watcher) {
    try {
      watcher.close();
    } catch {}
    watcher = null;
  }
}

function maybeExit() {
  if (shuttingDown && !isAlive(backendProc) && !isAlive(frontendProc)) {
    process.exit(finalExitCode);
  }
}

function beginShutdown(code, signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  finalExitCode = code;
  stopWatcher();

  for (const proc of [backendProc, frontendProc]) {
    if (isAlive(proc)) {
      try {
        proc.kill(signal);
      } catch {}
    }
  }

  maybeExit();

  setTimeout(() => {
    for (const proc of [backendProc, frontendProc]) {
      if (isAlive(proc)) {
        try {
          proc.kill('SIGKILL');
        } catch {}
      }
    }
    process.exit(finalExitCode);
  }, 3000).unref();
}

function spawnBackend() {
  // Spawn Node directly via process.execPath (no .cmd/.bat shims, no shell:true — CVE-2024-27980 safe).
  // Do NOT use `node --watch` here because `--watch` swallows process.exit(1) crashes and hangs.
  const proc = spawn(process.execPath, [backendEntry], {
    cwd: backendDir,
    stdio: 'inherit',
    env: { ...process.env, PORT: String(backendPort) },
  });
  backendProc = proc;

  proc.on('error', (err) => {
    process.stderr.write(`[dev] Failed to start backend: ${err.message}\n`);
    beginShutdown(1);
  });

  proc.on('exit', (code, signal) => {
    if (restartingBackend && !shuttingDown) {
      restartingBackend = false;
      spawnBackend();
      return;
    }
    if (!shuttingDown) {
      const crashCode = typeof code === 'number' && code !== 0 ? code : 1;
      process.stderr.write(
        `[dev] backend exited (${signal ? `signal ${signal}` : `code ${code}`}); stopping frontend.\n`,
      );
      beginShutdown(crashCode);
      return;
    }
    maybeExit();
  });
}

function spawnFrontend() {
  const proc = spawn(process.execPath, [viteEntry, '--port', String(frontendPort)], {
    cwd: frontendDir,
    stdio: 'inherit',
    env: process.env,
  });
  frontendProc = proc;

  proc.on('error', (err) => {
    process.stderr.write(`[dev] Failed to start frontend: ${err.message}\n`);
    beginShutdown(1);
  });

  proc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      const crashCode = typeof code === 'number' && code !== 0 ? code : 1;
      process.stderr.write(
        `[dev] frontend exited (${signal ? `signal ${signal}` : `code ${code}`}); stopping backend.\n`,
      );
      beginShutdown(crashCode);
      return;
    }
    maybeExit();
  });
}

spawnBackend();
spawnFrontend();

// Watch backend/src for file edits and hot-restart backend while preserving fail-fast crash exits
let restartTimer = null;
try {
  watcher = fs.watch(path.join(backendDir, 'src'), { recursive: true }, (_event, filename) => {
    if (shuttingDown || !filename || !filename.endsWith('.js')) return;
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (shuttingDown || !isAlive(backendProc)) return;
      process.stdout.write(`[dev] Reloading backend (${filename})…\n`);
      restartingBackend = true;
      backendProc.kill('SIGTERM');
    }, 150);
  });
} catch {
  // Recursive fs.watch unavailable on exotic FS; server still runs normally
}

process.on('SIGINT', () => beginShutdown(0, 'SIGINT'));
process.on('SIGTERM', () => beginShutdown(0, 'SIGTERM'));
