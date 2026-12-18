import { t } from './i18n'
import { onBeforeUnmount, onMounted, reactive, ref, type Ref } from 'vue'
import type { ImageFilePreview } from '../../shared/files'
import { MAX_PREVIEW_IMAGE_BYTES, rasterImageMime } from '../../shared/image-actions'
import type { Attachment, AttachmentInput } from '../../shared/protocol'

export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const MAX_TOTAL_ATTACHMENT_BYTES = 30 * 1024 * 1024
export const PASTE_TEXT_AS_FILE_CHARS = 4000
export const PASTE_TEXT_AS_FILE_LINES = 80

export type AttachmentMediaKind = 'image' | 'audio' | 'video' | 'pdf' | 'file'

export interface PastedTextPreview {
  text: string
  lines: number
}

export interface ComposerAttachmentPreview {
  kind: AttachmentMediaKind
  mime: string
  previewUrl?: string
  revoke?: () => void
  imageFile?: ImageFilePreview
  pastedText?: PastedTextPreview
}

const pastedTextByFile = new WeakMap<File, PastedTextPreview>()

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg', 'heic', 'heif', 'ico'])
const RASTER_PREVIEW_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'opus', 'weba'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'])
const BROWSER_PREVIEWABLE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/avif',
  'image/bmp',
])
const MIME_TO_EXTENSION: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
}
const GENERIC_PASTED_NAMES = new Set(['', 'blob', 'image', 'image.png', 'image.jpg', 'image.jpeg', 'image.webp', 'image.gif', 'pasted-image.png'])

const MAX_PREVIEW_CACHE = 80
const previewCache = reactive<Record<string, ComposerAttachmentPreview>>({})
const previewOrder: string[] = []

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : ''
}

