import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '@kona/service/store'
import { Manager } from '@kona/service/manager'
import type { AgentRoleContent, TaskTemplateContent } from '@kona/shared/task-presets'
const content: AgentRoleContent = { name: 'Reviewer', instructions: 'Check concrete behavior.\nROLE_SNAPSHOT_V1 <script>never()</script>', agentId: 'claude', model: 'claude-fixture', historyMode: 'local' }
async function fixture() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-presets-'))), cwd = join(home, 'repo'), data = join(home, 'data'), cli = join(home, 'claude'); mkdirSync(cwd)
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Preset', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
  git(['init', '-qb', 'main']); writeFileSync(join(cwd, 'base.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(); copyFileSync(new URL('../../../tests/fixtures/claude-agent.mjs', import.meta.url), cli); chmodSync(cli, 0o755)
  let store = new Store(data), manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli); const project = await manager.addProject(cwd)
  const role = manager.saveAgentRole(null, null, content), templateContent: TaskTemplateContent = { name: 'Review template', title: 'Review work', goal: 'Write approved.txt then verify', plan: 'Review exact changes', agentId: 'claude', model: 'claude-fixture', historyMode: 'local', isolated: false, roleId: role.id }, template = manager.saveTaskTemplate(null, null, templateContent)
  const selection = () => ({ role: { id: role.id, revision: role.revision }, template: { id: template.id, revision: template.revision } })
  const create = (historyMode: 'local' | 'native' = 'local') => manager.createTask({ projectId: project.id, title: template.title, goal: template.goal, plan: template.plan, agentId: 'claude', model: template.model, historyMode, presets: selection() })
  return { home, cwd, data, cli, git, base, project, role, template, templateContent, selection, create, get manager() { return manager }, get store() { return store },
    restart: async () => { await manager.close(); store = new Store(data); manager = new Manager(store, () => {}); await manager.configureAgent('claude', cli) },
    clean: async () => { await manager.close(); rmSync(home, { recursive: true, force: true }) } }
}
async function until(check: () => boolean) { const end = Date.now() + 10000; while (!check()) { if (Date.now() > end) throw new Error('preset fixture timed out'); await new Promise(resolve => setTimeout(resolve, 25)) } }
async function answer(f: Awaited<ReturnType<typeof fixture>>, id: string, allowed: boolean) { await until(() => f.store.session(id).state === 'awaiting'); const request = f.manager.detail(id).items.find(i => i.state === 'pending')!; f.manager.answer({ sessionId: id, requestId: request.requestId!, allowed }); await until(() => f.store.session(id).state === 'idle') }

test('versioned role/template CRUD and reversible archive preserve saved values and reject stale concurrent edits', async () => {
  const f = await fixture()
  try {
    let role = f.manager.saveAgentRole(f.role.id, f.role.revision, { ...content, name: 'Updated', instructions: 'V2' }); assert.equal(role.revision, 2)
    assert.throws(() => f.manager.saveAgentRole(f.role.id, 1, content), /已变化/); assert.throws(() => f.manager.archiveTaskPreset('role', role.id, 1, true), /已变化/)
    f.manager.archiveTaskPreset('role', role.id, role.revision, true); role = f.manager.taskPresets().roles[0]!; assert(role.archived); assert.throws(() => f.manager.saveAgentRole(role.id, role.revision, content), /恢复归档/); assert.throws(() => f.manager.saveTaskTemplate(null, null, f.templateContent), /归档/)
    f.manager.archiveTaskPreset('role', role.id, role.revision, false); role = f.manager.taskPresets().roles[0]!; assert(!role.archived); assert.equal(role.instructions, 'V2')
    const template = f.manager.saveTaskTemplate(f.template.id, f.template.revision, { ...f.templateContent, goal: 'Updated goal' }); f.manager.archiveTaskPreset('template', template.id, template.revision, true)
    await f.restart(); assert.equal(f.manager.taskPresets().templates[0]?.archived, true); assert.equal(f.manager.taskPresets().roles[0]?.instructions, 'V2'); assert.equal(f.store.tasks.list().length, 0)
  } finally { await f.clean() }
})

