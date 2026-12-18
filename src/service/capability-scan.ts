import { t } from '../shared/i18n'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseDocument } from 'yaml'
import { BUILTIN_PLATFORMS, createPlatformAdapter, defaultMcpProfiles, PlatformMcpAdapter, disabledLinksDir, jsonMcpConfigCodec, jsoncMcpConfigCodec, tomlMcpConfigCodec, normalizeNativeMcpServer, hashMcpDefinition, type SkillRoot } from '@skillbuddy/core'
import { snapshotResource } from './capability-files'
import { skillFingerprint } from './installed-skill'
import type { CapabilityTarget } from '../shared/capability-management'
import type { AgentId } from '../shared/protocol'
import type { CapabilityReport, CapabilitySkill, CapabilityMcp, CapabilitySource } from '../shared/agent-capabilities'

const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const text = (value: unknown, max = 1000) => String(value ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, max)
const sensitiveMcpArg = /(token|secret|password|passwd|api[-_]?key|authorization|bearer|credential)/i
function safeMcpArgs(args: string[]): string[] {
  return args.slice(0, 64).map(arg => {
    if (arg === '[redacted]' || /^[^=]+=\[redacted\]$/.test(arg)) return arg
    if (arg.startsWith('-') && !arg.includes('=')) return text(arg, 200)
    if (sensitiveMcpArg.test(arg)) return '[redacted]'
    return text(arg, 200)
  })
}
const inside = (root: string, path: string) => { const r = relative(root, path); return !r || (!isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep)) }
const mapping: Partial<Record<AgentId, string>> = {
  codex: 'codex', claude: 'claude-code', pi: 'pi', dsh: 'deepseek-harness',
  antigravity: 'google-antigravity', zcode: 'zcode', workbuddy: 'workbuddy', 'workbuddy-ai': 'workbuddy-ai',
  cursor: 'cursor', opencode: 'opencode', gemini: 'gemini-cli', kimi: 'kimi',
  codebuddy: 'codebuddy', trae: 'trae', omp: 'omp', 'qwen-code': 'qwen-code', copilot: 'copilot',
}
declare const __KONA_SKILLBUDDY_BUILD__: CapabilityReport['provider'] | undefined
export const capabilityProvider = typeof __KONA_SKILLBUDDY_BUILD__ === 'object' ? __KONA_SKILLBUDDY_BUILD__ : { branch: 'main', revision: 'development', sourceHash: '', version: '0.1.0' }
export interface CapabilityScanInput { agentId: AgentId; cwd: string; root: string; konaHome: string; nativeHome?: string | undefined; userOnly?: boolean | undefined; projectOnly?: boolean | undefined; includeResources?: boolean | undefined }
export type ScannedCapabilities = Omit<CapabilityReport, 'sessionId' | 'process' | 'processNote'>

export function capabilityPolicy(agent: AgentId): CapabilityReport['policy'] {
  if (agent === 'pi') return { skills: 'native', mcp: 'disabled', details: [t('Kona 以 --no-mcp 和 --no-extensions 启动 Pi；本机 MCP 配置不代表本会话可以使用。'), t('Skills 由 Pi 原生配置发现；额外路径和配置覆盖需要在原工具核对。')] }
  if (agent === 'workbuddy' || agent === 'workbuddy-ai') return { skills: 'isolated', mcp: 'disabled', details: [t('Kona 使用独立 CODEBUDDY_CONFIG_DIR，仅关联原生 projects／blobs；桌面 Skills 目录不自动等同本会话目录。'), t('启动使用 --strict-mcp-config 和空 setting-sources，ACP 传入 mcpServers=[]；本页只展示桌面配置候选。')] }
  if (agent === 'codex' || agent === 'claude') return { skills: 'native', mcp: 'native', details: [t('Kona 按本会话工作目录启动原生 CLI，未额外注入 Skills 或 MCP 清单。'), t('本页读取磁盘配置；信任、覆盖、插件启用状态及运行时加载结果尚未核验。')] }
  if (agent !== 'zcode' && mapping[agent]) return { skills: 'native', mcp: 'unknown', details: [t('Kona 使用 ACP，session/new／resume 传入本会话目录和 mcpServers=[]；此字段不证明原生配置已加载或被禁用。'), t('发现规则来自 SkillBuddy main；IDE／桌面约定与当前 ACP profile 的实际生效范围需单独核验。')] }
  return { skills: 'unknown', mcp: 'unknown', details: [t('当前没有可证明此运行接口加载范围的完整契约，发现结果仅为本机候选。')] }
}

