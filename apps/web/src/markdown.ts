import { t } from './i18n'
import { Lexer, type Token, type Tokens } from 'marked'
import { h, type VNodeChild } from 'vue'
import { decodeHTML } from 'entities'

/** Non-interactive text for the three-line turn preview. Links and images contribute their labels. */
export function markdownExcerpt(source: string): string {
  function text(token: Token): string {
    if (token.type === 'space' || token.type === 'br') return '\n'
    if (token.type === 'list') return token.items.map(text).join('\n')
    if ('tokens' in token && token.tokens) return token.tokens.map(text).join('')
    if (token.type === 'html') return String(token.text ?? token.raw).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')
    return 'text' in token ? String(token.text) : token.raw
  }
  return decodeHTML(Lexer.lex(source).map(text).join('\n')).replace(/\n{2,}/g, '\n').trim()
}

export function externalLink(value: string): string | null {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null } catch { return null }
}

/** GitHub-compatible heading anchor slug (keeps CJK and ASCII alphanumerics). */
export function headingSlug(text: string): string {
  return decodeHTML(text)
    .trim()
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ch => (ch === '-' || ch === '_' ? ch : ''))
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export interface MarkdownImageAttributes {
  width?: string
  height?: string
  title?: string
}

export interface MarkdownRenderOptions {
  table?: (table: VNodeChild) => VNodeChild
  code?: (text: string, language: string, streaming?: boolean) => VNodeChild
  file?: (url: string, children: VNodeChild) => VNodeChild
  image?: (url: string, alt: string, attrs?: MarkdownImageAttributes) => VNodeChild
  anchor?: (slug: string, event: MouseEvent) => void
  streaming?: boolean
}

export interface MarkdownBlock {
  kind: 'token' | 'tokens' | 'fallback'
  raw: string
  tokens?: Token[]
}

const MAX_MARKDOWN_LENGTH = 80000
const MAX_MARKDOWN_DEPTH = 32
const MAX_MARKDOWN_NODES = 5000

const SAFE_VOID_TAGS = new Set(['br', 'hr', 'img', 'source'])
const SAFE_CONTAINER_TAGS = new Set([
  'div', 'p', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'figure', 'figcaption',
  'details', 'summary', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'picture',
  'a', 'span', 'strong', 'b', 'em', 'i', 'u', 'ins', 'del', 's',
  'code', 'kbd', 'sub', 'sup', 'small', 'mark', 'abbr', 'q', 'cite',
])
const TABLE_STRUCTURAL_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'details'])
const ALIGNABLE_TAGS = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td'])
const VALIGNABLE_TAGS = new Set(['thead', 'tbody', 'tfoot', 'tr', 'th', 'td'])
const WIDTH_TAGS = new Set(['table', 'th', 'td'])
const ALLOWED_ALIGN = new Set(['left', 'center', 'right', 'justify'])
const ALLOWED_VALIGN = new Set(['top', 'middle', 'bottom', 'baseline'])

type HtmlPiece =
  | { kind: 'comment' }
  | { kind: 'text'; text: string }
  | { kind: 'raw'; text: string }
  | { kind: 'void'; tag: string; attrs: Record<string, string> }
  | { kind: 'open'; tag: string; attrs: Record<string, string> }
  | { kind: 'close'; tag: string }

const HTML_PIECE_RE = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g
const HTML_ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function parseHtmlAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (!raw) return attrs
  HTML_ATTR_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HTML_ATTR_RE.exec(raw)) !== null) {
    const name = match[1]!.toLowerCase()
    if (name.startsWith('on') || name === 'style') continue
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[name] = decodeHTML(value)
  }
  return attrs
}

function tokenizeHtmlChunk(source: string): HtmlPiece[] {
  const pieces: HtmlPiece[] = []
  HTML_PIECE_RE.lastIndex = 0
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HTML_PIECE_RE.exec(source)) !== null) {
    if (match.index > lastIndex) {
      pieces.push({ kind: 'text', text: source.slice(lastIndex, match.index) })
    }
    lastIndex = HTML_PIECE_RE.lastIndex
    const full = match[0]
    if (full.startsWith('<!--')) {
      pieces.push({ kind: 'comment' })
      continue
    }
    if (match[1]) {
      const tag = match[1].toLowerCase()
      if (SAFE_CONTAINER_TAGS.has(tag)) pieces.push({ kind: 'close', tag })
      else if (SAFE_VOID_TAGS.has(tag)) continue
      else pieces.push({ kind: 'raw', text: full })
      continue
    }
    const tag = match[2]!.toLowerCase()
    const selfClosing = match[4] === '/'
    if (SAFE_VOID_TAGS.has(tag)) {
      pieces.push({ kind: 'void', tag, attrs: parseHtmlAttributes(match[3] ?? '') })
    } else if (SAFE_CONTAINER_TAGS.has(tag)) {
      const attrs = parseHtmlAttributes(match[3] ?? '')
      if (selfClosing) {
        pieces.push({ kind: 'open', tag, attrs })
        pieces.push({ kind: 'close', tag })
      } else {
        pieces.push({ kind: 'open', tag, attrs })
      }
    } else {
      pieces.push({ kind: 'raw', text: full })
    }
  }
  if (lastIndex < source.length) {
    pieces.push({ kind: 'text', text: source.slice(lastIndex) })
  }
  return pieces
}

