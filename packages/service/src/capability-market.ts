import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import { crc32, inflateRawSync } from 'node:zlib'
import type { SkillFileInput } from '@kona/shared/capability-management'
import type { McpDefinitionInput } from '@kona/shared/capability-management'
import type {
  McpMarketCandidate,
  McpMarketItem,
  SkillMarketBundle,
  SkillMarketChoice,
  SkillMarketInspection,
  SkillMarketItem,
  SkillMarketPage,
  SkillMarketSource,
} from '@kona/shared/capability-market'
import { validateMcpDefinition } from './skillbuddy'
import { extractMcpCandidates } from '@kona/shared/skillbuddy/mcp-import'
import { parseDirectoryPage, parseMcpSoConfigs } from './mcp-discovery'
import { skillMetadata } from './capability-scan'

const MARKET_HOSTS = new Set([
  'skills.sh',
  'api.github.com',
  'codeload.github.com',
  'api.skillhub.cn',
  'modelscope.cn',
  'mcp.so',
])
// Only SkillHub's download endpoint may hand a package off to its public storage.
const SKILLHUB_ARCHIVE_ORIGINS = new Set([
  'https://skillhub.cn',
  'https://cdn.skillhub.cn',
  'https://skillhub-1388575217.cos.accelerate.myqcloud.com',
])
const MAX_ARCHIVE_BYTES = 12 * 1024 * 1024
const MAX_SKILL_BYTES = 8 * 1024 * 1024
const MAX_FILES = 128
const MAX_ARCHIVE_ENTRIES = 10000
const safeRepo = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/
const safeSlug = /^[A-Za-z0-9_.-]{1,120}$/
const safeNamespace = /^[A-Za-z0-9_.-]{0,120}$/
const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, max) : ''
const integer = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0

async function fetchPublic(url: URL, timeoutMs = 12000, init: RequestInit = {}): Promise<Response> {
  const publicHttps = (u: URL) => u.protocol === 'https:' && !u.username && !u.password && !u.port
  if (!publicHttps(url) || !MARKET_HOSTS.has(url.hostname)) throw new Error(t('市场地址不受支持。'))
  const skillHubDownload = url.origin === 'https://api.skillhub.cn' && url.pathname === '/api/v1/download'
  let current = url
  const signal = AbortSignal.timeout(timeoutMs)
  for (let redirect = 0; redirect <= 3; redirect++) {
    const response = await fetch(current, {
      ...init,
      redirect: 'manual',
      signal,
      headers: {
        accept: 'application/json',
        'user-agent': 'Kona',
        ...(init.headers ?? {}),
      },
    })
    if (response.status < 300 || response.status >= 400) return response
    const location = response.headers.get('location')
    await response.body?.cancel()
    if (!location || redirect === 3) throw new Error(t('市场重定向无效。'))
    const next = new URL(location, current)
    const archiveHandoff =
      skillHubDownload && current.origin === url.origin && SKILLHUB_ARCHIVE_ORIGINS.has(next.origin)
    if (!publicHttps(next) || (next.origin !== current.origin && !archiveHandoff))
      throw new Error(t('市场下载指向未知来源。'))
    current = next
  }
  throw new Error(t('市场请求未完成。'))
}

async function boundedBody(response: Response, maximum: number): Promise<Uint8Array> {
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(t('市场请求失败（') + response.status + '）。')
  }
  const size = Number(response.headers.get('content-length'))
  if (Number.isFinite(size) && size > maximum) {
    await response.body?.cancel()
    throw new Error(t('市场文件超过大小上限。'))
  }
  if (!response.body) throw new Error(t('市场响应为空。'))
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > maximum) {
        await reader.cancel()
        throw new Error(t('市场文件超过大小上限。'))
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const output = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    output.set(chunk, offset)
    offset += chunk.length
  }
  return output
}

async function marketJson(response: Response) {
  return JSON.parse(new TextDecoder().decode(await boundedBody(response, 3 * 1024 * 1024))) as unknown
}

