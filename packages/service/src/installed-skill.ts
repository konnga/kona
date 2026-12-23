import { t } from '@kona/shared/i18n'
import { basename, dirname } from 'node:path'
import { realpath } from 'node:fs/promises'
import type { CapabilitySkill } from '@kona/shared/agent-capabilities'
import { capabilityHash, entryText, snapshotResource, type ResourceEntry } from './capability-files'

/** Compare the installed files, independently of whether the entry point is parked. */
export function skillFingerprint(entries: ResourceEntry[], primary: ResourceEntry) {
  const hashes: [string, string][] = []
  let size = 0
  for (const entry of entries) {
    if (entry.kind !== 'file') continue
    const bytes = Buffer.from(entry.data, 'base64')
    size += bytes.length
    hashes.push(
      entry === primary
        ? ['SKILL.md', capabilityHash(entryText(entry).replace(/\r\n?/g, '\n'))]
        : [entry.path, capabilityHash(bytes)],
    )
  }
  hashes.sort(([left], [right]) => left.localeCompare(right, 'en'))
  return { digest: capabilityHash(JSON.stringify(hashes)), size }
}

export function scannedSkillBody(item: CapabilitySkill, entries: ResourceEntry[] | null) {
  const body = entries?.find((entry) => entry.kind === 'file' && entry.path === basename(item.path))
  if (!entries || !body || capabilityHash(Buffer.from(body.data, 'base64')) !== item.hash) return null
  if (item.contentHash && skillFingerprint(entries, body).digest !== item.contentHash) return null
  return body
}

export async function readSkillDirectory(item: CapabilitySkill) {
  if (!item.hash || !item.target || item.problem) throw new Error(t('Skill 正文无法读取。'))
  const path = dirname(item.path),
    actual = await realpath(path)
  if (dirname(item.target) !== actual || (await realpath(item.path)) !== item.target)
    throw new Error(t('Skill 链接已经变化。'))
  const snapshot = await snapshotResource(actual, true)
  const body = scannedSkillBody(item, snapshot.entries)
  if (!body || (await realpath(path)) !== actual || (await realpath(item.path)) !== item.target) {
    throw new Error(t('Skill 已变化，请刷新。'))
  }
  return { path, actual, snapshot, body }
}

export async function readSkillBundle(item: CapabilitySkill) {
  const { snapshot, body } = await readSkillDirectory(item)
  const files = snapshot
    .entries!.filter((entry) => entry !== body && entry.kind === 'file')
    .map(({ path, data }) => ({ path, data }))
  return { name: item.name, text: entryText(body), files }
}
