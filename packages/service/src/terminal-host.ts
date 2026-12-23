// A small supervisor owns the PTY. Losing the service IPC connection tears down
// its shell and ordinary job-control descendants even if the service was killed.
export const TERMINAL_HOST_SOURCE = String.raw`
const { spawn: ptySpawn } = require(process.env.KONA_PTY_MODULE);
const { execFileSync } = require('node:child_process');
let pty, stopping = false, finished = false, pendingOutput = 0, paused = false;
let shutdownGroups = [], killTimer, exitTimer;
const startup = setTimeout(shutdown, 10000);
function send(value, callback) { if (!process.connected) return; try { process.send(value, callback); } catch { shutdown(); } }
function descendants() {
  if (!pty?.pid || process.platform === 'win32') return [];
  try {
    const rows = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,pgid='], { encoding:'utf8', timeout:2000, maxBuffer:4*1024*1024 }).trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
    const found = new Set([pty.pid]);
    for (let repeat = 0; repeat < 64; repeat++) {
      let changed = false;
      for (const [pid, ppid] of rows) if (found.has(ppid) && !found.has(pid)) { found.add(pid); changed = true; }
      if (!changed) break;
    }
    return [...new Set(rows.filter(([pid])=>found.has(pid)).map(([, ,group])=>group))].filter(group=>group>1);
  } catch { return [pty.pid]; }
}
function signal(groups, name) { for (const group of groups) try { process.kill(-group, name); } catch {} }
function anyGroupAlive(groups) {
  for (const group of groups) {
    try { process.kill(-group, 0); return true; } catch (error) { if (error && error.code === 'EPERM') return true; }
  }
  return false;
}
function finishShutdown() {
  clearTimeout(killTimer);
  clearTimeout(exitTimer);
  process.exit(0);
}
function shutdown() {
  if (stopping) return; stopping = true; clearTimeout(startup);
  if (!pty || finished) return finishShutdown();
  if (process.platform === 'win32') {
    try { if (pty.pid) execFileSync('taskkill', ['/PID', String(pty.pid), '/T', '/F'], { stdio: 'ignore', timeout: 2000, windowsHide: true }); } catch {}
    try { pty.kill(); } catch {}
    exitTimer = setTimeout(finishShutdown, 200);
    return;
  }
  shutdownGroups = descendants();
  signal(shutdownGroups, 'SIGTERM'); try { pty.kill(); } catch {}
  killTimer = setTimeout(() => { signal(shutdownGroups, 'SIGKILL'); try { pty.kill('SIGKILL'); } catch {} }, 250);
  exitTimer = setTimeout(finishShutdown, 500);
}
process.on('disconnect', shutdown); process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown); process.on('SIGHUP', shutdown);
process.on('message', message => {
  if (message.type === 'start') {
    if (pty || stopping) return;
    clearTimeout(startup);
    try {
      const args = Array.isArray(message.args) ? message.args : (process.platform === 'win32' ? [] : ['-i']);
      pty = ptySpawn(message.shell, args, { name:'xterm-256color', cwd:message.cwd, cols:message.cols, rows:message.rows, env:message.env, encoding:'utf8' });
      pty.onData(data => {
        if (stopping || finished) return;
        pendingOutput += data.length;
        if (pendingOutput > 256*1024 && !paused) { paused = true; pty.pause(); }
        send({type:'data',data});
      });
      pty.onExit(result => {
        finished = true;
        send({type:'exit', ...result});
        if (!stopping) {
          stopping = true;
          exitTimer = setTimeout(finishShutdown, 50);
        } else if (process.platform === 'win32' || !anyGroupAlive(shutdownGroups)) {
          finishShutdown();
        }
      });
      send({type:'ready',pid:pty.pid});
    } catch { send({type:'fault',message:'无法启动终端，请检查本机 Shell 与 PTY 安装。'}); process.exitCode=1; process.disconnect(); }
    return;
  }
  if (message.type === 'ack') {
    pendingOutput = Math.max(0,pendingOutput-message.size);
    if (paused && pendingOutput < 64*1024 && !stopping) { paused=false; pty.resume(); }
    return;
  }
  if (message.type === 'close') { shutdown(); return; }
  if (!pty || stopping || finished) { send({type:'response',id:message.id,error:'终端已经结束。'}); return; }
  try {
    if (message.type === 'write') pty.write(message.data);
    else if (message.type === 'resize') pty.resize(message.cols,message.rows);
    else throw new Error('未知终端操作。');
    send({type:'response',id:message.id});
  } catch { send({type:'response',id:message.id,error:'终端操作失败，请检查终端状态。'}); }
});
`
