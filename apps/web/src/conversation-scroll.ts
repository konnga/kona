export interface ConversationScrollPosition { top: number; anchor?: string; entryId?: string; offset?: number }
export interface ConversationAnchorTarget {
  restoreAnchor?(position: ConversationScrollPosition): boolean
}

export function captureConversationScroll(viewport: HTMLElement): ConversationScrollPosition {
  const top = viewport.getBoundingClientRect().top
  const rows = viewport.querySelectorAll<HTMLElement>('.conversation-timeline > .conversation-row')
  let low = 0, high = rows.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (rows[mid]!.getBoundingClientRect().bottom <= top) low = mid + 1
    else high = mid
  }
  const row = rows[low]
  return { top: viewport.scrollTop, ...(row?.dataset.conversationRow ? {
    anchor: row.dataset.conversationRow, entryId: row.dataset.entryId!, offset: row.getBoundingClientRect().top - top,
  } : {}) }
}

export function restoreConversationScroll(viewport: HTMLElement, position: ConversationScrollPosition, timeline?: ConversationAnchorTarget): void {
  if (timeline?.restoreAnchor?.(position)) return
  const row = position.anchor ? viewport.querySelector<HTMLElement>(`.conversation-row[data-conversation-row="${CSS.escape(position.anchor)}"]`) : undefined
  if (row && position.offset !== undefined) viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - position.offset
  else viewport.scrollTop = position.top
}