export function detectAttachmentMediaKind(name: string, mime = ''): AttachmentMediaKind {
  const normalized = mime.trim().toLowerCase()
  if (normalized.startsWith('image/')) return 'image'
  if (normalized.startsWith('audio/')) return 'audio'
  if (normalized.startsWith('video/')) return 'video'
  if (normalized === 'application/pdf') return 'pdf'
  const ext = fileExtension(name)
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio'
  if (VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (ext === 'pdf') return 'pdf'
  return 'file'
}

export function isRasterPreviewableImage(name: string, mime = ''): boolean {
  const normalized = mime.trim().toLowerCase()
  if (normalized === 'image/png' || normalized === 'image/jpeg' || normalized === 'image/gif' || normalized === 'image/webp') {
    return true
  }
  return RASTER_PREVIEW_EXTENSIONS.has(fileExtension(name))
}

export function isBrowserPreviewableImageMime(mime: string): boolean {
  return BROWSER_PREVIEWABLE_IMAGE_MIMES.has(mime.trim().toLowerCase())
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function attachmentExtensionLabel(name: string, mime = ''): string {
  const ext = fileExtension(name)
  if (ext) return ext.slice(0, 6).toUpperCase()
  const mapped = MIME_TO_EXTENSION[mime.trim().toLowerCase()]
  return mapped ? mapped.toUpperCase() : ''
}

export function getAttachmentPreview(id: string): ComposerAttachmentPreview | undefined {
  return previewCache[id]
}

export function rememberAttachmentPreview(id: string, preview: ComposerAttachmentPreview): void {
  const existing = previewCache[id]
  if (existing && existing !== preview) existing.revoke?.()
  previewCache[id] = preview
  const existingIndex = previewOrder.indexOf(id)
  if (existingIndex >= 0) previewOrder.splice(existingIndex, 1)
  previewOrder.push(id)
  while (previewOrder.length > MAX_PREVIEW_CACHE) {
    const oldest = previewOrder.shift()
    if (!oldest) continue
    previewCache[oldest]?.revoke?.()
    delete previewCache[oldest]
  }
}

export function forgetAttachmentPreview(id: string): void {
  previewCache[id]?.revoke?.()
  delete previewCache[id]
  const index = previewOrder.indexOf(id)
  if (index >= 0) previewOrder.splice(index, 1)
}

export function isImageAttachmentCandidate(attachment: Pick<Attachment, 'id' | 'name' | 'size'>): boolean {
  const cached = previewCache[attachment.id]
  if (cached) return cached.kind === 'image' && Boolean(cached.previewUrl)
  return isRasterPreviewableImage(attachment.name) && attachment.size <= MAX_PREVIEW_IMAGE_BYTES
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function normalizePastedFile(file: File, now = new Date(), index = 0): File {
  const trimmed = file.name.trim()
  const lower = trimmed.toLowerCase()
  if (trimmed && !GENERIC_PASTED_NAMES.has(lower)) return file
  const mime = file.type.trim().toLowerCase()
  const ext = MIME_TO_EXTENSION[mime] ?? (fileExtension(trimmed) || (mime.startsWith('image/') ? 'png' : 'bin'))
  const stamp = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  const suffix = index > 0 ? `-${index + 1}` : ''
  const prefix = mime.startsWith('image/') || ext === 'png' ? 'image' : 'file'
  const name = `${prefix}-${stamp}${suffix}.${ext}`
  return new File([file], name, { type: file.type, lastModified: file.lastModified || now.getTime() })
}

export interface ClipboardItemLike {
  kind: string
  type: string
  getAsFile(): File | null
}

export interface ClipboardDataLike {
  items?: ArrayLike<ClipboardItemLike> | null
  files?: ArrayLike<File> | null
  getData?(format: string): string
}

export interface DropItemLike extends ClipboardItemLike {
  webkitGetAsEntry?: () => { isDirectory?: boolean } | null
}

export interface DataTransferLike {
  types?: ArrayLike<string> | null
  items?: ArrayLike<DropItemLike> | null
  files?: ArrayLike<File> | null
  dropEffect?: string
}

function plainTextMatchesFileNames(plainText: string, files: readonly File[]): boolean {
  const trimmed = plainText.trim()
  if (!trimmed) return true
  const lines = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (lines.length !== files.length) return false
  return lines.every((line, index) => {
    const name = files[index]?.name ?? ''
    return line === name || line.endsWith(`/${name}`) || line.endsWith(`\\${name}`)
  })
}

export function countPastedTextLines(text: string): number {
  if (!text) return 0
  return text.replace(/\r?\n$/, '').split(/\r\n|\r|\n/).length
}

export function shouldAttachPastedText(text: string): boolean {
  if (!text) return false
  return text.length >= PASTE_TEXT_AS_FILE_CHARS || countPastedTextLines(text) >= PASTE_TEXT_AS_FILE_LINES
}

export function createPastedTextFile(text: string, now = new Date()): File {
  const stamp = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  const file = new File([text], `pasted-text-${stamp}.txt`, {
    type: 'text/plain;charset=utf-8',
    lastModified: now.getTime(),
  })
  pastedTextByFile.set(file, { text, lines: countPastedTextLines(text) })
  return file
}

export function extractPasteAttachments(
  clipboardData: ClipboardDataLike | null | undefined,
  now = new Date(),
): { files: File[]; shouldPreventDefault: boolean; pastedText?: boolean } {
  if (!clipboardData) return { files: [], shouldPreventDefault: false }
  const rawFiles: File[] = []
  if (clipboardData.items?.length) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i]
      if (!item || item.kind !== 'file') continue
      const file = item.getAsFile()
      if (file) rawFiles.push(file)
    }
  }
  if (!rawFiles.length && clipboardData.files?.length) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      const file = clipboardData.files[i]
      if (file) rawFiles.push(file)
    }
  }
  const plainText = clipboardData.getData?.('text/plain') ?? ''
  if (!rawFiles.length) {
    if (shouldAttachPastedText(plainText)) {
      const bytes = new TextEncoder().encode(plainText).byteLength
      if (bytes <= MAX_ATTACHMENT_BYTES) {
        return { files: [createPastedTextFile(plainText, now)], shouldPreventDefault: true, pastedText: true }
      }
    }
    return { files: [], shouldPreventDefault: false }
  }
  const shouldPreventDefault = plainTextMatchesFileNames(plainText, rawFiles)
  const files = rawFiles.map((file, index) => normalizePastedFile(file, now, index))
  return { files, shouldPreventDefault }
}

export function hasTransferFiles(dataTransfer: DataTransferLike | null | undefined): boolean {
  const types = dataTransfer?.types
  if (!types?.length) return false
  for (let i = 0; i < types.length; i++) {
    if (types[i] === 'Files') return true
  }
  return false
}

export function extractDroppedFiles(
  dataTransfer: DataTransferLike | null | undefined,
): { files: File[]; skippedDirectories: number } {
  if (!dataTransfer) return { files: [], skippedDirectories: 0 }
  const files: File[] = []
  let skippedDirectories = 0
  if (dataTransfer.items?.length) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i]
      if (!item || item.kind !== 'file') continue
      const entry = item.webkitGetAsEntry?.()
      if (entry?.isDirectory) {
        skippedDirectories++
        continue
      }
      const file = item.getAsFile()
      if (file) files.push(file)
    }
  }
  if (!files.length && !skippedDirectories && dataTransfer.files?.length) {
    for (let i = 0; i < dataTransfer.files.length; i++) {
      const file = dataTransfer.files[i]
      if (file) files.push(file)
    }
  }
  return { files, skippedDirectories }
}

