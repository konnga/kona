import type { ImageFilePreview } from './files'
import type { NativeImageInput } from './native-history'

export type NativeImagePreview = ImageFilePreview & { fileBacked: boolean }
export type ImageLocation = { revision: string } & (
  | ({ kind: 'native' } & NativeImageInput)
  | { kind: 'attachment'; sessionId: string; attachmentId: string }
  | { kind: 'workspace'; sessionId: string; path: string }
)
export interface ImageCopyInput { name: string; mime: string; data: string }

export const MAX_PREVIEW_IMAGE_BYTES = 5 * 1024 * 1024
export function rasterImageMime(bytes: Uint8Array): string | null {
  const matches = (signature: number[], start = 0) => signature.every((byte, index) => bytes[start + index] === byte)
  if (matches([137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  if (matches([255, 216, 255])) return 'image/jpeg'
  if (matches([71, 73, 70, 56, 55, 97]) || matches([71, 73, 70, 56, 57, 97])) return 'image/gif'
  if (matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8)) return 'image/webp'
  return null
}
