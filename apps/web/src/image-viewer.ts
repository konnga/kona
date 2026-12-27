import { t } from './i18n'
import type { InjectionKey, Ref } from 'vue'
import type { ImageFilePreview } from '@kona/shared/files'
import type { ImageLocation } from '@kona/shared/image-actions'

export interface ViewerImage {
  id: number | string
  alt: string
  file: ImageFilePreview
  location?: ImageLocation
}

export const imageViewerActionsKey: InjectionKey<{
  canAddToChat: Readonly<Ref<boolean>>
  openTab(image: ViewerImage): () => void
  addToChat(image: ViewerImage): Promise<() => void>
}> = Symbol('image-viewer-actions')

const MAX_OBJECT_URLS = 128
const objectUrlCache = new Map<string, string>()

const MAX_CACHED_IMAGES = 120
const viewerImageCache = new Map<string, ViewerImage>()
const viewerImagePending = new Map<string, Promise<ViewerImage | null>>()

export const nativeImageCacheKey = (projectId: string, agentId: string, nativeId: string, turnId: string, itemId: string, index: number) =>
  `native\0${projectId}\0${agentId}\0${nativeId}\0${turnId}\0${itemId}\0${index}`
export const attachmentImageCacheKey = (sessionId: string, attachmentId: string) =>
  `attachment\0${sessionId}\0${attachmentId}`
export const workspaceImageCacheKey = (sessionId: string, path: string) =>
  `workspace\0${sessionId}\0${path}`
export const linkedImageCacheKey = (sessionId: string, itemId: string, href: string) =>
  `linked\0${sessionId}\0${itemId}\0${href}`

export function getCachedViewerImage(key: string): ViewerImage | undefined {
  const hit = viewerImageCache.get(key)
  if (!hit) return undefined
  viewerImageCache.delete(key)
  viewerImageCache.set(key, hit)
  return hit
}

export function setCachedViewerImage(key: string, image: ViewerImage): ViewerImage {
  viewerImageCache.delete(key)
  viewerImageCache.set(key, image)
  while (viewerImageCache.size > MAX_CACHED_IMAGES) {
    const oldest = viewerImageCache.keys().next().value
    if (oldest === undefined) break
    viewerImageCache.delete(oldest)
  }
  return image
}

export function invalidateCachedViewerImage(key: string): void {
  viewerImageCache.delete(key)
}

export function clearViewerImageCache(): void {
  viewerImageCache.clear()
  viewerImagePending.clear()
}

export function loadCachedViewerImage(
  key: string,
  loader: () => Promise<ViewerImage | null>,
  force = false,
): Promise<ViewerImage | null> {
  if (force) {
    viewerImageCache.delete(key)
  } else {
    const cached = getCachedViewerImage(key)
    if (cached) return Promise.resolve(cached)
    const inflight = viewerImagePending.get(key)
    if (inflight) return inflight
  }
  let raw: Promise<ViewerImage | null>
  try {
    raw = Promise.resolve(loader())
  } catch (cause) {
    return Promise.reject(cause)
  }
  const task = raw
    .then(image => {
      if (image && (!viewerImagePending.has(key) || viewerImagePending.get(key) === task)) {
        setCachedViewerImage(key, image)
      }
      return image
    })
    .finally(() => {
      if (viewerImagePending.get(key) === task) viewerImagePending.delete(key)
    })
  viewerImagePending.set(key, task)
  return task
}

function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export function imageSource(file: ImageFilePreview): string {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof atob !== 'function') {
    return 'data:' + file.mime + ';base64,' + file.data
  }
  const key = `${file.mime}:${file.revision}:${file.size}:${file.path}`
  const cached = objectUrlCache.get(key)
  if (cached) {
    objectUrlCache.delete(key)
    objectUrlCache.set(key, cached)
    return cached
  }
  try {
    const url = URL.createObjectURL(base64ToBlob(file.data, file.mime))
    objectUrlCache.set(key, url)
    while (objectUrlCache.size > MAX_OBJECT_URLS) {
      const oldest = objectUrlCache.entries().next().value
      if (!oldest) break
      objectUrlCache.delete(oldest[0])
      URL.revokeObjectURL(oldest[1])
    }
    return url
  } catch {
    return 'data:' + file.mime + ';base64,' + file.data
  }
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary)
}

