// Runs with the same Node/Electron runtime as the service. IPC disconnect is the owner-loss signal.
export const PROCESS_HOST_SOURCE = String.raw`
const { spawn } = require('node:child_process');
let child;
let stopping = false;
let killTimer;
const startupTimer = setTimeout(() => shutdown(), 10000);
function kill(signal) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    if (signal === 'SIGKILL') {
      const path = require('node:path');
      const root = process.env.SystemRoot || 'C:\\Windows';
      const killer = spawn(path.join(root, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.on('error', () => { try { child.kill('SIGKILL'); } catch {} });
    } else { try { child.kill(signal); } catch {} }
  } else {
    try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') process.stderr.write('Kona could not terminate the agent process group\n'); }
  }
}
function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(startupTimer);
  if (!child) { process.exit(0); return; }
  process.stdin.unpipe(child.stdin);
  child.stdin.end();
  kill('SIGTERM');
  killTimer = setTimeout(() => kill('SIGKILL'), 1500);
}
process.on('disconnect', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGHUP', shutdown);
process.stdin.on('error', shutdown);
process.stdout.on('error', shutdown);
process.stderr.on('error', shutdown);
process.once('message', specification => {
  clearTimeout(startupTimer);
  if (stopping) return;
  if (!specification || typeof specification.command !== 'string' || !Array.isArray(specification.args)) { process.exit(1); return; }
  child = spawn(specification.command, specification.args, {
    cwd: specification.cwd, env: specification.env, shell: false,
    stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true,
  });
  child.stdin.on('error', () => {});
  child.stdout.on('error', shutdown);
  child.stderr.on('error', shutdown);
  child.on('error', error => process.stderr.write(error.message + '\n'));
  process.stdin.pipe(child.stdin);
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  child.on('exit', () => {
    kill('SIGTERM');
    killTimer ||= setTimeout(() => kill('SIGKILL'), 1500);
  });
  child.on('close', code => {
    stopping = true;
    clearTimeout(killTimer);
    // Kill any still-associated descendants before declaring the transport closed.
    kill('SIGKILL');
    process.stdin.unpipe(child.stdin);
    process.stdin.pause();
    if (process.connected) process.disconnect();
    process.exitCode = code ?? 1;
  });
});
`
