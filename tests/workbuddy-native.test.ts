import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, symlink, readlink, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'
import { WorkbuddyHistory } from '../src/service/agents/workbuddy-history.ts'
import { prepareWorkbuddyRuntime, workbuddyEnvironment, WorkbuddyDriver } from '../src/service/agents/workbuddy.ts'

test('WorkBuddy history reads only top-level native transcripts scoped to edition/project, without mutation', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-history-'))), cwd = join(home, 'project'), vendor = join(home, 'native'), folder = join(vendor, 'projects', 'project'), other = join(home, 'other')
  await mkdir(cwd); await mkdir(other); await mkdir(folder, { recursive: true })
  const id = randomUUID(), file = join(folder, `${id}.jsonl`)
  const rows = [{ type: 'custom-title', customTitle: 'Native task' }, ...Array.from({ length: 55 }, (_, i) => ({ type: 'message', id: String(i), role: i % 2 ? 'assistant' : 'user', cwd, sessionId: id, timestamp: new Date(1700000000000 + i).toISOString(), content: [{ type: i % 2 ? 'output_text' : 'input_text', text: `message-${i}` }] }))]
  await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n')
  await mkdir(join(folder, id, 'subagents'), { recursive: true }); await writeFile(join(folder, id, 'subagents', `${randomUUID()}.jsonl`), 'not a top level session')
  const otherId = randomUUID(); await writeFile(join(folder, `${otherId}.jsonl`), JSON.stringify({ type: 'message', cwd: other, sessionId: otherId, role: 'user', content: [{ type: 'input_text', text: 'foreign' }] }))
  await symlink(file, join(folder, `${randomUUID()}.jsonl`))
  const hash = () => readFile(file).then(bytes => createHash('sha256').update(bytes).digest('hex')), before = await hash()
  const reader = new WorkbuddyHistory('workbuddy', cwd, vendor)
  try {
    const list = await reader.list(); assert.equal(list.threads.length, 1); assert.equal(list.threads[0]!.title, 'Native task')
    const page = await reader.read(id); assert.equal(page.items.length, 50); assert(page.nextCursor)
    const earlier = await reader.read(id, page.nextCursor); assert.equal(earlier.items.length, 5)
    assert.equal(await hash(), before)
    await assert.rejects(() => reader.read(otherId), /不属于/)
    await assert.rejects(() => reader.read('../outside'), /标识/)
    await writeFile(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n{"partial":')
    await assert.rejects(() => reader.read(id), /写入|格式/)
  } finally { await reader.close(); await rm(home, { recursive: true, force: true }) }
})

test('WorkBuddy runtime links vendor sessions without copying auth/settings and rejects conflicting directories', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-home-'))), native = join(home, 'vendor')
  try {
    await mkdir(native); await writeFile(join(native, 'settings.json'), 'vendor settings unchanged')
    const config = await prepareWorkbuddyRuntime(join(home, 'kona'), 'workbuddy', native)
    assert.equal(await realpath(join(config, 'projects')), await realpath(join(native, 'projects')))
    assert.equal(await readFile(join(native, 'settings.json'), 'utf8'), 'vendor settings unchanged')
    await assert.rejects(() => readFile(join(config, 'settings.json')), /ENOENT/)
    await prepareWorkbuddyRuntime(join(home, 'kona'), 'workbuddy', native)
    await assert.rejects(() => prepareWorkbuddyRuntime(join(home, 'kona'), 'workbuddy', join(home, 'other')), /关联已变化/)
    const auth = { access: 'synthetic-access', expiresAt: Date.now() + 60000, uid: 'user', domain: '', enterpriseId: '' }
    const cn = workbuddyEnvironment('workbuddy', config, auth), intl = workbuddyEnvironment('workbuddy-ai', config, auth)
    assert.equal(cn.CODEBUDDY_API_KEY, ''); assert.equal(cn.CODEBUDDY_INTERNET_ENVIRONMENT, 'internal'); assert.equal(intl.CODEBUDDY_INTERNET_ENVIRONMENT, '')
    assert.match(cn.CODEBUDDY_CUSTOM_HEADERS!, /X-IDE-Type: WorkBuddy/); assert.match(intl.CODEBUDDY_CUSTOM_HEADERS!, /www.workbuddy.ai/)
    assert.throws(() => workbuddyEnvironment('workbuddy', config, { ...auth, uid: 'bad\nheader' }))
    assert.throws(() => new WorkbuddyDriver({ command: 'unused', cwd: home, nativeId: null, model: '' }, () => {}), /登录/)
  } finally { await rm(home, { recursive: true, force: true }) }
})
