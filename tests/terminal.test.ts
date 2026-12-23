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
import { classifyShell, parseOsc7Cwd, resolveTerminalShell } from '../src/service/terminal-shell.ts'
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

test('terminal counts against upgrades and stays independent from Agent, Git, file save and archive', { skip: process.platform === 'win32' }, async () => {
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
    writeFileSync(join(cwd, 'file'), 'modified')
    const state = await manager.gitState(id)
    await manager.gitStage(id, 'file', state.revision)
    const workspaceId = projectWorkspace(project).id
    const projectTerminal = await manager.openTerminal(workspaceId, randomUUID(), 80, 24)
    assert.equal(projectTerminal.cwd, cwd)
    await assert.rejects(() => manager.readTerminal(id, projectTerminal.id), /不存在/)
    manager.send(id, 'parallel terminal test'); await until(() => store.session(id).state === 'awaiting')
    const whileRunning = await manager.openTerminal(id, randomUUID(), 80, 24)
    assert.equal(whileRunning.cwd, cwd)
    await manager.stop(id); await until(() => store.session(id).state === 'idle')
    manager.archive(id, true)
    assert.equal(store.session(id).archived, true)
    await manager.closeTerminal(id, whileRunning.id)
    await manager.closeTerminal(workspaceId, projectTerminal.id)
    await manager.closeTerminal(id, terminal.id)
    assert.equal(manager.activeCount(), 0)
  } finally { await manager.close(); rmSync(home, { recursive: true, force: true }) }
})

test('terminal shell environment strips Kona/runtime control variables and ensures UTF-8 locale', () => {
  const env = terminalEnvironment()
  assert(!Object.keys(env).some(key => key.startsWith('KONA_') || key.startsWith('ELECTRON_') || key.startsWith('GIT_')))
  assert.equal(env.TERM, 'xterm-256color'); assert.equal(env.NODE_OPTIONS, undefined)

  const installed = new Set(['zh_CN.UTF-8', 'en_US.UTF-8', 'C.UTF-8'])
  const hasLocale = (value: string) => installed.has(value)

  // GUI launches without LANG/LC_* fall back to a valid UTF-8 locale matching KONA_SYSTEM_LOCALE.
  const guiZh = terminalEnvironment({ PATH: '/usr/bin', KONA_SYSTEM_LOCALE: 'zh-Hans-CN' }, { platform: 'darwin', hasLocale })
  assert.equal(guiZh.LANG, 'zh_CN.UTF-8')
  assert.equal(guiZh.KONA_SYSTEM_LOCALE, undefined)

  // Unsupported language+region pairs (e.g. en-CN on macOS) fall back to an installed UTF-8 locale.
  const guiEnCn = terminalEnvironment({ PATH: '/usr/bin', KONA_SYSTEM_LOCALE: 'en-CN' }, { platform: 'darwin', hasLocale })
  assert.equal(guiEnCn.LANG, 'en_US.UTF-8')

  // POSIX/C and broken UTF-8 values like bare "UTF-8" or lowercase "en_US.utf8" on macOS are normalized.
  assert.equal(terminalEnvironment({ LANG: 'C' }, { platform: 'darwin', systemLocale: 'zh-CN', hasLocale }).LANG, 'zh_CN.UTF-8')
  assert.equal(terminalEnvironment({ LANG: 'UTF-8' }, { platform: 'darwin', systemLocale: 'zh-CN', hasLocale }).LANG, 'zh_CN.UTF-8')
  assert.equal(terminalEnvironment({ LANG: 'en_US.utf8' }, { platform: 'darwin', systemLocale: 'zh-CN', hasLocale }).LANG, 'en_US.UTF-8')

  // Valid UTF-8 LANG and explicit LC_ALL / LC_CTYPE are preserved.
  assert.equal(terminalEnvironment({ LANG: 'zh_CN.UTF-8' }, { platform: 'darwin', systemLocale: 'en-US', hasLocale }).LANG, 'zh_CN.UTF-8')
  const withLcCtype = terminalEnvironment({ LC_CTYPE: 'UTF-8' }, { platform: 'darwin', systemLocale: 'zh-CN', hasLocale })
  assert.equal(withLcCtype.LC_CTYPE, 'UTF-8')
  assert.equal(withLcCtype.LANG, undefined)
  const withLcAll = terminalEnvironment({ LC_ALL: 'C' }, { platform: 'darwin', systemLocale: 'zh-CN', hasLocale })
  assert.equal(withLcAll.LC_ALL, 'C')
  assert.equal(withLcAll.LANG, undefined)
})

