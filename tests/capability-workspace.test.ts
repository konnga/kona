import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { Manager } from '../src/service/manager'
import { Store } from '../src/service/store'
import type { CapabilityBatchAction } from '../src/shared/capability-management'
import type { CapabilityReport } from '../src/shared/agent-capabilities'
import { parseDirectoryPage } from '../src/service/mcp-discovery'
import { readLocalSkill, skillFolders } from '../src/renderer/src/skill-directory-import'

async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'kona-capability-workbench-')))
  const store = new Store(join(root, 'data')),
    manager = new Manager(store, () => {})
  async function project(name: string, agent: 'codex' | 'claude') {
    const path = join(root, name)
    await mkdir(path)
    const saved = store.addProject(path)
    return manager.capabilityContext(agent, saved.id)
  }
  async function put(path: string, body: string) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  }
  return {
    root,
    store,
    manager,
    project,
    put,
    close: async () => {
      await manager.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}
function source(report: CapabilityReport, id: string) {
  return { contextId: report.sessionId, revision: report.revision, itemId: id }
}

test('directory import previews only the selected Skills, preserves their own resources, and restores them together', async () => {
  const f = await fixture()
  try {
    const project = await f.project('project', 'codex')
    const report = await f.manager.inspectAgentCapabilities(project.id)
    const target = report.targets.find((t) => t.kind === 'skill' && t.scope === 'project')!
    const files: File[] = []
    async function pick(path: string, bytes: string | Uint8Array) {
      const disk = join(f.root, 'picker', path)
      await mkdir(dirname(disk), { recursive: true })
      await writeFile(disk, bytes)
      const file = new File([await readFile(disk)], path.split('/').at(-1)!)
      Object.defineProperty(file, 'webkitRelativePath', { value: path })
      files.push(file)
    }
    const body = (name: string) => '---\nname: ' + name + '\ndescription: Batch import\n---\n你好'
    await pick('library/notes/SKILL.md', body('notes'))
    await pick('library/notes/examples/sample.md', 'notes only')
    await pick('library/notes/tools/publish/SKILL.md', body('publish'))
    const binary = Buffer.from([0, 255, 42, 17])
    await pick('library/notes/tools/publish/assets/icon.bin', binary)
    await pick('library/skipped/SKILL.md', body('skipped'))
    const drafts = await Promise.all(
      skillFolders(files)
        .filter((f) => !f.root.endsWith('/skipped/'))
        .map(readLocalSkill),
    )
    const prepare = (items: typeof drafts) =>
      f.manager.prepareSkillImport(project.id, randomUUID(), report.revision, target.id, items)
    const oversized = Buffer.alloc(4 * 1024 * 1024).toString('base64')
    await assert.rejects(
      async () => prepare(drafts.map((d) => ({ ...d, files: [{ path: 'large.bin', data: oversized }] }))),
      /8 MiB/,
    )
    const plan = await prepare(drafts)
    assert.deepEqual(plan.entries?.map((e) => e.name).sort(), ['notes', 'publish'])
    for (const path of plan.paths) await assert.rejects(stat(path), { code: 'ENOENT' })
    const applied = await f.manager.applyCapabilityChange(project.id, plan.id)
    assert.equal(applied.status, 'applied')
    assert.equal(await readFile(join(target.path, 'notes/examples/sample.md'), 'utf8'), 'notes only')
    assert.deepEqual(await readFile(join(target.path, 'publish/assets/icon.bin')), binary)
    await assert.rejects(stat(join(target.path, 'notes/tools')), { code: 'ENOENT' })
    await assert.rejects(stat(join(target.path, 'skipped')), { code: 'ENOENT' })
    const undo = await f.manager.prepareCapabilityRecovery(project.id, randomUUID(), applied.recoveryId)
    assert.equal((await f.manager.applyCapabilityChange(project.id, undo.id)).status, 'restored')
    for (const path of plan.paths) await assert.rejects(stat(path), { code: 'ENOENT' })
    assert.equal(f.store.sessions().length, 0)
  } finally {
    await f.close()
  }
})

test('standalone multi-Skill install, compare, sync, toggle, remove, stale-source guard and restore', async () => {
  const f = await fixture()
  try {
    const a = await f.project('source', 'codex'),
      b = await f.project('target', 'claude')
    const sourceRoot = join(a.cwd, '.agents/skills')
    for (const name of ['notes', 'writing']) {
      await f.put(join(sourceRoot, name, 'SKILL.md'), '---\nname: ' + name + '\ndescription: Test\n---\nText')
      await f.put(join(sourceRoot, name, 'files/example.txt'), name)
    }
    const ar = await f.manager.inspectAgentCapabilities(a.id, true),
      br = await f.manager.inspectAgentCapabilities(b.id, true)
    assert.equal(f.store.sessions().length, 0)
    const installed = ar.skills.filter((i) => i.scope === 'project')
    assert.equal(installed.length, 2)
    const dest = br.targets.find((t) => t.scope === 'project' && t.kind === 'skill')!
    const prepare = (action: CapabilityBatchAction, orig: CapabilityReport, report: CapabilityReport) =>
      f.manager.prepareCapabilityBatch(report.sessionId, randomUUID(), report.revision, {
        kind: 'skill',
        action,
        sources: orig.skills.filter((i) => i.scope === 'project').map((i) => source(orig, i.id)),
        targetIds: action === 'copy' || action === 'sync' ? [dest.id] : [],
      })
    const copy = await prepare('copy', ar, br)
    assert.equal(copy.paths.length, 2)
    assert.equal(copy.entries?.filter((e) => e.changed).length, 2)
    await assert.rejects(stat(join(dest.path, 'notes')))
    const receipt = await f.manager.applyCapabilityChange(b.id, copy.id)
    assert.equal(receipt.status, 'applied')
    assert.equal(await readFile(join(dest.path, 'notes/files/example.txt'), 'utf8'), 'notes')
    let fresh = await f.manager.inspectAgentCapabilities(b.id, true)
    const disable = await prepare('disable', fresh, fresh)
    assert.equal((await f.manager.applyCapabilityChange(b.id, disable.id)).status, 'applied')
    assert.ok(await stat(join(dest.path, 'writing/SKILL.md.disabled')))
    await f.put(join(sourceRoot, 'notes/files/example.txt'), 'changed')
    const reread = await f.manager.inspectAgentCapabilities(a.id, true)
    fresh = await f.manager.inspectAgentCapabilities(b.id, true)
    assert.notEqual(
      reread.skills.find((i) => i.name === 'notes')?.contentHash,
      fresh.skills.find((i) => i.name === 'notes')?.contentHash,
    )
    const bad = await prepare('sync', reread, fresh)
    await f.put(join(sourceRoot, 'notes/files/example.txt'), 'newer')
    await assert.rejects(f.manager.applyCapabilityChange(b.id, bad.id))
    assert.equal(await readFile(join(dest.path, 'notes/files/example.txt'), 'utf8'), 'notes')
    const sync = await prepare('sync', await f.manager.inspectAgentCapabilities(a.id, true), fresh)
    assert.equal((await f.manager.applyCapabilityChange(b.id, sync.id)).status, 'applied')
    assert.equal(await readFile(join(dest.path, 'notes/files/example.txt'), 'utf8'), 'newer')
    assert.ok(await stat(join(dest.path, 'notes/SKILL.md.disabled')))
    fresh = await f.manager.inspectAgentCapabilities(b.id, true)
    const remove = await prepare('remove', fresh, fresh)
    const removed = await f.manager.applyCapabilityChange(b.id, remove.id)
    assert.equal(removed.status, 'applied')
    await assert.rejects(stat(join(dest.path, 'notes')))
    const restore = await f.manager.prepareCapabilityRecovery(b.id, randomUUID(), removed.recoveryId)
    assert.equal((await f.manager.applyCapabilityChange(b.id, restore.id)).status, 'restored')
    assert.equal(await readFile(join(dest.path, 'notes/files/example.txt'), 'utf8'), 'newer')
    assert.equal(f.store.sessions().length, 0)
  } finally {
    await f.close()
  }
})
test('project MCP sync projects JSON to TOML, merges batch writes to a shared config, protects credentials and restores bytes', async () => {
  const f = await fixture()
  try {
    const a = await f.project('source', 'claude'),
      b = await f.project('target', 'codex')
    const original =
      '# untouched\nmodel = "example"\n[mcp_servers.one]\ncommand = "node"\nargs=["one"]\nenabled=false\n[mcp_servers.one.env]\nTOKEN="DEST_PRIVATE"\n'
    const src = join(a.cwd, '.mcp.json'),
      dst = join(b.cwd, '.codex/config.toml')
    await f.put(
      src,
      JSON.stringify({
        mcpServers: {
          one: { command: 'node', args: ['one'], env: { TOKEN: 'SOURCE_PRIVATE' } },
          two: { command: 'node', args: ['two'], env: { KONA_REF: '${KONA_REF}' } },
        },
      }),
    )
    await f.put(dst, original)
    const ar = await f.manager.inspectAgentCapabilities(a.id),
      br = await f.manager.inspectAgentCapabilities(b.id)
    const inputs = ar.mcp.filter((i) => i.scope === 'project').map((i) => source(ar, i.id)),
      target = br.targets.find((t) => t.kind === 'mcp' && t.scope === 'project')!
    const plan = await f.manager.prepareCapabilityBatch(b.id, randomUUID(), br.revision, {
      kind: 'mcp',
      action: 'sync',
      sources: inputs,
      targetIds: [target.id],
    })
    assert.equal(plan.paths.length, 1)
    assert.equal(plan.entries?.length, 2)
    assert(!JSON.stringify(plan).includes('PRIVATE'))
    const result = await f.manager.applyCapabilityChange(b.id, plan.id)
    assert.equal(result.status, 'applied')
    const output = await readFile(dst, 'utf8')
    assert(output.includes('# untouched'))
    assert(output.includes('DEST_PRIVATE'))
    assert(!output.includes('SOURCE_PRIVATE'))
    const final = await f.manager.inspectAgentCapabilities(b.id)
    assert.equal(final.mcp.find((i) => i.name === 'one')?.enabled, false)
    assert(final.mcp.find((i) => i.name === 'two')?.referenceNames.includes('KONA_REF'))
    const restore = await f.manager.prepareCapabilityRecovery(b.id, randomUUID(), result.recoveryId)
    await f.manager.applyCapabilityChange(b.id, restore.id)
    assert.equal(await readFile(dst, 'utf8'), original)
    assert.equal(f.store.sessions().length, 0)
  } finally {
    await f.close()
  }
})
test('user context has no project targets and independent presets survive restart', async () => {
  const f = await fixture()
  try {
    const global = f.manager.capabilityContext('codex', null)
    const report = await f.manager.inspectAgentCapabilities(global.id)
    assert(report.targets.every((t) => t.scope === 'user'))
    assert.throws(() => f.manager.capabilityContext('codex', 'unknown-project'))
    const init = f.manager.skillGroups(),
      saved = f.manager.saveSkillGroups(init.revision, [{ name: 'Writing', skills: ['notes', 'notes'] }])
    assert.deepEqual(saved.groups[0]?.skills, ['notes'])
    assert.throws(() => f.manager.saveSkillGroups(init.revision, []))
    await f.manager.close()
    const reopened = new Manager(new Store(join(f.root, 'data')), () => {})
    try {
      assert.deepEqual(reopened.skillGroups(), saved)
    } finally {
      await reopened.close()
    }
  } finally {
    await rm(f.root, { recursive: true, force: true })
  }
})
test('mcp.so directory cards retain the provider when used in the detail request', () => {
  const html =
    '<a href="/servers/demo"><h3>Demo</h3><p class="truncate text-xs">Example</p><p class="line-clamp-2">Details</p></a>'
  assert.deepEqual(parseDirectoryPage(html), [
    {
      key: 'mcpso:demo',
      source: 'mcpso',
      id: 'demo',
      name: 'Demo',
      description: 'Details',
      publisher: 'Example',
      tags: [],
    },
  ])
})

test('SkillHub follows its archive handoff without trusting unrelated storage redirects', async (t) => {
  const { inspectMarketSkill, searchSkillMarket } = await import('../src/service/capability-market')
  const item = {
    key: 'skillhub:public/test',
    source: 'skillhub' as const,
    id: 'test',
    slug: 'test',
    namespace: 'public',
    name: 'Test',
    description: '',
    repository: 'public',
    installs: 0,
    stars: null,
  }
  const bucket = 'https://skillhub-1388575217.cos.accelerate.myqcloud.com/test.zip'
  let location = bucket
  const requested: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    requested.push(input.href)
    assert.equal(init.redirect, 'manual')
    if (input.origin === 'https://api.skillhub.cn') return Response.redirect(location, 302)
    return new Response(null, { status: 410 })
  })
  const api = 'https://api.skillhub.cn/api/v1/download?slug=test&namespace=public'
  await assert.rejects(inspectMarketSkill(item), /410/)
  assert.deepEqual(requested, [api, bucket])
  requested.length = 0
  location = 'https://other-archive.example/test.zip'
  await assert.rejects(inspectMarketSkill(item), /未知来源/)
  assert.deepEqual(requested, [api])
  requested.length = 0
  location = bucket
  await assert.rejects(searchSkillMarket('skillhub', 'test'), /未知来源/)
  assert.equal(requested.length, 1)
  assert.equal(new URL(requested[0]!).pathname, '/api/skills')
})

