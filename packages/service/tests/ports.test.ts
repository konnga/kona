import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PortService,
  discoverDirectoryScripts,
  findAvailableLocalPort,
  formatPackageScriptCommand,
  formatPortInjectedCommand,
  isInternalToolingProcess,
  isKonaInternalServiceCommand,
  parseLsofCwdOutput,
  parseLsofListenOutput,
  parseNetstatWindowsOutput,
  parsePsOutput,
  parseSsListenOutput,
  summarizeCommand,
  type PortSystemInspector,
  type RawListeningSocket,
  type RawProcessNode,
} from '../src/ports'
import type { PlatformGovernanceService } from '../src/platform-governance'
import { DEFAULT_PLATFORM_SETTINGS, type WorktreeRecord } from '@kona/shared/platform-governance'
import type { Store } from '../src/store'
import type { Terminals } from '../src/terminals'

test('cross-platform socket and process output parsers extract listening ports accurately', () => {
  const lsofOut = [
    'p4120',
    'cnode',
    'n*:5173',
    'n[::1]:5173',
    'n127.0.0.1:24678',
    'p8811',
    'cpython3',
    'n127.0.0.1:8000 (LISTEN)',
  ].join('\n')
  assert.deepEqual(parseLsofListenOutput(lsofOut), [
    { pid: 4120, port: 5173, host: '*', processName: 'node' },
    { pid: 4120, port: 24678, host: '127.0.0.1', processName: 'node' },
    { pid: 8811, port: 8000, host: '127.0.0.1', processName: 'python3' },
  ])

  const cwdOut = ['p4120', 'fcwd', 'n/Users/dev/kona', 'p8811', 'fcwd', 'n/tmp/work'].join('\n')
  const cwds = parseLsofCwdOutput(cwdOut)
  assert.equal(cwds.get(4120), '/Users/dev/kona')
  assert.equal(cwds.get(8811), '/tmp/work')

  const ssOut = [
    'State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process',
    'LISTEN 0      511          0.0.0.0:3000       0.0.0.0:*     users:(("node",pid=5521,fd=21))',
    'LISTEN 0      128            [::1]:6006          [::]:*     users:(("node",pid=5599,fd=18))',
  ].join('\n')
  assert.deepEqual(parseSsListenOutput(ssOut), [
    { pid: 5521, port: 3000, host: '0.0.0.0', processName: 'node' },
    { pid: 5599, port: 6006, host: '[::1]', processName: 'node' },
  ])

  const netstatOut = [
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:5173           0.0.0.0:0              LISTENING       7312',
    '  TCP    127.0.0.1:8080         0.0.0.0:0              ESTABLISHED     7312',
    '  TCP    [::1]:4321             [::]:0                 LISTENING       9104',
  ].join('\r\n')
  assert.deepEqual(parseNetstatWindowsOutput(netstatOut), [
    { pid: 7312, port: 5173, host: '0.0.0.0', processName: 'process' },
    { pid: 9104, port: 4321, host: '[::1]', processName: 'process' },
  ])

  const psMap = parsePsOutput('  4120   4100   4120 /usr/local/bin/node ./node_modules/.bin/vite --port 5173\n  4100      1   4100 /bin/zsh -i\n')
  assert.equal(psMap.get(4120)?.ppid, 4100)
  assert.equal(psMap.get(4120)?.pgid, 4120)
})

