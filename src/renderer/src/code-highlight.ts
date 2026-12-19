import { classHighlighter, highlightTree } from '@lezer/highlight'
import { codeLanguage, loadCodeLanguage } from './code-language'
export interface CodePart { text: string; class?: string }
export function highlightCode(text: string, language: string): CodePart[] {
  if (text.length > 30000) return [{ text }]
  const support = codeLanguage(language.trim().split(/\s+/)[0] ?? '', text)
  if (!support) return [{ text }]
  const parts: CodePart[] = []; let offset = 0
  try {
    highlightTree(support.language.parser.parse(text), classHighlighter, (from, to, name) => {
      if (from > offset) parts.push({ text: text.slice(offset, from) })
      parts.push({ text: text.slice(from, to), class: name }); offset = to
    })
    if (offset < text.length) parts.push({ text: text.slice(offset) })
    return parts
  } catch { return [{ text }] }
}
export async function ensureCodeLanguage(text: string, language: string): Promise<boolean> {
  if (text.length > 30000) return false
  const token = language.trim().split(/\s+/)[0] ?? ''
  if (codeLanguage(token, text)) return false
  return Boolean(await loadCodeLanguage(token, text))
}
export function codePreview(text: string): string { return text.split('\n').slice(0, 16).join('\n').slice(0, 2400) }
