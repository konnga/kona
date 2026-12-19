import { t } from './i18n'
import type { InjectionKey, Ref } from 'vue'
import type { ImageFilePreview } from '../../shared/files'
import type { ImageLocation } from '../../shared/image-actions'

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

const MAX_OBJECT_URLS = 64
const objectUrlCache = new Map<string, string>()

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
