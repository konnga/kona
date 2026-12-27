import { t } from '@kona/shared/i18n'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, open, opendir, realpath, rename, unlink } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import type { DirectoryListing, FileEntry, FilePreview, FileSearch, TextSearchFileResult, TextSearchMatch, TextSearchOptions, TextSearchResult } from '@kona/shared/files'
import { isSvgText, MAX_PREVIEW_IMAGE_BYTES, previewImageMime } from '@kona/shared/image-actions'

async function resolvePath(cwd: string, path: string, directory = false) {
  if (path.length > 4096 || path.includes('\0') || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.split('/').some(part => part === '..' || part === '.' || part.toLowerCase() === '.git' || (part === '' && path !== '')) || (process.platform === 'win32' && path.includes('\\')) || (!directory && !path)) throw new Error(t('文件路径无效。'))
  const root = await realpath(cwd)
  let full = root
  for (const part of path ? path.split('/') : []) {
    full = join(full, part)
    const meta = await lstat(full)
    if (meta.isSymbolicLink()) throw new Error(t('暂不跟随软链接，请在原编辑器中查看。'))
  }
  const canonical = await realpath(full), rel = relative(root, canonical)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error(t('文件位于工作目录之外。'))
  return { root, full: canonical, meta: await lstat(canonical) }
}
export async function listFiles(cwd: string, path: string, hidden: boolean): Promise<DirectoryListing> {
  const before = await resolvePath(cwd, path, true)
  if (!before.meta.isDirectory()) throw new Error(t('请选择目录。'))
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
  if (before.full !== after.full || before.meta.ino !== after.meta.ino || before.meta.dev !== after.meta.dev || before.meta.mtimeMs !== after.meta.mtimeMs) throw new Error(t('目录已变化，请刷新后重试。'))
  entries.sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name))
  return { path, entries, truncated }
}
// Bounded filename search; every directory uses the same containment/symlink checks as the explorer.
export async function searchFiles(cwd: string, query: string): Promise<FileSearch> {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle || needle.length > 256 || needle.includes('\0')) throw new Error(t('请输入 1–256 字符的文件名。'))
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
  if (!meta.isFile() || meta.size > maximum) throw new Error(t('仅支持普通文件，文件大小不能超过 {0} MB。', { 0: maximum / 1024 / 1024 }))
  const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  let bytes: Buffer
  try {
    const opened = await file.stat()
    if (!opened.isFile() || opened.ino !== meta.ino || opened.dev !== meta.dev) throw new Error(t('文件已替换，请刷新后重试。'))
    const chunks: Buffer[] = []; let length = 0
    for (;;) {
      const chunk = Buffer.alloc(Math.min(65536, maximum + 1 - length)), result = await file.read(chunk)
      if (!result.bytesRead) break
      length += result.bytesRead
      if (length > maximum) throw new Error(t('文件超过读取上限。'))
      chunks.push(chunk.subarray(0, result.bytesRead))
    }
    bytes = Buffer.concat(chunks)
    const after = await file.stat(), current = await resolvePath(cwd, path)
    if (current.full !== full || current.meta.ino !== meta.ino || current.meta.dev !== meta.dev || current.meta.mtimeMs !== meta.mtimeMs || current.meta.ctimeMs !== meta.ctimeMs || bytes.length !== meta.size || after.mtimeMs !== meta.mtimeMs || after.ctimeMs !== meta.ctimeMs) throw new Error(t('文件正在变化，请刷新后重试。'))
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
  if (bytes.length > 1024 * 1024) return { ...base, kind: 'unsupported', reason: t('文本超过 1 MB，请在原编辑器中查看。') }
  if (bytes.includes(0) || !Buffer.from(text).equals(bytes)) return { ...base, kind: 'unsupported', reason: t('此文件不是可预览的 UTF-8 文本或图片。') }
  const withoutCRLF = text.replaceAll('\r\n', '')
  const readOnlyReason = meta.nlink > 1 ? t('硬链接文件仅支持查看。') : !(meta.mode & 0o222) ? t('文件为只读权限。') : meta.mode & 0o7000 ? t('包含特殊权限的文件仅支持查看。') : typeof process.getuid === 'function' && meta.uid !== process.getuid() ? t('其他用户拥有的文件仅支持查看。') : withoutCRLF.includes('\r') || (text.includes('\r\n') && withoutCRLF.includes('\n')) ? t('混合换行格式仅支持查看，请在原编辑器中处理。') : null
  return { ...base, kind: 'text', text, saveRevision: readOnlyReason ? null : editRevision(value), readOnlyReason }
}
export async function readWorkspaceFile(cwd: string, path: string): Promise<FilePreview> { return preview(path, await readSnapshot(cwd, path)) }