async function directoryHtml(url: URL) {
  const response = await fetchPublic(url, 15000, { headers: { accept: 'text/html, application/xhtml+xml' } })
  if (response.headers.get('cf-mitigated') === 'challenge') {
    await response.body?.cancel()
    throw new Error(t('mcp.so 需要在网站上完成人机验证，暂时不能读取目录。'))
  }
  if ([403, 406, 429].includes(response.status)) {
    await response.body?.cancel()
    throw new Error(t('mcp.so 暂不接受目录请求（HTTP ') + response.status + '）。')
  }
  const html = new TextDecoder().decode(await boundedBody(response, 4 * 1024 * 1024)).replaceAll('\0', '')
  if (/<title[^>]*>\s*(just a moment|access denied)|id=["']challenge-running/i.test(html))
    throw new Error(t('mcp.so 需要在网站上完成人机验证，暂时不能读取目录。'))
  if (!/<html\b/i.test(html)) throw new Error(t('mcp.so 返回的内容不是目录页面。'))
  return html
}

export async function searchSkillMarket(
  source: SkillMarketSource,
  query: string,
  page = 1,
): Promise<SkillMarketPage> {
  const term = query.trim().slice(0, 120),
    pageNumber = Math.max(1, Math.min(40, Math.floor(page)))
  if (source === 'skills-sh') {
    const url = new URL('https://skills.sh/api/search')
    url.searchParams.set('q', term || 'ai')
    const response = await fetchPublic(url),
      data = (await marketJson(response)) as {
        skills?: Array<{ skillId?: string; name?: string; installs?: number; source?: string }>
      }
    if (!Array.isArray(data?.skills)) throw new Error(t('skills.sh 的返回格式无法识别。'))
    const items = data.skills
      .slice(0, 200)
      .flatMap((row): SkillMarketItem[] => {
        const repository = cleanText(row.source, 201),
          id = cleanText(row.skillId, 120),
          name = cleanText(row.name, 200)
        if (!safeRepo.test(repository) || !safeSlug.test(id) || !name) return []
        return [
          {
            key: 'skills-sh:' + repository + ':' + id,
            source,
            id,
            name,
            description: '',
            repository,
            installs: integer(row.installs),
            stars: null,
          },
        ]
      })
      .sort((a, b) => b.installs - a.installs)
    return { items, total: items.length, page: 1 }
  }
  if (source === 'skillhub') {
    const url = new URL('https://api.skillhub.cn/api/skills')
    url.searchParams.set('page', String(pageNumber))
    url.searchParams.set('pageSize', '24')
    url.searchParams.set('sortBy', 'score')
    url.searchParams.set('order', 'desc')
    if (term) url.searchParams.set('keyword', term)
    const response = await fetchPublic(url),
      data = (await marketJson(response)) as {
        data?: {
          total?: number
          skills?: Array<{
            slug?: string
            displayName?: string
            name?: string
            description?: string
            description_zh?: string
            downloads?: number
            installs?: number
            stars?: number
            namespace?: { handle?: string }
          }>
        }
      }
    if (!Array.isArray(data?.data?.skills)) throw new Error(t('SkillHub 的返回格式无法识别。'))
    const rows = data.data.skills
    const items = rows.slice(0, 24).flatMap((row): SkillMarketItem[] => {
      const slug = cleanText(row.slug, 120),
        namespace = cleanText(row.namespace?.handle, 120),
        name = cleanText(row.displayName || row.name, 200)
      if (!safeSlug.test(slug) || !safeNamespace.test(namespace) || !name) return []
      return [
        {
          key: 'skillhub:' + namespace + '/' + slug,
          source,
          id: slug,
          slug,
          namespace,
          name,
          description: cleanText(row.description_zh || row.description, 1200),
          repository: namespace,
          installs: integer(row.downloads ?? row.installs),
          stars: integer(row.stars),
        },
      ]
    })
    return { items, total: integer(data.data?.total) || items.length, page: pageNumber }
  }
  if (source === 'github') {
    if (term.length < 2) return { items: [], total: 0, page: pageNumber }
    const url = new URL('https://api.github.com/search/repositories')
    url.searchParams.set('q', term + ' skill in:name,description,readme')
    url.searchParams.set('page', String(pageNumber))
    url.searchParams.set('per_page', '24')
    const response = await fetchPublic(url),
      data = (await marketJson(response)) as {
        total_count?: number
        items?: Array<{
          full_name?: string
          name?: string
          description?: string | null
          stargazers_count?: number
        }>
      }
    if (!Array.isArray(data?.items)) throw new Error(t('GitHub 的返回格式无法识别。'))
    const rows = data.items
    const items = rows.slice(0, 24).flatMap((row): SkillMarketItem[] => {
      const repository = cleanText(row.full_name, 201),
        name = cleanText(row.name, 200)
      if (!safeRepo.test(repository) || !name) return []
      return [
        {
          key: 'github:' + repository,
          source,
          id: repository,
          name,
          description: cleanText(row.description, 1200),
          repository,
          installs: 0,
          stars: integer(row.stargazers_count),
        },
      ]
    })
    return { items, total: integer(data.total_count), page: pageNumber }
  }
  throw new Error(t('不支持的市场来源。'))
}

interface ZipEntry {
  unavailable: boolean
  offset: number
  compressed: number
  uncompressed: number
  method: number
  crc: number
}
function inspectZip(bytes: Uint8Array): Map<string, ZipEntry> {
  let end = -1
  for (let at = Math.max(0, bytes.length - 65557); at <= bytes.length - 22; at++)
    if (bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 0x05 && bytes[at + 3] === 0x06)
      end = at
  if (end < 0) throw new Error(t('Skill 包不是有效 ZIP。'))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    count = view.getUint16(end + 10, true),
    centralSize = view.getUint32(end + 12, true),
    centralOffset = view.getUint32(end + 16, true)
  if (count > MAX_ARCHIVE_ENTRIES || centralSize > 4 * 1024 * 1024 || centralOffset + centralSize > end)
    throw new Error(t('Skill 包目录超出上限。'))
  const entries = new Map<string, ZipEntry>()
  let cursor = centralOffset
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50)
      throw new Error(t('Skill 包目录损坏。'))
    const flags = view.getUint16(cursor + 8, true),
      method = view.getUint16(cursor + 10, true),
      crc = view.getUint32(cursor + 16, true)
    const compressed = view.getUint32(cursor + 20, true),
      uncompressed = view.getUint32(cursor + 24, true),
      nameLength = view.getUint16(cursor + 28, true),
      extraLength = view.getUint16(cursor + 30, true),
      commentLength = view.getUint16(cursor + 32, true),
      external = view.getUint32(cursor + 38, true),
      offset = view.getUint32(cursor + 42, true)
    if (
      flags & 1 ||
      (method !== 0 && method !== 8) ||
      compressed === 0xffffffff ||
      uncompressed === 0xffffffff ||
      offset === 0xffffffff
    )
      throw new Error(t('Skill 包包含不支持的 ZIP 项。'))
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLength),
      name = new TextDecoder('utf-8', { fatal: true }).decode(nameBytes)
    cursor += 46 + nameLength + extraLength + commentLength
    if (
      !name ||
      name.includes('\\') ||
      name.includes('\0') ||
      name.startsWith('/') ||
      /^[A-Za-z]:/.test(name)
    )
      throw new Error(t('Skill 包包含不安全路径。'))
    const parts = name.replace(/\/$/, '').split('/')
    if (parts.some((part) => !part || part === '.' || part === '..'))
      throw new Error(t('Skill 包包含不安全路径。'))
    const mode = external >>> 16,
      kind = mode & 0o170000
    if (name.endsWith('/')) continue
    if (entries.has(name)) throw new Error(t('Skill 包含重复文件名。'))
    const unavailable = (kind !== 0 && kind !== 0o100000) || uncompressed > MAX_SKILL_BYTES
    entries.set(name, { unavailable, offset, compressed, uncompressed, method, crc })
  }
  return entries
}

