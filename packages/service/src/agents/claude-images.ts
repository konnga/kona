import { t } from '@kona/shared/i18n'
import { basename, dirname, isAbsolute } from 'node:path'
import { artifactPreview, readWorkspaceFile, verifiedImagePath } from '../files'
import { record } from './json-process'
import type { ChatImage } from '@kona/shared/protocol'
import { MAX_PREVIEW_IMAGE_BYTES, type NativeImagePreview } from '@kona/shared/image-actions'

const ALLOWED_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/
const MAX_CLAUDE_IMAGES = 20

type ClaudeImageSource =
  | { kind: 'base64'; mediaType: string; data: string }
  | { kind: 'file'; path: string }

function localImagePath(path: string): boolean {
  return isAbsolute(path) && !path.includes('\0')
}

function parseDataUrl(url: string): ClaudeImageSource | null {
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(url)
  if (!match) return null
  return { kind: 'base64', mediaType: match[1]!, data: match[2]! }
}

function extractImageSource(raw: unknown): ClaudeImageSource | null {
  const block = record(raw)
  if (block.type !== 'image') return null
  const src = record(block.source)
  if (src.type === 'base64' && typeof src.data === 'string' && typeof src.media_type === 'string') {
    const mediaType = src.media_type.toLowerCase().trim()
    if (!ALLOWED_MEDIA_TYPES.has(mediaType)) return null
    const data = src.data.replace(/\s+/g, '')
    return { kind: 'base64', mediaType, data }
  }
  if (src.type === 'file' && typeof src.path === 'string' && localImagePath(src.path)) {
    return { kind: 'file', path: src.path }
  }
  if (src.type === 'url' && typeof src.url === 'string') {
    return parseDataUrl(src.url)
  }
  // Fallback for direct data/mimeType shape if emitted by tool results.
  if (typeof block.data === 'string' && typeof block.mimeType === 'string') {
    const mediaType = block.mimeType.toLowerCase().trim()
    if (!ALLOWED_MEDIA_TYPES.has(mediaType)) return null
    return { kind: 'base64', mediaType, data: block.data.replace(/\s+/g, '') }
  }
  return null
}

function extractSources(blocks: readonly unknown[]): ClaudeImageSource[] {
  const result: ClaudeImageSource[] = []
  for (const raw of blocks) {
    const parsed = extractImageSource(raw)
    if (parsed) {
      result.push(parsed)
      if (result.length >= MAX_CLAUDE_IMAGES) break
    }
  }
  return result
}

export function claudeImagePlaceholders(text: string): string[] {
  const labels: string[] = []
  const re = /\[(Image #\d+)\]/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    labels.push(match[1]!)
    if (labels.length >= MAX_CLAUDE_IMAGES) break
  }
  return labels
}

export function claudeImagesFromBlocks(blocks: readonly unknown[], labels?: readonly string[]): ChatImage[] {
  const sources = extractSources(blocks)
  return sources.map((source, index) => ({
    index,
    name: source.kind === 'file'
      ? basename(source.path)
      : labels?.[index] || t('图片 {0}', { 0: index + 1 }),
  }))
}

/** Only verified Claude JSONL blocks reach here; the renderer never supplies image paths or raw bytes. */
export async function readClaudeBlockImage(blocks: readonly unknown[], index: number): Promise<NativeImagePreview> {
  const source = extractSources(blocks)[index]
  if (!source) throw new Error(t('原生记录未提供可读取的图片。'))
  if (source.kind === 'file') {
    const value = await readWorkspaceFile(dirname(source.path), basename(source.path))
    if (value.kind !== 'image') throw new Error(t('原生图片不是支持的栅格格式。'))
    return { ...value, fileBacked: true }
  }
  if (!BASE64_RE.test(source.data)) throw new Error(t('图片编码无效。'))
  if (source.data.length > Math.ceil(MAX_PREVIEW_IMAGE_BYTES / 3) * 4) {
    throw new Error(t('图片超过 5 MB 预览上限。'))
  }
  const bytes = Buffer.from(source.data, 'base64')
  if (bytes.toString('base64') !== source.data) throw new Error(t('图片编码无效。'))
  const preview = artifactPreview(t('图片 {0}', { 0: index + 1 }), bytes)
  if (preview.kind !== 'image') throw new Error(t('原生图片不是支持的栅格格式。'))
  return { ...preview, fileBacked: false }
}

export function claudeBlockImagePath(blocks: readonly unknown[], index: number, revision: string): Promise<string> {
  const source = extractSources(blocks)[index]
  if (!source || source.kind !== 'file') throw new Error(t('这张图片没有本地文件。'))
  return verifiedImagePath(dirname(source.path), basename(source.path), revision)
}