test('task creation stores trusted role and template snapshots; later preset edits/archives do not change accepted task or original native metadata', async () => {
  const f = await fixture()
  try {
    const task = await f.create(); assert.equal(task.latestRun, null); assert.equal(task.presets?.role?.instructions, content.instructions); assert.equal(task.presets?.template?.revision, 1)
    f.store.nativeId(task.currentSessionId, 'retained'); const run = f.store.startRun(task.currentSessionId, 'synthetic completion'); f.store.endRun(run, 'completed'); f.store.state(task.currentSessionId, 'idle'); let current = await f.manager.transitionTask(task.id, f.store.tasks.get(task.id).revision, 'review'); current = await f.manager.transitionTask(task.id, current.revision, 'accept')
    const before = f.store.tasks.detail(task.id), role = f.manager.saveAgentRole(f.role.id, 1, { ...content, instructions: 'V2' }); f.manager.archiveTaskPreset('role', role.id, role.revision, true); f.manager.archiveTaskPreset('template', f.template.id, 1, true)
    assert.deepEqual(f.store.tasks.detail(task.id), before); await f.restart(); assert.equal(f.store.tasks.get(task.id).status, 'accepted'); assert.equal(f.store.tasks.get(task.id).presets?.role?.instructions, content.instructions); assert.equal(f.store.session(task.currentSessionId).nativeId, 'retained'); assert.equal(f.store.session(task.currentSessionId).baseCommit, f.base)
  } finally { await f.clean() }
})

test('stale or archived selections fail before worktree creation; delegation confirmation carries the same validated role and rejects library changes', async () => {
  const f = await fixture()
  try {
    const parent = await f.create(); let plan = await f.manager.prepareDelegation(parent.id, parent.revision, { ...f.template, historyMode: 'local', presets: f.selection() }); assert.equal(plan.presets.role?.instructions, content.instructions)
    const role = f.manager.saveAgentRole(f.role.id, 1, { ...content, instructions: 'new role' }); await assert.rejects(() => f.manager.applyDelegation(parent.id, plan.id), /已变化/); assert(!existsSync(plan.destination)); await assert.rejects(() => f.create(), /已变化/); assert.equal(f.store.tasks.list().length, 1)
    const presets = { ...f.selection(), role: { id: role.id, revision: role.revision } }; plan = await f.manager.prepareDelegation(parent.id, parent.revision, { title: 'Child', goal: 'Child goal', plan: '', agentId: 'claude', model: '', historyMode: 'local', presets }); const child = await f.manager.applyDelegation(parent.id, plan.id); assert.equal(child.presets?.role?.instructions, 'new role'); assert.notEqual(f.store.session(child.currentSessionId).cwd, f.cwd)
    f.manager.archiveTaskPreset('template', f.template.id, 1, true); await assert.rejects(() => f.manager.createTask({ ...f.template, projectId: f.project.id, presets }), /归档/); assert.equal(f.store.tasks.list().length, 2)
  } finally { await f.clean() }
})

test('manual and queued Agent inputs contain pinned roles exactly once; deny still prevents writing, role library updates do not replace scheduled instructions', async () => {
  const f = await fixture()
  try {
    const parent = await f.create(); f.manager.send(parent.currentSessionId, 'Manual request'); await until(() => f.store.session(parent.currentSessionId).state === 'awaiting'); const text = f.manager.detail(parent.currentSessionId).items.find(i => i.kind === 'user')!.text; assert.equal(text.split('ROLE_SNAPSHOT_V1').length, 2); assert(text.endsWith('Manual request')); await answer(f, parent.currentSessionId, false); assert(!existsSync(join(f.cwd, 'approved.txt')))
    const plan = await f.manager.prepareDelegation(parent.id, f.store.tasks.get(parent.id).revision, { title: 'Child', goal: 'Queue task', plan: '', agentId: 'claude', model: '', historyMode: 'local', presets: f.selection() }); const child = await f.manager.applyDelegation(parent.id, plan.id); const queue = await f.manager.prepareTaskQueue(parent.id, f.store.tasks.get(parent.id).revision, [child.id], 1); assert.equal(queue.entries[0]?.role?.instructions, content.instructions)
    f.manager.saveAgentRole(f.role.id, 1, { ...content, instructions: 'ROLE_SNAPSHOT_V2' }); await f.manager.applyTaskQueue(parent.id, queue.id); await until(() => f.store.session(child.currentSessionId).state === 'awaiting'); const prompt = f.manager.detail(child.currentSessionId).items.find(i => i.kind === 'user')!.text; assert(prompt.includes('ROLE_SNAPSHOT_V1')); assert(!prompt.includes('ROLE_SNAPSHOT_V2')); assert.equal(prompt.split('ROLE_SNAPSHOT_V1').length, 2); await answer(f, child.currentSessionId, true); assert.equal(readFileSync(join(f.store.session(child.currentSessionId).cwd, 'approved.txt'), 'utf8'), 'approved')
  } finally { await f.clean() }
})

