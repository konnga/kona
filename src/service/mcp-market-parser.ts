export interface McpSoCard {
  slug: string
  name: string
  author: string
  description: string
  category: string
  iconUrl: string | null
}

export function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
}

function attributeValue(attributes: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}=(['"])([\\s\\S]*?)\\1`, 'i').exec(attributes)
  return match?.[2]
}

function plainText(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]+>/g, '')).trim()
}

function textByClasses(chunk: string, tag: string, requiredClasses: string[]): string {
  const pattern = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi')
  for (const match of chunk.matchAll(pattern)) {
    const classes = new Set((attributeValue(match[1] ?? '', 'class') ?? '').split(/\s+/))
    if (requiredClasses.every((name) => classes.has(name))) return plainText(match[2] ?? '')
  }
  return ''
}

/** 从 mcp.so 搜索/列表页解析服务器卡片。 */
export function parseMcpSoCards(html: string): McpSoCard[] {
  const cards: McpSoCard[] = []
  const seen = new Set<string>()
  const anchor = /<a\b[^>]*\bhref=(['"])\/servers\/([^'"?#]+)\1[^>]*>/gi
  let match = anchor.exec(html)
  while (match) {
    const slug = match[2]!
    const next = anchor.exec(html)
    const chunk = html.slice(match.index, next?.index ?? Math.min(html.length, match.index + 6_000))
    match = next
    if (seen.has(slug)) continue

    const name = textByClasses(chunk, 'h3', [])
    if (!name) continue
    seen.add(slug)
    const image = /<img\b([^>]*)>/i.exec(chunk)
    const imageUrl = image ? attributeValue(image[1] ?? '', 'src') : undefined
    cards.push({
      slug,
      name,
      author: textByClasses(chunk, 'p', ['truncate', 'text-xs']),
      description: textByClasses(chunk, 'p', ['line-clamp-2']),
      category: textByClasses(chunk, 'span', ['tracking-wide', 'uppercase']),
      iconUrl: imageUrl?.startsWith('https://') ? decodeHtmlEntities(imageUrl) : null,
    })
  }

  if (cards.length === 0 && /href=(['"])\/servers\//i.test(html)) {
    throw new Error('mcp.so 页面结构已变化，暂时无法解析搜索结果')
  }
  return cards
}

/** 提取详情页 code 块中包含 mcpServers 的安装配置 JSON。 */
export function parseMcpSoConfigs(html: string): unknown[] {
  const configs: unknown[] = []
  const seen = new Set<string>()
  for (const match of html.matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/gi)) {
    const text = plainText(match[1] ?? '')
    if (!text.startsWith('{') || !text.includes('"mcpServers"')) continue
    try {
      const parsed = JSON.parse(text) as unknown
      const key = JSON.stringify(parsed)
      if (seen.has(key)) continue
      seen.add(key)
      configs.push(parsed)
    } catch {
      // README 中的示例片段可能不是完整 JSON，忽略
    }
  }
  return configs
}
