import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SkillGroup } from '@kona/shared/agent-capabilities'

const MAX_LEVELDB_FILE_BYTES = 32 * 1024 * 1024
const MAX_SNAPPY_OUT_BYTES = 8 * 1024 * 1024
const LEVELDB_MAGIC_LO = 0x8b80fb57
const LEVELDB_MAGIC_HI = 0xdb477524
const TARGET_KEY_SUFFIX = '\x01skm.groups'

interface LevelDbHit {
  seq: number
  kind: number
  origin: string
  value: string | null
}

function snappyUncompress(src: Buffer): Buffer | null {
  let pos = 0
  let len = 0
  let shift = 0
  while (pos < src.length && shift < 35) {
    const b = src[pos++]!
    len |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) break
    shift += 7
  }
  if (len < 0 || len > MAX_SNAPPY_OUT_BYTES) return null
  const out = Buffer.allocUnsafe(len)
  let outPos = 0
  while (pos < src.length) {
    const tag = src[pos++]!
    const type = tag & 0x03
    if (type === 0) {
      let litLen = tag >>> 2
      if (litLen >= 60) {
        const extra = litLen - 59
        if (pos + extra > src.length) return null
        litLen = 0
        for (let i = 0; i < extra; i++) litLen |= src[pos++]! << (8 * i)
      }
      litLen += 1
      if (pos + litLen > src.length || outPos + litLen > len) return null
      src.copy(out, outPos, pos, pos + litLen)
      pos += litLen
      outPos += litLen
    } else {
      let copyLen = 0
      let offset = 0
      if (type === 1) {
        if (pos + 1 > src.length) return null
        copyLen = ((tag >>> 2) & 0x07) + 4
        offset = ((tag & 0xe0) << 3) | src[pos++]!
      } else if (type === 2) {
        if (pos + 2 > src.length) return null
        copyLen = (tag >>> 2) + 1
        offset = src[pos]! | (src[pos + 1]! << 8)
        pos += 2
      } else {
        if (pos + 4 > src.length) return null
        copyLen = (tag >>> 2) + 1
        offset = (src[pos]! | (src[pos + 1]! << 8) | (src[pos + 2]! << 16) | (src[pos + 3]! << 24)) >>> 0
        pos += 4
      }
      if (offset <= 0 || offset > outPos || outPos + copyLen > len) return null
      for (let i = 0; i < copyLen; i++) out[outPos + i] = out[outPos - offset + i]!
      outPos += copyLen
    }
  }
  return outPos === len ? out : null
}

function readVarint(buf: Buffer, offset: number): [number, number] | null {
  let val = 0
  let shift = 0
  let pos = offset
  while (pos < buf.length && shift < 35) {
    const b = buf[pos++]!
    val |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) return [val, pos]
    shift += 7
  }
  return null
}

function decodeChromiumStorageValue(valBuf: Buffer): string | null {
  if (!valBuf.length) return null
  const enc = valBuf[0]
  const payload = valBuf.subarray(1)
  if (enc === 0) return payload.toString('utf16le')
  if (enc === 1) return payload.toString('utf8')
  return null
}

