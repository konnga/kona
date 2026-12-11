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

export function imageSource(file: ImageFilePreview): string {
  return 'data:' + file.mime + ';base64,' + file.data
}

export function imageName(file: ImageFilePreview): string {
  const name = file.path.split(/[\\/]/).at(-1)?.replace(/[<>:"|?*\x00-\x1f\x7f]/g, '-').trim().replace(/[. ]+$/, '') || '图片'
  const extension = file.mime === 'image/jpeg' ? 'jpg' : file.mime.split('/')[1] ?? 'png'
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
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法复制图片。')
  context.drawImage(image, 0, 0)
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法复制图片。')), 'image/png')
  })
}
