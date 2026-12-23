import { t } from '@kona/shared/i18n'
import { isDeepStrictEqual } from 'node:util'
import { constants, type Stats } from 'node:fs'
import { lstat, open, readdir, readlink, realpath, mkdir, rename, rm, symlink, chmod } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, basename, join, resolve, parse } from 'node:path'
export const capabilityHash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
export interface ResourceEntry { path: string; kind: 'file' | 'directory' | 'link'; data: string; mode: number }
export interface ResourceSnapshot { path: string; entries: ResourceEntry[] | null; signature: string; parents: string }
const MAX = 8 * 1024 * 1024
function ordinary(meta: Stats, readOnly: boolean) {
  if (meta.mode & 0o7000 || !readOnly && (typeof process.getuid === 'function' && meta.uid !== process.getuid() || !meta.isSymbolicLink() && !(meta.mode & 0o200)) || meta.isFile() && meta.nlink !== 1) throw new Error(t('来源权限、所有权或硬链接不允许修改。'))
}
/** Verify every existing ancestor, including missing-target creation paths. */
type CreatedDirectories = Map<string, string>
async function parents(path: string, create = false, created?: CreatedDirectories, omitCreated = false): Promise<string> {
  const full = resolve(path), root = parse(full).root, parts = dirname(full).slice(root.length).split('/').filter(Boolean), identities: unknown[] = []
  let current = root, missing = false
  for (const part of parts) {
    current = join(current, part)
    let meta = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error })
    if (!meta && create) { await mkdir(current, { mode: 0o700 }); meta = await lstat(current); created?.set(current, [meta.dev, meta.ino].join(':')) }
    if (!meta) { missing = true; continue }
    if (missing || !meta.isDirectory() || meta.isSymbolicLink()) throw new Error(t('路径包含软链接或目录已变化。'))
    if (!omitCreated || created?.get(current) !== [meta.dev, meta.ino].join(':')) identities.push([current, meta.dev, meta.ino])
  }
  return capabilityHash(JSON.stringify(identities))
}
export async function snapshotResource(path: string, readOnly = false, created?: CreatedDirectories): Promise<ResourceSnapshot> {
  const full = resolve(path), ancestry = await parents(full, false, created, true), entries: ResourceEntry[] = [], identities: unknown[] = []; let bytes = 0
  const visit = async (path: string, relative: string, depth: number) => {
    if (depth > 12 || entries.length >= 256) throw new Error(t('目录层级或文件数超过限制。'))
    const before = await lstat(path); ordinary(before, readOnly)
    identities.push([relative, before.dev, before.ino, before.size, before.mtimeMs, before.ctimeMs, before.mode])
    if (before.isSymbolicLink()) { if (relative) throw new Error(t('Skill 附属资源含软链接，请在原工具管理。')); entries.push({ path: '', kind: 'link', data: await readlink(path), mode: 0o777 }); return }
    if (before.isDirectory()) {
      entries.push({ path: relative, kind: 'directory', data: '', mode: before.mode & 0o777 })
      const children = await readdir(path); if (children.length > 256) throw new Error(t('资源数量超过限制。'))
      for (const child of children.sort()) { if (child === '.git' || child.includes('\0')) throw new Error(t('不支持嵌套仓库。')); await visit(join(path, child), relative ? `${relative}/${child}` : child, depth + 1) }
    } else if (before.isFile()) {
      if (before.size + bytes > MAX) throw new Error(t('资源超过 8 MiB 上限。'))
      const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const info = await handle.stat(); if (!info.isFile() || info.ino !== before.ino || info.dev !== before.dev) throw new Error(t('文件已变化。'))
        const buffer = Buffer.alloc(Math.min(before.size, MAX - bytes) + 1); let length = 0
        while (length < buffer.length) { const read = await handle.read(buffer, length, buffer.length - length, length); if (!read.bytesRead) break; length += read.bytesRead }
        bytes += length; if (bytes > MAX) throw new Error(t('资源超过限制。'))
        entries.push({ path: relative, kind: 'file', data: buffer.subarray(0, length).toString('base64'), mode: before.mode & 0o777 })
      } finally { await handle.close() }
    } else throw new Error(t('只允许普通文件或目录。'))
    const after = await lstat(path)
    if (before.ino !== after.ino || before.dev !== after.dev || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || before.mode !== after.mode) throw new Error(t('读取期间资源发生变化。'))
  }
  const exists = await lstat(full).catch(error => { if (error.code === 'ENOENT') return null; throw error })
  if (exists) await visit(full, '', 0)
  entries.sort((a,b) => a.path.localeCompare(b.path,'en'))
  if (ancestry !== await parents(full, false, created, true)) throw new Error(t('目录已变化。'))
  return { path: full, entries: exists ? entries : null, parents: ancestry, signature: capabilityHash(JSON.stringify([full, ancestry, identities, entries])) }
}
export function resourceText(snapshot: ResourceSnapshot): string {
  if (!snapshot.entries) return ''
  if (snapshot.entries.length !== 1 || snapshot.entries[0]?.kind !== 'file') throw new Error(t('配置必须为普通文件。'))
  return entryText(snapshot.entries[0])
}
export function entryText(entry: ResourceEntry) {
  const bytes = Buffer.from(entry.data, 'base64'), text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes) || bytes.includes(0)) throw new Error(t('内容不是 UTF-8 文本。'))
  return text
}
export const textResource = (text: string, mode = 0o600): ResourceEntry[] => [{ path: '', kind: 'file', mode, data: Buffer.from(text).toString('base64') }]
/** Replace a bounded file/directory as one resource. Caller persists recovery before calling. */
export async function replaceResource(before: ResourceSnapshot, entries: ResourceEntry[] | null, created?: CreatedDirectories): Promise<ResourceSnapshot> {
  entries = entries ? [...entries].sort((a,b) => a.path.localeCompare(b.path,'en')) : null
  if ((await snapshotResource(before.path, false, created)).signature !== before.signature) throw new Error(t('资源已变化，请重新检查。'))
  await parents(before.path, true, created)
  const current = await snapshotResource(before.path)
  if (!isDeepStrictEqual(current.entries, before.entries)) throw new Error(t('资源已变化。'))
  const stage = join(dirname(before.path), `.kona-capability-${randomUUID()}`), displaced = `${stage}.previous`
  let staged = false, moved = false, published = false
  try {
    if (entries) {
      for (const entry of [...entries].sort((a,b) => a.path.split('/').length - b.path.split('/').length || Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.path.localeCompare(b.path))) {
        if (entry.path && (!/^[^\x00-\x1f\\]+$/.test(entry.path) || entry.path.split('/').some(p => !p || p === '..' || p === '.' || p === '.git') || entry.path.startsWith('/'))) throw new Error(t('资源路径无效。'))
        const destination = entry.path ? join(stage, entry.path) : stage
        if (entry.kind === 'directory') { await mkdir(destination, { mode: entry.mode }); await chmod(destination, entry.mode) }
        else if (entry.kind === 'link') { if (entry.path) throw new Error(t('不支持附属链接。')); await symlink(entry.data, destination) }
        else { const file = await open(destination, 'wx', entry.mode); try { await file.writeFile(Buffer.from(entry.data, 'base64')); await file.sync(); await file.chmod(entry.mode) } finally { await file.close() } }
        staged = true
      }
    }
    if ((await snapshotResource(before.path)).signature !== current.signature) throw new Error(t('资源在提交前发生变化。'))
    if (current.entries) { await rename(before.path, displaced); moved = true }
    if (entries) { await rename(stage, before.path); staged = false }
    published = true
    const after = await snapshotResource(before.path)
    if (!isDeepStrictEqual(after.entries, entries)) throw new Error(t('写入后资源又发生变化。'))
    if (moved) { await rm(displaced, { recursive: true }); moved = false }
    return after
  } catch (error) {
    if (!published && moved && !await lstat(before.path).catch(() => null)) { await rename(displaced, before.path); moved = false }
    throw error
  } finally { if (staged) await rm(stage, { recursive: true, force: true }).catch(() => {}); /* An uncertain displaced resource is retained for manual recovery. */ }
}