test('discoverDirectoryScripts ranks dev/preview scripts first and detects lockfile package manager', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-port-scripts-'))
  try {
    const mainDir = join(dir, 'main')
    const wtDir = join(dir, 'wt-1')
    mkdirSync(mainDir, { recursive: true })
    mkdirSync(wtDir, { recursive: true })
    writeFileSync(join(mainDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n')
    writeFileSync(
      join(wtDir, 'package.json'),
      JSON.stringify({
        name: 'demo',
        scripts: {
          lint: 'eslint .',
          predev: 'echo pre',
          build: 'vite build',
          preview: 'vite preview',
          dev: 'vite',
          install: 'custom-install',
        },
      }),
    )

    const scripts = await discoverDirectoryScripts(wtDir, mainDir)
    assert.deepEqual(scripts.map(s => s.name), ['dev', 'preview', 'build', 'install', 'lint'])
    assert.equal(scripts[0]?.command, 'pnpm dev')
    assert.equal(scripts[0]?.recommended, true)
    assert.equal(scripts.find(s => s.name === 'install')?.command, 'pnpm run install')
    assert.equal(formatPackageScriptCommand('npm', 'dev'), 'npm run dev')
    assert.equal(formatPackageScriptCommand('npm', 'start'), 'npm start')
    assert.equal(formatPackageScriptCommand('yarn', 'dev'), 'yarn dev')
    assert.equal(formatPackageScriptCommand('bun', 'dev'), 'bun run dev')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('formatPortInjectedCommand formats shell-safe PORT assignments across POSIX, Fish, PowerShell, and cmd', () => {
  assert.equal(formatPortInjectedCommand('pnpm dev', 5174, '/bin/zsh', 'darwin'), 'env PORT=5174 pnpm dev')
  assert.equal(formatPortInjectedCommand('pnpm dev', 5174, '/opt/homebrew/bin/fish', 'darwin'), 'env PORT=5174 pnpm dev')
  assert.equal(formatPortInjectedCommand('pnpm dev', 5174, 'pwsh.exe', 'win32'), "$env:PORT='5174'; pnpm dev")
  assert.equal(formatPortInjectedCommand('npm run dev', 3001, 'C:\\Windows\\System32\\cmd.exe', 'win32'), 'set PORT=3001&& npm run dev')
})

test('isKonaInternalServiceCommand and summarizeCommand handle real dev servers accurately', () => {
  assert.equal(
    isKonaInternalServiceCommand('/Users/cheng/Documents/code/ai/kona/node_modules/.pnpm/electron@45.6.0/node_modules/electron/dist/Electron.app/Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper --max-old-space-size=512 /Users/cheng/Documents/code/ai/kona/out/dev-5178/main/service.js'),
    true,
  )
  assert.equal(isKonaInternalServiceCommand('/opt/Electron out/main/service.js'), true)
  assert.equal(isKonaInternalServiceCommand('node packages/service/src/index.ts'), true)
  assert.equal(isKonaInternalServiceCommand('node scripts/dev.mjs --port 5178'), false)

  assert.equal(
    summarizeCommand('node /Users/cheng/Documents/code/ai/kona/website/node_modules/.bin/../.pnpm/astro@5.18.2/node_modules/astro/astro.js dev --host 127.0.0.1', 'node'),
    'astro dev',
  )
  assert.equal(
    summarizeCommand('node /Users/cheng/Documents/code/ai/kona/website/node_modules/.bin/../.pnpm/astro@5.18.2/node_modules/astro/astro.js preview --host 127.0.0.1 --port 4358', 'node'),
    'astro preview',
  )
  assert.equal(
    summarizeCommand('/Users/cheng/.nvm/versions/node/v24.22.1/bin/node --require /Users/cheng/Documents/code/ai/zhuifengshaonian/node_modules/.pnpm/tsx@4.23.16/node_modules/tsx/dist/preflight.cjs --import file:///Users/cheng/Documents/code/ai/zhuifengshaonian/node_modules/.pnpm/tsx@4.23.16/node_modules/tsx/dist/loader.mjs server/index.ts', 'node'),
    'server/index.ts',
  )
  assert.equal(summarizeCommand('node scripts/dev.mjs --port 5178', 'node'), 'scripts/dev.mjs')

  assert.equal(isInternalToolingProcess('agy', '/Users/dev/.local/bin/agy --acp'), true)
  assert.equal(isInternalToolingProcess('language_server_macos_arm', '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone'), true)
  assert.equal(isInternalToolingProcess('codex', 'codex app-server --listen stdio://'), true)
  assert.equal(isInternalToolingProcess('claude', 'claude --output-format stream-json'), true)
  assert.equal(isInternalToolingProcess('node', 'node /opt/kona/kona-orchestration-mcp.js'), true)
  assert.equal(isInternalToolingProcess('node', 'node ./node_modules/.bin/vite --port 5173'), false)
  assert.equal(isInternalToolingProcess('node', 'node /repo/astro/astro.js dev'), false)
  assert.equal(isInternalToolingProcess('node', 'node server/index.ts'), false)
  assert.equal(isInternalToolingProcess('python3', 'python3 -m http.server 8000'), false)
})

test('PortService attributes PTY ancestry, nested worktree cwds, busy terminals, and protects own PIDs', async () => {
  const worktrees: WorktreeRecord[] = [
    {
      workspaceId: 'project:p1',
      path: '/repo/app',
      branch: 'main',
      commit: '11111111',
      projectId: 'p1',
      projectName: 'app',
      sessionId: null,
      sessionTitle: null,
      sessionArchived: false,
      sessionState: null,
      dirty: false,
      dirtyCount: 0,
      isMain: true,
      prunable: false,
    },
    {
      workspaceId: 'sess-wt-a',
      path: '/Users/dev/.kona/worktrees/8a3f9c12e4b0',
      branch: 'kona/8a3f9c12e4b0',
      commit: '22222222',
      projectId: 'p1',
      projectName: 'app',
      sessionId: 'sess-wt-a',
      sessionTitle: '重构结算页面',
      sessionArchived: false,
      sessionState: 'idle',
      dirty: true,
      dirtyCount: 2,
      isMain: false,
      prunable: false,
    },
  ]

  const store = {
    projects: () => [{ id: 'p1', name: 'app', path: '/repo/app', createdAt: 1 }],
    sessions: () => [{
      id: 'sess-wt-a',
      projectId: 'p1',
      agentId: 'codex',
      title: '重构结算页面',
      cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0',
      worktree: true,
      baseCommit: '11111111',
      state: 'idle',
      archived: false,
      historyMode: 'native',
      nativeId: null,
      createdAt: 1,
      updatedAt: 1,
    }],
  } as unknown as Store

  const governance = {
    getSettings: () => structuredClone(DEFAULT_PLATFORM_SETTINGS),
    listWorktrees: async () => worktrees,
  } as unknown as PlatformGovernanceService

  const terminals = {
    activePtyEntries: () => [
      { id: 'term-busy', sessionId: 'sess-wt-a', cwd: '/Users/dev/.kona/worktrees/8a3f9c12e4b0', scope: '/repo/app', ptyPid: 2000 },
      { id: 'term-idle', sessionId: 'project:p1', cwd: '/repo/app', scope: '/repo/app', ptyPid: 3000 },
    ],
  } as unknown as Terminals

  const signaled: Array<{ target: number; signal: NodeJS.Signals }> = []
  let activeSockets: RawListeningSocket[] = [
    { pid: 999, port: 43111, host: '127.0.0.1', processName: 'node' }, // protected own PID
    { pid: 1510, port: 62882, host: '127.0.0.1', processName: 'agy' }, // non-PTY child of Kona daemon
    { pid: 4748, port: 59016, host: '127.0.0.1', processName: 'Electron' }, // another Kona daemon instance
    { pid: 2050, port: 5173, host: '*', processName: 'node' }, // child of PTY 2000 (whose parent terminal-host is child of own PID 999)
    { pid: 4010, port: 3000, host: '127.0.0.1', processName: 'node' }, // external terminal in main repo cwd
    { pid: 7000, port: 9090, host: '127.0.0.1', processName: 'redis-server' }, // unrelated external service
    { pid: 8200, port: 62883, host: '127.0.0.1', processName: 'agy' }, // external agy inside project cwd
    { pid: 8201, port: 62884, host: '127.0.0.1', processName: 'language_server' }, // external LSP inside project cwd
  ]

  const processes = new Map<number, RawProcessNode>([
    [999, { pid: 999, ppid: 1, pgid: 999, command: 'node service.js' }],
    [1500, { pid: 1500, ppid: 999, pgid: 1500, command: 'node process-host.js' }],
    [1510, { pid: 1510, ppid: 1500, pgid: 1510, command: '/Users/dev/.local/bin/agy --acp' }],
    [1999, { pid: 1999, ppid: 999, pgid: 1999, command: 'node terminal-host.js' }],
    [4748, { pid: 4748, ppid: 1, pgid: 4748, command: '/Users/dev/kona/node_modules/electron/dist/Electron Helper --max-old-space-size=512 /Users/dev/kona/out/dev-5178/main/service.js' }],
    [2000, { pid: 2000, ppid: 1999, pgid: 2000, command: '/bin/zsh -i' }],
    [2010, { pid: 2010, ppid: 2000, pgid: 2010, command: 'pnpm dev' }],
    [2050, { pid: 2050, ppid: 2010, pgid: 2010, command: 'node ./node_modules/.bin/vite' }],
    [3000, { pid: 3000, ppid: 1, pgid: 3000, command: '/bin/zsh -i' }],
    [4010, { pid: 4010, ppid: 1, pgid: 4010, command: 'node server.js' }],
    [7000, { pid: 7000, ppid: 1, pgid: 7000, command: 'redis-server *:9090' }],
    [8200, { pid: 8200, ppid: 1, pgid: 8200, command: '/Users/dev/.local/bin/agy' }],
    [8201, { pid: 8201, ppid: 1, pgid: 8201, command: '/Applications/Antigravity.app/Contents/Resources/bin/language_server --standalone' }],
  ])

  const inspector: PortSystemInspector = {
    platform: 'darwin',
    listSockets: async () => activeSockets,
    listProcesses: async () => processes,
    resolveCwds: async () => new Map([
      [1510, '/repo/app'],
      [4748, '/repo/app'],
      [2050, '/Users/dev/.kona/worktrees/8a3f9c12e4b0'],
      [4010, '/repo/app/packages/api'],
      [7000, '/usr/local/var/db/redis'],
      [8200, '/repo/app'],
      [8201, '/repo/app'],
    ]),
    signalProcess: (target, signal) => {
      signaled.push({ target, signal })
      activeSockets = activeSockets.filter(s => s.pid !== 2050)
    },
  }

  const service = new PortService(store, governance, terminals, { inspector, ownPids: [999] })

  const projectOnly = await service.snapshot('project')
  assert.equal(projectOnly.projectPortCount, 2)
  assert.deepEqual(projectOnly.busyTerminalIds, ['term-busy'])
  assert.deepEqual(projectOnly.ports.map(p => p.port), [3000, 5173])

  const vitePort = projectOnly.ports.find(p => p.port === 5173)!
  assert.equal(vitePort.source, 'kona-terminal')
  assert.equal(vitePort.terminalId, 'term-busy')
  assert.equal(vitePort.sessionId, 'sess-wt-a')
  assert.equal(vitePort.sessionTitle, '重构结算页面')
  assert.equal(vitePort.processName, 'vite')

  const apiPort = projectOnly.ports.find(p => p.port === 3000)!
  assert.equal(apiPort.source, 'project-cwd')
  assert.equal(apiPort.projectId, 'p1')
  assert.equal(apiPort.isMainWorktree, true)
  assert.equal(apiPort.subpath, 'packages/api')
  assert.equal(apiPort.bindHost, '127.0.0.1')
  assert.equal(apiPort.processName, 'server.js')

  const allPorts = await service.snapshot('all')
  assert.deepEqual(allPorts.ports.map(p => p.port), [3000, 5173, 9090, 62883, 62884])
  assert.equal(allPorts.ports.find(p => p.port === 62883)?.source, 'external')
  assert.equal(allPorts.ports.find(p => p.port === 62884)?.source, 'external')

  // Stopping own PID, non-PTY Kona child, or another Kona daemon instance must throw
  await assert.rejects(() => service.stopListeningPort(43111, 999))
  await assert.rejects(() => service.stopListeningPort(62882, 1510))
  await assert.rejects(() => service.stopListeningPort(59016, 4748))

  // Stopping a PTY foreground job signals its process group (-2010), preserving PTY shell (2000)
  const stopped = await service.stopListeningPort(5173, 2050)
  assert.equal(stopped.stopped, true)
  assert.deepEqual(signaled, [{ target: -2010, signal: 'SIGTERM' }])
})

function portFixture() {
  const sockets: RawListeningSocket[] = []
  const processes = new Map<number, RawProcessNode>()
  const cwds = new Map<number, string>()
  const inspector: PortSystemInspector = {
    platform: 'darwin',
    listSockets: async () => sockets,
    listProcesses: async () => processes,
    resolveCwds: async () => cwds,
    signalProcess: () => assert.fail('unexpected signal'),
  }
  function listen(pid: number, ppid: number, command: string, ports: number[], cwd?: string) {
    processes.set(pid, { pid, ppid, pgid: pid, command })
    if (cwd) cwds.set(pid, cwd)
    for (const port of ports) sockets.push({ pid, port, host: '127.0.0.1', processName: 'node' })
  }
  const service = new PortService(
    { projects: () => [], sessions: () => [] } as unknown as Store,
    { listWorktrees: async () => [
      { path: '/repo/kona', projectId: 'kona', isMain: true },
      { path: '/repo/kona/sub project', projectId: 'sub', isMain: true },
    ] } as unknown as PlatformGovernanceService,
    { activePtyEntries: () => [] } as unknown as Terminals,
    { inspector, ownPids: [] },
  )
  return { listen, service }
}

test('port attribution respects directory boundaries and trusts a known cwd over command arguments', async () => {
  const { listen, service } = portFixture()
  listen(10, 1, 'node /repo/kona-cloud/vite.js', [5173], '/repo/kona-cloud/apps/cloud')
  listen(11, 1, 'node /repo/kona-cloud-pairing/vite.js', [58712])
  listen(12, 1, 'node /repo/kona/bin/server.js', [3000], '/repo/other')
  listen(13, 1, 'node /repo/kona/../kona-cloud/server.js', [3001])
  listen(14, 1, 'node /repo/kona/bin/server.js', [3002])
  listen(15, 1, 'vite --root="/repo/kona/sub project"', [3003])
  listen(16, 1, 'node /other/repo/kona/app.js', [3004])
  const project = await service.snapshot('project')
  assert.deepEqual(project.ports.map(p => [p.port, p.projectId]), [[3002, 'kona'], [3003, 'sub']])
  assert.equal((await service.snapshot('all')).ports.length, 7)
})

test('Vite and workerd internal listeners follow their own entry even with two servers in one directory', async () => {
  const { listen, service } = portFixture()
  const cwd = '/repo/kona/apps/cloud'
  const worker = '/bin/workerd serve --inspector-addr=127.0.0.1:0 --external-addr=loopback=127.0.0.1:'
  listen(10, 1, 'node /bin/vite.js dev', [5173, 9229, 64123], cwd)
  listen(11, 10, worker + '64123', [64124, 64125, 64126], cwd)
  listen(20, 1, 'node /bin/vite.js --port=58712', [9230, 52999, 58712, 8080], cwd)
  listen(21, 20, worker + '52999', [53000, 53001, 53002], cwd)
  listen(30, 1, 'workerd serve', [53003], cwd)
  listen(31, 10, worker + '52999', [53004], cwd)
  listen(40, 1, 'node server.js', [9229, 9000], cwd)
  const project = await service.snapshot('project')
  assert.equal(project.projectPortCount, 7)
  assert.equal(project.ports.length, 17)
  const grouped = project.ports.filter(p => p.internalFor)
  assert.deepEqual(grouped.filter(p => p.internalFor?.pid === 10).map(p => p.port), [9229, 64123, 64124, 64125, 64126])
  assert.deepEqual(grouped.filter(p => p.internalFor?.pid === 20).map(p => p.port), [9230, 52999, 53000, 53001, 53002])
  for (const p of grouped) assert.equal(p.internalFor?.port, p.pid < 20 ? 5173 : 58712)
  assert.deepEqual(project.ports.filter(p => !p.internalFor).map(p => p.port), [5173, 8080, 9000, 9229, 53003, 53004, 58712])
})

test('only fold explicit Node inspectors with one unambiguous service entry', async () => {
  const { listen, service } = portFixture()
  listen(50, 1, 'node --inspect app.js', [9229, 3100], '/repo/kona')
  listen(51, 1, '/bin/node --inspect-brk=127.0.0.1:45001 app.js', [45001, 45002], '/repo/kona-cloud')
  listen(52, 1, 'node --inspect=9230 app.js', [9230, 4000, 4001], '/repo/kona')
  listen(53, 1, 'node server.js --inspect=9231', [9231, 3123], '/repo/kona')
  const all = await service.snapshot('all')
  assert.deepEqual(all.ports.filter(p => p.internalFor).map(p => [p.port, p.internalFor]), [
    [9229, { pid: 50, port: 3100 }],
    [45001, { pid: 51, port: 45002 }],
  ])
  assert.equal(all.projectPortCount, 6)
})

test('PortService detects and cleanly stops a real local child HTTP server', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'kona-real-port-'))
  const port = await findAvailableLocalPort(18420)
  const child = spawn(
    process.execPath,
    [
      '-e',
      `const http = require('node:http'); const s = http.createServer((_, r) => r.end('ok')); s.listen(${port}, '127.0.0.1', () => console.log('READY'));`,
    ],
    { cwd: workDir, stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform !== 'win32' },
  )

  try {
    await new Promise<void>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => rejectReady(new Error('HTTP child timed out')), 5000)
      child.stdout.on('data', chunk => {
        if (String(chunk).includes('READY')) {
          clearTimeout(timer)
          resolveReady()
        }
      })
      child.once('exit', code => {
        clearTimeout(timer)
        rejectReady(new Error(`HTTP child exited early: ${code}`))
      })
    })

    const store = {
      projects: () => [{ id: 'real-proj', name: 'real-proj', path: workDir, createdAt: 1 }],
      sessions: () => [],
    } as unknown as Store

    const governance = {
      getSettings: () => structuredClone(DEFAULT_PLATFORM_SETTINGS),
      listWorktrees: async (): Promise<WorktreeRecord[]> => [{
        workspaceId: 'project:real-proj',
        path: workDir,
        branch: 'main',
        commit: 'abcdef12',
        projectId: 'real-proj',
        projectName: 'real-proj',
        sessionId: null,
        sessionTitle: null,
        sessionArchived: false,
        sessionState: null,
        dirty: false,
        dirtyCount: 0,
        isMain: true,
        prunable: false,
      }],
    } as unknown as PlatformGovernanceService

    const terminals = {
      activePtyEntries: () => [],
    } as unknown as Terminals

    const service = new PortService(store, governance, terminals, { ownPids: [999999] })
    const snap = await service.snapshot('project', true)
    const found = snap.ports.find(item => item.port === port)
    assert(found, `Expected listening port ${port} to be discovered`)
    assert.equal(found.pid, child.pid)
    assert.equal(found.projectId, 'real-proj')

    const res = await service.stopListeningPort(port, child.pid!)
    assert.equal(res.stopped, true)

    const after = await service.snapshot('project', true)
    assert.equal(after.ports.some(item => item.port === port), false)
  } finally {
    try { child.kill('SIGKILL') } catch {}
    rmSync(workDir, { recursive: true, force: true })
  }
})