function safeArchive(
  bytes: Uint8Array,
  entries: Map<string, ZipEntry>,
  selected: Set<string>,
): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    output: Record<string, Uint8Array> = Object.create(null)
  let total = 0
  for (const name of selected) {
    const entry = entries.get(name)
    if (!entry) throw new Error(t('Skill 包目录已变化。'))
    if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== 0x04034b50)
      throw new Error(t('Skill 包文件头损坏。'))
    const flags = view.getUint16(entry.offset + 6, true),
      method = view.getUint16(entry.offset + 8, true),
      nameLength = view.getUint16(entry.offset + 26, true),
      extraLength = view.getUint16(entry.offset + 28, true)
    if (flags & 1 || method !== entry.method) throw new Error(t('Skill 包文件头不匹配。'))
    const localName = new TextDecoder('utf-8', { fatal: true }).decode(
      bytes.subarray(entry.offset + 30, entry.offset + 30 + nameLength),
    )
    if (localName !== name) throw new Error(t('Skill 包文件头名称不匹配。'))
    const start = entry.offset + 30 + nameLength + extraLength
    if (start + entry.compressed > bytes.length) throw new Error(t('Skill 包数据损坏。'))
    const compressed = bytes.subarray(start, start + entry.compressed)
    const value =
      entry.method === 0
        ? Buffer.from(compressed)
        : inflateRawSync(compressed, { maxOutputLength: Math.max(1, entry.uncompressed + 1) })
    if (value.length !== entry.uncompressed || crc32(value) !== entry.crc)
      throw new Error(t('Skill 包内容校验失败。'))
    total += value.length
    if (total > MAX_SKILL_BYTES || Object.keys(output).length >= MAX_FILES)
      throw new Error(t('Skill 包文件数量或解压大小超过上限。'))
    output[name] = new Uint8Array(value)
  }
  return output
}
function folderOf(path: string) {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')))
}

