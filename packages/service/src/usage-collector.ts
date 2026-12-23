import { t } from '@kona/shared/i18n'
import { constants, readdirSync, readFileSync, statSync } from 'node:fs'
import { open, readdir, realpath, lstat, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep, basename, dirname } from 'node:path'
import { setImmediate as yieldLoop } from 'node:timers/promises'
import { readUsageDatabase } from './usage-database'
import { Decompress } from 'fzstd'
import type { AgentProfile } from '@kona/shared/agent-profiles'
import { parseProviderProfileId } from '@kona/shared/model-providers'
import { USAGE_AGENT_LABELS, type UsageFile } from '@kona/shared/usage-dashboard'
import { usageHash, UsageParser, USAGE_PARSER_VERSION, type UsageAgent } from './usage-parsers'
import { UsageStore, type UsageRoot } from './usage-store'

const MAX_BYTES = 512 * 1024 * 1024, MAX_LINE = 8 * 1024 * 1024, SCAN_BYTES = 32 * 1024 * 1024
const dshFile = /^session(?:\.v(\d+))?\.jsonl(?:\.zstd)?$/
export function usageRoots(home: string, profiles: AgentProfile[], env = process.env, userHome = homedir()): UsageRoot[] {
  const expand = (path: string) => path.startsWith('~/') ? join(userHome, path.slice(2)) : resolve(path)
  const homes: [UsageAgent, string, string, string][] = [
    ['codex', '', t('本机'), expand(env.CODEX_HOME || join(userHome, '.codex'))],
    ['claude', '', t('本机'), expand(env.CLAUDE_CONFIG_DIR || join(userHome, '.claude'))],
    ['pi', '', t('本机'), expand(env.PI_CODING_AGENT_DIR || join(userHome, '.pi/agent'))],
    ['dsh', '', t('本机'), expand(env.DSH_HOME || join(userHome, '.dsh'))],
    ['workbuddy', '', t('本机'), expand(env.WORKBUDDY_CONFIG_DIR || env.WORKBUDDY_HOME || join(userHome, '.workbuddy'))],
    ['workbuddy-ai', '', t('本机'), expand(env.WORKBUDDY_AI_CONFIG_DIR || join(userHome, '.workbuddy-ai'))],
    ['zcode', '', t('本机'), expand(env.ZCODE_HOME || join(userHome, '.zcode'))],
  ]
  // Discover the same CLI/profile homes without borrowing an unrelated account's credentials.
  if (!env.CLAUDE_CONFIG_DIR) {
    homes.push(['claude', '', 'XDG', join(userHome, '.config', 'claude')])
    try { for (const entry of readdirSync(userHome, { withFileTypes: true })) if (entry.isDirectory() && /^\.claude-.+/.test(entry.name)) homes.push(['claude', '', entry.name, join(userHome, entry.name)]) } catch {}
    const appData = process.platform === 'darwin' ? join(userHome, 'Library/Application Support') : env.APPDATA || env.XDG_CONFIG_HOME || join(userHome, '.config')
    const discover = (path: string, depth = 0) => {
      if (depth > 8) return
      try { for (const entry of readdirSync(path, { withFileTypes: true })) if (entry.isDirectory() && !['node_modules', 'Cache', 'GPUCache', 'IndexedDB'].includes(entry.name)) {
        const child = join(path, entry.name)
        if (entry.name === 'projects' && basename(path) === '.claude') homes.push(['claude', '', 'Desktop', path])
        else discover(child, depth + 1)
      } } catch {}
    }
    for (const product of ['Claude', 'Claude-3p']) for (const sessions of ['local-agent-mode-sessions', 'claude-code-sessions']) discover(join(appData, product, sessions))
  }
  if (!env.DSH_HOME) {
    homes.push(['dsh', '', 'Beta', join(userHome, '.dsh-beta')])
    const appData = process.platform === 'darwin' ? join(userHome, 'Library/Application Support') : env.APPDATA || env.XDG_CONFIG_HOME || join(userHome, '.config')
    for (const product of ['DSH Desktop', 'DSH Desktop Beta']) {
      try { const path = join(appData, product, 'data-directory/state.json'); if (statSync(path).size < 65536) { const value = JSON.parse(readFileSync(path, 'utf8')); if (value.version === 1 && typeof value.activeHome === 'string' && isAbsolute(value.activeHome)) homes.push(['dsh', '', product, value.activeHome]) } } catch {}
    }
  }
  for (const p of profiles) if (['codex', 'claude', 'pi', 'dsh', 'workbuddy', 'workbuddy-ai'].includes(p.agentId)) {
    const parsed = parseProviderProfileId(p.id)
    const dir = parsed ? `provider-${parsed.providerId}-${parsed.agentId}` : p.id
    homes.push([p.agentId as UsageAgent, p.id, p.name, join(home, 'accounts', dir)])
  }
  const roots: UsageRoot[] = homes.flatMap(([agent, profileId, label, path]) => (agent === 'codex' ? ['sessions', 'archived_sessions'] : agent === 'claude' || agent.startsWith('workbuddy') ? ['projects'] : agent === 'zcode' ? ['cli/db'] : ['sessions']).map(dir => ({
    id: usageHash([agent, profileId, path, dir]), agent, profileId, label: `${USAGE_AGENT_LABELS[agent]} · ${label}${dir === 'archived_sessions' ? t(' · 归档') : ''}`, path: join(path, dir),
    ...(agent.startsWith('workbuddy') ? { database: join(path, 'workbuddy.db') } : agent === 'zcode' ? { database: join(path, 'cli/db/db.sqlite') } : {}),
  })))
  for (const [agent, profileId, label, home] of homes) if (agent === 'codex') {
    try {
      const db = readdirSync(home).filter(name => /^state(?:_\d+)?\.sqlite$/.test(name)).sort((a, b) => Number(b.match(/\d+/)?.[0] ?? 0) - Number(a.match(/\d+/)?.[0] ?? 0))[0]
      if (db) roots.push({ id: usageHash([agent, profileId, home, 'ledger']), agent, profileId, label: t('Codex · {0} · 累计补采', { 0: label }), path: home, database: join(home, db) })
    } catch { /* Optional native ledger is absent. */ }
  }
  for (const variant of ['antigravity', 'antigravity-cli', 'antigravity-ide']) {
    const path = join(expand(env.GEMINI_HOME || join(userHome, '.gemini')), variant, 'brain')
    roots.push({ id: usageHash(path), agent: 'antigravity', profileId: '', label: `Antigravity · ${variant}`, path })
  }
  return roots
}
const stamp = (s: { dev: number; ino: number; size: number; mtimeMs: number; ctimeMs: number }) => [USAGE_PARSER_VERSION, s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':')
async function files(root: UsageRoot, signal: AbortSignal): Promise<string[]> {
  if (root.agent === 'antigravity') {
    // Full transcripts and chunk archives are mirrors of this canonical stream.
    const entries = await readdir(root.path, { withFileTypes: true }), result: string[] = []
    if (entries.length > 50000) throw new Error(t('文件数量超过采集上限'))
    for (const entry of entries) {
      signal.throwIfAborted()
      if (!entry.isDirectory()) continue
      const path = join(root.path, entry.name, '.system_generated', 'logs', 'transcript.jsonl')
      try { if ((await lstat(path)).isFile()) result.push(path) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      if (result.length > 10000) throw new Error(t('会话文件数量超过采集上限'))
    }
    return result.sort()
  }
  const result: string[] = [], pending = [{ path: root.path, depth: 0 }]
  let visited = 0
  while (pending.length) {
    signal.throwIfAborted()
    const { path, depth } = pending.pop()!
    const entries = await readdir(path, { withFileTypes: true })
    if ((visited += entries.length) > 50000) throw new Error(t('文件数量超过采集上限'))
    const candidates = entries.filter(e => e.isFile() && (root.agent === 'dsh' ? dshFile.test(e.name) : e.name.endsWith('.jsonl')))
    if (root.agent === 'dsh') candidates.sort((a, b) => Number(dshFile.exec(b.name)?.[1] ?? 0) - Number(dshFile.exec(a.name)?.[1] ?? 0) || Number(b.name.endsWith('.zstd')) - Number(a.name.endsWith('.zstd')))
    for (const entry of root.agent === 'dsh' ? candidates.slice(0, 1) : candidates) result.push(join(path, entry.name))
    if (result.length > 10000) throw new Error(t('会话文件数量超过采集上限'))
    for (const entry of entries) if (entry.isDirectory() && depth < 8) pending.push({ path: join(path, entry.name), depth: depth + 1 })
  }
  return result.sort()
}

export async function readUsageFile(path: string, root: UsageRoot, signal: AbortSignal, previous?: UsageFile, cwd?: string): Promise<{ file: UsageFile; stamp: string }> {
  const canonicalRoot = await realpath(root.path), canonical = await realpath(path), local = relative(canonicalRoot, canonical)
  if (!local || local.startsWith(`..${sep}`) || local === '..' || isAbsolute(local)) throw new Error(t('记录不属于采集目录'))
  const fd = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const before = await fd.stat(), identity = `${before.dev}:${before.ino}`, compressed = path.endsWith('.zstd')
    if (!before.isFile()) throw new Error(t('记录不是普通文件'))
    const hashAt = async (at: number, bytes: number) => { const b = Buffer.alloc(bytes); const result = await fd.read(b, 0, bytes, at); return usageHash(b.subarray(0, result.bytesRead).toString('base64')) }
    const old = previous?.cursor
    const resume = !compressed && old?.version === USAGE_PARSER_VERSION && old.identity === identity && before.size >= old.size && old.offset <= before.size
      && (!old.complete || before.size > old.size) && old.head === await hashAt(0, Math.min(4096, old.offset))
      && old.boundary === await hashAt(Math.max(0, old.offset - 4096), Math.min(old.offset, 4096))
    const start = resume ? old.offset : 0
    let defaultModel = ''
    if (root.agent === 'antigravity') { try { const settings = JSON.parse(await readFile(join(dirname(root.path), 'settings.json'), 'utf8')); defaultModel = typeof settings.model === 'string' ? settings.model.trim().toLowerCase().replace(/\([^)]*\)/g, '').trim().replace(/[^a-z0-9.]+/g, '-') : '' } catch {} }
    const seed = root.agent.startsWith('workbuddy') ? { nativeId: basename(path, '.jsonl'), cwd: cwd ?? '' }
      : root.agent === 'antigravity' ? { nativeId: basename(dirname(dirname(dirname(path)))), cwd: '', model: defaultModel } : undefined
    const parser = new UsageParser(root.agent as UsageAgent, seed, resume ? previous : undefined, resume ? old.state : undefined)
    let carry = Buffer.alloc(0), decoded = 0, committed = start, dropping = !!resume && old.state.dropping === true
    const feed = (bytes: Uint8Array) => {
      decoded += bytes.byteLength
      if (compressed && decoded > MAX_BYTES) throw new Error(t('解压后的记录超过 512 MB'))
      carry = Buffer.concat([carry, bytes])
      let offset = 0, end: number
      while ((end = carry.indexOf(10, offset)) >= 0) {
        if (!dropping && end - offset <= MAX_LINE) parser.line(carry.subarray(offset, end).toString('utf8'))
        else parser.issue(t('部分超大记录未能解析'))
        dropping = false; committed += end + 1 - offset; offset = end + 1
      }
      carry = Buffer.from(carry.subarray(offset))
      if (carry.length > MAX_LINE || dropping) { committed += carry.length; carry = Buffer.alloc(0); dropping = true }
    }
    const decoder = compressed ? new Decompress(feed) : null
    const chunk = Buffer.alloc(128 * 1024)
    let position = start
    const stop = compressed ? before.size : Math.min(before.size, start + SCAN_BYTES)
    while (position < stop) {
      signal.throwIfAborted()
      const { bytesRead } = await fd.read(chunk, 0, Math.min(chunk.length, stop - position), position)
      if (!bytesRead) throw new Error(t('读取期间记录被截断'))
      const bytes = chunk.subarray(0, bytesRead)
      if (decoder) decoder.push(Uint8Array.from(bytes), position + bytesRead === before.size); else feed(bytes)
      position += bytesRead; await yieldLoop()
    }
    // Only complete trailing JSON can advance the cursor. A partial append remains pending.
    if (position === before.size && carry.length && !dropping) {
      try { JSON.parse(carry.toString('utf8')); parser.line(carry.toString('utf8')); committed += carry.length; carry = Buffer.alloc(0) } catch { /* retry when the writer completes the record */ }
    }
    const after = await fd.stat(), current = await lstat(path)
    if (before.dev !== after.dev || before.ino !== after.ino || after.size < before.size || before.size === after.size && stamp(before) !== stamp(after)
      || stamp(after) !== stamp(current) || await realpath(path) !== canonical) throw new Error(t('记录正在改写，稍后刷新'))
    const file = parser.finish()
    const complete = compressed || committed === after.size && !dropping
    if (!compressed) file.cursor = { version: USAGE_PARSER_VERSION, offset: committed, size: before.size, identity,
      head: await hashAt(0, Math.min(4096, committed)), boundary: await hashAt(Math.max(0, committed - 4096), Math.min(committed, 4096)), complete, state: { ...parser.checkpoint(), dropping } }
    return { file, stamp: stamp(after) + (complete ? '' : ':pending') }
  } finally { await fd.close() }
}

