#!/usr/bin/env node
// Opt-in macOS desktop CLI override. The override lives only in this launch's environment.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { access, realpath, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'

const app = '/Applications/ChatGPT.app'
const cli = join(app, 'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex')
const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'))
const socket = join(home, 'app-server-control/app-server-control.sock')
const args = process.argv.slice(2)

async function launch() {
  const bridge = fileURLToPath(import.meta.url)
  await access(bridge, constants.X_OK)
  await access(cli, constants.X_OK)
  const running = spawnSync('/bin/ps', ['-A', '-o', 'comm='], { encoding: 'utf8' })
  if (running.status !== 0 || running.stdout.split('\n').some(path => path.trim() === join(app, 'Contents/MacOS/ChatGPT'))) {
    throw new Error('请先退出 ChatGPT 桌面端，再启动共享模式。')
  }
  const opened = spawnSync('/usr/bin/open', ['-a', app,
    '--env', `CODEX_CLI_PATH=${bridge}`, '--env', `CODEX_HOME=${home}`,
    '--env', `PATH=${dirname(process.execPath)}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
  ], { stdio: 'inherit' })
  if (opened.status !== 0) throw new Error('未能启动 ChatGPT 桌面端。')
  console.log('已请求以共享模式启动。请打开 Codex 会话。')
}

// Login, startup checks, explicit transports and CLI subcommands stay with the original CLI.
function desktopStdio() {
  const i = args.indexOf('app-server')
  return i >= 0 && (!args[i + 1] || args[i + 1].startsWith('-')) && !args.some(arg =>
    /^(?:--startup-oauth|--startup-sign-out|--print-startup-config|--listen|--help|--version|-h|-V)(?:=|$)/.test(arg))
}

function runCli(argv, stdio) {
  const env = { ...process.env }
  delete env.CODEX_CLI_PATH
  const child = spawn(cli, argv, { env, stdio })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => child.kill(signal))
  return child
}

async function connectServer() {
  const target = await realpath(socket).catch(() => null)
  if (!target) return null
  const file = await stat(target)
  if (!file.isSocket() || file.uid !== process.getuid()) throw new Error('Codex 本机连接不属于当前用户。')
  const ws = new WebSocket('ws://localhost/', {
    createConnection: () => connect(target), handshakeTimeout: 3000, maxPayload: 32 * 1024 * 1024,
  })
  try { await once(ws, 'open'); return ws }
  catch (error) {
    if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') return null
    throw error
  }
}

async function relay() {
  let server, ws
  try {
    ws = await connectServer()
    if (!ws) {
      server = runCli([...args.filter(arg => arg !== '--stdio'), '--listen', 'unix://'], ['ignore', 'ignore', 'inherit'])
      for (let i = 0; i < 150 && !ws && server.exitCode === null && !server.signalCode; i++) {
        await delay(50)
        ws = await connectServer()
      }
    }
    if (!ws) throw new Error('Codex 共享后台未就绪。')
    // One stdio line per WebSocket message. Never record, replay or interpret RPC contents.
    const reader = createInterface({ input: process.stdin, crlfDelay: Infinity })
    ws.on('message', (data, binary) => {
      if (binary) return ws.terminate()
      if (!process.stdout.write(data.toString() + '\n')) {
        ws.pause()
        process.stdout.once('drain', () => ws.resume())
      }
    })
    ws.once('close', () => reader.close())
    ws.on('error', () => reader.close())
    process.stdout.once('error', () => reader.close())
    for await (const line of reader) {
      if (line) await new Promise((done, fail) => ws.send(line, error => error ? fail(error) : done()))
    }
  } finally {
    ws?.terminate()
    // Only the server started for this desktop belongs to the relay.
    server?.kill()
  }
}

try {
  if (args.length === 1 && args[0] === '--launch-desktop') await launch()
  else if (desktopStdio()) await relay()
  else process.exitCode = (await once(runCli(args, 'inherit'), 'exit'))[0] ?? 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
