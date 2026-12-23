export type DragCursor = 'col-resize' | 'row-resize' | 'grabbing'

const activeTokens = new Map<symbol, DragCursor>()

function syncDragCursor() {
  if (typeof document === 'undefined') return
  let current: DragCursor | undefined
  for (const cursor of activeTokens.values()) current = cursor
  if (current) document.documentElement.dataset.dragCursor = current
  else delete document.documentElement.dataset.dragCursor
}

export function setDragCursor(token: symbol, cursor: DragCursor | null) {
  if (cursor) activeTokens.set(token, cursor)
  else activeTokens.delete(token)
  syncDragCursor()
}
