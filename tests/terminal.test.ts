import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { projectWorkspace } from '../src/shared/workspace.ts'
import { spawn, execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { Terminals, terminalEnvironment } from '../src/service/terminals.ts'
import { Store } from '../src/service/store.ts'
import { Manager } from '../src/service/manager.ts'
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => Promise<boolean> | boolean, timeout = 10000) { const end = Date.now() + timeout; while (Date.now() < end) { if (await check()) return; await pause(30) }; assert.fail('Terminal test timed out') }
function alive(pid: number) { try { process.kill(pid, 0); return true } catch { return false } }
test('real PTY keeps shell state, deduplicates input, resizes, interrupts and restores bounded screen', { skip: process.platform === 'win32' }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-terminal-'))), terminals = new Terminals(() => {})
  try {
    const requestId = randomUUID(), terminal = await terminals.open('s', requestId, home, home, 80, 24), id = terminal.id
    assert.equal((await terminals.open('s', requestId, home, home, 80, 24)).id, id)
    await assert.rejects(() => terminals.read('foreign-session', id), /不存在/)
    await terminals.write('s', id, randomUUID(), 'stty -echo\r')
    const inputId = randomUUID(); await Promise.all([terminals.write('s', id, inputId, "printf x >> once; tty > tty.txt; export KONA_CHECK=kept\r"), terminals.write('s', id, inputId, "printf x >> once; tty > tty.txt; export KONA_CHECK=kept\r")])
    await until(() => existsSync(join(home, 'tty.txt')) && readFileSync(join(home, 'tty.txt'), 'utf8').includes('/dev/tty'))
    assert.equal(readFileSync(join(home, 'once'), 'utf8'), 'x'); assert.match(readFileSync(join(home, 'tty.txt'), 'utf8'), /\/dev\/tty/)
    await terminals.write('s', id, randomUUID(), 'printf "%s" "$KONA_CHECK" > state.txt\r')
    await until(() => existsSync(join(home, 'state.txt')) && readFileSync(join(home, 'state.txt'), 'utf8') === 'kept'); assert.equal(readFileSync(join(home, 'state.txt'), 'utf8'), 'kept')
    await terminals.resize('s', id, 110, 42)
    await terminals.write('s', id, randomUUID(), 'stty size > dimensions.txt\r'); await until(() => existsSync(join(home, 'dimensions.txt')) && readFileSync(join(home, 'dimensions.txt'), 'utf8').trim() === '42 110')
    assert.equal(readFileSync(join(home, 'dimensions.txt'), 'utf8').trim(), '42 110')
    await terminals.write('s', id, randomUUID(), "printf '\\033[31m%s\\033[0m\\n' SCREEN_PROOF; sleep 30; printf bad > should-not-exist\r")
    await until(async () => (await terminals.read('s', id)).data.includes('SCREEN_PROOF'))
    await terminals.write('s', id, randomUUID(), '\x03')
    await terminals.write('s', id, randomUUID(), 'printf ready > interrupted.txt\r'); await until(() => existsSync(join(home, 'interrupted.txt')))
    assert(!existsSync(join(home, 'should-not-exist')))
    const screen = await terminals.read('s', id); assert(screen.reset); assert(screen.data.includes('SCREEN_PROOF'))
    assert.equal((await terminals.read('s', id, screen.sequence)).data, '')
    await terminals.write('s', id, randomUUID(), "yes 'flood output' | head -c 700000; printf '\\nFLOOD_DONE\\n'\r")
    await until(async () => (await terminals.read('s', id)).data.includes('FLOOD_DONE'))
    const restored = await terminals.read('s', id, 0); assert(restored.reset); assert(restored.data.length < 200000)
    await terminals.write('s', id, randomUUID(), 'exit 7\r')
    await until(() => terminals.list('s')[0]?.state === 'exited')
    assert.equal(terminals.list('s')[0]?.exitCode, 7); assert.equal(terminals.activeCount(), 0)
    await assert.rejects(() => terminals.write('s', id, randomUUID(), 'must not run'), /已经结束/)
  } finally { await terminals.dispose(); rmSync(home, { recursive: true, force: true }) }
})

