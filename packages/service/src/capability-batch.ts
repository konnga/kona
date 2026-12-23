import { t } from '@kona/shared/i18n'
import { readSkillDirectory, scannedSkillBody } from './installed-skill'
import { isDeepStrictEqual } from 'node:util'
import { realpath } from 'node:fs/promises'
import { basename, dirname, join, relative, isAbsolute } from 'node:path'
import type { CapabilityReport, CapabilityMcp, CapabilitySkill } from '@kona/shared/agent-capabilities'
import type {
  CapabilityBatchInput,
  CapabilityMutation,
  CapabilityPlanEntry,
  CapabilitySelection,
  CapabilityTarget,
} from '@kona/shared/capability-management'
import {
  capabilityHash,
  resourceText,
  snapshotResource,
  textResource,
  type ResourceEntry,
  type ResourceSnapshot,
} from './capability-files'

export interface ReadDependency {
  path: string
  realPath: string
  signature: string
}
interface Change {
  before: ResourceSnapshot
  after: ResourceEntry[] | null
}
interface ProjectInput {
  source: CapabilityTarget
  sourceText: string
  itemId: string
  target: CapabilityTarget
  text: string
  sync: boolean
}
interface BatchHost {
  read(selection: CapabilitySelection): Promise<CapabilityReport>
  describe(
    mutation: CapabilityMutation,
    priorText?: string,
  ): Promise<{ target: CapabilityTarget; changes: Change[] }>
  project(input: ProjectInput): Promise<{ text?: string; summary?: string }>
  cancelled(): boolean
}
export class BatchConflict extends Error {}
const conflict = (text: string): never => {
  throw new BatchConflict(text)
}
const same = isDeepStrictEqual
const portableName = /^[a-z0-9][a-z0-9_-]{0,79}$/
function contained(parent: string, child: string) {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

async function skillCopy(
  item: CapabilitySkill,
  installation: CapabilitySkill | undefined,
  target: CapabilityTarget,
  sync: boolean,
) {
  if (!item.hash || !item.target || item.problem) return conflict(t('源 Skill 无法稳定读取'))
  const { path: sourcePath, actual, snapshot: source, body } = await readSkillDirectory(item)
  const directoryName = basename(sourcePath)
  if (!portableName.test(directoryName)) return conflict(t('目录名不适合安装到目标'))
  const path = installation ? dirname(installation.path) : join(target.path, directoryName)
  if (path === actual || path === sourcePath || installation?.target === item.target)
    return { path, note: t('共享同一份安装') }
  if (contained(actual, path) || contained(path, actual)) return conflict(t('来源与目标目录重叠'))
  const before = await snapshotResource(path)
  if (before.entries && !sync) return { path, note: t('目标已安装') }
  if (before.entries && (!installation || before.entries[0]?.kind === 'link'))
    return conflict(t('无法覆盖未识别的目录或来源维护的链接'))
  if (installation && !scannedSkillBody(installation, before.entries))
    return conflict(t('目标 Skill 已变化，请刷新后重新预览'))
  const enabled = installation?.enabled ?? item.enabled
  if (!enabled && !target.toggle) return conflict(t('目标无法保留停用状态'))
  const after = source
    .entries!.map((entry) => ({
      ...entry,
      mode:
        before.entries?.find((old) => old.path === entry.path)?.mode ??
        (entry.mode & 0o755) | (entry.kind === 'directory' ? 0o700 : 0o600),
      path: entry === body ? (enabled ? 'SKILL.md' : 'SKILL.md.disabled') : entry.path,
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'en'))
  if (new Set(after.map((entry) => entry.path)).size !== after.length)
    return conflict(t('来源同时包含启用与停用正文'))
  const changed = after.filter(
    (entry) => entry.kind === 'file' && !before.entries?.some((old) => same(old, entry)),
  ).length
  const removed =
    before.entries?.filter(
      (entry) => entry.kind === 'file' && !after.some((next) => next.path === entry.path),
    ).length ?? 0
  return {
    path,
    note: before.entries
      ? t('更新 ') + changed + t(' 个文件，移除 ') + removed + t(' 个旧文件')
      : t('安装 ') + after.filter((entry) => entry.kind === 'file').length + t(' 个文件'),
    change: { before, after },
    dependency: { path: sourcePath, realPath: actual, signature: source.signature },
  }
}

export async function buildCapabilityBatch(
  input: CapabilityBatchInput,
  destination: CapabilityReport,
  host: BatchHost,
) {
  const changes = new Map<string, Change>(),
    dependencies = new Map<string, ReadDependency>()
  const entries: CapabilityPlanEntry[] = [],
    targets: CapabilityTarget[] = [],
    visited = new Set<string>()
  let heldBytes = 0
  function stage(change: Change) {
    const previous = changes.get(change.before.path)
    if (previous && input.kind === 'skill' && !same(previous.after, change.after))
      throw new Error(t('多个条目写入同一目录，请分别选择基准版本。'))
    if (previous && previous.before.signature !== change.before.signature)
      throw new Error(t('目标在准备期间已变化'))
    heldBytes += JSON.stringify(change.after).length - (previous ? JSON.stringify(previous.after).length : 0)
    if (!previous) heldBytes += JSON.stringify(change.before.entries).length
    if (heldBytes > 19 * 1024 * 1024) throw new Error(t('批量超出恢复记录上限，请分批操作'))
    changes.set(change.before.path, change)
  }
  function priorText(path: string) {
    const prior = changes.get(path)
    return prior ? resourceText({ ...prior.before, entries: prior.after }) : undefined
  }
  const transfer = input.action === 'copy' || input.action === 'sync'
  const destinations = [...new Set(input.targetIds)].map((id) => {
    const target = destination.targets.find((t) => t.kind === input.kind && t.id === id)
    if (!target) throw new Error(t('目标已过期'))
    return target
  })
  for (const selection of input.sources) {
    if (host.cancelled()) throw new Error('cancelled')
    const origin = await host.read(selection)
    const item = (input.kind === 'skill' ? origin.skills : origin.mcp).find(
      (row) => row.id === selection.itemId,
    )
    if (!item) throw new Error(t('源条目已过期'))
    if (!transfer) {
      if (origin.sessionId !== destination.sessionId || origin.revision !== destination.revision)
        throw new Error(t('来源不匹配'))
      const target = origin.targets.find((target) => target.id === item.targetId)
      if (!target) return conflict(t('选择包含只读安装'))
      targets.push(target)
      const key = target.path + ':' + item.id
      if (visited.has(key)) continue
      visited.add(key)
      const enabled = input.action === 'enable',
        action = input.action === 'remove' ? 'remove' : 'toggle'
      const row = { name: item.name, path: item.path, summary: '', changed: false }
      if (action === 'toggle' && !target.toggle) row.summary = t('平台不支持启停')
      else if (action === 'toggle' && enabled === (item.enabled !== false)) row.summary = t('状态已一致')
      else {
        const common = { targetId: target.id, itemId: item.id, action, enabled } as const
        const mutation: CapabilityMutation =
          input.kind === 'mcp'
            ? { ...common, kind: 'mcp' }
            : { ...common, kind: 'skill', name: basename(dirname(item.path)) }
        const plan = await host.describe(mutation, input.kind === 'mcp' ? priorText(target.path) : undefined)
        plan.changes.forEach(stage)
        row.changed = true
        row.summary = action === 'remove' ? t('移除并保留恢复副本') : enabled ? t('启用') : t('停用')
      }
      entries.push(row)
      continue
    }

    for (const target of destinations) {
      if (host.cancelled()) throw new Error('cancelled')
      targets.push(target)
      const row = { name: item.name, path: target.path, summary: '', changed: false }
      const key = JSON.stringify([target.path, target.nodePath, item.name])
      if (visited.has(key)) return conflict(t('同一目标的同名安装只能选择一个基准版本'))
      visited.add(key)
      try {
        if (input.kind === 'skill') {
          const matches = destination.skills.filter(
            (row) => row.targetId === target.id && row.name === item.name,
          )
          if (matches.length > 1) conflict(t('目标有多个同名安装，无法确定同步位置'))
          const result = await skillCopy(item as CapabilitySkill, matches[0], target, input.action === 'sync')
          row.path = result.path
          row.summary = result.note
          if (result.change && result.dependency) {
            row.changed = !same(result.change.before.entries, result.change.after)
            if (row.changed) {
              stage(result.change)
              dependencies.set(result.dependency.path, result.dependency)
            } else row.summary = t('内容已一致')
          }
        } else {
          const server = item as CapabilityMcp
          const source = (origin.mcpLocations ?? origin.targets).find(
            (t) => t.id === (server.sourceId ?? server.targetId),
          )
          if (!source) conflict(t('来源格式不支持同步'))
          const actual = await realpath(server.path)
          if (actual === target.path && same(source!.nodePath, target.nodePath))
            row.summary = t('共享同一份配置')
          else {
            const read = await snapshotResource(actual, true),
              sourceText = resourceText(read)
            if (capabilityHash(sourceText) !== server.sourceHash) conflict(t('源配置已变化，请刷新'))
            const before = changes.get(target.path)?.before ?? (await snapshotResource(target.path))
            const existing = destination.mcp.find((m) => m.name === item.name && m.targetId === target.id)
            if (existing && capabilityHash(resourceText(before)) !== existing.sourceHash)
              conflict(t('目标配置已变化，请刷新'))
            const text = priorText(target.path) ?? resourceText(before)
            const result = await host
              .project({
                source: source!,
                sourceText,
                itemId: item.id,
                target,
                text,
                sync: input.action === 'sync',
              })
              .catch(() => conflict(t('所选定义含不兼容的连接方式、原生选项或凭据，请核对后手动配置')))
            if (typeof result.text !== 'string') conflict(t('无法生成目标配置'))
            row.changed = result.text !== text
            row.summary = !row.changed ? t('目标已安装，配置未修改') : (result.summary ?? t('同步 MCP'))
            if (row.changed) {
              stage({ before, after: textResource(result.text!, before.entries?.[0]?.mode ?? 0o600) })
              dependencies.set(server.path, {
                path: server.path,
                realPath: actual,
                signature: read.signature,
              })
            }
          }
        }
      } catch (cause) {
        if (cause instanceof BatchConflict) {
          row.changed = false
          row.summary = cause.message
        } else throw cause
      }
      entries.push(row)
    }
  }
  const target = targets.find((item) => item.scope === 'user') ?? targets[0]
  if (!target) throw new Error(t('未选择目标'))
  return { target, entries, changes: [...changes.values()], dependencies: [...dependencies.values()] }
}
