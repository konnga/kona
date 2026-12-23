import { t } from '@kona/shared/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { constants, promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import {
  MAX_INSTRUCTION_FILE_BYTES,
  deriveEffectiveInstructionChain,
  diagnoseInstructions,
  listInstructionProfiles,
  scanInstructionDocuments,
  type InstructionDocument as CoreInstructionDocument,
  type InstructionRuleProfile as CoreInstructionRuleProfile,
} from './skillbuddy'
import type {
  EffectiveInstructionChain,
  InstructionDocument,
  InstructionOperationPlan,
  InstructionOperationResult,
  InstructionReadResult,
  InstructionRestoreItem,
  InstructionRuleProfile,
  InstructionScanReport,
  InstructionSurfaceRef,
} from '@kona/shared/agent-instructions'

const MAX_PROJECT_ROOTS = 64
const PLAN_TTL = 5 * 60_000
const BACKUP_TTL = 11 * 60_000

function isWithin(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function hasControlChars(value: string): boolean {
  return [...value].some(ch => ch.charCodeAt(0) < 32)
}

function hashBytes(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

function validateContent(content: string | Buffer): void {
  if (typeof content === 'string' && content.includes('\0')) {
    throw new Error(t('指令内容不能包含 NUL 字符。'))
  }
  if (Buffer.byteLength(content) > MAX_INSTRUCTION_FILE_BYTES) {
    throw new Error(t('指令内容超过 1 MiB 上限。'))
  }
}

function hasAgentsImport(text: string): boolean {
  return text.split(/\r?\n/).some(line => line.trim() === '@AGENTS.md')
}

function normalizeSlash(value: string): string {
  return value.replaceAll('\\', '/')
}

async function sanitizeProjectRoots(roots: readonly string[]): Promise<string[]> {
  const home = await fs.realpath(resolve(homedir())).catch(() => resolve(homedir()))
  const sanitized = new Set<string>()
  for (const root of roots.slice(0, MAX_PROJECT_ROOTS)) {
    if (typeof root !== 'string' || !root.trim() || hasControlChars(root)) continue
    if (!isAbsolute(root)) continue
    const resolved = resolve(root)
    if (parse(resolved).root === resolved) continue
    try {
      const canonical = await fs.realpath(resolved)
      if (canonical === home || !(await fs.stat(canonical)).isDirectory()) continue
      sanitized.add(canonical)
    } catch {
      // Unreachable directories are skipped.
    }
  }
  return [...sanitized]
}

interface ManagedTarget {
  path: string
  scope: 'user' | 'project'
  projectRoot?: string
  document?: InstructionDocument
}

interface FileSnapshot {
  kind: 'file' | 'symlink'
  content: Buffer
  mode: number
  identity: string
  linkTarget?: string
}

async function readSnapshot(path: string): Promise<FileSnapshot | null> {
  try {
    const entry = await fs.lstat(path)
    if (entry.isSymbolicLink()) {
      const linkTarget = await fs.readlink(path)
      return {
        kind: 'symlink',
        content: Buffer.from(linkTarget),
        mode: entry.mode,
        identity: hashBytes(Buffer.from(`link:${linkTarget}`)),
        linkTarget,
      }
    }
    if (!entry.isFile()) throw new Error(t('目标不是普通文件。'))
    const content = await fs.readFile(path)
    return { kind: 'file', content, mode: entry.mode, identity: hashBytes(content) }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function assertIdentity(actual: string | null, expected: string | null): void {
  if (actual !== expected) {
    throw new Error(t('指令文件在计划生成后已被外部修改，请刷新后重试。'))
  }
}

async function syncDirectory(path: string): Promise<void> {
  try {
    const handle = await fs.open(path, constants.O_RDONLY)
    try { await handle.sync() } finally { await handle.close() }
  } catch {
    // Some platforms disallow fsync on directory handles.
  }
}

async function transactionalWrite(input: {
  path: string
  content: string | Buffer
  expectedIdentity: string | null
  createMode?: number
  beforeCommit?: (snapshot: FileSnapshot | null) => Promise<void>
}): Promise<{ afterHash: string; created: boolean }> {
  validateContent(input.content)
  const content = typeof input.content === 'string' ? Buffer.from(input.content) : input.content
  const dir = dirname(input.path)
  const initial = await readSnapshot(input.path)
  if (initial?.kind === 'symlink') throw new Error(t('链接型指令文件不可直接编辑。'))
  assertIdentity(initial?.identity ?? null, input.expectedIdentity)
  if (initial) await fs.access(input.path, constants.W_OK)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })

  const tempPath = join(dir, `.kona-instruction-${randomUUID()}.tmp`)
  let createdTemp = false
  try {
    const handle = await fs.open(
      tempPath,
      constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
      initial?.mode ?? input.createMode ?? 0o600,
    )
    createdTemp = true
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
    if (initial) await fs.chmod(tempPath, initial.mode)
    await input.beforeCommit?.(initial)
    const latest = await readSnapshot(input.path)
    assertIdentity(latest?.identity ?? null, initial?.identity ?? null)
    await fs.rename(tempPath, input.path)
    createdTemp = false
    await syncDirectory(dir)
    return { afterHash: hashBytes(content), created: initial === null }
  } finally {
    if (createdTemp) await fs.unlink(tempPath).catch(() => undefined)
  }
}

async function transactionalDelete(input: {
  path: string
  tombstonePath: string
  expectedIdentity: string
  beforeCommit?: (snapshot: FileSnapshot) => Promise<void>
}): Promise<FileSnapshot> {
  const initial = await readSnapshot(input.path)
  if (!initial) throw new Error(t('待删除指令文件不存在。'))
  assertIdentity(initial.identity, input.expectedIdentity)
  await input.beforeCommit?.(initial)
  const latest = await readSnapshot(input.path)
  assertIdentity(latest?.identity ?? null, initial.identity)
  await fs.rename(input.path, input.tombstonePath)
  await syncDirectory(dirname(input.path))
  return initial
}

function tombstonePathFor(path: string): string {
  return join(dirname(path), `.kona-instruction-deleted-${randomUUID()}-${basename(path)}`)
}

function isManagedTombstone(targetPath: string, tombstonePath: string): boolean {
  const target = resolve(targetPath)
  const tombstone = resolve(tombstonePath)
  return dirname(target) === dirname(tombstone) && basename(tombstone).startsWith('.kona-instruction-deleted-')
}

class PathPolicy {
  private documents = new Map<string, InstructionDocument>()
  private globalPaths = new Set<string>()
  private projectRoots: string[] = []
  private projectFileNames = new Set<string>()
  private rulesDirs: string[] = []

  setState(projectRoots: string[], documents: InstructionDocument[], profiles: InstructionRuleProfile[]): void {
    this.projectRoots = projectRoots.map(root => resolve(root))
    this.documents = new Map(documents.map(doc => [resolve(doc.path), doc]))
    this.globalPaths = new Set(profiles.flatMap(profile => profile.globalPaths.map(p => resolve(p))))
    this.projectFileNames = new Set(
      profiles.flatMap(profile => [
        ...profile.projectFileCandidates,
        ...profile.projectFallbacks,
        ...profile.localOverlayCandidates,
        ...(profile.overrideCandidates ?? []),
      ]).map(candidate => basename(candidate)),
    )
    this.rulesDirs = [
      ...new Set(
        profiles.flatMap(profile => (profile.rulesDirCandidates ?? []).map(dir => normalizeSlash(dir).replace(/\/$/, ''))),
      ),
    ]
  }

  async assertWriteTarget(path: string): Promise<ManagedTarget> {
    const target = this.assertPathShape(path)
    const document = this.documents.get(target)
    if (document) {
      if (document.linked) throw new Error(t('链接型指令文件不可直接编辑，请编辑其源文件。'))
      if (document.readOnly || document.contentTruncated) throw new Error(t('该指令文件为只读状态。'))
      return {
        path: target,
        scope: document.scope,
        ...(document.projectRoot ? { projectRoot: document.projectRoot } : {}),
        document,
      }
    }
    return this.assertCreateTarget(target)
  }

  async assertDeleteTarget(path: string): Promise<ManagedTarget> {
    const target = this.assertPathShape(path)
    const document = this.documents.get(target)
    if (!document) throw new Error(t('待删除文件不在当前指令扫描结果中。'))
    if (document.scope === 'user' && document.linked) throw new Error(t('全局链接型指令文件不允许删除。'))
    return {
      path: target,
      scope: document.scope,
      ...(document.projectRoot ? { projectRoot: document.projectRoot } : {}),
      document,
    }
  }

  async assertBridgeTarget(sourcePath: string): Promise<{ source: InstructionDocument; target: ManagedTarget }> {
    const source = this.documents.get(this.assertPathShape(sourcePath))
    if (!source || source.scope !== 'project' || source.fileName !== 'AGENTS.md') {
      throw new Error(t('桥接源必须是当前扫描结果中的项目级 AGENTS.md。'))
    }
    if (!source.projectRoot || source.linkBroken) throw new Error(t('桥接源文件无效。'))
    const targetPath = resolve(dirname(source.path), 'CLAUDE.md')
    const existing = this.documents.get(targetPath)
    const target: ManagedTarget = existing
      ? {
          path: targetPath,
          scope: existing.scope,
          ...(existing.projectRoot ? { projectRoot: existing.projectRoot } : {}),
          document: existing,
        }
      : await this.assertCreateTarget(targetPath)
    if (target.scope !== 'project' || target.projectRoot !== source.projectRoot) {
      throw new Error(t('桥接目标必须与 AGENTS.md 位于同一项目目录。'))
    }
    return { source, target }
  }

  async assertRestoreTarget(target: ManagedTarget): Promise<void> {
    if (target.scope === 'user') {
      if (!this.globalPaths.has(resolve(target.path))) throw new Error(t('全局恢复目标不在规则注册表中。'))
      return
    }
    const projectRoot = target.projectRoot ? resolve(target.projectRoot) : null
    if (!projectRoot || !this.projectRoots.includes(projectRoot)) throw new Error(t('恢复目标项目未登记。'))
    const parent = await fs.realpath(dirname(target.path)).catch(() => null)
    if (!parent || !isWithin(projectRoot, parent)) throw new Error(t('恢复目标越出项目目录。'))
  }

  private async assertCreateTarget(target: string): Promise<ManagedTarget> {
    if (this.globalPaths.has(target)) return { path: target, scope: 'user' }
    const fileName = basename(target)
    const parent = await fs.realpath(dirname(target)).catch(() => null)
    if (!parent) throw new Error(t('目标目录不存在或不可访问。'))
    const projectRoot = this.projectRoots.find(root => isWithin(root, parent))
    if (!projectRoot) throw new Error(t('创建目标不在已登记项目中。'))
    const relDir = normalizeSlash(relative(projectRoot, parent))
    const inRulesDir = this.rulesDirs.some(candidate => relDir === candidate || relDir.endsWith(`/${candidate}`))
    if (!this.projectFileNames.has(fileName) && !(inRulesDir && /\.(?:md|mdc)$/i.test(fileName))) {
      throw new Error(t('不支持创建该指令文件名。'))
    }
    return { path: target, scope: 'project', projectRoot }
  }

  private assertPathShape(path: string): string {
    if (typeof path !== 'string' || !path.trim() || hasControlChars(path)) {
      throw new Error(t('指令文件路径无效。'))
    }
    if (!isAbsolute(path)) throw new Error(t('指令文件路径必须是绝对路径。'))
    return resolve(path)
  }
}

interface BackupRecord {
  id: string
  operationId: string
  intent: 'write' | 'delete'
  target: ManagedTarget
  original: FileSnapshot | null
  afterIdentity: string | null
  backupPath: string
  tombstonePath?: string
}

class BackupStore {
  private readonly ready: Promise<void>
  private readonly operations = new Map<string, BackupRecord[]>()

  constructor(private readonly root: string) {
    this.ready = this.sweep()
  }

  async sweep(): Promise<void> {
    const entries = await fs.readdir(this.root, { withFileTypes: true }).catch(() => [])
    for (const entry of entries.filter(item => item.isDirectory())) {
      const dir = join(this.root, entry.name)
      const files = await fs.readdir(dir).catch(() => [])
      for (const file of files.filter(name => name.endsWith('.json'))) {
        try {
          const data = JSON.parse(await fs.readFile(join(dir, file), 'utf8')) as {
            targetPath?: unknown
            tombstonePath?: unknown
          }
          if (
            typeof data.targetPath === 'string'
            && typeof data.tombstonePath === 'string'
            && isManagedTombstone(data.targetPath, data.tombstonePath)
          ) {
            await fs.unlink(data.tombstonePath).catch(() => undefined)
          }
        } catch {
          // Ignore malformed backup manifests during cleanup.
        }
      }
    }
    await fs.rm(this.root, { recursive: true, force: true }).catch(() => undefined)
  }

  async stage(
    operationId: string,
    intent: 'write' | 'delete',
    target: ManagedTarget,
    original: FileSnapshot | null,
    afterIdentity: string | null,
    tombstonePath?: string,
  ): Promise<BackupRecord> {
    await this.ready
    const id = randomUUID()
    const dir = join(this.root, operationId)
    const backupPath = join(dir, `${id}-${basename(target.path)}.bak`)
    await fs.mkdir(dir, { recursive: true, mode: 0o700 })
    await fs.writeFile(backupPath, original?.content ?? Buffer.alloc(0), { mode: 0o600 })
    const record: BackupRecord = {
      id,
      operationId,
      intent,
      target,
      original,
      afterIdentity,
      backupPath,
      ...(tombstonePath ? { tombstonePath } : {}),
    }
    await fs.writeFile(
      join(dir, `${id}.json`),
      JSON.stringify({ targetPath: target.path, tombstonePath: tombstonePath ?? null }),
      { mode: 0o600 },
    )
    const list = this.operations.get(operationId) ?? []
    list.push(record)
    this.operations.set(operationId, list)
    return record
  }

  async discard(record: BackupRecord): Promise<void> {
    const records = this.operations.get(record.operationId) ?? []
    const remaining = records.filter(item => item.id !== record.id)
    if (remaining.length > 0) this.operations.set(record.operationId, remaining)
    else {
      this.operations.delete(record.operationId)
      if (record.tombstonePath) await fs.unlink(record.tombstonePath).catch(() => undefined)
      await fs.rm(join(this.root, record.operationId), { recursive: true, force: true }).catch(() => undefined)
      return
    }
    await fs.unlink(record.backupPath).catch(() => undefined)
    await fs.unlink(join(this.root, record.operationId, `${record.id}.json`)).catch(() => undefined)
    if (record.tombstonePath) await fs.unlink(record.tombstonePath).catch(() => undefined)
  }

  expire(operationId: string, delay: number): void {
    setTimeout(() => void this.remove(operationId), delay).unref()
  }

  async restore(operationId: string, policy: PathPolicy): Promise<InstructionRestoreItem[]> {
    await this.ready
    const records = this.operations.get(operationId)
    if (!records) return []
    const results: InstructionRestoreItem[] = []
    const failed: BackupRecord[] = []
    for (const record of [...records].reverse()) {
      try {
        await policy.assertRestoreTarget(record.target)
        const current = await readSnapshot(record.target.path)
        if (record.intent === 'write') {
          if ((current?.identity ?? null) !== record.afterIdentity) {
            throw new Error(t('文件在操作后再次变化，无法撤销。'))
          }
          if (!record.original) {
            await fs.unlink(record.target.path)
          } else {
            await transactionalWrite({
              path: record.target.path,
              content: record.original.content,
              expectedIdentity: record.afterIdentity,
              createMode: record.target.scope === 'project' ? 0o644 : 0o600,
            })
          }
        } else {
          if (current) throw new Error(t('删除位置已出现新文件，无法恢复。'))
          if (!record.original) throw new Error(t('删除备份不存在。'))
          if (record.tombstonePath && await fs.lstat(record.tombstonePath).then(() => true, () => false)) {
            await fs.rename(record.tombstonePath, record.target.path)
          } else if (record.original.kind === 'symlink') {
            await fs.symlink(record.original.linkTarget ?? record.original.content.toString('utf8'), record.target.path)
          } else {
            await transactionalWrite({
              path: record.target.path,
              content: record.original.content,
              expectedIdentity: null,
              createMode: record.target.scope === 'project' ? 0o644 : 0o600,
            })
            await fs.chmod(record.target.path, record.original.mode)
          }
        }
        results.push({ path: record.target.path, ok: true })
      } catch (error) {
        failed.push(record)
        results.push({
          path: record.target.path,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
    if (failed.length === 0) await this.remove(operationId)
    else this.operations.set(operationId, failed.reverse())
    return results
  }

  private async remove(operationId: string): Promise<void> {
    const records = this.operations.get(operationId) ?? []
    this.operations.delete(operationId)
    for (const record of records) {
      if (record.tombstonePath) await fs.unlink(record.tombstonePath).catch(() => undefined)
    }
    await fs.rm(join(this.root, operationId), { recursive: true, force: true }).catch(() => undefined)
  }
}

interface StoredPlan {
  view: InstructionOperationPlan
  mutation: {
    target: ManagedTarget
    expectedIdentity: string | null
    content?: string
    bridgeSourcePath?: string
  }
}

export class AgentInstructions {
  private readonly backups: BackupStore
  private readonly plans = new Map<string, StoredPlan>()
  private readonly policy = new PathPolicy()
  private lastScan: InstructionScanReport | null = null
  private inflight = 0
  private closed = false

  constructor(home: string) {
    this.backups = new BackupStore(join(home, 'instruction-backups'))
  }

  activeCount(): number {
    return this.inflight
  }

  async close(): Promise<void> {
    this.closed = true
    this.plans.clear()
    await this.backups.sweep()
  }

  async scan(projectRoots: readonly string[]): Promise<InstructionScanReport> {
    if (this.closed) throw new Error(t('后台正在退出。'))
    this.inflight++
    try {
      const roots = await sanitizeProjectRoots(projectRoots)
      const result = await scanInstructionDocuments(roots)
      const diagnostics = [...result.warnings, ...(await diagnoseInstructions(result.documents))]
      const profiles = listInstructionProfiles() as InstructionRuleProfile[]
      const report: InstructionScanReport = {
        documents: result.documents as InstructionDocument[],
        warnings: result.warnings,
        diagnostics,
        scannedRoots: result.scannedRoots,
        directories: result.directories,
        profiles,
        scannedAt: Date.now(),
      }
      this.lastScan = report
      this.policy.setState(result.scannedRoots, report.documents, profiles)
      return report
    } finally {
      this.inflight--
    }
  }

  async read(path: string, projectRoots: readonly string[]): Promise<InstructionReadResult> {
    const report = this.lastScan ?? await this.scan(projectRoots)
    const document = report.documents.find(item => item.path === resolve(path))
    if (!document) throw new Error(t('指令文件不在当前扫描结果中，请刷新后重试。'))
    if (document.linkBroken) throw new Error(t('链接目标无效或已越出允许范围。'))
    const source = await fs.realpath(document.path)
    const allowedRoot = await fs.realpath(resolve(document.projectRoot ?? homedir())).catch(() => resolve(document.projectRoot ?? homedir()))
    if (!isWithin(allowedRoot, source)) throw new Error(t('指令文件已越出允许范围。'))
    const handle = await fs.open(document.path, 'r')
    try {
      const stat = await handle.stat()
      const buffer = Buffer.alloc(Math.min(stat.size, MAX_INSTRUCTION_FILE_BYTES))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      return {
        path: document.path,
        content: buffer.subarray(0, bytesRead).toString('utf8'),
        truncated: stat.size > MAX_INSTRUCTION_FILE_BYTES,
        document,
      }
    } finally {
      await handle.close()
    }
  }

  async effectiveChain(
    surface: InstructionSurfaceRef,
    projectRoot: string,
    targetDirectory: string,
    projectRoots: readonly string[],
    includeGlobal = true,
  ): Promise<EffectiveInstructionChain> {
    const report = this.lastScan ?? await this.scan(projectRoots)
    const chain = deriveEffectiveInstructionChain(
      surface,
      projectRoot,
      targetDirectory,
      report.documents as CoreInstructionDocument[],
    ) as EffectiveInstructionChain
    return includeGlobal
      ? chain
      : { ...chain, documents: chain.documents.filter(doc => doc.scope === 'project'), includesGlobal: false }
  }

  async prepareWrite(
    path: string,
    content: string,
    expectedHash: string | null,
    projectRoots: readonly string[],
  ): Promise<InstructionOperationPlan> {
    await this.scan(projectRoots)
    const blockers: InstructionOperationPlan['blockers'] = []
    const warnings: InstructionOperationPlan['warnings'] = []
    let target: ManagedTarget
    try {
      validateContent(content)
      target = await this.policy.assertWriteTarget(path)
    } catch (error) {
      return this.makeBlockedPlan('write', path, '', content, error)
    }
    const snapshot = await readSnapshot(target.path)
    let beforeText = ''
    if (snapshot?.kind === 'symlink') {
      blockers.push({ code: 'link-read-only', message: t('链接型指令文件不可直接编辑。') })
    } else if (snapshot) {
      try {
        beforeText = new TextDecoder('utf-8', { fatal: true }).decode(snapshot.content)
      } catch {
        blockers.push({ code: 'invalid-encoding', message: t('现有文件不是有效 UTF-8，禁止直接保存。') })
      }
    }
    const actualIdentity = snapshot?.identity ?? null
    if (actualIdentity !== expectedHash) {
      blockers.push(
        expectedHash === null
          ? { code: 'already-exists', message: t('目标文件已存在，请改为编辑现有指令文件。') }
          : { code: 'externally-changed', message: t('文件在编辑期间已发生外部变化，请刷新后再试。') },
      )
    }
    const view = this.makePlanView({
      intent: 'write',
      path: target.path,
      beforeText,
      afterText: content,
      created: snapshot === null,
      linked: false,
      blockers,
      warnings,
    })
    this.storePlan(view, { target, expectedIdentity: actualIdentity, content })
    return view
  }

  async prepareDelete(
    path: string,
    expectedHash: string,
    projectRoots: readonly string[],
  ): Promise<InstructionOperationPlan> {
    await this.scan(projectRoots)
    let target: ManagedTarget
    try {
      target = await this.policy.assertDeleteTarget(path)
    } catch (error) {
      return this.makeBlockedPlan('delete', path, '', '', error)
    }
    const snapshot = await readSnapshot(target.path)
    if (!snapshot) return this.makeBlockedPlan('delete', target.path, '', '', new Error(t('待删除文件不存在。')))
    const blockers: InstructionOperationPlan['blockers'] = []
    const warnings: InstructionOperationPlan['warnings'] = []
    let invalidEncoding = false
    const beforeText = snapshot.kind === 'symlink'
      ? `symlink -> ${snapshot.linkTarget ?? ''}`
      : (() => {
          try { return new TextDecoder('utf-8', { fatal: true }).decode(snapshot.content) }
          catch { invalidEncoding = true; return '[non-UTF-8 content]' }
        })()
    if (target.document?.contentHash !== expectedHash) {
      blockers.push({ code: 'externally-changed', message: t('文件已在操作前发生外部变化，请刷新后重试。') })
    }
    if (snapshot.kind === 'symlink') {
      warnings.push({ code: 'delete-link-only', message: t('只会删除符号链接本身，不会修改源文件。') })
    } else if (invalidEncoding) {
      warnings.push({ code: 'invalid-encoding', message: t('文件不是有效 UTF-8，删除前仍会按原始字节备份。') })
    }
    const view = this.makePlanView({
      intent: 'delete',
      path: target.path,
      beforeText,
      afterText: '',
      created: false,
      linked: snapshot.kind === 'symlink',
      blockers,
      warnings,
      impacts: this.deleteImpacts(target),
    })
    this.storePlan(view, { target, expectedIdentity: snapshot.identity })
    return view
  }

  async prepareBridge(
    sourcePath: string,
    expectedHash: string,
    projectRoots: readonly string[],
  ): Promise<InstructionOperationPlan> {
    await this.scan(projectRoots)
    let bridge: { source: InstructionDocument; target: ManagedTarget }
    try {
      bridge = await this.policy.assertBridgeTarget(sourcePath)
    } catch (error) {
      return this.makeBlockedPlan('bridge', sourcePath, '', '@AGENTS.md\n', error)
    }
    const blockers: InstructionOperationPlan['blockers'] = []
    const warnings: InstructionOperationPlan['warnings'] = []
    if (bridge.source.contentHash !== expectedHash) {
      blockers.push({ code: 'externally-changed', message: t('AGENTS.md 已发生外部变化，请刷新后重试。') })
    }
    const snapshot = await readSnapshot(bridge.target.path)
    let beforeText = ''
    let afterText = '@AGENTS.md\n'
    if (snapshot) {
      if (snapshot.kind === 'symlink') {
        beforeText = `symlink -> ${snapshot.linkTarget ?? ''}`
        if (bridge.target.document?.bindings.some(binding => binding.status === 'bridged')) {
          warnings.push({ code: 'bridge-already-exists', message: t('CLAUDE.md 已经桥接到 AGENTS.md。') })
          afterText = beforeText
        } else {
          blockers.push({ code: 'bridge-conflict', message: t('CLAUDE.md 已存在，不会自动替换现有文件。') })
        }
      } else {
        try {
          beforeText = new TextDecoder('utf-8', { fatal: true }).decode(snapshot.content)
          if (hasAgentsImport(beforeText)) {
            warnings.push({ code: 'bridge-already-exists', message: t('CLAUDE.md 已包含 @AGENTS.md 导入。') })
            afterText = beforeText
          } else {
            blockers.push({ code: 'bridge-conflict', message: t('CLAUDE.md 已存在独立内容，不会自动覆盖。') })
          }
        } catch {
          beforeText = '[non-UTF-8 content]'
          blockers.push({ code: 'invalid-encoding', message: t('现有 CLAUDE.md 不是有效 UTF-8，禁止自动桥接。') })
        }
      }
    }
    const view = this.makePlanView({
      intent: 'bridge',
      path: bridge.target.path,
      beforeText,
      afterText,
      created: snapshot === null,
      linked: snapshot?.kind === 'symlink',
      blockers,
      warnings,
    })
    this.storePlan(view, {
      target: bridge.target,
      expectedIdentity: snapshot?.identity ?? null,
      content: '@AGENTS.md\n',
      bridgeSourcePath: bridge.source.path,
    })
    return view
  }

  discardPlan(planId: string): void {
    this.plans.delete(planId)
  }

  async applyPlan(planId: string, projectRoots: readonly string[]): Promise<InstructionOperationResult> {
    if (this.closed) throw new Error(t('后台正在退出。'))
    const stored = this.plans.get(planId)
    if (!stored || stored.view.expiresAt < Date.now()) {
      this.plans.delete(planId)
      throw new Error(t('指令操作计划已过期，请重新预览。'))
    }
    if (!stored.view.canApply) throw new Error(t('当前操作计划存在阻塞项，不可执行。'))
    this.inflight++
    const operationId = randomUUID()
    let backup: BackupRecord | undefined
    try {
      if (stored.view.intent === 'write' || stored.view.intent === 'bridge') {
        if (stored.view.intent === 'bridge') {
          if (!stored.mutation.bridgeSourcePath) throw new Error(t('桥接计划缺少源文件。'))
          await this.scan(projectRoots)
          const bridge = await this.policy.assertBridgeTarget(stored.mutation.bridgeSourcePath)
          if (bridge.target.document) throw new Error(t('CLAUDE.md 已存在，桥接计划不再有效。'))
        }
        await this.policy.assertWriteTarget(stored.mutation.target.path)
        const content = stored.mutation.content ?? ''
        const afterHash = hashBytes(Buffer.from(content))
        await transactionalWrite({
          path: stored.mutation.target.path,
          content,
          expectedIdentity: stored.mutation.expectedIdentity,
          createMode: stored.mutation.target.scope === 'project' ? 0o644 : 0o600,
          beforeCommit: async original => {
            backup = await this.backups.stage(operationId, 'write', stored.mutation.target, original, afterHash)
          },
        })
      } else {
        await this.policy.assertDeleteTarget(stored.mutation.target.path)
        const tombstone = tombstonePathFor(stored.mutation.target.path)
        await transactionalDelete({
          path: stored.mutation.target.path,
          tombstonePath: tombstone,
          expectedIdentity: stored.mutation.expectedIdentity ?? '',
          beforeCommit: async original => {
            backup = await this.backups.stage(operationId, 'delete', stored.mutation.target, original, null, tombstone)
          },
        })
      }
      this.plans.delete(planId)
      this.backups.expire(operationId, BACKUP_TTL)
      await this.scan(projectRoots).catch(() => undefined)
      return { operationId, path: stored.mutation.target.path, ok: true }
    } catch (error) {
      if (backup) await this.backups.discard(backup)
      this.plans.delete(planId)
      return {
        operationId,
        path: stored.mutation.target.path,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }
    } finally {
      this.inflight--
    }
  }

  async restore(operationId: string, projectRoots: readonly string[]): Promise<InstructionRestoreItem[]> {
    if (this.closed) throw new Error(t('后台正在退出。'))
    this.inflight++
    try {
      const results = await this.backups.restore(operationId, this.policy)
      if (results.some(item => item.ok)) await this.scan(projectRoots).catch(() => undefined)
      return results
    } finally {
      this.inflight--
    }
  }

  private makePlanView(
    input: Omit<InstructionOperationPlan, 'planId' | 'expiresAt' | 'canApply'>,
  ): InstructionOperationPlan {
    return {
      ...input,
      planId: randomUUID(),
      expiresAt: Date.now() + PLAN_TTL,
      canApply: input.blockers.length === 0 && (input.created || input.intent === 'delete' || input.beforeText !== input.afterText),
    }
  }

  private storePlan(view: InstructionOperationPlan, mutation: StoredPlan['mutation']): void {
    this.plans.set(view.planId, { view, mutation })
    setTimeout(() => this.plans.delete(view.planId), PLAN_TTL).unref()
  }

  private makeBlockedPlan(
    intent: InstructionOperationPlan['intent'],
    path: string,
    beforeText: string,
    afterText: string,
    error: unknown,
  ): InstructionOperationPlan {
    return this.makePlanView({
      intent,
      path,
      beforeText,
      afterText,
      created: false,
      linked: false,
      blockers: [{ code: 'invalid-target', message: error instanceof Error ? error.message : String(error) }],
      warnings: [],
    })
  }

  private deleteImpacts(target: ManagedTarget): NonNullable<InstructionOperationPlan['impacts']> {
    if (!target.document) return []
    const seen = new Set<string>()
    const profiles = listInstructionProfiles() as CoreInstructionRuleProfile[]
    return target.document.bindings.flatMap(binding => {
      const key = `${binding.surface.vendorId}/${binding.surface.productId}/${binding.surface.surfaceId}`
      if (seen.has(key)) return []
      seen.add(key)
      const profile = profiles.find(
        candidate =>
          candidate.key.vendorId === binding.surface.vendorId
          && candidate.key.productId === binding.surface.productId
          && candidate.key.surfaceId === binding.surface.surfaceId,
      )
      const chainPaths = target.projectRoot && this.lastScan
        ? deriveEffectiveInstructionChain(
            binding.surface,
            target.projectRoot,
            dirname(target.path),
            this.lastScan.documents as CoreInstructionDocument[],
          ).documents.map(doc => doc.path)
        : []
      return [{ tool: profile?.displayName ?? key, chainPaths }]
    })
  }
}