test('PTY supervisor stops shell job descendants after owning service is killed', { skip: process.platform === 'win32', timeout: 20000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-pty-owner-'))), owner = join(home, 'owner.mjs')
  const module = pathToFileURL(join(process.cwd(), 'src/service/terminals.ts')).href
  writeFileSync(owner, `import {Terminals} from ${JSON.stringify(module)}; import {randomUUID} from 'node:crypto';const manager=new Terminals(()=>{});const terminal=await manager.open('s',randomUUID(),${JSON.stringify(home)},${JSON.stringify(home)},80,24);await manager.write('s',terminal.id,randomUUID(),"echo $$ > shell.pid; sleep 120 & echo $! > child.pid; wait\\r");setInterval(()=>{},1000);`)
  const service = spawn(process.execPath, ['--import', 'tsx', owner], { stdio: 'ignore' }); let shell = 0, child = 0
  try {
    await until(() => { try { shell = Number(readFileSync(join(home, 'shell.pid'), 'utf8')); child = Number(readFileSync(join(home, 'child.pid'), 'utf8')); return shell > 0 && child > 0 } catch { return false } })
    assert(alive(shell)); assert(alive(child)); service.kill('SIGKILL')
    await until(() => !alive(shell) && !alive(child))
  } finally { service.kill('SIGKILL'); for (const pid of [shell, child]) if (pid && alive(pid)) process.kill(pid, 'SIGKILL'); rmSync(home, { recursive: true, force: true }) }
})

test('terminal admission counts against upgrades and excludes Agent/Git/acceptance until explicitly closed', { skip: process.platform === 'win32' }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-terminal-admission-'))), cwd = join(home, 'repo'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
  git(['init', '-q']); writeFileSync(join(cwd, 'file'), 'base'); git(['add', '.']); git(['commit', '-qm', 'baseline'])
  const store = new Store(join(home, 'data')), manager = new Manager(store, () => {}), fixture = join(home, 'claude')
  copyFileSync('tests/fixtures/claude-agent.mjs', fixture); chmodSync(fixture, 0o755)
  try {
    await manager.configureAgent('claude', fixture); const project = await manager.addProject(cwd)
    const task = await manager.createTask({ projectId: project.id, agentId: 'claude', title: 'terminal', goal: 'check', plan: '', historyMode: 'local' }), id = task.currentSessionId
    const terminal = await manager.openTerminal(id, randomUUID(), 80, 24)
    assert(manager.activeCount() > 0)
    assert.throws(() => manager.send(id, 'cannot race terminal'), /终端/)
    assert.throws(() => manager.archive(id, true), /终端/)
    await assert.rejects(() => manager.transitionTask(task.id, task.revision, 'review'), /终端/)
    writeFileSync(join(cwd, 'file'), 'modified')
    const state = await manager.gitState(id)
    await assert.rejects(() => manager.gitStage(id, 'file', state.revision), /终端/)
    await manager.closeTerminal(id, terminal.id); assert.equal(manager.activeCount(), 0)
    const workspaceId = projectWorkspace(project).id
    const projectTerminal = await manager.openTerminal(workspaceId, randomUUID(), 80, 24)
    assert.equal(projectTerminal.cwd, cwd)
    assert.throws(() => manager.send(id, 'cannot race project terminal'), /终端/)
    await assert.rejects(() => manager.readTerminal(id, projectTerminal.id), /不存在/)
    await manager.closeTerminal(workspaceId, projectTerminal.id)
    manager.send(id, 'approval test'); await until(() => store.session(id).state === 'awaiting')
    await assert.rejects(() => manager.openTerminal(id, randomUUID(), 80, 24), /Agent 运行/)
    await assert.rejects(() => manager.openTerminal(workspaceId, randomUUID(), 80, 24), /Agent 运行/)
    await manager.stop(id); await until(() => store.session(id).state === 'idle')
    const next = await manager.openTerminal(id, randomUUID(), 80, 24); await manager.closeTerminal(id, next.id)
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('terminal shell environment strips Kona/runtime control variables', () => {
  const env = terminalEnvironment()
  assert(!Object.keys(env).some(key => key.startsWith('KONA_') || key.startsWith('ELECTRON_') || key.startsWith('GIT_')))
  assert.equal(env.TERM, 'xterm-256color'); assert.equal(env.NODE_OPTIONS, undefined)
})
