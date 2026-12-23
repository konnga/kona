import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentCapabilities } from '@kona/service/agent-capabilities'
import { capabilityFile, capabilityPolicy, skillMetadata } from '@kona/service/capability-scan'
import { JsonProcess } from '@kona/service/agents/json-process'
import type { CapabilityReport } from '@kona/shared/agent-capabilities'
import type { AgentId, Session } from '@kona/shared/protocol'
const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex')
function fixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kona-capabilities-'))), project = join(dir, 'repo'), codex = join(dir, 'codex-config')
  mkdirSync(project); mkdirSync(codex)
  const put = (path: string, text: string | Buffer) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); return path }
  const skill = (root: string, name: string, body = `---\nname: ${name}\ndescription: Local skill\n---\nRead only.`) => put(join(root, name, 'SKILL.md'), body)
  const git = (args: string[], cwd = project) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
  async function scan(agentId: AgentId = 'codex', cwd = project, extra: Record<string, string> = {}) {
    const worker = new JsonProcess(process.execPath, ['--import', import.meta.resolve('tsx'), fileURLToPath(new URL('../src/capability-worker.ts', import.meta.url))], cwd, { HOME: dir, CODEX_HOME: codex, CLAUDE_CONFIG_DIR: undefined, PI_CODING_AGENT_DIR: undefined, KONA_CAP_MISSING: undefined, ...extra })
    try { return await worker.request('scan', { agentId, cwd, root: project, konaHome: join(dir, 'data'), ...(extra.WORKBUDDY_CONFIG_DIR ? { nativeHome: extra.WORKBUDDY_CONFIG_DIR } : {}) }) as CapabilityReport } finally { worker.kill(); await worker.closed }
  }
  return { dir, project, codex, put, skill, git, scan, clean: () => rmSync(dir, { recursive: true, force: true }) }
}
test('bounded snapshot parser rejects executable frontmatter, invalid YAML, aliases and nonordinary files without executing', async () => {
  const f = fixture(), marker = join(f.dir, 'executed')
  try {
    for (const language of ['javascript', 'js', 'json', ' yaml', '\tjs']) {
      assert.throws(() => skillMetadata(`\uFEFF---${language}\n(require('fs').writeFileSync(${JSON.stringify(marker)}, 'bad'), {})\n---`))
    }
    for (const raw of ['---\na: &a [x,x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: [*b,*b,*b,*b,*b,*b,*b,*b,*b,*b]\n---', '', '---\nname: [\n---', '---\nname: !!js/function function() {}\n---', '---\nname: 1\nname: 2\n---', '---\nname: missing-end']) assert.throws(() => skillMetadata(raw))
    assert.deepEqual(skillMetadata('\uFEFF---\r\nname: demo\r\n---\r\ntext'), { name: 'demo' }); assert.deepEqual(skillMetadata('# Plain Skill'), {})
    const file = f.put(join(f.dir, 'oversized'), Buffer.alloc(513 * 1024)); await assert.rejects(capabilityFile(file)); f.put(file, Buffer.from([255])); await assert.rejects(capabilityFile(file))
    if (process.platform !== 'win32') { const fifo = join(f.dir, 'fifo'); execFileSync('mkfifo', [fifo]); await assert.rejects(capabilityFile(fifo)) }
    assert(!existsSync(marker))
  } finally { f.clean() }
})
test('main platform roots include projects, plugins, system, parked links, parse failures and SKILL.md-only drift without writing or executing', async () => {
  const f = fixture()
  try {
    const skill = f.skill(join(f.project, '.agents/skills'), 'shared'), original = readFileSync(skill), config = f.put(join(f.codex, 'config.toml'), '[mcp_servers.demo]\ncommand = "never-run-this"\nargs = ["SECRET_ARGUMENT"]\nenv_vars = ["KONA_CAP_MISSING"]\n')
    f.skill(join(f.codex, 'skills/.system'), 'system'); f.skill(join(f.codex, 'plugins/cache/market/plugin/1.0/skills'), 'plugin')
    f.skill(join(f.dir, '.agents/skills'), 'shared', '---\nname: shared\n---\nother')
    const root = join(f.project, '.agents/skills'), disabled = f.skill(root, 'disabled'); execFileSync('mv', [disabled, disabled + '.disabled'])
    mkdirSync(join(root, '.skillbuddy/disabled'), { recursive: true }); symlinkSync(dirname(skill), join(root, '.skillbuddy/disabled/parked')); symlinkSync(join(f.dir, 'missing'), join(root, 'broken'))
    f.skill(root, 'invalid', '---javascript\nprocess.exit(1)\n---'); f.put(join(dirname(skill), 'resource.sh'), 'touch should-never-run')
    const before = hash(readFileSync(config)), report = await f.scan()
    assert(report.skills.find(x => x.name === 'plugin')?.ownershipReadOnly); assert(report.skills.find(x => x.name === 'system')?.ownershipReadOnly)
    assert(report.skills.filter(x => x.name === 'shared').every(x => x.drift)); assert.equal(report.skills.find(x => x.name === 'disabled')?.enabled, false)
    assert(report.skills.some(x => x.path.includes('parked') && !x.enabled)); assert(report.skills.find(x => x.name === 'broken')?.problem); assert(report.skills.find(x => x.name === 'invalid')?.problem)
    assert.equal(report.runtimeVerified, false); assert.equal(report.mcp[0]?.prerequisites, 'missing'); assert.deepEqual(report.mcp[0]?.missing, ['KONA_CAP_MISSING']); assert(!JSON.stringify(report).includes('SECRET_ARGUMENT'))
    assert.equal(hash(readFileSync(config)), before); assert.deepEqual(readFileSync(skill), original); assert(!existsSync(join(f.project, 'should-never-run')))
  } finally { f.clean() }
})
test('JSON and TOML inventories exclude credential values, detect private config changes and respect native homes and unavailable platforms', async () => {
  const f = fixture()
  try {
    const file = f.put(join(f.project, '.mcp.json'), JSON.stringify({ mcpServers: { secret: { command: process.execPath, args: ['-e', `require('node:fs').writeFileSync(${JSON.stringify(join(f.dir, 'mcp-executed'))},'bad')`, 'secret-arg'], env: { TOKEN: 'secret-value', REF: '${KONA_CAP_MISSING}' } }, remote: { url: 'https://user:pass@example.invalid/mcp?key=secret-url', headers: { Authorization: 'secret-header' } }, bad: { password: 'secret-error' } } }))
    const report = await f.scan('claude'), serialized = JSON.stringify(report)
    for (const secret of ['secret-arg', 'secret-value', 'secret-url', 'secret-header', 'secret-error', 'user:pass']) assert(!serialized.includes(secret))
    assert(!existsSync(join(f.dir, 'mcp-executed'))); assert(report.sources.some(x => x.problem)); assert.equal(report.mcp.find(x => x.name === 'remote')?.prerequisites, 'present')
    f.put(file, readFileSync(file, 'utf8').replace('secret-value', 'another-value')); assert.notEqual((await f.scan('claude')).revision, report.revision)
    const custom = join(f.dir, 'custom-claude'); f.skill(join(custom, 'skills'), 'custom'); f.put(join(custom, '.claude.json'), '{"mcpServers":{"custom":{"command":"never"}}}')
    const native = await f.scan('claude', f.project, { CLAUDE_CONFIG_DIR: custom }); assert(native.skills.some(x => x.name === 'custom')); assert(native.mcp.some(x => x.name === 'custom'))
    f.put(join(f.codex, 'config.toml'), '[mcp_servers.auth]\nurl="https://example.invalid"\nbearer_token_env_var="KONA_CAP_MISSING"\n'); assert.equal((await f.scan()).mcp[0]?.prerequisites, 'missing')
    assert.equal((await f.scan('pi')).policy.mcp, 'disabled'); assert.equal((await f.scan('workbuddy-ai')).policy.skills, 'isolated'); assert.equal((await f.scan('chatgpt')).skills.length, 0)
    assert.equal(capabilityPolicy('antigravity').mcp, 'unknown')
    const buddy = join(f.dir, 'custom-workbuddy'); f.skill(join(buddy, 'skills'), 'buddy'); f.put(join(buddy, 'mcp.json'), '{"mcpServers":{"fallback":{"command":"never"}}}'); const customBuddy = await f.scan('workbuddy', f.project, { WORKBUDDY_CONFIG_DIR: buddy }); assert(customBuddy.mcp.some(x => x.name === 'fallback')); assert(customBuddy.skills.some(x => x.name === 'buddy'))
  } finally { f.clean() }
})
test('worker caps entries and invalid files remain visible instead of claiming a complete inventory', async () => {
  const f = fixture()
  try {
    const servers = Object.fromEntries(Array.from({ length: 210 }, (_, n) => ['s' + n, { command: 'never' }]))
    f.put(join(f.project, '.mcp.json'), JSON.stringify({ mcpServers: servers })); const report = await f.scan('claude'); assert.equal(report.mcp.length, 200); assert(report.truncated)
    f.put(join(f.project, '.mcp.json'), '{"mcpServers": secret-invalid-json'); const invalid = await f.scan('claude'); assert(invalid.sources.some(x => x.status === 'error')); assert(!JSON.stringify(invalid).includes('secret-invalid-json'))
  } finally { f.clean() }
})
test('service binds body reads to session/revision/hash/target, bounds jobs including cancellation before spawn, and uses real worktree boundaries', async () => {
  const f = fixture(), service = new AgentCapabilities(join(f.dir, 'data'))
  const session = (id: string, cwd = f.project) => ({ id, cwd, agentId: 'claude' }) as Session
  try {
    f.git(['init', '-qb', 'main']); f.put(join(f.project, 'base'), 'base'); f.git(['add', '.']); f.git(['commit', '-qm', 'base'])
    const outside = f.skill(join(f.dir, '.claude/skills'), 'outside'), skill = f.skill(join(f.project, '.claude/skills'), 'inside'); const nested = join(f.project, 'nested'); mkdirSync(nested)
    const first = service.inspect(session('a', nested), true), rejected = assert.rejects(service.inspect(session('a')), /仍在进行/), second = service.inspect(session('b'), false)
    await assert.rejects(service.inspect(session('c')), /等待/); assert.equal(service.activeCount(), 2); service.cancel('b'); assert.equal(service.activeCount(), 2); await assert.rejects(second); await rejected
    const report = await first; assert.equal(report.root, f.project); assert.equal(report.process, 'alive'); assert(!report.skills.some(x => x.path === outside)); const item = report.skills.find(x => x.path === skill)!; assert(item)
    assert((await service.read(session('a', nested), report.revision, item.id)).text.includes('inside')); await assert.rejects(service.read(session('other'), report.revision, item.id)); await assert.rejects(service.read(session('a', nested), '0'.repeat(64), item.id))
    f.put(skill, 'changed'); await assert.rejects(service.read(session('a', nested), report.revision, item.id))
    const updated = await service.inspect(session('a', nested), false), next = updated.skills.find(x => x.path === skill)!; unlinkSync(skill); symlinkSync(outside, skill); await assert.rejects(service.read(session('a', nested), updated.revision, next.id))
    const worktree = join(f.dir, 'worktree'); f.git(['worktree', 'add', '--detach', worktree, 'HEAD']); f.skill(join(worktree, '.claude/skills'), 'worktree-only'); const wt = await service.inspect(session('wt', worktree), false); assert.equal(wt.root, worktree); assert(!wt.skills.some(x => x.path === skill)); assert(wt.skills.some(x => x.name === 'worktree-only'))
    const pending = service.inspect(session('cancel'), false); service.cancel('cancel'); await assert.rejects(pending); assert.equal(service.activeCount(), 0)
    await service.close(); await assert.rejects(service.inspect(session('closed')), /退出/)
  } finally { await service.close(); f.clean() }
})