export async function verifiedImagePath(cwd: string, path: string, revision: string): Promise<string> {
  const { full, bytes } = await readSnapshot(cwd, path, MAX_PREVIEW_IMAGE_BYTES)
  const isImage = !!previewImageMime(bytes) || (/\.svg$/i.test(path) && !bytes.includes(0) && isSvgText(bytes.toString('utf8')))
  if (!isImage || digest(bytes) !== revision) throw new Error(t('图片文件已变化，请重新打开图片。'))
  return full
}

/** One explicitly linked local image outside the workspace. Only a path already verified against its conversation record reaches here. */
export async function readLinkedImage(path: string): Promise<FilePreview> {
  if (!isAbsolute(path)) throw new Error(t('文件路径无效。'))
  const value = preview(basename(path), await readSnapshot(dirname(path), basename(path)))
  if (value.kind !== 'image') throw new Error(t('链接指向的文件不是可预览的图片。'))
  return value
}
export async function linkedImagePath(path: string, revision: string): Promise<string> {
  if (!isAbsolute(path)) throw new Error(t('文件路径无效。'))
  const { full, bytes } = await readSnapshot(dirname(path), basename(path), MAX_PREVIEW_IMAGE_BYTES)
  if (!previewImageMime(bytes) || digest(bytes) !== revision) throw new Error(t('图片文件已变化，请重新打开图片。'))
  return full
}

export async function workspaceFileSnapshot(cwd: string, path: string) {
  const value = await readSnapshot(cwd, path, 32 * 1024 * 1024)
  if (value.meta.nlink !== 1) throw new Error(t('硬链接文件不自动保存结果快照。'))
  return { version: { path, hash: digest(value.bytes), size: value.bytes.length, mode: value.meta.mode & 0o777 }, bytes: value.bytes }
}
export function artifactPreview(path: string, bytes: Buffer): FilePreview {
  const base = { path, size: bytes.length, revision: digest(bytes) }, mime = previewImageMime(bytes)
  if (mime && bytes.length > MAX_PREVIEW_IMAGE_BYTES) return { ...base, kind: 'unsupported', reason: t('图片超过预览上限，快照可保存为副本。') }
  if (mime) return { ...base, kind: 'image', mime, data: bytes.toString('base64') }
  const text = bytes.toString('utf8')
  if (bytes.length > 1024 * 1024 || bytes.includes(0) || !Buffer.from(text).equals(bytes)) return { ...base, kind: 'unsupported', reason: t('此快照为二进制文件或超过文本预览上限。') }
  return { ...base, kind: 'text', text, saveRevision: null, readOnlyReason: t('执行结束时保存的文件快照，仅供查看。') }
}