export function validateAttachmentBatch(
  files: readonly Pick<File, 'size'>[],
  existing: readonly Pick<Attachment, 'size'>[],
): void {
  if (files.length + existing.length > MAX_ATTACHMENTS) throw new Error(t('最多添加 {0} 个附件。', { 0: MAX_ATTACHMENTS }))
  if (files.some(file => file.size > MAX_ATTACHMENT_BYTES)) throw new Error(t('每个附件不能超过 10 MB。'))
  const total = [...files, ...existing].reduce((sum, file) => sum + file.size, 0)
  if (total > MAX_TOTAL_ATTACHMENT_BYTES) throw new Error(t('附件总大小不能超过 30 MB。'))
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(new Error(t('无法读取 {0}', { 0: file.name })))
    reader.readAsDataURL(file)
  })
}

async function detectFileRasterMime(file: File): Promise<string | null> {
  try {
    const header = await file.slice(0, 16).arrayBuffer()
    return rasterImageMime(new Uint8Array(header))
  } catch {
    return null
  }
}

export async function importComposerAttachments(
  files: readonly File[],
  existing: readonly Attachment[],
  importFile: (input: AttachmentInput) => Promise<Attachment>,
  onAttached: (attachment: Attachment) => void,
): Promise<void> {
  validateAttachmentBatch(files, existing)
  for (const file of files) {
    const [data, rasterMime] = await Promise.all([readFileBase64(file), detectFileRasterMime(file)])
    const attached = await importFile({ name: file.name, data })
    const effectiveMime = rasterMime ?? file.type.trim().toLowerCase()
    const kind = detectAttachmentMediaKind(attached.name, effectiveMime)
    const pastedText = pastedTextByFile.get(file)
    const preview: ComposerAttachmentPreview = { kind, mime: effectiveMime, ...(pastedText ? { pastedText } : {}) }
    const previewableMime = rasterMime ?? (isBrowserPreviewableImageMime(effectiveMime) ? effectiveMime : null)
    if (kind === 'image' && previewableMime) {
      // Renderer CSP restricts img-src to 'self' and data: (no blob: URLs).
      preview.previewUrl = `data:${previewableMime};base64,${data}`
      if (attached.size <= MAX_PREVIEW_IMAGE_BYTES) {
        preview.imageFile = {
          kind: 'image',
          path: attached.name,
          size: attached.size,
          revision: attached.id,
          mime: previewableMime,
          data,
        }
      }
    }
    rememberAttachmentPreview(attached.id, preview)
    onAttached(attached)
  }
}

export function useComposerMediaDrop(options: {
  disabled: () => boolean
  existingAttachments?: () => readonly Attachment[]
  onAttach: (files: File[]) => Promise<boolean> | void
  onError?: (message: string) => void
}): {
  dragging: Ref<boolean>
  onDragEnter: (event: DragEvent) => void
  onDragOver: (event: DragEvent) => void
  onDragLeave: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
  onPaste: (event: ClipboardEvent) => void
} {
  const dragging = ref(false)
  let dragDepth = 0

  function resetDrag() {
    dragDepth = 0
    dragging.value = false
  }

  function onDragEnter(event: DragEvent) {
    if (options.disabled() || !hasTransferFiles(event.dataTransfer)) return
    event.preventDefault()
    dragDepth++
    dragging.value = true
  }

  function onDragOver(event: DragEvent) {
    if (!hasTransferFiles(event.dataTransfer)) return
    event.preventDefault()
    if (options.disabled()) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
      resetDrag()
      return
    }
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    if (!dragging.value) dragging.value = true
  }

  function onDragLeave(event: DragEvent) {
    if (!dragging.value) return
    dragDepth = Math.max(0, dragDepth - 1)
    if (dragDepth === 0 || (event.relatedTarget === null && event.currentTarget === event.target)) {
      resetDrag()
    }
  }

  function onDrop(event: DragEvent) {
    const hadFiles = hasTransferFiles(event.dataTransfer)
    resetDrag()
    if (!hadFiles) return
    event.preventDefault()
    if (options.disabled()) return
    const { files, skippedDirectories } = extractDroppedFiles(event.dataTransfer)
    if (files.length) {
      void options.onAttach(files)
    } else if (skippedDirectories > 0) {
      options.onError?.(t('暂不支持直接拖入文件夹，请拖入具体文件。'))
    }
  }

  function onPaste(event: ClipboardEvent) {
    if (options.disabled()) return
    const { files, shouldPreventDefault, pastedText } = extractPasteAttachments(event.clipboardData)
    if (!files.length) return
    if (pastedText && options.existingAttachments) {
      try {
        validateAttachmentBatch(files, options.existingAttachments())
      } catch {
        // Fall back to regular textarea paste so user text is never dropped when attachment quota is full.
        return
      }
    }
    if (shouldPreventDefault) event.preventDefault()
    void options.onAttach(files)
  }

  onMounted(() => {
    window.addEventListener('dragend', resetDrag)
    window.addEventListener('blur', resetDrag)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('dragend', resetDrag)
    window.removeEventListener('blur', resetDrag)
  })

  return { dragging, onDragEnter, onDragOver, onDragLeave, onDrop, onPaste }
}
