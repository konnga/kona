import { basename, dirname, isAbsolute } from 'node:path'
import { artifactPreview, readWorkspaceFile } from '../files'
import { record } from './json-process'
import type { ChatImage } from '../../shared/protocol'

const MAX_IMAGE = 5 * 1024 * 1024
function sources(raw: unknown): unknown[] {
  const item = record(raw)
  if (item.type === 'imageView') return [item.path]
  if (item.type === 'imageGeneration') return [item.savedPath ?? (typeof item.result === 'string' ? item.result.startsWith('data:') ? item.result : `data:image/png;base64,${item.result}` : undefined)]
  const blocks = item.type === 'userMessage' ? item.content : item.type === 'mcpToolCall' ? record(item.result).content
    : item.type === 'dynamicToolCall' ? item.contentItems : item.type === 'functionCallOutput' ? item.output : []
  if (!Array.isArray(blocks)) return []
  return blocks.flatMap(block => {
    const value = record(block)
    if (value.type === 'localImage') return [value.path]
    if (value.type === 'image') return [value.url ?? (typeof value.data === 'string' && typeof value.mimeType === 'string' ? `data:${value.mimeType};base64,${value.data}` : undefined)]
    if (value.type === 'inputImage') return [value.imageUrl]
    if (value.type === 'input_image') return [value.image_url]
    return []
  })
}
export function codexImages(raw: unknown): ChatImage[] {
  return sources(raw).slice(0, 20).map((source, index) => ({ index,
    name: typeof source === 'string' && isAbsolute(source) ? basename(source) : `图片 ${index + 1}`,
  }))
}

/** Only a source from a verified native item reaches here; the renderer never supplies a path or URL. */
export async function readCodexImage(raw: unknown, index: number) {
  const source = sources(raw)[index]
  if (typeof source !== 'string') throw new Error('原生记录未提供可读取的图片。')
  if (isAbsolute(source) && !source.includes('\0')) {
    const value = await readWorkspaceFile(dirname(source), basename(source))
    if (value.kind !== 'image') throw new Error('原生图片不是支持的栅格格式。')
    return value
  }
  const data = source.match(/^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/]*={0,2})$/)
  if (!data) throw new Error('此图片由远程服务保存，当前无法在本地预览。')
  if (data[1]!.length > Math.ceil(MAX_IMAGE / 3) * 4) throw new Error('图片超过 5 MB 预览上限。')
  const bytes = Buffer.from(data[1]!, 'base64')
  if (bytes.toString('base64') !== data[1]) throw new Error('图片编码无效。')
  const preview = artifactPreview(`图片 ${index + 1}`, bytes)
  if (preview.kind !== 'image') throw new Error('原生图片不是支持的栅格格式。')
  return preview
}
