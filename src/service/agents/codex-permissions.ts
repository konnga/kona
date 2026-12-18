import { t } from '../../shared/i18n'
import { z } from 'zod'

const path = z.string().min(1).max(4096).refine(value => !value.includes('\0'))
const special = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('root') }).strict(),
  z.object({ kind: z.literal('minimal') }).strict(),
  z.object({ kind: z.literal('tmpdir') }).strict(),
  z.object({ kind: z.literal('slash_tmp') }).strict(),
  z.object({ kind: z.literal('project_roots'), subpath: path.nullable() }).strict(),
])
const target = z.discriminatedUnion('type', [
  z.object({ type: z.literal('path'), path }).strict(),
  z.object({ type: z.literal('glob_pattern'), pattern: path }).strict(),
  z.object({ type: z.literal('special'), value: special }).strict(),
])
const filesystem = z.object({
  read: z.array(path).max(100).nullable().optional(),
  write: z.array(path).max(100).nullable().optional(),
  globScanMaxDepth: z.number().int().nonnegative().optional(),
  entries: z.array(z.object({ path: target, access: z.enum(['read', 'write', 'deny']) }).strict()).max(100).optional(),
}).strict()
const profile = z.object({
  network: z.object({ enabled: z.boolean().nullable() }).strict().nullable().optional(),
  fileSystem: filesystem.nullable().optional(),
}).strict()
export interface CodexExtraPermissions {
  permissions: { network?: { enabled: boolean | null }; fileSystem?: z.infer<typeof filesystem> }
  description: string[]
}

function targetLabel(value: z.infer<typeof target>): string {
  if (value.type === 'path') return JSON.stringify(value.path)
  if (value.type === 'glob_pattern') return t('路径模式 {0}', { 0: JSON.stringify(value.pattern) })
  const special = value.value
  if (special.kind === 'project_roots') return t('Codex 项目根目录{0}', { 0: special.subpath === null ? '' : t('下的 {0}', { 0: JSON.stringify(special.subpath) }) })
  return { root: t('文件系统根目录'), minimal: t('Codex 最小运行环境路径'), tmpdir: t('系统临时目录'), slash_tmp: t('路径 /tmp') }[special.kind]
}

// The same strictly validated object supplies both the displayed scope and the
// response. Unknown permission fields must never be stripped and then granted.
export function codexExtraPermissions(value: unknown): CodexExtraPermissions {
  const parsed = profile.safeParse(value)
  if (!parsed.success) throw new Error(t('无法识别 Codex 请求的完整权限范围，本次未授权。'))
  const request = parsed.data, permissions: CodexExtraPermissions['permissions'] = {}, description: string[] = []
  if (request.network != null) {
    permissions.network = request.network
    if (request.network.enabled === true) description.push(t('网络访问：不限目标地址'))
    else description.push(t('网络：未请求新增网络访问'))
  }
  if (request.fileSystem != null) {
    permissions.fileSystem = request.fileSystem
    for (const file of request.fileSystem.read ?? []) description.push(t('读取：{0}', { 0: JSON.stringify(file) }))
    for (const file of request.fileSystem.write ?? []) description.push(t('写入：{0}', { 0: JSON.stringify(file) }))
    for (const entry of request.fileSystem.entries ?? []) description.push(`${{ read: t('读取'), write: t('写入'), deny: t('禁止访问') }[entry.access]}：${targetLabel(entry.path)}`)
    if (request.fileSystem.globScanMaxDepth !== undefined) description.push(t('路径模式扫描深度：{0}', { 0: request.fileSystem.globScanMaxDepth }))
  }
  if (!description.length) throw new Error(t('Codex 未提供明确的额外权限范围，本次未授权。'))
  // Codex may include the same path in both legacy read/write and entries.
  // Keep its wire profile intact while displaying an identical scope once.
  return { permissions, description: [...new Set(description)] }
}
