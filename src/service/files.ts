import { constants } from 'node:fs'
import { lstat, open, opendir, realpath, rename, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative } from 'node:path'
import type { DirectoryListing, FileEntry, FilePreview, FileSearch } from '../shared/files'
import { isSvgText, MAX_PREVIEW_IMAGE_BYTES, previewImageMime } from '../shared/image-actions'

async function resolvePath(cwd: string, path: string, directory = false) {
  if (path.length > 4096 || path.includes('\0') || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.split('/').some(part => part === '..' || part === '.' || part.toLowerCase() === '.git' || (part === '' && path !== '')) || (process.platform === 'win32' && path.includes('\\')) || (!directory && !path)) throw new Error('文件路径无效。')
  const root = await realpath(cwd)
  let full = root
  for (const part of path ? path.split('/') : []) {
    full = join(full, part)
    const meta = await lstat(full)
    if (meta.isSymbolicLink()) throw new Error('暂不跟随软链接，请在原编辑器中查看。')
  }
  const canonical = await realpath(full), rel = relative(root, canonical)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error('文件位于工作目录之外。')
  return { root, full: canonical, meta: await lstat(canonical) }
}
export async function listFiles(cwd: string, path: string, hidden: boolean): Promise<DirectoryListing> {
  const before = await resolvePath(cwd, path, true)
  if (!before.meta.isDirectory()) throw new Error('请选择目录。')
  const entries: FileEntry[] = [], directory = await opendir(before.full)
  let scanned = 0, truncated = false
  try {
    for await (const entry of directory) {
      if (++scanned > 10000 || entries.length >= 1000) { truncated = true; break }
      if (entry.name.toLowerCase() === '.git' || entry.name.startsWith('.kona-save-') || (!hidden && entry.name.startsWith('.'))) continue
      entries.push({ name: entry.name, path: path ? `${path}/${entry.name}` : entry.name, kind: entry.isSymbolicLink() ? 'symlink' : entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other' })
    }
  } finally { await directory.close().catch(() => {}) }
  const after = await resolvePath(cwd, path, true)
  if (before.full !== after.full || before.meta.ino !== after.meta.ino || before.meta.dev !== after.meta.dev || before.meta.mtimeMs !== after.meta.mtimeMs) throw new Error('目录已变化，请刷新后重试。')
  entries.sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name))
  return { path, entries, truncated }
}
// Bounded filename search; every directory uses the same containment/symlink checks as the explorer.
export async function searchFiles(cwd: string, query: string): Promise<FileSearch> {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle || needle.length > 256 || needle.includes('\0')) throw new Error('请输入 1–256 字符的文件名。')
  const queue = [''], paths: string[] = [], deadline = Date.now() + 1500
  let scanned = 0, directories = 0, truncated = false
  while (queue.length && paths.length < 80 && scanned < 10000 && directories < 400 && Date.now() < deadline) {
    const path = queue.shift()!; directories++
    let listing: DirectoryListing
    try { listing = await listFiles(cwd, path, false) } catch (error) { if (!path) throw error; truncated = true; continue }
    truncated ||= listing.truncated
    for (const entry of listing.entries) {
      if (++scanned > 10000 || paths.length >= 80) { truncated = true; break }
      if (entry.kind === 'file' && entry.path.toLocaleLowerCase().includes(needle)) paths.push(entry.path)
      if (entry.kind === 'directory' && !['node_modules', 'vendor', 'dist', 'out', 'build'].includes(entry.name)) queue.push(entry.path)
    }
  }
  return { paths: paths.sort((a, b) => a.length - b.length || a.localeCompare(b)), truncated: truncated || queue.length > 0 }
}
async function readSnapshot(cwd: string, path: string, maximum = 5 * 1024 * 1024) {
  const { full, meta } = await resolvePath(cwd, path)
  if (!meta.isFile() || meta.size > maximum) throw new Error(`仅支持普通文件，文件大小不能超过 ${maximum / 1024 / 1024} MB。`)
  const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  let bytes: Buffer
  try {
    const opened = await file.stat()
    if (!opened.isFile() || opened.ino !== meta.ino || opened.dev !== meta.dev) throw new Error('文件已替换，请刷新后重试。')
    const chunks: Buffer[] = []; let length = 0
    for (;;) {
      const chunk = Buffer.alloc(Math.min(65536, maximum + 1 - length)), result = await file.read(chunk)
      if (!result.bytesRead) break
      length += result.bytesRead
      if (length > maximum) throw new Error('文件超过读取上限。')
      chunks.push(chunk.subarray(0, result.bytesRead))
    }
    bytes = Buffer.concat(chunks)
    const after = await file.stat(), current = await resolvePath(cwd, path)
    if (current.full !== full || current.meta.ino !== meta.ino || current.meta.dev !== meta.dev || current.meta.mtimeMs !== meta.mtimeMs || current.meta.ctimeMs !== meta.ctimeMs || bytes.length !== meta.size || after.mtimeMs !== meta.mtimeMs || after.ctimeMs !== meta.ctimeMs) throw new Error('文件正在变化，请刷新后重试。')
  } finally { await file.close() }
  return { full, meta, bytes }
}
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
function editRevision(value: Awaited<ReturnType<typeof readSnapshot>>): string {
  const { full, meta, bytes } = value
  return digest(JSON.stringify([full, meta.dev, meta.ino, meta.nlink, meta.mode, meta.uid, meta.gid, meta.mtimeMs, meta.ctimeMs, digest(bytes)]))
}
function preview(path: string, value: Awaited<ReturnType<typeof readSnapshot>>): FilePreview {
  const { bytes, meta } = value
  const base = { path, size: bytes.length, revision: digest(bytes) }, mime = previewImageMime(bytes)
  if (mime) return { ...base, kind: 'image', mime, data: bytes.toString('base64') }
  const text = bytes.toString('utf8')
  if (bytes.length > 1024 * 1024) return { ...base, kind: 'unsupported', reason: '文本超过 1 MB，请在原编辑器中查看。' }
  if (bytes.includes(0) || !Buffer.from(text).equals(bytes)) return { ...base, kind: 'unsupported', reason: '此文件不是可预览的 UTF-8 文本或图片。' }
  const withoutCRLF = text.replaceAll('\r\n', '')
  const readOnlyReason = meta.nlink > 1 ? '硬链接文件仅支持查看。' : !(meta.mode & 0o222) ? '文件为只读权限。' : meta.mode & 0o7000 ? '包含特殊权限的文件仅支持查看。' : typeof process.getuid === 'function' && meta.uid !== process.getuid() ? '其他用户拥有的文件仅支持查看。' : withoutCRLF.includes('\r') || (text.includes('\r\n') && withoutCRLF.includes('\n')) ? '混合换行格式仅支持查看，请在原编辑器中处理。' : null
  return { ...base, kind: 'text', text, saveRevision: readOnlyReason ? null : editRevision(value), readOnlyReason }
}
export async function readWorkspaceFile(cwd: string, path: string): Promise<FilePreview> { return preview(path, await readSnapshot(cwd, path)) }