/** Read an ordinary bounded file without trusting symlinks or a stale stat. */
export async function capabilityFile(path: string, max = 512 * 1024): Promise<{ target: string; raw: string; hash: string; modifiedAt: number }> {
  const target = await realpath(path), handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const before = await handle.stat()
    if (!before.isFile() || before.size > max) throw new Error(t('文件类型或大小超出读取范围。'))
    const buffer = Buffer.alloc(max + 1); let length = 0
    while (length <= max) { const next = await handle.read(buffer, length, max + 1 - length, length); if (!next.bytesRead) break; length += next.bytesRead }
    if (length > max) throw new Error(t('文件超过读取上限。'))
    const bytes = buffer.subarray(0, length), after = await handle.stat(), raw = bytes.toString('utf8')
    if (!Buffer.from(raw).equals(bytes) || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || await realpath(path) !== target) throw new Error(t('文件编码或版本无法稳定读取。'))
    return { target, raw, hash: sha(bytes), modifiedAt: before.mtimeMs }
  } finally { await handle.close() }
}

/** Parse only a captured YAML header: no parser-selected languages or file reopen. */
export function skillMetadata(raw: string): Record<string, unknown> {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.trim()) throw new Error('Empty Skill')
  if (!normalized.startsWith('---')) return {}
  const lines = normalized.split('\n')
  if (!/^---[ \t]*$/.test(lines[0]!)) throw new Error('Only YAML frontmatter is supported')
  const end = lines.findIndex((line, index) => index > 0 && /^---[ \t]*$/.test(line))
  if (end < 0) throw new Error('Unclosed frontmatter')
  const document = parseDocument(lines.slice(1, end).join('\n'), { schema: 'core', uniqueKeys: true })
  if (document.errors.length || document.warnings.length) throw new Error('Invalid frontmatter')
  const data: unknown = document.toJS({ maxAliasCount: 50 })
  if (data == null) return {}
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('Frontmatter must be an object')
  return data as Record<string, unknown>
}

