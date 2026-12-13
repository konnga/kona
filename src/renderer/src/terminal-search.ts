import type { IBufferLine, Terminal } from '@xterm/xterm'

export interface TerminalSearchMatch {
  row: number
  col: number
  length: number
}

const MAX_MATCHES = 5000

function stringOffsetsToCells(line: IBufferLine): number[] {
  const map: number[] = []
  const cell = line.getCell(0)
  for (let col = 0; col < line.length; col++) {
    const current = line.getCell(col, cell)
    if (!current) break
    const width = current.getWidth()
    if (width === 0) continue
    const chars = current.getChars()
    const text = chars || ' '
    for (let i = 0; i < text.length; i++) map.push(col)
  }
  map.push(line.length)
  return map
}

export function searchTerminalBuffer(
  terminal: Terminal,
  query: string,
  options: { caseSensitive?: boolean } = {},
): TerminalSearchMatch[] {
  const needle = options.caseSensitive ? query : query.toLowerCase()
  if (!needle) return []
  const buffer = terminal.buffer.active
  const matches: TerminalSearchMatch[] = []

  for (let row = 0; row < buffer.length; row++) {
    const line = buffer.getLine(row)
    if (!line) continue
    const raw = line.translateToString(true)
    if (!raw) continue
    const haystack = options.caseSensitive ? raw : raw.toLowerCase()
    let index = haystack.indexOf(needle)
    if (index === -1) continue

    const hasWide = /[^\x20-\x7e]/.test(raw)
    const cellMap = hasWide ? stringOffsetsToCells(line) : null

    while (index !== -1) {
      const end = index + needle.length
      const col = cellMap ? (cellMap[index] ?? index) : index
      const endCol = cellMap ? (cellMap[end] ?? (col + needle.length)) : end
      matches.push({ row, col, length: Math.max(1, endCol - col) })
      if (matches.length >= MAX_MATCHES) return matches
      index = haystack.indexOf(needle, index + Math.max(1, needle.length))
    }
  }
  return matches
}

export function revealTerminalMatch(terminal: Terminal, match: TerminalSearchMatch | undefined) {
  if (!match) {
    terminal.clearSelection()
    return
  }
  const targetTop = Math.max(0, match.row - Math.floor(terminal.rows / 3))
  terminal.scrollToLine(targetTop)
  terminal.select(match.col, match.row, match.length)
}
