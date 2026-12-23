import type { IBufferLine, IDisposable, ILink, Terminal } from '@xterm/xterm'

export interface TerminalFileLink {
  path: string
  line?: number
  column?: number
}

export interface TerminalLinkHandlers {
  cwd: () => string
  openUrl: (url: string) => void
  openFile: (target: TerminalFileLink) => void
}

const URL_RE = /https?:\/\/[^\s"'<>()[\]]+/g
const FILE_RE = /(?:^|[\s"'(\[`:,])((?:[a-zA-Z]:[\\/]|~\/|\/|\.\.?[\\/])?(?:[\w@.-]+[\\/])*[\w@.-]+\.[a-zA-Z0-9]{1,12})(?::(\d+)(?::(\d+))?|\((\d+),(\d+)\))?(?=$|[\s"'`)\],;])/g

function trimUrl(raw: string): string {
  return raw.replace(/[.,;:!?]+$/, '')
}

function isWindowsAbs(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value)
}

function normalizePath(base: string, target: string): string {
  const normBase = base.replace(/\\/g, '/')
  const normTarget = target.replace(/\\/g, '/')
  const combined = isWindowsAbs(normTarget) || normTarget.startsWith('/')
    ? normTarget
    : `${normBase.replace(/\/+$/, '')}/${normTarget}`
  const driveMatch = /^([a-zA-Z]:)\/(.*)$/.exec(combined)
  const prefix = driveMatch ? `${driveMatch[1]}/` : combined.startsWith('/') ? '/' : ''
  const rest = driveMatch ? driveMatch[2]! : combined.replace(/^\/+/, '')
  const parts: string[] = []
  for (const segment of rest.split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      parts.pop()
      continue
    }
    parts.push(segment)
  }
  return `${prefix}${parts.join('/')}`
}

function stringToCellCols(line: IBufferLine): number[] {
  const map: number[] = []
  const cell = line.getCell(0)
  for (let col = 0; col < line.length; col++) {
    const current = line.getCell(col, cell)
    if (!current) break
    const width = current.getWidth()
    if (width === 0) continue
    const chars = current.getChars() || ' '
    for (let i = 0; i < chars.length; i++) map.push(col + 1)
  }
  map.push(line.length + 1)
  return map
}

function looksLikeVersionOrHost(value: string): boolean {
  if (/^\d+(?:\.\d+)+$/.test(value)) return true
  if (!value.includes('/') && /\.(?:com|org|net|io|dev|ai|cn|app|gov|edu)$/i.test(value)) return true
  return false
}

export function registerTerminalLinks(terminal: Terminal, handlers: TerminalLinkHandlers): IDisposable {
  return terminal.registerLinkProvider({
    provideLinks(bufferLineNumber, callback) {
      const line = terminal.buffer.active.getLine(bufferLineNumber - 1)
      if (!line) {
        callback(undefined)
        return
      }
      const text = line.translateToString(true)
      if (!text) {
        callback(undefined)
        return
      }

      const hasWide = /[^\x20-\x7e]/.test(text)
      const colMap = hasWide ? stringToCellCols(line) : null
      const toCol = (idx: number) => (colMap ? (colMap[idx] ?? idx + 1) : idx + 1)
      const toEndCol = (idx: number) => Math.max(1, toCol(idx) - 1)

      const links: ILink[] = []
      const occupied: Array<[number, number]> = []

      URL_RE.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = URL_RE.exec(text)) !== null) {
        const cleaned = trimUrl(match[0])
        if (!cleaned) continue
        const start = match.index
        const end = start + cleaned.length
        occupied.push([start, end])
        links.push({
          text: cleaned,
          range: {
            start: { x: toCol(start), y: bufferLineNumber },
            end: { x: toEndCol(end), y: bufferLineNumber },
          },
          activate: () => handlers.openUrl(cleaned),
        })
      }

      FILE_RE.lastIndex = 0
      while ((match = FILE_RE.exec(text)) !== null) {
        const filePath = match[1]
        if (!filePath || looksLikeVersionOrHost(filePath)) continue
        const fullMatchStart = match.index + match[0].indexOf(filePath)
        const lineNum = Number(match[2] ?? match[4] ?? 0) || undefined
        const colNum = Number(match[3] ?? match[5] ?? 0) || undefined
        const suffix = match[2]
          ? `:${match[2]}${match[3] ? `:${match[3]}` : ''}`
          : match[4]
            ? `(${match[4]},${match[5]})`
            : ''
        const display = `${filePath}${suffix}`
        const start = fullMatchStart
        const end = start + display.length

        if (occupied.some(([a, b]) => start < b && end > a)) continue
        if (start >= 3 && text.slice(start - 3, start) === '://') continue

        const cwd = handlers.cwd()
        const resolvedPath = filePath.startsWith('~/')
          ? filePath
          : isWindowsAbs(filePath) || filePath.startsWith('/')
            ? normalizePath('', filePath)
            : cwd
              ? normalizePath(cwd, filePath)
              : filePath.replace(/\\/g, '/')

        links.push({
          text: display,
          range: {
            start: { x: toCol(start), y: bufferLineNumber },
            end: { x: toEndCol(end), y: bufferLineNumber },
          },
          activate: () => handlers.openFile({
            path: resolvedPath,
            ...(lineNum !== undefined ? { line: lineNum } : {}),
            ...(colNum !== undefined ? { column: colNum } : {}),
          }),
        })
      }

      callback(links.length ? links : undefined)
    },
  })
}