const saves = new Set<string>()
export async function saveWorkspaceFile(cwd: string, path: string, revision: string, text: string, beforeReplace?: () => Promise<void>): Promise<FilePreview> {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > 1024 * 1024 || bytes.toString('utf8') !== text || bytes.includes(0)) throw new Error(t('只能保存 1 MB 以内的 UTF-8 文本，且不能包含空字符或无效字符。'))
  if (!/^[a-f0-9]{64}$/.test(revision)) throw new Error(t('文件版本无效，请重新打开。'))
  const original = await readSnapshot(cwd, path), before = preview(path, original)
  if (before.kind !== 'text' || !before.saveRevision) throw new Error(t('该文件不支持编辑。'))
  if (revision !== before.saveRevision) throw new Error(t('文件已被外部修改或替换。草稿已保留，请重新读取磁盘版本后处理。'))
  if (saves.has(original.full)) throw new Error(t('文件正在保存，请稍后重试。'))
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
    if (editRevision(current) !== revision || current.full !== original.full) throw new Error(t('文件已被外部修改或替换。草稿已保留，请重新读取磁盘版本后处理。'))
    await rename(temporary, original.full); published = true
    const result = await readSnapshot(cwd, path)
    if (!result.bytes.equals(bytes)) throw new Error(t('保存已执行，但文件随后又发生变化。请核对磁盘内容，不要重复保存。'))
    return preview(path, result)
  } finally { await file?.close(); if (!published) await unlink(temporary).catch(() => {}); saves.delete(original.full) }
}