/** The directory listing can describe many Skills; inflate only the selected installation. */
export function inspectSkillArchive(
  bytes: Uint8Array,
  item: SkillMarketItem,
  choice?: SkillMarketChoice,
): SkillMarketInspection {
  const revision = createHash('sha256').update(bytes).digest('hex')
  if (choice && choice.revision !== revision) throw new Error(t('市场包版本已改变，请重新打开条目。'))
  const entries = inspectZip(bytes)
  const skillPaths = [...entries.keys()]
    .filter(
      (path) =>
        (path === 'SKILL.md' || path.endsWith('/SKILL.md')) &&
        !path.split('/').some((part) => part.toLowerCase() === '.git'),
    )
    .sort()
  const roots = new Set(skillPaths.map(folderOf))
  let paths = skillPaths
  if (item.source === 'skills-sh') {
    paths = skillPaths.filter((path) => folderOf(path).split('/').at(-1) === item.id)
    if (!paths.length) {
      let inspectedBytes = 0
      for (const path of skillPaths) {
        const meta = entries.get(path)!
        if (meta.unavailable || meta.uncompressed > 512 * 1024) continue
        inspectedBytes += meta.uncompressed
        if (inspectedBytes > 16 * 1024 * 1024) throw new Error(t('正文目录过大，请从 GitHub 仓库中选择 Skill。'))
        const raw = safeArchive(bytes, entries, new Set([path]))[path]!
        try {
          const data = skillMetadata(new TextDecoder('utf-8', { fatal: true }).decode(raw))
          if (data.name === item.id || data.name === item.name) paths.push(path)
        } catch {
          /* Another Skill may still match the selected market entry. */
        }
      }
    }
  }
  if (!paths.length) throw new Error(t('市场包中找不到所选的 SKILL.md。'))
  const selected = choice?.path ?? paths[0]!
  if (!paths.includes(selected)) throw new Error(t('所选文件不属于这个市场条目。'))
  const variants = paths.map((path) => {
    const folder = folderOf(path)
    const label = item.source === 'skillhub' ? folder : folder.split('/').slice(1).join('/')
    return { path, label: label || item.name }
  })
  const listing = { revision, selected, variants }
  const root = folderOf(selected)
  const selectedFiles = new Set([selected])
  let size = 0
  for (const [path, meta] of entries) {
    if (root && !path.startsWith(root + '/')) continue
    const relative = root ? path.slice(root.length + 1) : path
    if (relative === 'SKILL.md.disabled' || relative.split('/').some((part) => part.toLowerCase() === '.git'))
      continue
    let parent = folderOf(path)
    while (parent && !roots.has(parent)) parent = folderOf(parent)
    if (parent !== root) continue
    selectedFiles.add(path)
    size += meta.uncompressed
    if (
      meta.unavailable ||
      size > MAX_SKILL_BYTES ||
      selectedFiles.size > MAX_FILES ||
      (path === selected && meta.uncompressed > 512 * 1024)
    ) {
      return { ...listing, bundle: null, issue: t('这个 Skill 含链接、特殊文件或超出导入上限。') }
    }
  }
  const files = safeArchive(bytes, entries, selectedFiles)
  let text: string, metadata: Record<string, unknown>
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(files[selected])
    metadata = skillMetadata(text)
  } catch {
    return { ...listing, bundle: null, issue: t('SKILL.md 的编码或 YAML 无法解析。') }
  }
  const dirName = root.split('/').at(-1) || item.id
  const suggested = [metadata.name, dirName, item.id].find(
    (value): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value),
  )
  const resources: SkillFileInput[] = [...selectedFiles]
    .filter((path) => path !== selected)
    .map((path) => ({
      path: root ? path.slice(root.length + 1) : path,
      data: Buffer.from(files[path]!).toString('base64'),
    }))
  const bundle: SkillMarketBundle = { name: suggested ?? 'imported-skill', text, files: resources }
  return { ...listing, bundle, issue: null }
}