export async function scanCapabilities(input: CapabilityScanInput): Promise<ScannedCapabilities> {
  const policy = capabilityPolicy(input.agentId), skills: CapabilitySkill[] = [], mcp: CapabilityMcp[] = [], sources: CapabilitySource[] = [], warnings: string[] = []
  const targets: CapabilityTarget[] = [], mcpLocations: CapabilityTarget[] = []
  const fingerprints: string[] = []
  let truncated = false, totalBytes = 0
  const warn = (value: string) => { if (!warnings.includes(value) && warnings.length < 40) warnings.push(value) }
  const report = () => ({ agentId: input.agentId, cwd: input.cwd, root: input.root, scannedAt: Date.now(), revision: sha(JSON.stringify([input, skills, mcp, sources, fingerprints])), policy, targets, mcpLocations, skills, mcp, sources, warnings, truncated, runtimeVerified: false as const, provider: capabilityProvider })
  const platform = mapping[input.agentId]
  if (!platform) { warn(t('此 Agent 没有接入本机 Skills／MCP 发现规则。')); return report() }
  const home = homedir(), def = BUILTIN_PLATFORMS.find(def => def.id === platform)
  if (!def) { warn(t('SkillBuddy main 未登记这个平台。')); return report() }
  const ancestors: string[] = []; let cursor = resolve(input.cwd)
  while (inside(input.root, cursor) && ancestors.length < 32) { ancestors.unshift(cursor); if (cursor === input.root) break; cursor = dirname(cursor) }
  if (ancestors[0] !== input.root) { warn(t('目录层级超限，仅扫描当前目录。')); ancestors.splice(0, ancestors.length, input.cwd); truncated = true }
  if (input.userOnly) ancestors.splice(0)
  const adapter = createPlatformAdapter(def, home), roots: SkillRoot[] = []
  const user = adapter.skillsDir('user'); if (user) roots.push({ agent: platform, scope: 'user', path: user, origin: 'user', readOnly: false })
  for (const project of ancestors) { const path = adapter.skillsDir('project', project); if (path) roots.push({ agent: platform, scope: 'project', projectRoot: project, path, origin: 'project', readOnly: false }) }
  try { roots.push(...await adapter.supplementalRoots?.(ancestors) ?? []) } catch { warn(t('部分插件／系统 Skill 来源无法读取。')) }
  // Native-home overrides are explicit, local launch-context paths. They never
  // come from renderer-provided scan roots.
  function mappedPath(path: string): string {
    const native = input.nativeHome
    if ((input.agentId === 'workbuddy' || input.agentId === 'workbuddy-ai') && native && inside(join(home, `.${input.agentId}`), path)) return resolve(native, relative(join(home, `.${input.agentId}`), path))
    if (input.agentId === 'claude' && process.env.CLAUDE_CONFIG_DIR && path === join(home, '.claude.json')) return resolve(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
    if (input.agentId === 'claude' && process.env.CLAUDE_CONFIG_DIR && inside(join(home, '.claude'), path)) return resolve(process.env.CLAUDE_CONFIG_DIR, relative(join(home, '.claude'), path))
    if (input.agentId === 'pi' && process.env.PI_CODING_AGENT_DIR && inside(join(home, '.pi/agent'), path)) return resolve(process.env.PI_CODING_AGENT_DIR, relative(join(home, '.pi/agent'), path))
    return path
  }
  const selectedRoots = roots.filter(root => root.scope === 'user' ? !input.projectOnly : !!root.projectRoot && ancestors.includes(resolve(root.projectRoot))).map(root => ({ ...root, path: mappedPath(root.path) }))
  for (const root of selectedRoots) if (!root.readOnly && (root.scope === 'user' || root.projectRoot === input.cwd) && (root.origin === 'user' || root.origin === 'project')) {
    const path = resolve(root.path)
    targets.push({ id: sha(`skill:${path}`), kind: 'skill', path, scope: root.scope as 'user' | 'project', label: root.scope === 'user' ? t('用户 Skills') : t('项目 Skills'), format: 'skill', nodePath: [], schema: '', platform, surface: '', toggle: adapter.supportsToggle !== false })
  }
  const seen = new Set<string>()
  const inspectSkill = async (root: SkillRoot, path: string, name: string, parked = false) => {
    if (skills.length >= 1000 || totalBytes > 32 * 1024 * 1024) { truncated = true; return }
    const id = sha(`${root.path}\0${path}`), entry: CapabilitySkill = { targetId: targets.find(target => target.kind === 'skill' && target.path === resolve(root.path))?.id ?? null, id, name: text(name, 200), description: '', path: join(path,'SKILL.md'), target: null, scope: root.scope, origin: root.origin, ownershipReadOnly: root.readOnly, enabled: !parked, problem: null, hash: null, drift: false, policy: policy.skills }
    if (root.projectRoot) entry.projectRoot = resolve(root.projectRoot)
    let file = join(path, 'SKILL.md')
    try {
      let meta = await lstat(file).catch(() => null)
      if (!meta) { file = join(path, 'SKILL.md.disabled'); meta = await lstat(file).catch(() => null); if (meta) entry.enabled = false }
      if (!meta) { if ((await lstat(path)).isSymbolicLink()) { entry.path = join(path, 'SKILL.md'); entry.problem = t('链接目标缺失或没有 Skill 文件。'); skills.push(entry) }; return }
      entry.path = file
      const value = await capabilityFile(file); totalBytes += Buffer.byteLength(value.raw)
      entry.path = file; entry.target = value.target; entry.hash = value.hash; entry.modifiedAt = value.modifiedAt
      const metadata = skillMetadata(value.raw)
      entry.name = text(typeof metadata.name === 'string' ? metadata.name : name, 200)
      entry.description = text(typeof metadata.description === 'string' ? metadata.description : '', 1500)
    } catch { entry.problem = t('Skill 为空、损坏、超限、含不支持的 frontmatter 或读取期间变化。'); entry.hash = null }
    skills.push(entry)
  }
  for (const root of selectedRoots) {
    const path = resolve(root.path); if (seen.has(path)) continue; seen.add(path)
    if (sources.length >= 128) { truncated = true; break }
    const source: CapabilitySource = { path, kind: 'skill', scope: root.scope, origin: root.origin, status: 'scanned', problem: null }; sources.push(source)
    try {
      const entries = await readdir(path, { withFileTypes: true })
      if (entries.length > 2000) { source.problem = t('目录项超过 2000，只显示前 2000 项。'); truncated = true }
      for (const item of entries.slice(0, 2000).sort((a, b) => a.name.localeCompare(b.name))) if (!item.name.startsWith('.') && (item.isDirectory() || item.isSymbolicLink())) await inspectSkill(root, join(path, item.name), item.name)
      const parked = await readdir(disabledLinksDir(path), { withFileTypes: true }).catch(() => [])
      if (parked.length > 2000) truncated = true
      for (const item of parked.slice(0, 2000)) if (item.isSymbolicLink()) await inspectSkill(root, join(disabledLinksDir(path), item.name), item.name, true)
    } catch (error) { source.status = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error'; source.problem = source.status === 'error' ? t('目录无法读取。') : null }
  }
  if (input.includeResources) {
    const digests = new Map<string, string | null>()
    let resourceBytes = 0
    for (const skill of skills) {
      skill.contentHash = null
      if (!skill.hash || !skill.target) continue
      if (resourceBytes >= 32 * 1024 * 1024) { warn(t('附属文件比较达到 32 MiB 上限，部分 Skill 仅比较正文。')); break }
      try {
        const dir = await realpath(dirname(skill.path))
        if (dir !== dirname(skill.target)) continue
        if (!digests.has(dir)) {
          const files = (await snapshotResource(dir, true)).entries?.filter(entry => entry.kind === 'file') ?? []
          const primary = files.find(entry => entry.path === (skill.enabled ? 'SKILL.md' : 'SKILL.md.disabled'))
            ?? files.find(entry => entry.path === 'SKILL.md' || entry.path === 'SKILL.md.disabled')
          if (!primary || sha(Buffer.from(primary.data,'base64')) !== skill.hash) continue
          const { digest, size } = skillFingerprint(files, primary)
          resourceBytes += size
          digests.set(dir,digest)
        }
        skill.contentHash = digests.get(dir) ?? null
      } catch { warn(t('部分 Skill 的附属文件无法完整比较。')) }
    }
  }
  const hashes = new Map<string, { files: Set<string>; bodies: Set<string>; partial: boolean }>()
  for (const skill of skills) {
    if (!skill.hash) continue
    const group = hashes.get(skill.name) ?? { files: new Set<string>(), bodies: new Set<string>(), partial: false }
    group.bodies.add(skill.hash)
    if (skill.contentHash) group.files.add(skill.contentHash)
    else group.partial = true
    hashes.set(skill.name, group)
  }
  for (const skill of skills) {
    const group = hashes.get(skill.name)
    skill.drift = !!group && (group.files.size > 1 || group.partial && group.bodies.size > 1)
  }
  if (!input.includeResources) warn(t('同名 Skill 差异仅比较 SKILL.md 字节，不比较附属资源。'))
  if (input.agentId === 'codex') warn(t('插件缓存按 SkillBuddy main 的最新有效目录规则发现，缓存存在不证明插件已启用。'))
  if (input.agentId === 'claude' && process.env.CLAUDE_CONFIG_DIR) warn(t('CLAUDE_CONFIG_DIR 已用于普通 Skills 根；插件清单发现仍受 SkillBuddy main 的默认目录规则限制。'))
  const profiles = defaultMcpProfiles().filter(profile => profile.agent === platform)
  if (!profiles.length) warn(t('SkillBuddy main 未提供此平台可读取的 MCP 配置入口。'))
  const mcpHashes = new Map<string, Set<string>>(), nativeFiles = new Map<string, Awaited<ReturnType<typeof capabilityFile>>>()
  for (const profile of profiles) {
    const mcpAdapter = new PlatformMcpAdapter({ ...profile, sourceTemplates: (base, projects) => profile.sourceTemplates(base, projects).map(template => ({ ...template, path: mappedPath(template.path) })) }, home)
    let configured
    try { configured = await mcpAdapter.configSources(ancestors) } catch { warn(t('部分 MCP 来源无法解析。')); continue }
    for (const rawSource of configured) {
      if (input.userOnly && rawSource.scope !== 'user' || input.projectOnly && rawSource.scope === 'user') continue
      if (sources.length >= 256 || mcp.length >= 1000 || totalBytes > 32 * 1024 * 1024) { truncated = true; break }
      const targetId = sha(`mcp:${rawSource.id}`)
      const writable = !rawSource.readOnly && profile.capabilities.management === 'read-write' && (rawSource.scope === 'user' || rawSource.scope === 'project' && rawSource.projectRoot === input.cwd)
      const location: CapabilityTarget = { id: targetId, kind: 'mcp', path: rawSource.configPath, scope: rawSource.scope === 'user' ? 'user' : 'project', label: `${rawSource.scope === 'user' ? t('用户') : t('项目')} · ${profile.surface}`, format: rawSource.format, nodePath: rawSource.nodePath, schema: profile.schema, platform, surface: profile.surface, toggle: profile.capabilities.toggle === 'native', transports: [...profile.capabilities.transports] }
      mcpLocations.push(location)
      if (writable) targets.push(location)
      const path = rawSource.configPath, source: CapabilitySource = { path, kind: 'mcp', scope: rawSource.scope, origin: rawSource.origin, status: 'scanned', problem: null }; sources.push(source)
      try {
        let file = nativeFiles.get(path)
        if (!file) { file = await capabilityFile(path, 2 * 1024 * 1024); nativeFiles.set(path, file); totalBytes += Buffer.byteLength(file.raw) }
        fingerprints.push(sha(path + '\0' + file.hash))
        const codec = rawSource.format === 'toml' ? tomlMcpConfigCodec : rawSource.format === 'jsonc' ? jsoncMcpConfigCodec : jsonMcpConfigCodec
        const servers = codec.readServers(file.raw, rawSource.nodePath), entries = Object.entries(servers)
        if (entries.length > 200) { truncated = true; source.problem = t('单文件超过 200 个 MCP 条目。') }
        for (const [name, raw] of entries.slice(0, 200)) {
          if (mcp.length >= 1000) { truncated = true; break }
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { source.problem = t('部分 MCP 条目格式不兼容。'); continue }
          try {
            const normalized = normalizeNativeMcpServer(name, raw, profile.schema, process.env), definition = normalized.definition
            const bearer = profile.schema === 'codex' && typeof raw.bearer_token_env_var === 'string' ? raw.bearer_token_env_var : null
            if (bearer && /^[A-Za-z_][A-Za-z0-9_]*$/.test(bearer) && !process.env[bearer]) { normalized.missingSecrets.push(bearer); normalized.authState = 'missing-secrets' }
            const names = [
              ...definition.requiredSecrets,
              ...Object.values(definition.transport.kind === 'stdio' ? definition.transport.env : definition.transport.headers).map(ref => ref.kind === 'env' ? ref.name : ref.kind === 'secret' ? ref.key : ''),
            ]
            if (bearer && /^[A-Za-z_][A-Za-z0-9_]*$/.test(bearer)) names.push(bearer)
            const transportInfo = definition.transport.kind === 'stdio'
              ? {
                  command: text(definition.transport.command, 300),
                  args: safeMcpArgs(definition.transport.args),
                  ...(definition.transport.cwd ? { cwd: text(definition.transport.cwd, 300) } : {}),
                }
              : { url: text(definition.transport.url, 1000) }
            const values = mcpHashes.get(name) ?? new Set(); values.add(hashMcpDefinition(definition)); mcpHashes.set(name, values)
            mcp.push({ ...(rawSource.projectRoot ? { projectRoot: resolve(rawSource.projectRoot) } : {}), ...transportInfo, modifiedAt: file.modifiedAt, sourceId: targetId, definitionHash: hashMcpDefinition(definition), targetId: writable ? targetId : null, sourceHash: file.hash, toggleSupported: input.agentId === 'codex' && rawSource.scope === 'project' && !rawSource.readOnly && path === join(input.cwd, '.codex/config.toml') && name.length <= 200 && !/[\x00-\x1f\x7f]/.test(name) && !('disabled' in raw) && (!('enabled' in raw) || typeof raw.enabled === 'boolean'), id: sha(`${path}\0${rawSource.nodePath.join('.')}\0${name}`), name: text(name, 200), path, scope: rawSource.scope, origin: rawSource.origin, surface: profile.surface, transport: definition.transport.kind, enabled: normalized.enabled, prerequisites: normalized.authState === 'ready' ? 'present' : normalized.authState === 'missing-secrets' ? 'missing' : normalized.authState === 'requires-oauth' ? 'oauth' : 'unknown', missing: normalized.missingSecrets.slice(0, 50).map(value => text(value, 100)), referenceNames: [...new Set(names.filter(Boolean))].slice(0, 50).map(value => text(value, 100)), ownershipReadOnly: rawSource.readOnly, policy: policy.mcp, drift: false })
          } catch { source.problem = t('部分 MCP 条目缺少有效传输或字段不兼容，原始配置与错误不回显。') }
        }
      } catch (error) { source.status = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error'; source.problem = source.status === 'error' ? t('配置不是受支持的 UTF-8 普通文件、超出上限或无法解析。') : null }
    }
  }
  for (const item of mcp) item.drift = (mcpHashes.get(item.name)?.size ?? 0) > 1
  if (truncated) warn(t('扫描达到大小或数量上限，当前清单不完整。'))
  warn(t('只读发现不连接 MCP，不运行 Skill 脚本；凭据存在只说明本机引用条件，不证明认证或工具可用。'))
  return report()
}