function safeDimension(value: string | undefined): string | undefined {
  if (!value) return undefined
  const match = value.trim().match(/^(\d{1,4})(px|%)?$/i)
  if (!match) return undefined
  const num = Number(match[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  const unit = (match[2] ?? 'px').toLowerCase()
  if (unit === '%') return `${Math.min(100, num)}%`
  return `${Math.min(2000, num)}px`
}

function safeSpan(value: string | undefined): number | undefined {
  if (!value) return undefined
  const num = Number.parseInt(value.trim(), 10)
  return Number.isFinite(num) && num >= 1 && num <= 50 ? num : undefined
}

function scrollToAnchor(slug: string, event: MouseEvent) {
  event.preventDefault()
  const target = event.currentTarget instanceof Element ? event.currentTarget : null
  const root = target?.closest('.markdown-message')
  if (!root) return
  for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (headingSlug(heading.textContent ?? '') === slug) {
      heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
  }
}

function decodeAnchorHref(href: string): string {
  const raw = href.slice(1)
  let decoded = raw
  try { decoded = decodeURIComponent(raw) } catch {}
  return headingSlug(decoded) || decoded.trim().toLowerCase()
}

function updateOpenHtmlTags(openTags: string[], rawHtml: string) {
  for (const piece of tokenizeHtmlChunk(rawHtml)) {
    if (piece.kind === 'open') {
      if ((piece.tag === 'td' || piece.tag === 'th') && (openTags.at(-1) === 'td' || openTags.at(-1) === 'th')) {
        openTags.pop()
      } else if (piece.tag === 'tr') {
        if (openTags.at(-1) === 'td' || openTags.at(-1) === 'th') openTags.pop()
        if (openTags.at(-1) === 'tr') openTags.pop()
      }
      openTags.push(piece.tag)
    } else if (piece.kind === 'close') {
      for (let i = openTags.length - 1; i >= 0; i--) {
        if (openTags[i] === piece.tag) {
          openTags.length = i
          break
        }
      }
    }
  }
}

interface OpenHtmlFrame {
  tag: string
  attrs: Record<string, string>
  children: VNodeChild[]
}

// Only known nodes become Vue elements. No parser output is passed to innerHTML.
// Local resources are optional callbacks; images never trigger network requests.
function renderMarkdownTokens(tokens: Token[], link: (url: string) => void, copyButton: (text: string) => VNodeChild, options: MarkdownRenderOptions = {}): VNodeChild[] {
  let count = 0
  const bump = () => { if (++count > MAX_MARKDOWN_NODES) throw new Error('Markdown node limit') }

  function renderLinkNode(rawHref: string, title: string | undefined, children: VNodeChild[]): VNodeChild {
    const href = rawHref.trim()
    if (href.startsWith('#') && href.length > 1) {
      const slug = decodeAnchorHref(href)
      return h('a', {
        href: `#${slug}`,
        class: 'markdown-anchor-link',
        ...(title ? { 'aria-description': title.slice(0, 300) } : {}),
        onClick: (event: MouseEvent) => {
          if (options.anchor) { event.preventDefault(); options.anchor(slug, event) }
          else scrollToAnchor(slug, event)
        },
      }, children)
    }
    const url = externalLink(href)
    if (url) {
      return h('a', {
        href: url,
        ...(title ? { 'aria-description': title.slice(0, 300) } : {}),
        onClick: (event: MouseEvent) => { event.preventDefault(); link(url) },
      }, children)
    }
    if (options.file) return options.file(href, children)
    return h('span', children)
  }

  function renderImageNode(rawSrc: string, rawAlt: string, attrs?: MarkdownImageAttributes): VNodeChild {
    const src = rawSrc.trim()
    const alt = rawAlt || t('图片')
    if (options.image && src && !/^(?:javascript|vbscript|data):/i.test(src)) {
      return options.image(src, alt, attrs)
    }
    return h('span', { class: 'markdown-image-label' }, alt)
  }

  function buildHtmlElement(tag: string, attrs: Record<string, string>, children: VNodeChild[]): VNodeChild {
    if (tag === 'picture') return children.length === 1 ? children[0]! : h('span', children)
    if (tag === 'a') return renderLinkNode(attrs.href ?? '', attrs.title, children)

    const props: Record<string, unknown> = {}
    const style: Record<string, string> = {}

    if (ALIGNABLE_TAGS.has(tag) && attrs.align) {
      const align = attrs.align.trim().toLowerCase()
      if (ALLOWED_ALIGN.has(align)) {
        style.textAlign = align
        if (align === 'center') props.class = 'markdown-align-center'
      }
    }
    if (VALIGNABLE_TAGS.has(tag) && attrs.valign) {
      const valign = attrs.valign.trim().toLowerCase()
      if (ALLOWED_VALIGN.has(valign)) style.verticalAlign = valign
    }
    if (WIDTH_TAGS.has(tag)) {
      const width = safeDimension(attrs.width)
      if (width) style.width = width
    }
    if (tag === 'td' || tag === 'th') {
      const colspan = safeSpan(attrs.colspan)
      const rowspan = safeSpan(attrs.rowspan)
      if (colspan) props.colspan = colspan
      if (rowspan) props.rowspan = rowspan
    }
    if (tag === 'details' && Object.prototype.hasOwnProperty.call(attrs, 'open')) {
      props.open = true
    }
    if (tag === 'ol' && attrs.start) {
      const start = Number.parseInt(attrs.start, 10)
      if (Number.isFinite(start)) props.start = start
    }
    if (attrs.title && (tag === 'abbr' || tag === 'span')) {
      props['aria-description'] = attrs.title.slice(0, 300)
    }
    if (Object.keys(style).length > 0) props.style = style

    const node = h(tag, props, children)
    if (tag === 'table') {
      return options.table ? options.table(node) : h('div', { class: 'markdown-table' }, [node])
    }
    return node
  }

  function render(list: Token[], depth = 0): VNodeChild[] {
    if (depth > MAX_MARKDOWN_DEPTH) throw new Error('Markdown nesting limit')
    const stack: OpenHtmlFrame[] = [{ tag: '__root__', attrs: {}, children: [] }]
    const top = () => stack[stack.length - 1]!

    const closeFrame = () => {
      const frame = stack.pop()!
      const built = buildHtmlElement(frame.tag, frame.attrs, frame.children)
      if (built !== null && built !== undefined) top().children.push(built)
    }

    for (const value of list) {
      bump()
      const token = value as Tokens.Generic
      const nested = () => render(token.tokens ?? [], depth + 1)

      if (token.type === 'html') {
        for (const piece of tokenizeHtmlChunk(String(token.text ?? token.raw))) {
          if (piece.kind === 'comment') continue
          if (piece.kind === 'raw') {
            top().children.push(piece.text)
            continue
          }
          if (piece.kind === 'text') {
            if (TABLE_STRUCTURAL_TAGS.has(top().tag) && piece.text.trim() === '') continue
            top().children.push(decodeHTML(piece.text))
            continue
          }
          if (piece.kind === 'void') {
            bump()
            if (piece.tag === 'br') top().children.push(h('br'))
            else if (piece.tag === 'hr') top().children.push(h('hr'))
            else if (piece.tag === 'img') {
              const width = safeDimension(piece.attrs.width)
              const height = safeDimension(piece.attrs.height)
              const title = piece.attrs.title?.slice(0, 300)
              const imgAttrs: MarkdownImageAttributes = {
                ...(width ? { width } : {}),
                ...(height ? { height } : {}),
                ...(title ? { title } : {}),
              }
              top().children.push(renderImageNode(piece.attrs.src ?? '', piece.attrs.alt ?? '', imgAttrs))
            }
            continue
          }
          if (piece.kind === 'open') {
            bump()
            if (depth + stack.length > MAX_MARKDOWN_DEPTH) throw new Error('Markdown nesting limit')
            if ((piece.tag === 'td' || piece.tag === 'th') && (top().tag === 'td' || top().tag === 'th')) {
              closeFrame()
            } else if (piece.tag === 'tr') {
              if (top().tag === 'td' || top().tag === 'th') closeFrame()
              if (top().tag === 'tr') closeFrame()
            }
            stack.push({ tag: piece.tag, attrs: piece.attrs, children: [] })
            continue
          }
          if (piece.kind === 'close') {
            let matchIndex = -1
            for (let i = stack.length - 1; i >= 1; i--) {
              if (stack[i]!.tag === piece.tag) { matchIndex = i; break }
            }
            if (matchIndex >= 1) {
              while (stack.length > matchIndex) closeFrame()
            }
          }
        }
        continue
      }

      let rendered: VNodeChild = null
      switch (token.type) {
        case 'space': case 'def': case 'checkbox': rendered = null; break
        case 'text': rendered = token.tokens ? nested() : decodeHTML(String(token.text ?? token.raw)); break
        case 'escape': rendered = decodeHTML(String(token.text ?? token.raw)); break
        case 'paragraph': rendered = h('p', nested()); break
        case 'heading': rendered = h(`h${Math.max(1, Math.min(6, Number(token.depth)))}`, nested()); break
        case 'strong': rendered = h('strong', nested()); break
        case 'em': rendered = h('em', nested()); break
        case 'del': rendered = h('del', nested()); break
        case 'codespan': rendered = h('code', String(token.text)); break
        case 'br': rendered = h('br'); break
        case 'hr': rendered = h('hr'); break
        case 'blockquote': rendered = h('blockquote', nested()); break
        case 'code':
          rendered = options.code
            ? options.code(String(token.text), String(token.lang ?? ''), options.streaming)
            : h('div', { class: 'markdown-code' }, [h('div', { class: 'markdown-code-heading' }, [h('span', String(token.lang ?? '').slice(0, 60)), copyButton(String(token.text))]), h('pre', [h('code', String(token.text))])])
          break
        case 'list':
          rendered = h(token.ordered ? 'ol' : 'ul', token.ordered ? { start: token.start || 1 } : {}, (token.items as Tokens.ListItem[]).map(item => h('li', [item.task ? h('span', { role: 'img', 'aria-label': item.checked ? t('已完成') : t('未完成') }, item.checked ? '☑ ' : '☐ ') : null, ...render(item.tokens, depth + 1)])))
          break
        case 'link':
          rendered = renderLinkNode(decodeHTML(String(token.href)), typeof token.title === 'string' ? token.title : undefined, nested())
          break
        case 'image':
          rendered = renderImageNode(decodeHTML(String(token.href)), String(token.text || t('图片')))
          break
        case 'table': {
          const cells = (row: Tokens.TableCell[], tag: 'th' | 'td') => row.map((cell, i) =>
            h(tag, { style: { textAlign: token.align?.[i] ?? 'left' } }, render(cell.tokens, depth + 1)))
          const table = h('table', [
            h('thead', [h('tr', cells(token.header, 'th'))]),
            h('tbody', (token.rows as Tokens.TableCell[][]).map(row => h('tr', cells(row, 'td')))),
          ])
          rendered = options.table ? options.table(table) : h('div', { class: 'markdown-table' }, [table])
          break
        }
        default: rendered = String(token.raw ?? '')
      }
      if (rendered !== null && rendered !== undefined) top().children.push(rendered)
    }

    while (stack.length > 1) closeFrame()
    return stack[0]!.children
  }

  return render(tokens)
}

/** Split Markdown into stable top-level blocks so streaming updates only re-render the active tail. */
export function markdownBlocks(source: string): MarkdownBlock[] {
  if (source.length > MAX_MARKDOWN_LENGTH) return [{ kind: 'fallback', raw: source }]
  try {
    const tokens = Lexer.lex(source, { gfm: true, breaks: false })
    if (tokens.some(token => token.type === 'def')) return [{ kind: 'tokens', raw: source, tokens }]
    const blocks: MarkdownBlock[] = []
    const openTags: string[] = []
    let group: Token[] = []
    let groupRaw = ''

    const flush = () => {
      if (!group.length) return
      blocks.push({ kind: group.length === 1 ? 'token' : 'tokens', raw: groupRaw, tokens: group })
      group = []
      groupRaw = ''
    }

    for (const token of tokens) {
      if (token.type === 'space') {
        if (openTags.length > 0) {
          group.push(token)
          groupRaw += token.raw
        }
        continue
      }
      if (openTags.length === 0 && token.type !== 'html') {
        blocks.push({ kind: 'token', raw: token.raw, tokens: [token] })
        continue
      }
      group.push(token)
      groupRaw += token.raw
      if (token.type === 'html') {
        updateOpenHtmlTags(openTags, String(token.text ?? token.raw))
      }
      if (openTags.length === 0) flush()
    }
    flush()
    return blocks
  } catch {
    return [{ kind: 'fallback', raw: source }]
  }
}

export function markdownBlockNodes(block: MarkdownBlock, link: (url: string) => void, copyButton: (text: string) => VNodeChild, options: MarkdownRenderOptions = {}): VNodeChild[] {
  if (block.kind === 'fallback' || !block.tokens) return [h('pre', { class: 'markdown-fallback' }, block.raw)]
  try { return renderMarkdownTokens(block.tokens, link, copyButton, options) }
  catch { return [h('pre', { class: 'markdown-fallback' }, block.raw)] }
}

export function markdownNodes(source: string, link: (url: string) => void, copyButton: (text: string) => VNodeChild, options: MarkdownRenderOptions = {}): VNodeChild[] {
  if (source.length > MAX_MARKDOWN_LENGTH) return [h('pre', { class: 'markdown-fallback' }, source)]
  try { return renderMarkdownTokens(Lexer.lex(source, { gfm: true, breaks: false }), link, copyButton, options) }
  catch { return [h('pre', { class: 'markdown-fallback' }, source)] }
}