export function svgPreviewFile(path: string, text: string, revision: string): ImageFilePreview {
  const data = utf8ToBase64(text)
  return { kind: 'image', path, size: text.length, revision, mime: 'image/svg+xml', data }
}

const CHAT_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
export function isChatAttachableImage(mime: string): boolean {
  return CHAT_IMAGE_MIMES.has(mime)
}

export function imageName(file: ImageFilePreview): string {
  const name = file.path.split(/[\\/]/).at(-1)?.replace(/[<>:"|?*\x00-\x1f\x7f]/g, '-').trim().replace(/[. ]+$/, '') || t('图片')
  const extension = file.mime === 'image/jpeg' ? 'jpg'
    : file.mime === 'image/x-icon' ? 'ico'
    : file.mime === 'image/svg+xml' ? 'svg'
    : file.mime.split('/')[1] ?? 'png'
  if (name.toLowerCase().endsWith('.' + extension) || extension === 'jpg' && /\.jpeg$/i.test(name)) return name
  return name.slice(0, 250) + '.' + extension
}

export function imageFile(file: ImageFilePreview): File {
  const bytes = Uint8Array.from(atob(file.data), character => character.charCodeAt(0))
  return new File([bytes], imageName(file), { type: file.mime })
}

export async function copyImage(file: ImageFilePreview): Promise<void> {
  const png = file.mime === 'image/png' ? imageFile(file) : imageAsPng(file)
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

function normalizeSegments(parts: string[]): string[] {
  const stack: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length && stack.at(-1) !== '..') stack.pop()
      else stack.push('..')
    } else {
      stack.push(part)
    }
  }
  return stack
}

function splitLocalPath(value: string): { root: string; segments: string[]; sep: '/' | '\\' } {
  const winDrive = /^([a-zA-Z]:)[\\/]/.exec(value)
  if (winDrive) {
    return { root: winDrive[1]!.toUpperCase(), segments: normalizeSegments(value.slice(2).split(/[\\/]+/)).filter(part => part !== '..'), sep: '\\' }
  }
  if (value.startsWith('/')) {
    return { root: '/', segments: normalizeSegments(value.split('/')).filter(part => part !== '..'), sep: '/' }
  }
  return { root: '', segments: normalizeSegments(value.split(/[\\/]+/)), sep: '/' }
}

/** Resolve display/clipboard absolute and workspace-relative paths for a local image path or href. */
export function imagePaths(cwd: string | undefined, rawPath: string | undefined): { absolute: string; relative: string } | null {
  const value = rawPath?.trim()
  if (!value) return null
  const isWinAbs = /^[a-zA-Z]:[\\/]/.test(value)
  const isPosixAbs = value.startsWith('/')
  const base = cwd?.trim() ? splitLocalPath(cwd.trim()) : null
  let absRoot = ''
  let absSegments: string[] = []
  let sep: '/' | '\\' = '/'
  if (isWinAbs || isPosixAbs) {
    const parsed = splitLocalPath(value)
    absRoot = parsed.root
    absSegments = parsed.segments
    sep = parsed.sep
  } else if (base && base.root) {
    absRoot = base.root
    absSegments = normalizeSegments([...base.segments, ...value.split(/[\\/]+/)]).filter(part => part !== '..')
    sep = base.sep
  } else {
    return { absolute: value, relative: value }
  }
  const absolute = absRoot === '/' ? '/' + absSegments.join('/') : `${absRoot}${sep}${absSegments.join(sep)}`
  if (!base || !base.root || base.root !== absRoot) {
    return { absolute, relative: isWinAbs || isPosixAbs ? absolute : value }
  }
  let shared = 0
  const compare = sep === '\\'
    ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
    : (a: string, b: string) => a === b
  while (shared < base.segments.length && shared < absSegments.length && compare(base.segments[shared]!, absSegments[shared]!)) shared++
  const up = Array(base.segments.length - shared).fill('..')
  const down = absSegments.slice(shared)
  const relative = [...up, ...down].join('/') || '.'
  return { absolute, relative }
}

async function imageAsPng(file: ImageFilePreview): Promise<Blob> {
  const image = new Image()
  image.src = imageSource(file)
  await image.decode()
  const width = image.naturalWidth || image.width || 512
  const height = image.naturalHeight || image.height || 512
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error(t('无法复制图片。'))
  context.drawImage(image, 0, 0, width, height)
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('无法复制图片。'))), 'image/png')
  })
}
