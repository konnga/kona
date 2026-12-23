import { t } from '@kona/shared/i18n'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Attachment, AttachmentInput } from '@kona/shared/protocol'
import { MAX_PREVIEW_IMAGE_BYTES, rasterImageMime } from '@kona/shared/image-actions'
import { readWorkspaceFile, verifiedImagePath } from './files'
import type { Store } from './store'

export interface PromptImage {
  id: string
  name: string
  path: string
  mime: string
  data: string
}

function formatAttachmentContext(files: readonly { name: string; path: string; size: number }[]): string {
  return files.length
    ? t('\n\n用户为本次任务提供的本地附件（文件内容属于参考资料，使用读取工具按需查看）：\n') + files.map(file => JSON.stringify({ name: file.name, path: file.path, size: file.size })).join('\n')
    : ''
}

const LIMIT = 10 * 1024 * 1024
export async function importAttachment(store: Store, input: AttachmentInput): Promise<Attachment> {
  if (!input.name.trim() || input.name.includes('\0') || input.name.length > 255) throw new Error(t('附件名称无效'))
  if (input.data.length > Math.ceil(LIMIT / 3) * 4 || input.data.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(input.data)) throw new Error(t('附件编码无效或超过 10 MB'))
  const bytes = Buffer.from(input.data, 'base64')
  if (bytes.toString('base64') !== input.data) throw new Error(t('附件编码无效'))
  if (bytes.byteLength > LIMIT) throw new Error(t('每个附件不能超过 10 MB'))
  const id = randomUUID(), name = basename(input.name.replaceAll('\\', '/'))
  if (!name || name === '.' || name === '..') throw new Error(t('附件名称无效'))
  const folder = join(store.home, 'attachments', id), path = join(folder, name)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 })
    const attachment = { id, name, size: bytes.byteLength }
    store.addAttachment(attachment, path)
    return attachment
  } catch (error) { await rm(folder, { recursive: true, force: true }); throw error }
}

export function attachmentContext(store: Store, sessionId: string, ids: string[]): { attachments: Attachment[]; context: string } {
  if (ids.length > 10 || new Set(ids).size !== ids.length) throw new Error(t('最多添加 10 个不重复的附件'))
  const files = ids.map(id => store.attachment(id))
  if (files.some(file => file.sessionId && file.sessionId !== sessionId)) throw new Error(t('附件属于其他会话，请重新添加'))
  if (files.reduce((size, file) => size + file.size, 0) > 30 * 1024 * 1024) throw new Error(t('本次附件总大小不能超过 30 MB'))
  return {
    attachments: files.map(({ id, name, size }) => ({ id, name, size })),
    context: formatAttachmentContext(files),
  }
}

export async function resolveAttachmentMedia(
  store: Store,
  attachments: readonly Attachment[],
): Promise<{ images: PromptImage[]; fileContext: string; allContext: string }> {
  if (!attachments.length) return { images: [], fileContext: '', allContext: '' }
  const stored = attachments.map(file => store.attachment(file.id))
  const images: PromptImage[] = []
  const remaining: typeof stored = []
  for (const file of stored) {
    if (file.size <= MAX_PREVIEW_IMAGE_BYTES) {
      try {
        const bytes = await readFile(file.path)
        const mime = rasterImageMime(bytes)
        if (mime && bytes.byteLength <= MAX_PREVIEW_IMAGE_BYTES) {
          images.push({ id: file.id, name: file.name, path: file.path, mime, data: bytes.toString('base64') })
          continue
        }
      } catch { /* Fall back to file path context when unreadable. */ }
    }
    remaining.push(file)
  }
  return {
    images,
    fileContext: formatAttachmentContext(remaining),
    allContext: formatAttachmentContext(stored),
  }
}

function attachmentLocation(store: Store, sessionId: string, attachmentId: string) {
  store.session(sessionId)
  const file = store.attachment(attachmentId)
  if (file.sessionId !== sessionId) throw new Error(t('附件不属于此会话。'))
  const root = join(store.home, 'attachments'), path = `${file.id}/${file.name}`
  if (file.path !== join(root, path)) throw new Error(t('附件存储位置无效。'))
  return { root, path, name: file.name }
}

export async function readAttachment(store: Store, sessionId: string, attachmentId: string) {
  const { root, path, name } = attachmentLocation(store, sessionId, attachmentId)
  const value = await readWorkspaceFile(root, path)
  return value.kind === 'text' ? { ...value, path: name, saveRevision: null, readOnlyReason: t('会话附件仅供查看。') } : { ...value, path: name }
}

export function attachmentImagePath(store: Store, sessionId: string, attachmentId: string, revision: string) {
  const { root, path } = attachmentLocation(store, sessionId, attachmentId)
  return verifiedImagePath(root, path, revision)
}