export async function verifiedImagePath(cwd: string, path: string, revision: string): Promise<string> {
  const { full, bytes } = await readSnapshot(cwd, path, MAX_PREVIEW_IMAGE_BYTES)
  const isImage = !!previewImageMime(bytes) || (/\.svg$/i.test(path) && !bytes.includes(0) && isSvgText(bytes.toString('utf8')))
  if (!isImage || digest(bytes) !== revision) throw new Error('图片文件已变化，请重新打开图片。')
  return full
}

export async function workspaceFileSnapshot(cwd: string, path: string) {
  const value = await readSnapshot(cwd, path, 32 * 1024 * 1024)
  if (value.meta.nlink !== 1) throw new Error('硬链接文件不自动保存结果快照。')
  return { version: { path, hash: digest(value.bytes), size: value.bytes.length, mode: value.meta.mode & 0o777 }, bytes: value.bytes }
}
export function artifactPreview(path: string, bytes: Buffer): FilePreview {
  const base = { path, size: bytes.length, revision: digest(bytes) }, mime = previewImageMime(bytes)
  if (mime && bytes.length > MAX_PREVIEW_IMAGE_BYTES) return { ...base, kind: 'unsupported', reason: '图片超过预览上限，快照可保存为副本。' }
  if (mime) return { ...base, kind: 'image', mime, data: bytes.toString('base64') }
  const text = bytes.toString('utf8')
  if (bytes.length > 1024 * 1024 || bytes.includes(0) || !Buffer.from(text).equals(bytes)) return { ...base, kind: 'unsupported', reason: '此快照为二进制文件或超过文本预览上限。' }
  return { ...base, kind: 'text', text, saveRevision: null, readOnlyReason: '执行结束时保存的文件快照，仅供查看。' }
}

const saves = new Set<string>()
export async function saveWorkspaceFile(cwd: string, path: string, revision: string, text: string, beforeReplace?: () => Promise<void>): Promise<FilePreview> {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > 1024 * 1024 || bytes.toString('utf8') !== text || bytes.includes(0)) throw new Error('只能保存 1 MB 以内的 UTF-8 文本，且不能包含空字符或无效字符。')
  if (!/^[a-f0-9]{64}$/.test(revision)) throw new Error('文件版本无效，请重新打开。')
  const original = await readSnapshot(cwd, path), before = preview(path, original)
  if (before.kind !== 'text' || !before.saveRevision) throw new Error('该文件不支持编辑。')
  if (revision !== before.saveRevision) throw new Error('文件已被外部修改或替换。草稿已保留，请重新读取磁盘版本后处理。')
  if (saves.has(original.full)) throw new Error('文件正在保存，请稍后重试。')
  saves.add(original.full)
  const temporary = join(dirname(original.full), `.kona-save-${randomUUID()}`)
  let file: Awaited<ReturnType<typeof open>> | undefined, published = false
  try {
    file = await open(temporary, 'wx', 0o600)
    await file.writeFile(bytes)
    if (process.platform !== 'win32') await file.chown(original.meta.uid, original.meta.gid)
    await file.chmod(original.meta.mode & 0o777)
    await file.sync(); await file.close(); file = undefined
    // Recheck after writing the replacement; never truncate the original in place.
    await beforeReplace?.()
    const current = await readSnapshot(cwd, path)
    if (editRevision(current) !== revision || current.full !== original.full) throw new Error('文件已被外部修改或替换。草稿已保留，请重新读取磁盘版本后处理。')
    await rename(temporary, original.full); published = true
    const result = await readSnapshot(cwd, path)
    if (!result.bytes.equals(bytes)) throw new Error('保存已执行，但文件随后又发生变化。请核对磁盘内容，不要重复保存。')
    return preview(path, result)
  } finally { await file?.close(); if (!published) await unlink(temporary).catch(() => {}); saves.delete(original.full) }
}