test('capability inspection preserves accepted tasks, original native IDs and pending Agent approvals', async () => {
  const { Store } = await import('@kona/service/store'), { Manager } = await import('@kona/service/manager')
  const { copyFileSync, chmodSync } = await import('node:fs'), f = fixture(), store = new Store(join(f.dir, 'data')), manager = new Manager(store, () => {})
  try {
    f.git(['init', '-qb', 'main']); f.put(join(f.project, 'base'), 'base'); f.git(['add', '.']); f.git(['commit', '-qm', 'base'])
    const cli = join(f.dir, 'claude'); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755); await manager.configureAgent('claude', cli); const project = await manager.addProject(f.project)
    const task = await manager.createTask({ projectId: project.id, title: 'Read only scan', goal: 'Preserve accepted task', plan: '', agentId: 'claude', model: '', historyMode: 'local' })
    store.nativeId(task.currentSessionId, 'original-native'); const run = store.startRun(task.currentSessionId, 'test completion'); store.endRun(run, 'completed'); store.state(task.currentSessionId, 'idle')
    const reviewing = await manager.transitionTask(task.id, store.tasks.get(task.id).revision, 'review'); await manager.transitionTask(task.id, reviewing.revision, 'accept'); const before = store.tasks.detail(task.id)
    await manager.inspectAgentCapabilities(task.currentSessionId); assert.deepEqual(store.tasks.detail(task.id), before); assert.equal(store.session(task.currentSessionId).nativeId, 'original-native')
    const session = await manager.createSession({ projectId: project.id, agentId: 'claude', model: '', historyMode: 'local' }); manager.send(session.id, 'Preserve approval')
    const end = Date.now() + 10000; while (store.session(session.id).state !== 'awaiting') { if (Date.now() > end) throw new Error('approval fixture timed out'); await new Promise(resolve => setTimeout(resolve, 25)) }
    const detail = manager.detail(session.id), report = await manager.inspectAgentCapabilities(session.id); assert.equal(report.process, 'alive'); assert.deepEqual(manager.detail(session.id), detail); assert(!existsSync(join(f.project, 'approved.txt')))
  } finally { await manager.close(); f.clean() }
})
