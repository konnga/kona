export interface ConversationScrollPosition { top: number; anchor?: string; offset?: number }

export function captureConversationScroll(viewport: HTMLElement): ConversationScrollPosition {
  const top = viewport.getBoundingClientRect().top
  const row = [...viewport.querySelectorAll<HTMLElement>('.conversation-row')].find(node => node.getBoundingClientRect().bottom > top)
  return { top: viewport.scrollTop, ...(row?.dataset.conversationRow ? { anchor: row.dataset.conversationRow, offset: row.getBoundingClientRect().top - top } : {}) }
}

export function restoreConversationScroll(viewport: HTMLElement, position: ConversationScrollPosition): void {
  const row = position.anchor ? [...viewport.querySelectorAll<HTMLElement>('.conversation-row')].find(node => node.dataset.conversationRow === position.anchor) : undefined
  if (row && position.offset !== undefined) viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - position.offset
  else viewport.scrollTop = position.top
}
