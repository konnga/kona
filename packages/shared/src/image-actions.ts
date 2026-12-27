import type { ImageFilePreview } from './files'
import type { NativeImageInput } from './native-history'

export type NativeImagePreview = ImageFilePreview & { fileBacked: boolean }
export type ImageLocation = { revision: string } & (
  | ({ kind: 'native' } & NativeImageInput)
  | { kind: 'attachment'; sessionId: string; attachmentId: string }
  | { kind: 'workspace'; sessionId: string; path: string }
  | { kind: 'linked'; sessionId: string; itemId: string; href: string }
)
export interface ImageCopyInput { name: string; mime: string; data: string }

export const MAX_PREVIEW_IMAGE_BYTES = 5 * 1024 * 1024
export const PREVIEW_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/x-icon',
  'image/bmp',
  'image/avif',
  'image/svg+xml',
] as const

export function rasterImageMime(bytes: Uint8Array): string | null {
  const matches = (signature: number[], start = 0) => signature.every((byte, index) => bytes[start + index] === byte)
  if (matches([137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  if (matches([255, 216, 255])) return 'image/jpeg'
  if (matches([71, 73, 70, 56, 55, 97]) || matches([71, 73, 70, 56, 57, 97])) return 'image/gif'
  if (matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8)) return 'image/webp'
  return null
}

function asciiAt(bytes: Uint8Array, start: number, text: string): boolean {
  if (bytes.length < start + text.length) return false
  for (let index = 0; index < text.length; index++) {
    if (bytes[start + index] !== text.charCodeAt(index)) return false
  }
  return true
}

export function previewImageMime(bytes: Uint8Array): string | null {
  const raster = rasterImageMime(bytes)
  if (raster) return raster
  // ICO: 00 00 01 00 + non-zero image count
  if (bytes.length >= 6 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0 && ((bytes[4]! | (bytes[5]! << 8)) > 0)) {
    return 'image/x-icon'
  }
  // BMP: "BM" header
  if (bytes.length >= 14 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp'
  }
  // AVIF: ISO BMFF ftyp box with avif/avis brand
  if (bytes.length >= 12 && asciiAt(bytes, 4, 'ftyp')) {
    const boxSize = Math.min(bytes.length, Math.max(16, (((bytes[0]! << 24) >>> 0) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) || 64), 64)
    for (let offset = 8; offset + 4 <= boxSize; offset += 4) {
      if (offset === 12) continue // minor_version
      if (asciiAt(bytes, offset, 'avif') || asciiAt(bytes, offset, 'avis')) return 'image/avif'
    }
  }
  return null
}

export function isSvgText(text: string): boolean {
  return /<svg[\s>]/i.test(text.replace(/^﻿/, '').slice(0, 4096))
}
