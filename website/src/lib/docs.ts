import type { MarkdownInstance } from 'astro'
import type { Locale } from '../i18n/content'
import { pageUrl, type SitePage } from '../utils/url'

const topics = [
  ['quick-start', '快速上手', 'Quick start'],
  ['agent-setup', 'Agent 接入', 'Agent setup'],
  ['workspace', '会话与工作区', 'Sessions & workspace'],
  ['git-workspace', 'Git 工作区', 'Git workspace'],
  ['work-overview', '任务与协作', 'Tasks & collaboration'],
  ['agent-capabilities', 'Skills 与 MCP', 'Skills & MCP'],
  ['usage-dashboard', '用量看板', 'Usage dashboard'],
  ['settings', '设置与快捷键', 'Settings & shortcuts'],
  ['readiness', '接入状态', 'Integration status'],
] as const

const sources = import.meta.glob<MarkdownInstance<Record<string, unknown>>>(
  ['../../../docs/*.md', '../../../docs/zh-CN/*.md', '../guides/*.md'],
  { eager: true },
)

function sourceFor(lang: Locale, slug: string) {
  const path = slug === 'quick-start'
    ? '../guides/' + lang + '.md'
    : '../../../docs/' + (lang === 'zh' ? 'zh-CN/' : '') + slug + '.md'
  const source = sources[path]
  if (!source) throw new Error('Missing Kona documentation: ' + path)
  return source
}

export function docPaths() {
  return [undefined, ...topics.map(([slug]) => slug)].map(slug => ({ params: { slug } }))
}

export function docPage(slug: string): SitePage {
  return slug ? `docs/${slug}` : 'docs'
}

export function getDocs(lang: Locale, slug: string) {
  const pages = topics.map(([id, zh, en]) => {
    const doc = sourceFor(lang, id)
    const headings = doc.getHeadings()
    const body = doc.rawContent()
      .replace(/<[^>]+>/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*`]/g, '')
      .toLowerCase()
      .split(/^## /m)
    return {
      id,
      label: lang === 'zh' ? zh : en,
      href: pageUrl(lang, docPage(id)),
      intro: body[0],
      title: headings.find(h => h.depth === 1)!.text,
      sections: headings.filter(h => h.depth === 2).map(({ slug, text }, i) => ({
        slug, text, keywords: body[i + 1] ?? '',
      })),
    }
  })
  if (!slug) return { pages }
  const source = sourceFor(lang, slug)
  const index = pages.findIndex(page => page.id === slug)
  const translated = sourceFor(lang === 'zh' ? 'en' : 'zh', slug).getHeadings().filter(h => h.depth === 2)
  const translations = Object.fromEntries(pages[index].sections.map(({ slug }, i) =>
    [encodeURIComponent(slug), translated[i]?.slug ?? ''],
  ))
  return { Content: source.Content, pages, index, translations }
}

export type DocPage = ReturnType<typeof getDocs>['pages'][number]