export async function inspectMarketSkill(
  item: SkillMarketItem,
  choice?: SkillMarketChoice,
): Promise<SkillMarketInspection> {
  let url: URL
  if (item.source === 'skillhub') {
    if (!safeSlug.test(item.slug ?? '') || !safeNamespace.test(item.namespace ?? ''))
      throw new Error(t('市场条目标识无效。'))
    url = new URL('https://api.skillhub.cn/api/v1/download')
    url.searchParams.set('slug', item.slug!)
    if (item.namespace) url.searchParams.set('namespace', item.namespace)
  } else {
    if (
      !safeRepo.test(item.repository) ||
      item.repository.split('/').some((part) => part === '.' || part === '..')
    )
      throw new Error(t('市场仓库标识无效。'))
    url = new URL('https://codeload.github.com/' + item.repository + '/zip/HEAD')
  }
  return inspectSkillArchive(
    await boundedBody(
      await fetchPublic(url, 45000, { headers: { accept: 'application/zip, application/octet-stream' } }),
      MAX_ARCHIVE_BYTES,
    ),
    item,
    choice,
  )
}

const safeMcpId = /^@?[A-Za-z0-9_.-]{1,120}\/[A-Za-z0-9_.-]{1,120}$/
const values = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => cleanText(entry, 160))
        .filter(Boolean)
        .slice(0, 32)
    : []

export async function searchMcpMarket(
  query: string,
  page = 1,
  source: 'modelscope' | 'mcpso' = 'modelscope',
): Promise<{ items: McpMarketItem[]; total: number; page: number }> {
  const term = query.trim().slice(0, 200),
    pageNumber = Math.max(1, Math.min(40, Math.floor(page)))
  if (source === 'mcpso') {
    const url = new URL(term ? '/search' : '/servers', 'https://mcp.so')
    if (term) url.searchParams.set('q', term)
    const items = parseDirectoryPage(await directoryHtml(url))
    return {
      items: items.slice((pageNumber - 1) * 24, pageNumber * 24),
      total: items.length,
      page: pageNumber,
    }
  }
  const response = await fetchPublic(new URL('https://modelscope.cn/openapi/v1/mcp/servers'), 15000, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ search: term, page_number: pageNumber, page_size: 24 }),
  })
  if (!response.ok) throw new Error(t('MCP 市场搜索失败（') + response.status + '）。')
  const payload = (await marketJson(response)) as {
    success?: boolean
    message?: string
    data?: { total_count?: number; mcp_server_list?: Array<Record<string, unknown>> }
  }
  if (payload.success === false || !Array.isArray(payload.data?.mcp_server_list))
    throw new Error(t('MCP 市场返回格式无法识别。'))
  const items = payload.data.mcp_server_list.slice(0, 24).flatMap((row): McpMarketItem[] => {
    const id = cleanText(row.id, 242),
      name = cleanText(row.name, 200) || id
    if (!safeMcpId.test(id) || !name) return []
    const tags = values(row.tags).concat(values(row.categories)).slice(0, 16)
    return [
      {
        key: 'modelscope:' + id,
        source: 'modelscope',
        id,
        name,
        description: cleanText(row.description, 1500),
        publisher: cleanText(row.publisher, 200),
        tags,
      },
    ]
  })
  return { items, total: integer(payload.data?.total_count) || items.length, page: pageNumber }
}