test('handoff preserves task role and the new Agent receives pinned ordinary input without migrating approvals', async () => {
  const f = await fixture()
  try {
    const task = await f.create(), acp = join(f.home, 'agy'); copyFileSync(new URL('../../../tests/fixtures/acp-runtime-agent.mjs', import.meta.url), acp); chmodSync(acp, 0o755); writeFileSync(join(f.cwd, '.acp-runtime-fixture.json'), JSON.stringify({ scenario: 'tool' })); await f.manager.configureAgent('antigravity', acp)
    const session = await f.manager.handoff(task.currentSessionId, 'antigravity', 'continue using task role'); const current = f.store.tasks.get(task.id); assert(current.sessionIds.includes(session.id)); assert.equal(current.presets?.role?.instructions, content.instructions)
    const user = f.manager.detail(session.id).items.find(i => i.kind === 'user')!; assert(user.text.startsWith('任务角色：Reviewer')); assert(user.text.includes('ROLE_SNAPSHOT_V1')); await until(() => f.store.session(session.id).state === 'idle'); const calls = readFileSync(join(f.cwd, '.acp-runtime-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)); assert(calls.find(call => call.method === 'session/prompt').params.prompt[0].text.includes('ROLE_SNAPSHOT_V1')); assert(!f.manager.detail(session.id).items.some(i => i.kind === 'approval'))
  } finally { await f.clean() }
})

test('field limits, unknown Agent/history, missing role reference, capacity and native-mode task metadata do not silently fall back', async () => {
  const f = await fixture()
  try {
    for (const input of [{ ...content, name: '' }, { ...content, instructions: 'x'.repeat(12001) }, { ...content, model: 'a\0b' }, { ...content, agentId: 'unknown' }, { ...content, agentId: 'chatgpt', historyMode: 'native' }]) assert.throws(() => f.manager.saveAgentRole(null, null, input as AgentRoleContent))
    assert.throws(() => f.manager.saveTaskTemplate(null, null, { ...f.templateContent, roleId: crypto.randomUUID() }), /不存在/)
    const task = f.store.createTask({ ...f.template, projectId: f.project.id, historyMode: 'native', presets: f.selection() }, { cwd: f.cwd, worktree: false, baseCommit: f.base }); f.store.startRun(task.currentSessionId, 'PRIVATE_NATIVE_BODY'); assert.equal(f.store.tasks.get(task.id).presets?.role?.instructions, content.instructions)
    const db = new DatabaseSync(join(f.data, 'kona.sqlite'), { readOnly: true }); assert.equal(db.prepare('SELECT count(*) AS n FROM items WHERE session_id=?').get(task.currentSessionId)?.n, 0); db.close()
    for (let i = 1; i < 100; i++) f.manager.saveAgentRole(null, null, { ...content, name: `role ${i}` }); assert.throws(() => f.manager.saveAgentRole(null, null, content), /100 条/)
  } finally { await f.clean() }
})

test('schema v9 migration preserves queue/delegation records and tasks without synthesizing a role', async () => {
  const f = await fixture()
  try {
    const task = await f.manager.createTask({ projectId: f.project.id, agentId: 'claude', title: 'Legacy task', goal: 'goal', plan: '', historyMode: 'local' }); f.store.nativeId(task.currentSessionId, 'legacy-native'); const plan = await f.manager.prepareDelegation(task.id, task.revision, { title: 'Legacy child', goal: 'goal', plan: '', agentId: 'claude', model: '', historyMode: 'local' }); const child = await f.manager.applyDelegation(task.id, plan.id)
    const childTarget = await f.manager.prepareTaskQueue(task.id, f.store.tasks.get(task.id).revision, [child.id], 1); f.store.taskQueue.enqueue(task.id, 1, childTarget.entries); await f.manager.close()
    const db = new DatabaseSync(join(f.data, 'kona.sqlite')); db.exec("DROP TABLE task_preset_snapshots; DROP TABLE task_templates; DROP TABLE agent_roles; UPDATE task_queue_entries SET target=json_remove(target,'$.role'); PRAGMA user_version=9"); db.close()
    const migrated = new Store(f.data); try { assert.equal(migrated.tasks.get(task.id).presets, undefined); assert.equal(migrated.session(task.currentSessionId).nativeId, 'legacy-native'); assert.equal(migrated.delegations.detail(task.id).children.length, 1); assert.equal(migrated.taskQueue.view(task.id).batch?.entries[0]?.target.taskId, child.id); assert.equal(migrated.taskQueue.view(task.id).batch?.entries[0]?.target.role, null); assert.deepEqual(migrated.presets.list(), { roles: [], templates: [] }) } finally { migrated.close() }
  } finally { rmSync(f.home, { recursive: true, force: true }) }
})