const INVALID_ENTRY_NAME = process.platform === 'win32' ? /[<>:"/\\|?*\x00-\x1f\x7f]/ : /[/\\\x00-\x1f\x7f]/

function validateEntryName(name: string): string {
  if (!name || name.length > 255 || name !== name.trim()) throw new Error(t('请输入 1–255 个字符的有效名称。'))
  if (name === '.' || name === '..' || name.toLowerCase() === '.git' || name.startsWith('.kona-save-')) throw new Error(t('该名称为保留名称，请换一个名称。'))
  if (INVALID_ENTRY_NAME.test(name) || (process.platform === 'win32' && /[ .]$/.test(name))) throw new Error(t('名称包含不支持的字符。'))
  return name
}

export async function createWorkspaceEntry(cwd: string, parentPath: string, name: string, kind: 'file' | 'directory'): Promise<FileEntry> {
  const validName = validateEntryName(name)
  const parent = await resolvePath(cwd, parentPath, true)
  if (!parent.meta.isDirectory()) throw new Error(t('目标路径不是目录。'))
  const target = join(parent.full, validName)
  const rel = relative(parent.root, target)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error(t('文件位于工作目录之外。'))
  try {
    if (kind === 'directory') {
      await mkdir(target)
    } else {
      const handle = await open(target, 'wx', 0o644)
      await handle.close()
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(t('同名文件或文件夹已存在。'))
    throw error
  }
  return { name: validName, path: parentPath ? `${parentPath}/${validName}` : validName, kind }
}

export async function renameWorkspaceEntry(cwd: string, path: string, newName: string): Promise<FileEntry> {
  const validName = validateEntryName(newName)
  const source = await resolvePath(cwd, path, false)
  const slash = path.lastIndexOf('/')
  const parentPath = slash >= 0 ? path.slice(0, slash) : ''
  const oldName = slash >= 0 ? path.slice(slash + 1) : path
  if (oldName === validName) throw new Error(t('新名称与原名称相同。'))
  const target = join(dirname(source.full), validName)
  const rel = relative(source.root, target)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error(t('文件位于工作目录之外。'))
  let existing: Awaited<ReturnType<typeof lstat>> | null = null
  try {
    existing = await lstat(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const sameInode = existing !== null && existing.ino === source.meta.ino && existing.dev === source.meta.dev
  if (existing && !sameInode) throw new Error(t('同名文件或文件夹已存在。'))
  await rename(source.full, target)
  const kind: FileEntry['kind'] = source.meta.isDirectory() ? 'directory' : source.meta.isFile() ? 'file' : 'other'
  return { name: validName, path: parentPath ? `${parentPath}/${validName}` : validName, kind }
}

const MAX_COPY_ENTRIES = 5000
const MAX_COPY_BYTES = 256 * 1024 * 1024

function splitCopyName(name: string, isDirectory: boolean): { stem: string; ext: string; startIndex: number } {
  let base = name
  let ext = ''
  if (!isDirectory) {
    const dot = name.lastIndexOf('.')
    if (dot > 0) {
      base = name.slice(0, dot)
      ext = name.slice(dot)
    }
  }
  const match = /^(.*) copy(?: (\d+))?$/.exec(base)
  if (match && match[1]) {
    const parsed = match[2] ? Number(match[2]) : 1
    return {
      stem: match[1],
      ext,
      startIndex: Number.isSafeInteger(parsed) && parsed >= 1 ? parsed + 1 : 2,
    }
  }
  return { stem: base, ext, startIndex: 1 }
}

async function existsAt(fullPath: string): Promise<boolean> {
  try {
    await lstat(fullPath)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function pickCopyTargetName(parentFull: string, name: string, isDirectory: boolean): Promise<string> {
  if (!(await existsAt(join(parentFull, name)))) return name
  const { stem, ext, startIndex } = splitCopyName(name, isDirectory)
  for (let offset = 0; offset < 1000; offset++) {
    const index = startIndex + offset
    const suffix = index === 1 ? ' copy' : ` copy ${index}`
    const maxStem = Math.max(1, 255 - suffix.length - ext.length)
    const candidate = `${stem.slice(0, maxStem)}${suffix}${ext}`
    if (!(await existsAt(join(parentFull, candidate)))) return candidate
  }
  throw new Error(t('目标目录中同名副本过多，请手动重命名后再复制。'))
}

async function copyTreeBounded(srcFull: string, destFull: string, budget: { entries: number; bytes: number }): Promise<void> {
  const meta = await lstat(srcFull)
  if (meta.isSymbolicLink()) throw new Error(t('暂不跟随软链接，请在原编辑器中查看。'))
  if (++budget.entries > MAX_COPY_ENTRIES) throw new Error(t('复制内容超过 5000 项，请在系统文件管理器中处理。'))
  if (meta.isFile()) {
    budget.bytes += meta.size
    if (budget.bytes > MAX_COPY_BYTES) throw new Error(t('复制内容超过 256 MB，请在系统文件管理器中处理。'))
    await copyFile(srcFull, destFull, constants.COPYFILE_EXCL)
    return
  }
  if (!meta.isDirectory()) throw new Error(t('仅支持复制普通文件或文件夹。'))
  await mkdir(destFull)
  const dir = await opendir(srcFull)
  try {
    for await (const entry of dir) {
      if (entry.name.toLowerCase() === '.git' || entry.name.startsWith('.kona-save-')) continue
      await copyTreeBounded(join(srcFull, entry.name), join(destFull, entry.name), budget)
    }
  } finally {
    await dir.close().catch(() => {})
  }
}

export async function copyWorkspaceEntry(cwd: string, sourcePath: string, targetParentPath: string): Promise<FileEntry> {
  const source = await resolvePath(cwd, sourcePath, false)
  if (!source.meta.isFile() && !source.meta.isDirectory()) throw new Error(t('仅支持复制普通文件或文件夹。'))
  const parent = await resolvePath(cwd, targetParentPath, true)
  if (!parent.meta.isDirectory()) throw new Error(t('目标路径不是目录。'))
  if (source.meta.isDirectory()) {
    const relToSource = relative(source.full, parent.full)
    if (relToSource === '' || (!relToSource.startsWith('..') && !isAbsolute(relToSource))) {
      throw new Error(t('不能将文件夹复制到其自身或子目录中。'))
    }
  }
  const slash = sourcePath.lastIndexOf('/')
  const sourceName = validateEntryName(slash >= 0 ? sourcePath.slice(slash + 1) : sourcePath)
  const targetName = validateEntryName(await pickCopyTargetName(parent.full, sourceName, source.meta.isDirectory()))
  const dest = join(parent.full, targetName)
  const rel = relative(parent.root, dest)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error(t('文件位于工作目录之外。'))
  await copyTreeBounded(source.full, dest, { entries: 0, bytes: 0 })
  const kind: FileEntry['kind'] = source.meta.isDirectory() ? 'directory' : 'file'
  return { name: targetName, path: targetParentPath ? `${targetParentPath}/${targetName}` : targetName, kind }
}

export async function moveWorkspaceEntry(cwd: string, sourcePath: string, targetParentPath: string): Promise<FileEntry> {
  const source = await resolvePath(cwd, sourcePath, false)
  if (source.full === source.root) throw new Error(t('不能移动工作区根目录。'))
  const parent = await resolvePath(cwd, targetParentPath, true)
  if (!parent.meta.isDirectory()) throw new Error(t('目标路径不是目录。'))
  if (source.meta.isDirectory()) {
    const relToSource = relative(source.full, parent.full)
    if (relToSource === '' || (!relToSource.startsWith('..') && !isAbsolute(relToSource))) {
      throw new Error(t('不能将文件夹移动到其自身或子目录中。'))
    }
  }
  const slash = sourcePath.lastIndexOf('/')
  const sourceName = validateEntryName(slash >= 0 ? sourcePath.slice(slash + 1) : sourcePath)
  const kind: FileEntry['kind'] = source.meta.isDirectory() ? 'directory' : source.meta.isFile() ? 'file' : 'other'
  if (dirname(source.full) === parent.full) {
    return { name: sourceName, path: sourcePath, kind }
  }
  const dest = join(parent.full, sourceName)
  const rel = relative(source.root, dest)
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) throw new Error(t('文件位于工作目录之外。'))
  if (await existsAt(dest)) throw new Error(t('同名文件或文件夹已存在。'))
  await rename(source.full, dest)
  return { name: sourceName, path: targetParentPath ? `${targetParentPath}/${sourceName}` : sourceName, kind }
}

export async function resolveWorkspaceRevealPath(cwd: string, path: string): Promise<string> {
  if (!path) return (await resolvePath(cwd, '', true)).full
  if (path.length > 4096 || path.includes('\0') || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.split('/').some(part => part === '..' || part === '.' || part.toLowerCase() === '.git' || part === '') || (process.platform === 'win32' && path.includes('\\'))) {
    throw new Error(t('文件路径无效。'))
  }
  const slash = path.lastIndexOf('/')
  const parentPath = slash >= 0 ? path.slice(0, slash) : ''
  const leaf = slash >= 0 ? path.slice(slash + 1) : path
  const parent = await resolvePath(cwd, parentPath, true)
  const target = join(parent.full, leaf)
  await lstat(target)
  return target
}

export async function resolveWorkspaceDeletePath(cwd: string, path: string): Promise<string> {
  const target = await resolvePath(cwd, path, false)
  if (target.full === target.root) throw new Error(t('不能删除工作区根目录。'))
  return target.full
}

const SKIPPED_SEARCH_DIRS = new Set([
  '.git', 'node_modules', 'vendor', 'dist', 'out', 'build', '.next', '.nuxt', '.svelte-kit',
  '.turbo', '.cache', '.output', 'coverage', 'target', '__pycache__', '.venv', 'venv', '.idea',
])

const MAX_SEARCH_FILE_BYTES = 1024 * 1024
const MAX_SEARCH_MATCHES_PER_FILE = 100
const MAX_SEARCH_LINE_PREVIEW = 240

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildSearchPattern(query: string, options: TextSearchOptions = {}): RegExp {
  if (!query || query.length > 512 || query.includes('\0')) throw new Error(t('请输入 1–512 字符的搜索内容。'))
  const raw = options.regex ? query : escapeRegExp(query)
  const source = options.wholeWord ? `\\b(?:${raw})\\b` : raw
  const flags = options.caseSensitive ? 'gu' : 'giu'
  try {
    return new RegExp(source, flags)
  } catch (error) {
    throw new Error(t('正则表达式无效：{0}', { 0: error instanceof Error ? error.message : String(error) }))
  }
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '')
  let regex = ''
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]!
    if (ch === '*') {
      if (normalized[i + 1] === '*') {
        if (normalized[i + 2] === '/') { regex += '(?:.*/)?'; i += 2 }
        else { regex += '.*'; i += 1 }
      } else {
        regex += '[^/]*'
      }
    } else if (ch === '?') {
      regex += '[^/]'
    } else {
      regex += escapeRegExp(ch)
    }
  }
  const hasSlash = normalized.includes('/')
  const hasWildcard = /[*?]/.test(normalized)
  if (!hasSlash && !hasWildcard) {
    // Plain folder or filename segment (e.g. "src", "dist", "foo.ts")
    return new RegExp(`(?:^|/)${regex}(?:/|$)`, 'i')
  }
  if (!hasSlash) {
    // Basename glob (e.g. "*.ts", "*.test.*")
    return new RegExp(`(?:^|/)${regex}$`, 'i')
  }
  if (!hasWildcard) {
    // Directory or exact relative path prefix (e.g. "packages/ui")
    return new RegExp(`^${regex}(?:/|$)`, 'i')
  }
  return new RegExp(`^${regex}$`, 'i')
}

function compilePathFilters(spec?: string): RegExp[] {
  if (!spec?.trim()) return []
  return spec.split(/[\n,]/).map(item => item.trim()).filter(Boolean).slice(0, 32).map(globToRegExp)
}

function matchesFilters(path: string, include: readonly RegExp[], exclude: readonly RegExp[]): boolean {
  if (include.length && !include.some(re => re.test(path))) return false
  if (exclude.length && exclude.some(re => re.test(path))) return false
  return true
}

function formatMatchPreview(lineText: string, colStart: number, colEnd: number): { text: string; matchStart: number; matchEnd: number } {
  const leading = lineText.length - lineText.trimStart().length
  const trimmed = lineText.slice(leading)
  let start = Math.max(0, colStart - leading)
  let end = Math.max(start, colEnd - leading)
  if (trimmed.length <= MAX_SEARCH_LINE_PREVIEW) {
    return { text: trimmed, matchStart: start, matchEnd: Math.min(trimmed.length, end) }
  }
  const contextBefore = 48
  const windowStart = Math.max(0, start - contextBefore)
  const windowEnd = Math.min(trimmed.length, windowStart + MAX_SEARCH_LINE_PREVIEW)
  const prefix = windowStart > 0 ? '…' : ''
  const suffix = windowEnd < trimmed.length ? '…' : ''
  const text = `${prefix}${trimmed.slice(windowStart, windowEnd)}${suffix}`
  const offset = prefix.length
  return {
    text,
    matchStart: Math.max(0, start - windowStart) + offset,
    matchEnd: Math.min(windowEnd - windowStart, end - windowStart) + offset,
  }
}

function findLineMatches(text: string, pattern: RegExp, maxMatches: number): { matches: TextSearchMatch[]; total: number; truncated: boolean } {
  const lines = text.split(/\r?\n/)
  const matches: TextSearchMatch[] = []
  let total = 0
  let truncated = false
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]!
    pattern.lastIndex = 0
    let hit: RegExpExecArray | null
    while ((hit = pattern.exec(rawLine)) !== null) {
      const matched = hit[0]
      if (!matched.length) {
        pattern.lastIndex++
        if (pattern.lastIndex > rawLine.length) break
        continue
      }
      total++
      if (matches.length < maxMatches) {
        const colStart = hit.index
        const colEnd = colStart + matched.length
        const preview = formatMatchPreview(rawLine, colStart, colEnd)
        matches.push({
          line: i + 1,
          column: colStart + 1,
          endColumn: colEnd + 1,
          text: preview.text,
          matchStart: preview.matchStart,
          matchEnd: preview.matchEnd,
        })
      } else {
        truncated = true
      }
    }
  }
  return { matches, total, truncated }
}

