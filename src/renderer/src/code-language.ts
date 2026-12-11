import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { yaml } from '@codemirror/lang-yaml'

const LANGUAGE_LABELS: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  jsx: 'JSX', ts: 'TypeScript', typescript: 'TypeScript', tsx: 'TSX',
  json: 'JSON', jsonc: 'JSONC', html: 'HTML', htm: 'HTML', xml: 'XML', svg: 'SVG', vue: 'Vue',
  css: 'CSS', scss: 'SCSS', less: 'Less',
  md: 'Markdown', markdown: 'Markdown',
  py: 'Python', python: 'Python', rs: 'Rust', rust: 'Rust',
  yaml: 'YAML', yml: 'YAML', toml: 'TOML',
  sh: 'Shell', bash: 'Bash', zsh: 'Zsh', shell: 'Shell',
  sql: 'SQL', go: 'Go', java: 'Java', kt: 'Kotlin', kotlin: 'Kotlin',
  c: 'C', cpp: 'C++', 'c++': 'C++', cc: 'C++', h: 'C/C++', cs: 'C#', csharp: 'C#',
  swift: 'Swift', rb: 'Ruby', ruby: 'Ruby', php: 'PHP', diff: 'Diff', patch: 'Diff',
  dockerfile: 'Dockerfile', docker: 'Dockerfile', graphql: 'GraphQL', gql: 'GraphQL',
  text: 'Plain Text', txt: 'Plain Text', plaintext: 'Plain Text',
}

export function formatCodeLanguage(language: string): string {
  const trimmed = language.trim()
  if (!trimmed) return ''
  const token = trimmed.split(/\s+/)[0] ?? ''
  return LANGUAGE_LABELS[token.toLowerCase()] ?? trimmed.slice(0, 60)
}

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