test('real PTY renders UTF-8 git log pager output even when parent process has no locale env', { skip: process.platform === 'win32' }, async () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'kona-terminal-utf8-')))
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, stdio: 'pipe' })
  git(['init', '-q'])
  writeFileSync(join(repo, 'note.txt'), 'hello\n')
  git(['add', '.'])
  git(['commit', '-qm', 'fix: 优化图片预览加载失败时的提示'])

  const saved: Record<string, string | undefined> = {}
  for (const key of Object.keys(process.env)) {
    if (key === 'LANG' || key.startsWith('LC_')) {
      saved[key] = process.env[key]
      delete process.env[key]
    }
  }
  const terminals = new Terminals(() => {})
  try {
    const terminal = await terminals.open('s', randomUUID(), repo, repo, 120, 30)
    await terminals.write('s', terminal.id, randomUUID(), 'git log -n 1\r')
    await until(async () => (await terminals.read('s', terminal.id)).data.includes('优化图片预览加载失败时的提示'))
    const screen = await terminals.read('s', terminal.id)
    assert(screen.data.includes('优化图片预览加载失败时的提示'))
    assert(!screen.data.includes('<E4><BC><98>'))
    await terminals.write('s', terminal.id, randomUUID(), 'q')
  } finally {
    await terminals.dispose()
    for (const [key, value] of Object.entries(saved)) {
      if (value !== undefined) process.env[key] = value
    }
    rmSync(repo, { recursive: true, force: true })
  }
})

test('cross-platform shell resolution and OSC 7 cwd parsing handle macOS, Linux and Windows shells', () => {
  const winGitBashFromGit = resolveTerminalShell(undefined, {
    platform: 'win32',
    env: { PATH: 'D:\\Tools\\Git\\cmd;C:\\Program Files\\PowerShell\\7' },
    exists: p => p === 'D:\\Tools\\Git\\cmd\\git.exe' || p === 'D:\\Tools\\Git\\bin\\bash.exe' || p === 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  })
  assert.equal(winGitBashFromGit.kind, 'bash')
  assert.equal(winGitBashFromGit.shell, 'D:\\Tools\\Git\\bin\\bash.exe')
  assert.deepEqual(winGitBashFromGit.args, ['-i'])

  const winGitBashDefault = resolveTerminalShell(undefined, {
    platform: 'win32',
    env: { ProgramFiles: 'C:\\Program Files', PATH: 'C:\\Windows\\System32' },
    exists: p => p === 'C:\\Windows\\System32\\bash.exe' || p === 'C:\\Program Files\\Git\\bin\\bash.exe',
  })
  assert.equal(winGitBashDefault.kind, 'bash')
  assert.equal(winGitBashDefault.shell, 'C:\\Program Files\\Git\\bin\\bash.exe')

  const winPwsh = resolveTerminalShell(undefined, {
    platform: 'win32',
    env: { PATH: 'C:\\Windows\\System32;C:\\Program Files\\PowerShell\\7' },
    exists: p => p === 'C:\\Windows\\System32\\bash.exe' || p === 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  })
  assert.equal(winPwsh.kind, 'pwsh')
  assert.equal(winPwsh.shell, 'C:\\Program Files\\PowerShell\\7\\pwsh.exe')
  assert.deepEqual(winPwsh.args, ['-NoLogo'])

  const winFallbackPwsh = resolveTerminalShell(undefined, {
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows', COMSPEC: 'C:\\Windows\\System32\\cmd.exe' },
    exists: p => p === 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  })
  assert.equal(winFallbackPwsh.kind, 'pwsh')
  assert.equal(winFallbackPwsh.shell, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')

  const winCmd = resolveTerminalShell(undefined, {
    platform: 'win32',
    env: { SystemRoot: 'C:\\Windows', COMSPEC: 'C:\\Windows\\System32\\cmd.exe' },
    exists: p => p === 'C:\\Windows\\System32\\cmd.exe',
  })
  assert.equal(winCmd.kind, 'cmd')
  assert.deepEqual(winCmd.args, [])

  const gitBash = resolveTerminalShell('C:\\Program Files\\Git\\bin\\bash.exe', {
    platform: 'win32',
    env: {},
    exists: p => p === 'C:\\Program Files\\Git\\bin\\bash.exe',
  })
  assert.equal(gitBash.kind, 'bash')
  assert.deepEqual(gitBash.args, ['-i'])

  const linuxBash = resolveTerminalShell(undefined, {
    platform: 'linux',
    userShell: '/bin/bash',
    exists: () => true,
  })
  assert.equal(linuxBash.kind, 'bash')
  assert.equal(classifyShell('/usr/bin/zsh'), 'zsh')

  assert.equal(parseOsc7Cwd('file://mac/Users/cheng/code/my%20app', 'darwin'), '/Users/cheng/code/my app')
  assert.equal(parseOsc7Cwd('file://WINBOX/C:/Users/dev/my%20app', 'win32'), 'C:\\Users\\dev\\my app')
  assert.equal(parseOsc7Cwd('file://WINBOX/c/Users/dev/kona', 'win32'), 'C:\\Users\\dev\\kona')
})