test('mcp.so negotiates HTML and distinguishes provider verification from an empty result', async (t) => {
  const { searchMcpMarket } = await import('../src/service/capability-market')
  let challenge = false
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    assert.equal(input.origin, 'https://mcp.so')
    assert.equal(input.searchParams.get('q'), 'demo')
    assert.match(new Headers(init.headers).get('accept') ?? '', /text\/html/)
    return challenge
      ? new Response(null, { status: 403, headers: { 'cf-mitigated': 'challenge' } })
      : new Response(
          '<html><title>Search</title><a href="/servers/demo"><h3>Demo</h3><p class="truncate text-xs">Example</p><p class="line-clamp-2">Details</p></a></html>',
        )
  })
  const page = await searchMcpMarket('demo', 1, 'mcpso')
  assert.deepEqual(
    page.items.map((i) => i.id),
    ['demo'],
  )
  challenge = true
  await assert.rejects(searchMcpMarket('demo', 1, 'mcpso'), /人机验证/)
})

test('market preview indexes the entire Git archive and selects only the chosen Skill and its resources', async () => {
  const { execFileSync } = await import('node:child_process')
  const { inspectSkillArchive } = await import('../src/service/capability-market')
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'kona-market-archive-')))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args])
  try {
    git('init', '-q')
    const names = Array.from({ length: 12 }, (_, i) => 'skill-' + String(i + 1).padStart(2, '0'))
    for (const name of [...names, 'skill-12/nested']) {
      const path = join(dir, name)
      await mkdir(path, { recursive: true })
      await writeFile(
        join(path, 'SKILL.md'),
        '---\nname: ' + name.split('/').at(-1) + '\ndescription: Test\n---\nContent',
      )
      await writeFile(join(path, 'example.dat'), Buffer.from([0, 1, 2, 3]))
    }
    git('add', '--', '.')
    const bytes = git('archive', '--format=zip', '--prefix=repo-main/', git('write-tree').toString().trim())
    const item = {
      key: 'github:example/repo',
      source: 'github' as const,
      id: 'example/repo',
      name: 'repo',
      repository: 'example/repo',
      description: '',
      stars: 0,
      installs: 0,
    }
    const first = inspectSkillArchive(bytes, item)
    assert.equal(first.variants.length, 13)
    const last = inspectSkillArchive(bytes, item, {
      path: 'repo-main/skill-12/SKILL.md',
      revision: first.revision,
    })
    assert.deepEqual(last.bundle?.files, [{ path: 'example.dat', data: 'AAECAw==' }])
    assert.equal(last.bundle?.name, 'skill-12')
    assert.throws(
      () => inspectSkillArchive(bytes, item, { path: first.selected, revision: 'changed' }),
      /版本/,
    )
    assert.throws(
      () => inspectSkillArchive(bytes, { ...item, id: 'missing', source: 'skills-sh' }),
      /找不到所选/,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('npm candidate discovered by the isolated package worker can be saved and restored without executing its bin', async () => {
  const f = await fixture()
  try {
    const ctx = await f.project('package-source', 'codex')
    const pkg = join(ctx.cwd, 'node_modules', 'sample-mcp-preview')
    const marker = join(ctx.cwd, 'bin-ran')
    await f.put(
      join(ctx.cwd, 'package.json'),
      JSON.stringify({ dependencies: { 'sample-mcp-preview': '1.2.3' } }),
    )
    await f.put(
      join(pkg, 'package.json'),
      JSON.stringify({
        name: 'sample-mcp-preview',
        version: '1.2.3',
        keywords: ['mcp'],
        bin: { 'sample-mcp-preview': 'cli.js' },
      }),
    )
    await f.put(
      join(pkg, 'cli.js'),
      "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ",'executed')",
    )
    const { candidates } = await f.manager.discoverLocalMcpPackages()
    const hit = candidates.find((c) => c.input.cwd === ctx.cwd && c.label.startsWith('sample-mcp-preview@'))
    assert.ok(hit)
    assert.deepEqual(hit.input.args, ['-y', '--package=sample-mcp-preview@1.2.3', '--', 'sample-mcp-preview'])
    const report = await f.manager.inspectAgentCapabilities(ctx.id)
    assert(report.targets.every((t) => t.scope === 'project'))
    const target = report.targets.find((t) => t.kind === 'mcp')!
    const plan = await f.manager.prepareCapabilityChange(ctx.id, randomUUID(), report.revision, {
      kind: 'mcp',
      action: 'create',
      targetId: target.id,
      itemId: null,
      definition: hit.input,
    })
    const saved = await f.manager.applyCapabilityChange(ctx.id, plan.id)
    assert.equal(saved.status, 'applied')
    assert((await readFile(target.path, 'utf8')).includes('--package=sample-mcp-preview@1.2.3'))
    const undo = await f.manager.prepareCapabilityRecovery(ctx.id, randomUUID(), saved.recoveryId)
    assert.equal((await f.manager.applyCapabilityChange(ctx.id, undo.id)).status, 'restored')
    await assert.rejects(stat(marker), { code: 'ENOENT' })
    await assert.rejects(stat(target.path), { code: 'ENOENT' })
    assert.equal(f.store.sessions().length, 0)
  } finally {
    await f.close()
  }
})
