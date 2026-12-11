import { Lexer, type Token, type Tokens } from 'marked'
import { h, type VNodeChild } from 'vue'
import { decodeHTML } from 'entities'

/** Non-interactive text for the three-line turn preview. Links and images contribute their labels. */
export function markdownExcerpt(source: string): string {
  function text(token: Token): string {
    if (token.type === 'space' || token.type === 'br') return '\n'
    if (token.type === 'list') return token.items.map(text).join('\n')
    if ('tokens' in token && token.tokens) return token.tokens.map(text).join('')
    return 'text' in token ? String(token.text) : token.raw
  }
  return decodeHTML(Lexer.lex(source).map(text).join('\n')).replace(/\n{2,}/g, '\n').trim()
}

export function externalLink(value: string): string | null {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null } catch { return null }
}
// Only known nodes become Vue elements. No parser output is passed to innerHTML.
// Local resources are optional callbacks; images never trigger network requests.
export function markdownNodes(source: string, link: (url: string) => void, copyButton: (text: string) => VNodeChild, options: { table?: (table: VNodeChild) => VNodeChild; code?: (text: string, language: string) => VNodeChild; file?: (url: string, children: VNodeChild) => VNodeChild; image?: (url: string, alt: string) => VNodeChild } = {}): VNodeChild[] {
  if (source.length > 80000) return [h('pre', { class: 'markdown-fallback' }, source)]
  let count = 0
  function render(tokens: Token[], depth = 0): VNodeChild[] {
    if (depth > 32) throw new Error('Markdown nesting limit')
    return tokens.map(value => {
      if (++count > 5000) throw new Error('Markdown node limit')
      const token = value as Tokens.Generic, nested = () => render(token.tokens ?? [], depth + 1)
      switch (token.type) {
        case 'space': case 'def': return null
        case 'text': return token.tokens ? nested() : decodeHTML(String(token.text ?? token.raw))
        case 'escape': return decodeHTML(String(token.text ?? token.raw))
        case 'html': return String(token.text ?? token.raw)
        case 'paragraph': return h('p', nested())
        case 'heading': return h(`h${Math.max(1, Math.min(6, Number(token.depth)))}`, nested())
        case 'strong': return h('strong', nested())
        case 'em': return h('em', nested())
        case 'del': return h('del', nested())
        case 'codespan': return h('code', String(token.text))
        case 'br': return h('br')
        case 'hr': return h('hr')
        case 'blockquote': return h('blockquote', nested())
        case 'code': if (options.code) return options.code(String(token.text), String(token.lang ?? '')); return h('div', { class: 'markdown-code' }, [h('div', { class: 'markdown-code-heading' }, [h('span', String(token.lang ?? '').slice(0, 60)), copyButton(String(token.text))]), h('pre', [h('code', String(token.text))])])
        case 'checkbox': return null
        case 'list': return h(token.ordered ? 'ol' : 'ul', token.ordered ? { start: token.start || 1 } : {}, (token.items as Tokens.ListItem[]).map(item => h('li', [item.task ? h('span', { role: 'img', 'aria-label': item.checked ? '已完成' : '未完成' }, item.checked ? '☑ ' : '☐ ') : null, ...render(item.tokens, depth + 1)])))
        case 'link': {
          const url = externalLink(decodeHTML(String(token.href))), children = nested()
          return url ? h('a', { href: url, title: token.title, onClick: (event: MouseEvent) => { event.preventDefault(); link(url) } }, children) : options.file ? options.file(decodeHTML(String(token.href)), children) : h('span', children)
        }
        case 'image': if (options.image) return options.image(decodeHTML(String(token.href)), String(token.text || '图片')); return h('span', { class: 'markdown-image-label' }, String(token.text || '图片'))
        case 'table': {
          const cells = (row: Tokens.TableCell[], tag: 'th' | 'td') => row.map((cell, i) =>
            h(tag, { style: { textAlign: token.align?.[i] ?? 'left' } }, render(cell.tokens, depth + 1)))
          const table = h('table', [
            h('thead', [h('tr', cells(token.header, 'th'))]),
            h('tbody', (token.rows as Tokens.TableCell[][]).map(row => h('tr', cells(row, 'td')))),
          ])
          return options.table ? options.table(table) : h('div', { class: 'markdown-table' }, [table])
        }
        default: return String(token.raw ?? '')
      }
    })
  }
  try { return render(Lexer.lex(source, { gfm: true, breaks: false })) }
  catch { return [h('pre', { class: 'markdown-fallback' }, source)] }
}
