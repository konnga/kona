import { t } from '../shared/i18n'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { z } from 'zod'
import { JsonProcess } from './agents/json-process'
import { UsageStore, type IndexedUsageFile, type UsageRoot } from './usage-store'
import { USAGE_SOURCE_LABELS, USAGE_SOURCES } from '../shared/usage-sources'
import { usageHash } from './usage-parsers'
import { tokens } from './session-usage'
import type { UsageFile } from '../shared/usage-dashboard'

const native = new Set(['codex', 'claude', 'pi', 'dsh', 'workbuddy', 'zcode', 'antigravity'])
export const EXTERNAL_USAGE_SOURCES = USAGE_SOURCES.filter(id => !native.has(id))
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const bucket = z.object({ at: z.string().max(40), model: z.string().max(500), project: z.string().max(1000), collector: z.string().max(100), input: count, output: count, cacheRead: count, cacheWrite: count, reasoning: count, knownCacheRead: z.boolean(), knownCacheWrite: z.boolean(), requests: count, requestsComplete: z.boolean(), reportedCostUsd: z.number().finite().nonnegative().optional() }).strict()
const response = z.object({ source: z.string(), buckets: z.array(bucket).max(100000), files: count, skipped: z.boolean() }).strict()

export class ExternalUsageCollector {
  readonly roots: UsageRoot[]
  private pending: Promise<void> | null = null
  private children = new Set<JsonProcess>()
  private closing = false
  private next = 0
  private last = new Map<string, number>()
  constructor(private store: UsageStore, private home: string, private sources: readonly string[] = EXTERNAL_USAGE_SOURCES) {
    this.roots = sources.map(agent => ({ id: `adapter:${agent}`, agent, profileId: '', label: USAGE_SOURCE_LABELS[agent] ?? agent, path: '' }))
  }
  get active() { return !!this.pending }
  refresh(force = false) {
    if (this.pending) return this.pending
    if (this.closing) return Promise.resolve()
    this.pending = this.scan(force).finally(() => { this.pending = null })
    return this.pending
  }
  async retry(id: string) {
    while (this.pending) await this.pending
    const root = this.roots.find(root => root.id === id)
    if (!root || this.closing) return
    this.pending = this.scan(true, id).finally(() => { this.pending = null })
    await this.pending
  }
  private async scan(force: boolean, only?: string) {
    const deadline = Date.now() + 45000, queue: UsageRoot[] = []
    for (let i = 0; i < this.roots.length; i++) {
      const root = this.roots[(this.next + i) % this.roots.length]!
      if (only && root.id !== only) continue
      const cooldown = ['cursor', 'trae'].includes(root.agent) ? 600000 : 60000
      if (only || (force && !['cursor', 'trae'].includes(root.agent)) || Date.now() - (this.last.get(root.agent) ?? 0) >= cooldown) queue.push(root)
    }
    let index = 0
    const work = async () => {
      let child: JsonProcess | null = null
      const scratch = await mkdtemp(join(tmpdir(), 'kona-usage-worker-'))
      try {
        while (index < queue.length && !this.closing && Date.now() < deadline) {
          const root = queue[index++]!
          this.next = (this.roots.indexOf(root) + 1) % this.roots.length
          if (!child?.alive) {
            const source = import.meta.url.endsWith('.ts') ? './usage-adapter-worker.ts' : './usage-adapter-worker.js'
            const path = fileURLToPath(new URL(source, import.meta.url))
            child = new JsonProcess(process.execPath, source.endsWith('.ts') ? ['--max-old-space-size=256', '--import', createRequire(import.meta.url).resolve('tsx'), path] : ['--max-old-space-size=256', path], this.home, { TMPDIR: scratch, TMP: scratch, TEMP: scratch, ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) })
            child.on('fault', () => child?.kill()); this.children.add(child)
          }
          this.last.set(root.agent, Date.now())
          try {
            const result = await child.request('collect', { source: root.agent, since: new Date(Date.now() - 732 * 86400000).toISOString(), dataDir: join(this.home, 'usage-keys') }, 'rpc', Math.min(30000, Math.max(1000, deadline - Date.now())))
            if (result.failed) throw new Error('source unavailable')
            const parsed = response.parse(result)
            if (parsed.source !== root.agent) throw new Error('source mismatch')
            if (!parsed.files && !parsed.buckets.length && this.store.stamps(root.id).size) {
              this.store.status(root, { agent: root.agent, label: root.label, files: this.store.stamps(root.id).size, state: 'failed', updatedAt: Date.now(), issues: [t('来源暂不可用，保留上次用量。')] }); continue
            }
            const files = new Map<string, UsageFile>()
            for (const row of parsed.buckets) {
              const at = Date.parse(row.at); if (!Number.isFinite(at)) continue
              const project = row.project || t('未知项目'), id = usageHash([root.agent, project])
              let file = files.get(id)
              if (!file) { file = { nativeId: `adapter:${id}`, cwd: '', projectLabel: project, parentId: null, facts: [], issues: [] }; files.set(id, file) }
              const measured = tokens(row.input + row.cacheRead + row.cacheWrite, row.output + row.reasoning, row.knownCacheRead ? row.cacheRead : null, row.knownCacheWrite ? row.cacheWrite : null)
              if (!measured) throw new Error('invalid token arithmetic')
              file.facts.push({ id: usageHash([row.at, row.model, project, row.collector]), nativeId: file.nativeId, at, model: row.model && row.model !== 'unknown' ? row.model : null, granularity: 'aggregate', tokens: root.agent === 'warp' ? null : measured, ...(root.agent === 'warp' ? { totalOnly: measured.total } : {}), requests: row.requests, requestsComplete: row.requestsComplete, reasoning: row.reasoning,
                ...(['qwenwork', 'kiro'].includes(root.agent) ? { estimated: true } : {}), ...(row.reportedCostUsd !== undefined ? { reportedCostUsd: row.reportedCostUsd } : {}) })
            }
            this.store.replaceDatabase(root, [...files].map(([id, file]) => ({ path: `database:${id}`, file })), String(Date.now()))
            this.store.status(root, { agent: root.agent, label: root.label, files: parsed.files, state: parsed.skipped ? 'absent' : 'success', updatedAt: Date.now(), issues: parsed.skipped ? [t('未发现可读取的原生记录')] : [] })
          } catch {
            this.store.status(root, { agent: root.agent, label: root.label, files: this.store.stamps(root.id).size, state: 'failed', updatedAt: Date.now(), issues: [t('读取未完成，保留上次用量；可能缺少登录、原生文件或兼容格式。')] })
            child.kill(); await child.closed; this.children.delete(child); child = null
          }
        }
      } finally { if (child) { child.kill(); await child.closed; this.children.delete(child) }; await rm(scratch, { recursive: true, force: true }) }
    }
    await Promise.all([work(), work()])
  }
  files(): IndexedUsageFile[] { return this.store.files(this.roots) }
  async close() { this.closing = true; for (const child of this.children) child.kill(); await this.pending; this.children.clear() }
}