async function readUtf8TextFile(full: string): Promise<string | null> {
  let file: Awaited<ReturnType<typeof open>> | undefined
  try {
    file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    const info = await file.stat()
    if (!info.isFile() || info.size === 0 || info.size > MAX_SEARCH_FILE_BYTES) return null
    const buffer = Buffer.allocUnsafe(info.size)
    let offset = 0
    while (offset < info.size) {
      const chunk = await file.read(buffer, offset, info.size - offset, offset)
      if (!chunk.bytesRead) break
      offset += chunk.bytesRead
    }
    const bytes = offset === info.size ? buffer : buffer.subarray(0, offset)
    if (bytes.includes(0)) return null
    return bytes.toString('utf8')
  } catch {
    return null
  } finally {
    await file?.close().catch(() => {})
  }
}

export async function searchWorkspaceText(cwd: string, query: string, options: TextSearchOptions = {}): Promise<TextSearchResult> {
  const pattern = buildSearchPattern(query, options)
  const includeFilters = compilePathFilters(options.include)
  const excludeFilters = compilePathFilters(options.exclude)
  const maxMatches = Math.max(20, Math.min(2000, options.maxMatches ?? 500))
  const rootInfo = await resolvePath(cwd, '', true)
  if (!rootInfo.meta.isDirectory()) throw new Error(t('工作目录不存在。'))

  const root = rootInfo.full
  const queue: Array<{ rel: string; full: string }> = [{ rel: '', full: root }]
  const files: TextSearchFileResult[] = []
  let totalMatches = 0
  let scannedFiles = 0
  let scannedDirs = 0
  let truncated = false
  const deadline = Date.now() + 4000

  while (queue.length && totalMatches < maxMatches && scannedFiles < 8000 && scannedDirs < 1500 && Date.now() < deadline) {
    const dir = queue.shift()!
    scannedDirs++
    let entries: Array<{ name: string; rel: string; full: string; isDir: boolean; isFile: boolean }> = []
    let handle: Awaited<ReturnType<typeof opendir>> | undefined
    try {
      handle = await opendir(dir.full)
      for await (const entry of handle) {
        const name = entry.name
        if (name.startsWith('.kona-save-')) continue
        if (entry.isSymbolicLink()) continue
        const rel = dir.rel ? `${dir.rel}/${name}` : name
        const isDir = entry.isDirectory()
        const isFile = entry.isFile()
        if (isDir) {
          if (SKIPPED_SEARCH_DIRS.has(name.toLowerCase())) continue
          if (excludeFilters.length && excludeFilters.some(re => re.test(rel) || re.test(`${rel}/`))) continue
          entries.push({ name, rel, full: join(dir.full, name), isDir: true, isFile: false })
        } else if (isFile) {
          entries.push({ name, rel, full: join(dir.full, name), isDir: false, isFile: true })
        }
      }
    } catch {
      continue
    } finally {
      await handle?.close().catch(() => {})
    }

    entries.sort((a, b) => Number(a.isDir) - Number(b.isDir) || a.name.localeCompare(b.name))

    const batchFiles: Array<{ rel: string; full: string }> = []
    for (const item of entries) {
      if (item.isDir) {
        queue.push({ rel: item.rel, full: item.full })
      } else if (item.isFile) {
        if (!matchesFilters(item.rel, includeFilters, excludeFilters)) continue
        batchFiles.push({ rel: item.rel, full: item.full })
      }
    }

    for (let i = 0; i < batchFiles.length; i += 12) {
      if (totalMatches >= maxMatches || scannedFiles >= 8000 || Date.now() >= deadline) {
        truncated = true
        break
      }
      const slice = batchFiles.slice(i, i + 12)
      const contents = await Promise.all(slice.map(async item => ({ item, text: await readUtf8TextFile(item.full) })))
      for (const { item, text } of contents) {
        scannedFiles++
        if (!text) continue
        const remaining = maxMatches - totalMatches
        if (remaining <= 0) { truncated = true; break }
        const perFileLimit = Math.min(MAX_SEARCH_MATCHES_PER_FILE, remaining)
        const found = findLineMatches(text, pattern, perFileLimit)
        if (!found.matches.length) continue
        files.push({ path: item.rel, matches: found.matches, totalMatches: found.total })
        totalMatches += found.matches.length
        if (found.truncated) truncated = true
      }
    }
  }

  if (queue.length > 0 && (totalMatches >= maxMatches || scannedFiles >= 8000 || scannedDirs >= 1500 || Date.now() >= deadline)) {
    truncated = true
  }

  files.sort((a, b) => a.path.localeCompare(b.path))
  return {
    files,
    totalFiles: files.length,
    totalMatches: files.reduce((sum, file) => sum + file.totalMatches, 0),
    truncated,
  }
}
