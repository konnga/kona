import { t } from './i18n'
import type { SkillMarketBundle } from '../../shared/capability-market'
import { SKILL_IMPORT_LIMITS } from '../../shared/capability-management'

export interface LocalSkillFolder {
  root: string
  body: File
  resources: { path: string; file: File }[]
}

export function skillFolders(files: File[]) {
  const pathOf = (file: File) => file.webkitRelativePath || file.name
  if (files.length > 4000) throw new Error(t('请选择较小的 Skill 目录。'))
  const folders: LocalSkillFolder[] = files
    .filter((f) => f.name === 'SKILL.md')
    .map((body) => ({ root: pathOf(body).slice(0, -'SKILL.md'.length), body, resources: [] }))
    .filter((group) => !group.root.split('/').some((part) => part.toLowerCase() === '.git'))
    .sort((a, b) => b.root.length - a.root.length)
  if (!folders.length) throw new Error(t('所选文件中没有 SKILL.md。'))
  if (folders.length > 32) throw new Error(t('一次最多导入 32 个 Skill。'))
  const bodies = new Set(folders.map((f) => f.body))
  for (const file of files) {
    if (bodies.has(file)) continue
    const path = pathOf(file)
    const folder = folders.find((f) => path.startsWith(f.root))
    if (!folder) continue
    const relative = path.slice(folder.root.length)
    if (relative.split('/').some((p) => p.toLowerCase() === '.git')) continue
    folder.resources.push({ path: relative, file })
  }
  return folders.sort((a, b) => a.root.localeCompare(b.root))
}

export async function readLocalSkill(folder: LocalSkillFolder): Promise<SkillMarketBundle> {
  if (
    folder.body.size > 512 * 1024 ||
    folder.resources.length + 1 > SKILL_IMPORT_LIMITS.filesPerSkill ||
    folder.resources.reduce((n, r) => n + r.file.size, folder.body.size) > SKILL_IMPORT_LIMITS.bytes
  ) {
    throw new Error(t('单个 Skill 最多 128 个文件、8 MiB，SKILL.md 最多 512 KiB。'))
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await folder.body.arrayBuffer())
  const yamlName = /^---\r?\n([\s\S]*?)\r?\n---/
    .exec(text)?.[1]
    ?.match(/^name:[ \t]*["']?([a-z0-9][a-z0-9_-]{0,79})["']?[ \t]*$/m)?.[1]
  const dirName = folder.root.split('/').filter(Boolean).at(-1) ?? ''
  const name = /^[a-z0-9][a-z0-9_-]{0,79}$/.test(dirName) ? dirName : (yamlName ?? 'imported-skill')
  const files = []
  for (const { path, file } of folder.resources) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (let at = 0; at < bytes.length; at += 32768)
      binary += String.fromCharCode(...bytes.subarray(at, at + 32768))
    files.push({ path, data: btoa(binary) })
  }
  return { name, text, files }
}
