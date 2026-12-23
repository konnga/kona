import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, symlink, readlink, rm, realpath, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID, createHash } from 'node:crypto'
import { WorkbuddyHistory } from '../src/service/agents/workbuddy-history.ts'
import { isWorkbuddyDesktopCli, prepareWorkbuddyRuntime, workbuddyEnvironment, WorkbuddyDriver, workbuddyLaunchSpec } from '../src/service/agents/workbuddy.ts'
import { runtimePath } from '../src/service/agents/runtime-path.ts'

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

test('WorkBuddy list uses bounded head+tail reads so large foreign projects do not fail listing', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-large-')))
  const cwd = join(home, 'project'), foreign = join(home, 'foreign'), vendor = join(home, 'native')
  await mkdir(cwd); await mkdir(foreign); await mkdir(join(vendor, 'projects', 'p1'), { recursive: true }); await mkdir(join(vendor, 'projects', 'p2'), { recursive: true })
  const pad = 'x'.repeat(200_000)
  // Foreign project with multi-megabyte transcripts that should be skipped via head-only cwd check
  for (let i = 0; i < 4; i++) {
    const fid = randomUUID()
    const head = JSON.stringify({ type: 'message', role: 'user', cwd: foreign, sessionId: fid, content: [{ type: 'input_text', text: 'foreign' }] })
    await writeFile(join(vendor, 'projects', 'p1', `${fid}.jsonl`), `${head}\n${JSON.stringify({ type: 'message', role: 'assistant', cwd: foreign, sessionId: fid, content: [{ type: 'output_text', text: pad }] })}\n`)
  }
  // Matching project session larger than 128 KB with custom-title appended at the tail
  const id = randomUUID()
  const head = JSON.stringify({ type: 'message', role: 'user', cwd, sessionId: id, timestamp: '2026-12-12T00:00:00.000Z', content: [{ type: 'input_text', text: 'first prompt' }] })
  const body = JSON.stringify({ type: 'message', role: 'assistant', cwd, sessionId: id, content: [{ type: 'output_text', text: pad }] })
  const tail = JSON.stringify({ type: 'custom-title', customTitle: 'Tail Renamed Session' })
  await writeFile(join(vendor, 'projects', 'p2', `${id}.jsonl`), `${head}\n${body}\n${tail}\n`)
  const reader = new WorkbuddyHistory('workbuddy', cwd, vendor)
  try {
    const page = await reader.list()
    assert.equal(page.threads.length, 1)
    assert.equal(page.threads[0]!.id, id)
    assert.equal(page.threads[0]!.title, 'Tail Renamed Session')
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

test('WorkBuddy desktop lite CLI detection enables --serve ACP fallback only for desktop bundles', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-desktop-')))
  const makeFakeCli = async (dir: string, files: string[]) => {
    await mkdir(join(dir, 'bin'), { recursive: true })
    await mkdir(join(dir, 'dist'), { recursive: true })
    for (const file of files) await writeFile(join(dir, 'dist', file), '')
    const bin = join(dir, 'bin', 'codebuddy')
    await writeFile(bin, `#!/usr/bin/env node
import { createInterface } from 'node:readline'
const send = frame => process.stdout.write(JSON.stringify(frame) + '\\n')
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line)
  if (req.method === 'initialize') send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, agentCapabilities: {} } })
  else if (req.method === 'session/new') send({ jsonrpc: '2.0', id: req.id, result: { sessionId: JSON.stringify({ args: process.argv.slice(2), lite: process.env.CODEBUDDY_FORCE_LITE_WB_BUNDLE ?? '' }), modes: { availableModes: [{ id: 'default' }] } } })
  else if (req.method === 'session/set_mode') send({ jsonrpc: '2.0', id: req.id, result: {} })
}
`)
    await chmod(bin, 0o755)
    return bin
  }
  try {
    const desktopBin = await makeFakeCli(join(root, 'desktop'), ['codebuddy-lite-wb.mjs'])
    const standaloneBin = await makeFakeCli(join(root, 'standalone'), ['codebuddy.js', 'codebuddy-lite-wb.mjs'])
    assert.equal(isWorkbuddyDesktopCli(desktopBin), true)
    assert.equal(isWorkbuddyDesktopCli(standaloneBin), false)

    const env = { CODEBUDDY_AUTH_TOKEN: 'tok', CODEBUDDY_CONFIG_DIR: root }
    const desktopEvents: any[] = []
    const desktopDriver = new WorkbuddyDriver({ command: desktopBin, cwd: root, nativeId: null, model: '', env }, e => desktopEvents.push(e))
    try {
      await desktopDriver.ready()
      const info = JSON.parse(desktopEvents[0].id)
      assert.equal(info.lite, '1')
      assert.deepEqual(info.args.slice(0, 6), ['--serve', '--port', '0', '--host', '127.0.0.1', '--acp'])
    } finally { desktopDriver.dispose() }

    const standaloneEvents: any[] = []
    const standaloneDriver = new WorkbuddyDriver({ command: standaloneBin, cwd: root, nativeId: null, model: '', env }, e => standaloneEvents.push(e))
    try {
      await standaloneDriver.ready()
      const info = JSON.parse(standaloneEvents[0].id)
      assert.equal(info.lite, '')
      assert.equal(info.args[0], '--acp')
    } finally { standaloneDriver.dispose() }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('WorkBuddy history extracts cumulative session tokens and context usage with snapshot window fallback', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-metrics-')))
  const cwd = join(home, 'project')
  const vendor = join(home, 'native')
  const folder = join(vendor, 'projects', 'project')
  await mkdir(cwd)
  await mkdir(folder, { recursive: true })
  await mkdir(join(vendor, 'product-snapshots'), { recursive: true })
  await writeFile(join(vendor, 'product-snapshots', 'acc-product-config-v3.json'), JSON.stringify({
    models: [
      {
        id: 'hy4flash-free',
        name: 'Hy4 flash',
        maxInputTokens: 960000,
        contextWindow: { defaultLength: 300000, supportedLengths: [300000, 600000, 960000] },
      },
    ],
  }))
  const id = randomUUID()
  const rows = [
    { type: 'message', role: 'user', cwd, sessionId: id, timestamp: 1700000001000, content: [{ type: 'input_text', text: 'hi' }] },
    {
      type: 'function_call', cwd, sessionId: id, timestamp: 1700000002000,
      providerData: {
        messageId: 'm1', requestModelId: 'hy4flash-free',
        usage: { inputTokens: 30000, outputTokens: 1000, totalTokens: 31000, inputTokensDetails: [{ cached_tokens: 9000 }] },
      },
    },
    // Duplicate messageId row must deduplicate instead of double counting
    {
      type: 'function_call', cwd, sessionId: id, timestamp: 1700000002500,
      providerData: {
        messageId: 'm1', requestModelId: 'hy4flash-free',
        usage: { inputTokens: 30000, outputTokens: 1000, totalTokens: 31000, inputTokensDetails: [{ cached_tokens: 9000 }] },
      },
    },
    {
      type: 'message', role: 'assistant', cwd, sessionId: id, timestamp: 1700000003000,
      content: [{ type: 'output_text', text: 'done' }],
      providerData: {
        messageId: 'm2', requestModelId: 'hy4flash-free',
        usage: { inputTokens: 42000, outputTokens: 500, totalTokens: 42500, inputTokensDetails: [{ cached_tokens: 30000 }] },
      },
    },
    { type: 'context-usage', cwd, timestamp: 1700000004000, contextTokens: 43098 },
  ]
  await writeFile(join(folder, `${id}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\n')

  const reader = new WorkbuddyHistory('workbuddy', cwd, vendor)
  try {
    const metrics = await reader.metrics(id)
    assert.ok(metrics)
    assert.deepEqual(metrics.usage.tokens, { input: 72000, output: 1500, total: 73500, cacheRead: 39000, cacheWrite: null })
    assert.deepEqual(metrics.usage.context, { used: 43098, limit: 300000, basis: 'agent' })
    assert.equal(metrics.observedAt, 1700000004000)

    // Explicit contextWindow override takes precedence over snapshot default
    const overridden = await reader.metrics(id, 600000)
    assert.deepEqual(overridden?.usage.context, { used: 43098, limit: 600000, basis: 'agent' })
  } finally {
    await reader.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('WorkBuddy launches Node shebang CLI without node on PATH and runtimePath appends nvm default bin', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kona-wb-node-path-')))
  try {
    await mkdir(join(root, 'cli', 'bin'), { recursive: true })
    await mkdir(join(root, 'cli', 'dist'), { recursive: true })
    await writeFile(join(root, 'cli', 'dist', 'codebuddy-lite-wb.mjs'), '')
    const bin = join(root, 'cli', 'bin', 'codebuddy')
    await writeFile(bin, `#!/usr/bin/env node
import { createInterface } from 'node:readline'
const send = frame => process.stdout.write(JSON.stringify(frame) + '\\n')
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line)
  if (req.method === 'initialize') send({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: 1, agentCapabilities: {} } })
  else if (req.method === 'session/new') send({ jsonrpc: '2.0', id: req.id, result: { sessionId: 'wb-1', modes: { availableModes: [{ id: 'default' }] }, models: { currentModelId: 'wb-m1', availableModels: [{ modelId: 'wb-m1', name: 'WB Model 1' }] } } })
  else if (req.method === 'session/set_mode') send({ jsonrpc: '2.0', id: req.id, result: {} })
}
`)
    await chmod(bin, 0o755)
    const spec = workbuddyLaunchSpec(bin, ['--version'])
    assert.equal(spec.command, process.execPath)
    assert.deepEqual(spec.args, [bin, '--version'])

    // Even with a minimal GUI PATH that has no `node` binary, WorkbuddyDriver still starts and loads models.
    const driver = new WorkbuddyDriver({
      command: bin,
      cwd: root,
      nativeId: null,
      model: '',
      probe: true,
      env: { CODEBUDDY_AUTH_TOKEN: 'tok', CODEBUDDY_CONFIG_DIR: root, PATH: '/usr/bin:/bin' },
    }, () => {})
    try {
      await driver.ready()
      assert.deepEqual(await driver.models(), [{ id: 'wb-m1', name: 'WB Model 1', isDefault: true }])
    } finally {
      driver.dispose()
      await driver.process.closed
    }

    if (process.platform !== 'win32') {
      const fakeHome = join(root, 'home')
      const nvmBin = join(fakeHome, '.nvm', 'versions', 'node', 'v24.1.0', 'bin')
      await mkdir(nvmBin, { recursive: true })
      await mkdir(join(fakeHome, '.nvm', 'alias'), { recursive: true })
      await writeFile(join(fakeHome, '.nvm', 'alias', 'default'), '24\n')
      const prevNvm = process.env.NVM_DIR
      delete process.env.NVM_DIR
      try {
        const resolved = runtimePath('/usr/bin:/bin', fakeHome).split(':')
        assert.equal(resolved[0], '/usr/bin')
        assert.equal(resolved[1], '/bin')
        assert.ok(resolved.includes(nvmBin))
      } finally {
        if (prevNvm !== undefined) process.env.NVM_DIR = prevNvm
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
