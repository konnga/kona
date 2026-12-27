import type { InjectionKey, Ref } from 'vue'

export interface ConversationFile { path: string; line?: number }
export interface ConversationWorkspace {
  sessionId: string
  cwd: string
  openFile: (file: ConversationFile) => void
  openChanges: (path?: string) => void
}
export const conversationWorkspaceKey: InjectionKey<Ref<ConversationWorkspace | undefined>> = Symbol('conversation-workspace')
export const conversationAgentKey: InjectionKey<Ref<string | undefined>> = Symbol('conversation-agent')

/** Convert a recorded filesystem path without interpreting URL escapes or line suffixes. */
export function conversationWorkspacePath(value: string, cwd: string): string | null {
  let path = value
  if (!path || path.length > 4096 || /[\x00-\x1f\x7f\\]/.test(path) || path.startsWith('//') || /^[a-z]:/i.test(path)) return null
  const root = cwd.replace(/\/+$/, '')
  if (path.startsWith('/')) {
    if (!root || !path.startsWith(`${root}/`)) return null
    path = path.slice(root.length + 1)
  }
  if (path.startsWith('./')) path = path.slice(2)
  if (!path || path.split('/').some(part => !part || part === '..' || part === '.' || part.toLowerCase() === '.git')) return null
  return path
}

/** Explicit vendor paths/Markdown links only. The backend still verifies containment and file identity. */
export function conversationFile(value: string, cwd: string): ConversationFile | null {
  let path: string
  try { path = decodeURIComponent(value) } catch { return null }
  if (!path || path.length > 4096 || /[\x00-\x1f\x7f\\?]/.test(path) || path.startsWith('//')) return null
  if (path.startsWith('file:///')) path = path.slice(7)
  const location = path.match(/(?:#L([1-9]\d*)(?:-L?\d+)?|:([1-9]\d*)(?::\d+)?)$/)
  const line = location ? Number(location[1] ?? location[2]) : undefined
  if (location) path = path.slice(0, location.index)
  if (path.includes('#') || /^[a-z][a-z\d+.-]*:/i.test(path)) return null
  const target = conversationWorkspacePath(path, cwd)
  return target ? { path: target, ...(line && Number.isSafeInteger(line) && line <= 10000000 ? { line } : {}) } : null
}

/** Local path behind a Markdown file/image reference for display only; workspace containment is checked separately. */
export function conversationLinkPath(value: string): string | null {
  let path: string
  try { path = decodeURIComponent(value.trim()) } catch { return null }
  if (!path || path.length > 4096 || /[\x00-\x1f\x7f]/.test(path) || path.startsWith('//')) return null
  if (path.startsWith('file:///')) path = path.slice(7)
  const location = path.match(/(?:#L([1-9]\d*)(?:-L?\d+)?|:([1-9]\d*)(?::\d+)?)$/)
  if (location) path = path.slice(0, location.index)
  const hashIndex = path.indexOf('#')
  if (hashIndex >= 0) path = path.slice(0, hashIndex)
  if (!path || /^[a-z][a-z\d+.-]*:/i.test(path)) return null
  return path
}

/** Resolve a Markdown relative file/image reference against the current document's directory within the workspace. */
export function resolveMarkdownFile(value: string, cwd: string, basePath?: string): ConversationFile | null {
  const direct = conversationFile(value, cwd)
  if (direct && !basePath) return direct
  let raw: string
  try { raw = decodeURIComponent(value.trim()) } catch { return null }
  if (!raw || raw.length > 4096 || /[\x00-\x1f\x7f\\?]/.test(raw) || raw.startsWith('//') || raw.startsWith('#')) return null
  if (/^[a-z][a-z\d+.-]*:/i.test(raw)) return direct
  const location = raw.match(/(?:#L([1-9]\d*)(?:-L?\d+)?|:([1-9]\d*)(?::\d+)?)$/)
  const line = location ? Number(location[1] ?? location[2]) : undefined
  let path = location ? raw.slice(0, location.index) : raw
  const hashIndex = path.indexOf('#')
  if (hashIndex >= 0) path = path.slice(0, hashIndex)
  if (!path) return null
  if (path.startsWith('/')) {
    const resolved = conversationWorkspacePath(path, cwd)
    return resolved ? { path: resolved, ...(line && Number.isSafeInteger(line) && line <= 10000000 ? { line } : {}) } : null
  }
  const baseParts = basePath ? basePath.replace(/^\/+|\/+$/g, '').split('/').slice(0, -1) : []
  const stack = [...baseParts]
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!stack.length) return null
      stack.pop()
      continue
    }
    if (part.toLowerCase() === '.git') return null
    stack.push(part)
  }
  if (!stack.length) return null
  const joined = stack.join('/')
  const target = conversationWorkspacePath(joined, cwd)
  return target ? { path: target, ...(line && Number.isSafeInteger(line) && line <= 10000000 ? { line } : {}) } : null
}

export function isHtmlFile(path: string): boolean {
  return /\.html?$/i.test(path.trim())
}

/** Build a local file:// URL for a workspace-relative path. */
export function workspaceFileUrl(cwd: string, relativePath: string): string | null {
  const cleanRel = conversationWorkspacePath(relativePath, cwd)
  if (!cleanRel) return null
  const normalizedCwd = cwd.replace(/\\/g, '/').replace(/\/+$/, '')
  const posixRoot = /^[a-z]:\//i.test(normalizedCwd) ? `/${normalizedCwd}` : normalizedCwd
  if (!posixRoot.startsWith('/')) return null
  const segments = [...posixRoot.slice(1).split('/'), ...cleanRel.split('/')].filter(Boolean)
  if (!segments.length) return null
  const encoded = segments
    .map((seg, index) => (index === 0 && /^[a-z]:$/i.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/')
  return `file:///${encoded}`
}
