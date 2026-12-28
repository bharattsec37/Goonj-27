import { spawn } from 'node:child_process';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const procs = [
  spawn(npmCmd, ['run', 'dev', '-w', 'backend'], { stdio: 'inherit' }),
  spawn(npmCmd, ['run', 'dev', '-w', 'frontend'], { stdio: 'inherit' }),
];

let exiting = false;

function stopAll(code = 0) {
  if (exiting) return;
  exiting = true;
  for (const p of procs) {
    if (!p.killed) p.kill('SIGTERM');
  }
  process.exit(code);
}

for (const p of procs) {
  p.on('exit', (code) => {
    if (!exiting && code && code !== 0) stopAll(code);
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
