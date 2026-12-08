import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { yaml } from '@codemirror/lang-yaml'

export function codeLanguage(name: string) {
  const extension = name.toLowerCase().split('.').at(-1) ?? ''
  if (['js', 'javascript', 'jsx', 'ts', 'typescript', 'tsx', 'mjs', 'cjs'].includes(extension)) return javascript({ typescript: ['ts', 'tsx', 'typescript'].includes(extension), jsx: ['jsx', 'tsx'].includes(extension) })
  if (extension === 'json') return json()
  if (['html', 'htm', 'vue', 'svg'].includes(extension)) return html()
  if (['css', 'scss'].includes(extension)) return css()
  if (['md', 'markdown'].includes(extension)) return markdown()
  if (['py', 'python'].includes(extension)) return python()
  if (['rs', 'rust'].includes(extension)) return rust()
  if (['yaml', 'yml'].includes(extension)) return yaml()
  return undefined
}
