import { t } from '../../shared/i18n'
import { crc32 } from 'node:zlib'
import { record, type Frame } from './json-process'

interface Parts { count: number; checksum: string; topic: string; pieces: Map<number, Buffer>; size: number }
const MAX_BYTES = 16 * 1024 * 1024
export class ZcodeFrames {
  private pending = new Map<string, Parts>()
  private bytes = 0
  take(wire: Frame): Frame | null {
    if (wire.kind === 'complete') {
      if (!wire.frame || typeof wire.frame !== 'object') throw new Error(t('ZCode 会话帧无效'))
      return record(wire.frame)
    }
    if (wire.kind !== 'fragment' || typeof wire.logicalFrameId !== 'string' || typeof wire.dataBase64 !== 'string') throw new Error(t('无法识别 ZCode 会话帧'))
    const index = wire.fragmentIndex, count = wire.fragmentCount
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(count) || count < 1 || count > 1024 || index < 0 || index >= count) throw new Error(t('ZCode 分片编号无效'))
    const checksum = record(wire.checksum)
    if (checksum.algorithm !== 'crc32' || !/^[a-f0-9]{8}$/i.test(String(checksum.value))) throw new Error(t('ZCode 分片缺少有效校验值'))
    if (wire.dataBase64.length > MAX_BYTES * 2) throw new Error(t('ZCode 分片超过限制'))
    const part = Buffer.from(wire.dataBase64, 'base64')
    if (part.toString('base64') !== wire.dataBase64) throw new Error(t('ZCode 分片编码无效'))
    let pending = this.pending.get(wire.logicalFrameId)
    if (!pending) {
      if (this.pending.size >= 4) throw new Error(t('ZCode 未完成分片过多'))
      pending = { count, checksum: String(checksum.value).toLowerCase(), topic: String(wire.topic), pieces: new Map(), size: 0 }
      this.pending.set(wire.logicalFrameId, pending)
    }
    if (pending.count !== count || pending.checksum !== String(checksum.value).toLowerCase() || pending.topic !== wire.topic) throw new Error(t('ZCode 分片元数据不一致'))
    const existing = pending.pieces.get(index)
    if (existing) { if (!existing.equals(part)) throw new Error(t('ZCode 重复分片内容冲突')); return null }
    if (this.bytes + part.length > MAX_BYTES) throw new Error(t('ZCode 会话帧超过限制'))
    pending.pieces.set(index, part); pending.size += part.length; this.bytes += part.length
    if (pending.pieces.size !== count) return null
    this.pending.delete(wire.logicalFrameId); this.bytes -= pending.size
    const bytes = Buffer.concat(Array.from({ length: count }, (_, i) => pending.pieces.get(i)!))
    if (crc32(bytes).toString(16).padStart(8, '0') !== pending.checksum) throw new Error(t('ZCode 会话帧校验失败'))
    return record(JSON.parse(bytes.toString('utf8')))
  }
}