function extractHitsFromLdb(buf: Buffer): LevelDbHit[] {
  if (buf.length < 48) return []
  const magicLo = buf.readUInt32LE(buf.length - 8)
  const magicHi = buf.readUInt32LE(buf.length - 4)
  if (magicLo !== LEVELDB_MAGIC_LO || magicHi !== LEVELDB_MAGIC_HI) return []

  const readBlock = (off: number, sz: number): Buffer | null => {
    if (off < 0 || sz < 0 || off + sz + 5 > buf.length) return null
    const raw = buf.subarray(off, off + sz)
    const comp = buf[off + sz]
    if (comp === 0) return raw
    if (comp === 1) return snappyUncompress(raw)
    return null
  }

  const parseBlockEntries = (block: Buffer | null) => {
    if (!block || block.length < 4) return []
    const numRestarts = block.readUInt32LE(block.length - 4)
    const limit = block.length - 4 - numRestarts * 4
    if (limit < 0 || limit > block.length) return []
    const entries: Array<{ key: Buffer; val: Buffer }> = []
    let pos = 0
    let prevKey = Buffer.alloc(0)
    while (pos < limit) {
      const r1 = readVarint(block, pos)
      if (!r1) break
      const r2 = readVarint(block, r1[1])
      if (!r2) break
      const r3 = readVarint(block, r2[1])
      if (!r3) break
      const [shared, nonShared, valLen] = [r1[0], r2[0], r3[0]]
      pos = r3[1]
      if (shared > prevKey.length || pos + nonShared + valLen > limit) break
      const key = Buffer.concat([prevKey.subarray(0, shared), block.subarray(pos, pos + nonShared)])
      pos += nonShared
      const val = block.subarray(pos, pos + valLen)
      pos += valLen
      prevKey = key
      entries.push({ key, val })
    }
    return entries
  }

  const footerStart = buf.length - 48
  const m1 = readVarint(buf, footerStart)
  if (!m1) return []
  const m2 = readVarint(buf, m1[1])
  if (!m2) return []
  const i1 = readVarint(buf, m2[1])
  if (!i1) return []
  const i2 = readVarint(buf, i1[1])
  if (!i2) return []

  const indexBlock = readBlock(i1[0], i2[0])
  const indexEntries = parseBlockEntries(indexBlock)
  const hits: LevelDbHit[] = []

  for (const ie of indexEntries) {
    const b1 = readVarint(ie.val, 0)
    if (!b1) continue
    const b2 = readVarint(ie.val, b1[1])
    if (!b2) continue
    const dataBlock = readBlock(b1[0], b2[0])
    for (const entry of parseBlockEntries(dataBlock)) {
      if (entry.key.length < 8) continue
      const userKey = entry.key.subarray(0, entry.key.length - 8)
      const keyStr = userKey.toString('latin1')
      if (!keyStr.endsWith(TARGET_KEY_SUFFIX)) continue
      const trailer = entry.key.readBigUInt64LE(entry.key.length - 8)
      const seq = Number(trailer >> 8n)
      const kind = Number(trailer & 0xffn)
      const origin = keyStr.slice(0, keyStr.indexOf('\x00'))
      hits.push({ seq, kind, origin, value: kind === 1 ? decodeChromiumStorageValue(entry.val) : null })
    }
  }
  return hits
}

function extractHitsFromLog(buf: Buffer): LevelDbHit[] {
  const records: Buffer[] = []
  let blockOff = 0
  let partial: Buffer[] = []
  while (blockOff < buf.length) {
    let pos = blockOff
    const blockEnd = Math.min(buf.length, blockOff + 32768)
    while (pos + 7 <= blockEnd) {
      const len = buf.readUInt16LE(pos + 4)
      const type = buf[pos + 6]!
      if (type === 0 && len === 0) break
      pos += 7
      if (pos + len > blockEnd) break
      const chunk = buf.subarray(pos, pos + len)
      pos += len
      if (type === 1) records.push(chunk)
      else if (type === 2) partial = [chunk]
      else if (type === 3) partial.push(chunk)
      else if (type === 4) {
        partial.push(chunk)
        records.push(Buffer.concat(partial))
        partial = []
      }
    }
    blockOff += 32768
  }

  const hits: LevelDbHit[] = []
  for (const rec of records) {
    if (rec.length < 12) continue
    let seq = rec.readBigUInt64LE(0)
    const count = rec.readUInt32LE(8)
    let pos = 12
    for (let i = 0; i < count && pos < rec.length; i++, seq++) {
      const kind = rec[pos++]!
      const kl = readVarint(rec, pos)
      if (!kl || kl[1] + kl[0] > rec.length) break
      const userKey = rec.subarray(kl[1], kl[1] + kl[0])
      pos = kl[1] + kl[0]
      let val: Buffer | null = null
      if (kind === 1) {
        const vl = readVarint(rec, pos)
        if (!vl || vl[1] + vl[0] > rec.length) break
        val = rec.subarray(vl[1], vl[1] + vl[0])
        pos = vl[1] + vl[0]
      }
      const keyStr = userKey.toString('latin1')
      if (!keyStr.endsWith(TARGET_KEY_SUFFIX)) continue
      const origin = keyStr.slice(0, keyStr.indexOf('\x00'))
      hits.push({ seq: Number(seq), kind, origin, value: val ? decodeChromiumStorageValue(val) : null })
    }
  }
  return hits
}

function normalizeSkillBuddyGroups(raw: string): SkillGroup[] {
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) return []
  const seen = new Set<string>()
  const groups: SkillGroup[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const rec = entry as Record<string, unknown>
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 120) : ''
    if (!name || seen.has(name)) continue
    seen.add(name)
    const rawSkills = Array.isArray(rec.skills) ? rec.skills : []
    const skills = [...new Set(
      rawSkills
        .filter((s): s is string => typeof s === 'string')
        .map(s => s.trim().slice(0, 200))
        .filter(Boolean),
    )].slice(0, 250)
    const description = typeof rec.description === 'string' ? rec.description.trim().slice(0, 200) : ''
    groups.push({ name, skills, ...(description ? { description } : {}) })
    if (groups.length >= 100) break
  }
  return groups
}

export function defaultSkillBuddyLevelDbDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.KONA_SKILLBUDDY_LEVELDB_DIR) return [env.KONA_SKILLBUDDY_LEVELDB_DIR]
  if (env.KONA_TEST_MODE === '1') return []
  const home = homedir()
  if (process.platform === 'darwin') {
    return [join(home, 'Library', 'Application Support', 'SkillBuddy', 'Local Storage', 'leveldb')]
  }
  if (process.platform === 'win32') {
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming')
    return [join(appData, 'SkillBuddy', 'Local Storage', 'leveldb')]
  }
  const configHome = env.XDG_CONFIG_HOME || join(home, '.config')
  return [join(configHome, 'SkillBuddy', 'Local Storage', 'leveldb')]
}

/**
 * Read SkillBuddy Desktop's locally persisted `skm.groups` (plain JSON inside Chromium Local Storage LevelDB).
 * Picks the latest non-empty origin (preferring the packaged `_file://` app origin when present).
 */
export function readLocalSkillBuddyGroups(dirs = defaultSkillBuddyLevelDbDirs()): SkillGroup[] {
  for (const dir of dirs) {
    if (!dir || !existsSync(dir)) continue
    let files: string[]
    try {
      files = readdirSync(dir)
    } catch {
      continue
    }
    const hits: LevelDbHit[] = []
    for (const file of files) {
      if (!file.endsWith('.ldb') && !file.endsWith('.log')) continue
      const full = join(dir, file)
      try {
        const st = statSync(full)
        if (!st.isFile() || st.size === 0 || st.size > MAX_LEVELDB_FILE_BYTES) continue
        const buf = readFileSync(full)
        if (file.endsWith('.ldb')) hits.push(...extractHitsFromLdb(buf))
        else hits.push(...extractHitsFromLog(buf))
      } catch {
        // Ignore unreadable or concurrently compacted files.
      }
    }
    if (!hits.length) continue

    // Keep the highest-sequence record per origin (respecting deletes: kind === 0).
    const latestByOrigin = new Map<string, LevelDbHit>()
    for (const hit of hits) {
      const prev = latestByOrigin.get(hit.origin)
      if (!prev || hit.seq > prev.seq) latestByOrigin.set(hit.origin, hit)
    }

    const candidates: Array<{ origin: string; seq: number; groups: SkillGroup[] }> = []
    for (const hit of latestByOrigin.values()) {
      if (hit.kind !== 1 || !hit.value) continue
      try {
        const groups = normalizeSkillBuddyGroups(hit.value)
        if (groups.length) candidates.push({ origin: hit.origin, seq: hit.seq, groups })
      } catch {
        // Ignore malformed JSON values.
      }
    }
    if (!candidates.length) continue

    // Prefer packaged app `_file://` origin, otherwise highest-sequence origin.
    candidates.sort((a, b) => {
      const aFile = a.origin === '_file://' ? 1 : 0
      const bFile = b.origin === '_file://' ? 1 : 0
      if (aFile !== bFile) return bFile - aFile
      return b.seq - a.seq
    })
    return candidates[0]!.groups
  }
  return []
}

export function mergeSkillGroupLists(existing: readonly SkillGroup[], incoming: readonly SkillGroup[]): { groups: SkillGroup[]; added: number; updated: number } {
  const byName = new Map(existing.map(g => [g.name, { ...g, skills: [...g.skills] }]))
  let added = 0
  let updated = 0
  for (const item of incoming) {
    const current = byName.get(item.name)
    if (!current) {
      if (byName.size >= 100) break
      byName.set(item.name, { ...item, skills: [...item.skills] })
      added++
    } else {
      const mergedSkills = [...new Set([...current.skills, ...item.skills])].slice(0, 250)
      const nextDesc = current.description || item.description
      if (mergedSkills.length !== current.skills.length || nextDesc !== current.description) {
        byName.set(item.name, { name: current.name, skills: mergedSkills, ...(nextDesc ? { description: nextDesc } : {}) })
        updated++
      }
    }
  }
  return { groups: [...byName.values()], added, updated }
}