function marketDefinition(
  candidate: ReturnType<typeof extractMcpCandidates>[number],
): McpMarketCandidate | null {
  const definition = candidate.definition,
    requiredSecrets = values(definition.requiredSecrets)
  try {
    validateMcpDefinition(definition)
  } catch {
    return null
  }
  if (definition.transport.kind === 'stdio') {
    const references: Record<string, string> = {}
    for (const [key, value] of Object.entries(definition.transport.env))
      if (value.kind === 'env' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.name)) references[key] = value.name
    const input: McpDefinitionInput = {
      name: candidate.serverName,
      transport: 'stdio',
      command: definition.transport.command,
      args: definition.transport.args,
      ...(definition.transport.cwd ? { cwd: definition.transport.cwd } : {}),
      url: '',
      references,
      enabled: true,
      preserveCredentials: true,
    }
    return {
      input,
      label: candidate.label,
      description: cleanText(definition.description ?? '', 1000),
      requiredSecrets,
    }
  }
  {
    const references: Record<string, string> = {}
    for (const [key, value] of Object.entries(definition.transport.headers))
      if (value.kind === 'env' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.name)) references[key] = value.name
    const input: McpDefinitionInput = {
      name: candidate.serverName,
      transport: definition.transport.kind,
      command: '',
      args: [],
      url: definition.transport.url,
      references,
      enabled: true,
      preserveCredentials: true,
    }
    return {
      input,
      label: candidate.label,
      description: cleanText(definition.description ?? '', 1000),
      requiredSecrets,
    }
  }
}

export async function fetchMcpMarketCandidates(item: McpMarketItem): Promise<McpMarketCandidate[]> {
  if (item.source === 'mcpso') {
    if (!/^[\w.~-]{1,200}$/.test(item.id) || item.id === '.' || item.id === '..')
      throw new Error(t('mcp.so 条目标识无效。'))
    const html = await directoryHtml(new URL('https://mcp.so/servers/' + encodeURIComponent(item.id)))
    return extractMcpCandidates(parseMcpSoConfigs(html))
      .map(marketDefinition)
      .filter((candidate) => candidate !== null)
      .slice(0, 32)
  }
  if (!safeMcpId.test(item.id) || item.id.split('/').some((part) => part === '.' || part === '..'))
    throw new Error(t('MCP 市场条目标识无效。'))
  const path = item.id.split('/').map(encodeURIComponent).join('/')
  const response = await fetchPublic(new URL('https://modelscope.cn/openapi/v1/mcp/servers/' + path), 15000)
  if (!response.ok) throw new Error(t('MCP 市场详情读取失败（') + response.status + '）。')
  const payload = (await marketJson(response)) as {
    success?: boolean
    message?: string
    data?: Record<string, unknown>
  }
  if (
    payload.success === false ||
    !payload.data ||
    payload.data.id !== item.id ||
    !Array.isArray(payload.data.server_config)
  )
    throw new Error(t('MCP 市场未提供可导入配置。'))
  const envSchema =
    payload.data.env_schema &&
    typeof payload.data.env_schema === 'object' &&
    !Array.isArray(payload.data.env_schema)
      ? (payload.data.env_schema as Record<string, unknown>)
      : {}
  const parsed = extractMcpCandidates(payload.data.server_config, {
    description: cleanText(payload.data.description, 1500),
    extraSecrets: values(envSchema.required),
  })
  return parsed
    .map(marketDefinition)
    .filter((value): value is McpMarketCandidate => value !== null)
    .slice(0, 20)
}