export class UsageCollector {
  private controller = new AbortController()
  private pending: Promise<void> | null = null
  private scannedAt = 0
  constructor(private store: UsageStore) {}
  get active() { return this.pending !== null }
  refresh(roots: UsageRoot[], force = false): Promise<void> {
    if (this.pending) return this.pending
    if (this.controller.signal.aborted) return Promise.reject(new Error(t('后台正在关闭')))
    if (!force && Date.now() - this.scannedAt < 30000) return Promise.resolve()
    this.pending = this.scan(roots).finally(() => { this.pending = null; this.scannedAt = Date.now() })
    return this.pending
  }
  private async scan(roots: UsageRoot[]) {
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(40000)])
    const identities = new Set<string>()
    for (const root of roots) {
      const issues = new Set<string>()
      let discovered: string[] = [], complete = false, count = 0
      try {
        signal.throwIfAborted()
        const database = root.database ? await readUsageDatabase(root, signal) : null
        if (database) this.store.replaceDatabase(root, database.files, database.stamp)
        if (root.agent === 'zcode' || root.agent === 'codex' && root.database) {
          const retained = this.store.stamps(root.id).size
          this.store.status(root, { agent: root.agent, label: root.label, files: database?.files.length ?? retained, state: !database ? retained ? 'failed' : 'absent' : database.issues.length ? 'partial' : 'success', updatedAt: Date.now(), issues: database?.issues ?? (retained ? [t('原生数据库不可用，显示上次采集的记录')] : []) }); continue
        }
        let identity: string
        try { identity = await realpath(root.path) } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          const retained = this.store.stamps(root.id).size
          this.store.status(root, { agent: root.agent, label: root.label, files: retained, state: retained ? 'failed' : 'absent', updatedAt: Date.now(), issues: [retained ? t('原生目录不可用，显示上次采集的记录') : t('未发现原生记录')] }); continue
        }
        if (identities.has(identity)) {
          this.store.prune(root, new Set())
          this.store.status(root, { agent: root.agent, label: root.label, files: 0, state: 'absent', updatedAt: Date.now(), issues: [t('已由相同原生目录的另一来源采集')] }); continue
        }
        identities.add(identity)
        discovered = await files(root, signal)
        const old = this.store.stamps(root.id)
        const recheckIssues = this.store.statuses([root])[0]!.issues.length > 0
        for (const path of discovered) {
          signal.throwIfAborted()
          try {
            const current = await lstat(path)
            if (old.get(path) === stamp(current)) {
              if (recheckIssues) for (const issue of this.store.file(root.id, path)?.issues ?? []) issues.add(issue)
              count++; continue
            }
            const result = await readUsageFile(path, root, signal, this.store.file(root.id, path), database?.cwd.get(basename(path, '.jsonl')))
            this.store.save(root, path, result.stamp, result.file); count++
            for (const issue of result.file.issues) issues.add(issue)
            if (result.file.cursor && !result.file.cursor.complete) issues.add(t('历史正在分批采集，后续刷新将继续'))
          } catch (error) { issues.add(error instanceof Error && /^(记录|单条|解压|读取|原生|Pi |用量)/.test(error.message) ? error.message : t('部分原生记录未能读取')) }
        }
        complete = true
      } catch { issues.add(signal.aborted ? t('采集未完成，刷新可继续；已保存的数据仍可查看') : t('采集目录不可读取')) }
      if (complete) this.store.prune(root, new Set(discovered))
      this.store.status(root, { agent: root.agent, label: root.label, files: count, state: !complete ? 'failed' : issues.size ? 'partial' : count ? 'success' : 'absent', updatedAt: Date.now(), issues: [...issues] })
    }
  }
  async close() { this.controller.abort(); await this.pending?.catch(() => {}) }
}
