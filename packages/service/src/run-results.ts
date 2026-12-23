import { t } from '@kona/shared/i18n'
import { listFiles, workspaceFileSnapshot } from './files'
import type { RunArtifact, WorkspaceSample } from '@kona/shared/run-results'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, relative } from 'node:path'

const excluded = new Set(['.git', '.hg', '.svn', 'node_modules', '.venv', 'venv', '__pycache__', '.codex', '.claude', '.pi', '.zcode', '.dsh', '.kona', '.codebuddy', '.antigravity'])
export function snapshotContentAllowed(path: string): boolean {
  const first = path.split('/')[0]!, name = path.split('/').at(-1)!
  if (first.startsWith('.') && !['.github', '.agents', '.gitignore', '.gitattributes', '.editorconfig'].includes(first)) return false
  return !/^(?:\.?env(?:\.|$)|.*(?:credentials?|secrets?|tokens?)(?:\.|$))|\.(?:key|pem)$/i.test(name)
}
export const validResultPath = (path: string) => !!path && path.length <= 4096 && !/[\p{Cc}\p{Cf}]/u.test(path) && !path.includes('\\') && !/^[a-z]:/i.test(path)
  && path.split('/').every(part => !!part && part !== '.' && part !== '..' && !excluded.has(part))

/** Bounded read-only samples; no symlinks, runtime histories, or dependency directories. */
export async function sampleWorkspace(cwd: string, cancelled: () => boolean = () => false, appHome?: string) {
  const sample: WorkspaceSample = { files: [], sampledAt: Date.now(), complete: true, notices: [] }
  const bytes = new Map<string, Buffer>(), started = Date.now()
  const root = await realpath(cwd), home = appHome ? await realpath(appHome) : null
  const rootBefore = await lstat(root)
  const homeRelative = home ? relative(root, home) : null
  const containsHome = homeRelative && !homeRelative.startsWith('..') && !isAbsolute(homeRelative) ? homeRelative : null
  let total = 0, visited = 0, directories = 0
  const notice = (text: string) => { sample.complete = false; if (!sample.notices.includes(text)) sample.notices.push(text) }
  const pending = ['']
  while (pending.length) {
    if (cancelled()) { notice(t('采集已中断。')); break }
    if (Date.now() - started > 5000 || visited >= 2000 || total >= 64 * 1024 * 1024) { notice(t('目录采集达到时间、文件数量或大小上限。')); break }
    if (++directories > 2000) { notice(t('目录数量超过采集上限。')); break }
    const path = pending.shift()!
    if (path.split('/').length > 20) { notice(t('部分目录超过采集深度。')); continue }
    let listing
    try { listing = await listFiles(root, path, true) } catch { notice(t('部分目录不可读取或正在变化。')); continue }
    if (listing.truncated) notice(t('部分目录超过条目上限。'))
    for (const entry of listing.entries) {
      if (containsHome && (entry.path === containsHome || entry.path.startsWith(`${containsHome}/`))) continue
      if (home === root && ['kona.sqlite', 'kona.sqlite-wal', 'kona.sqlite-shm', 'service.json', 'service.lock', 'attachments'].includes(entry.name)) continue
      if (excluded.has(entry.name)) continue
      if (!validResultPath(entry.path)) { notice(t('部分路径不支持采集。')); continue }
      if (entry.kind === 'directory') { if (pending.length < 2000) pending.push(entry.path); else notice(t('目录数量超过采集上限。')); continue }
      if (entry.kind !== 'file') { notice(t('软链接和特殊文件未采集。')); continue }
      if (++visited > 2000 || cancelled() || Date.now() - started > 5000) { notice(t('目录采集达到上限或已中断。')); break }
      try {
        const file = await workspaceFileSnapshot(root, entry.path)
        if (total + file.bytes.length > 64 * 1024 * 1024) { notice(t('文件总大小超过采集上限。')); continue }
        total += file.bytes.length; sample.files.push(file.version); bytes.set(entry.path, file.bytes)
      } catch { notice(t('部分文件不可读取、超过 32 MB 或正在变化。')) }
    }
  }
  sample.files.sort((a, b) => a.path.localeCompare(b.path))
  const rootAfter = await lstat(root)
  if (rootAfter.ino !== rootBefore.ino || rootAfter.dev !== rootBefore.dev || rootAfter.mtimeMs !== rootBefore.mtimeMs) notice(t('采集期间根目录发生变化。'))
  return { sample, bytes }
}

export function resultArtifacts(before: WorkspaceSample, after: WorkspaceSample, reported: string[]): RunArtifact[] {
  const previous = new Map(before.files.map(file => [file.path, file])), current = new Map(after.files.map(file => [file.path, file]))
  const declared = new Set(reported.filter(validResultPath)), artifacts: RunArtifact[] = []
  for (const path of new Set([...previous.keys(), ...current.keys(), ...declared])) {
    const a = previous.get(path) ?? null, b = current.get(path) ?? null
    const same = a?.hash === b?.hash && (a?.mode === undefined || b?.mode === undefined || a.mode === b.mode)
    if (!declared.has(path) && (same || !a && !before.complete || !b && !after.complete)) continue
    if (!a && !b && !declared.has(path)) continue
    // An incomplete sample cannot prove that a file did not exist.
    const change = !a && !b ? 'reported' : a && b ? same ? 'reported' : 'modified' : !a && before.complete ? 'added' : !b && after.complete ? 'deleted' : 'reported'
    artifacts.push({ path, change, before: a, after: b, snapshot: false, source: declared.has(path) ? 'agent' : 'observed', current: 'unchecked' })
  }
  return artifacts.sort((a, b) => a.path.localeCompare(b.path))
}
