import { computed, nextTick, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import type { SessionDetail } from '@kona/shared/protocol'
import type { PendingRequest } from '@kona/shared/tasks'
import type { NativeTranscriptState, NativeTranscriptView } from './native-transcript'
import { conversationSearchText } from './conversation-presentation'
import { conversationQuestions } from './conversation-questions'
import { conversationIdentity, conversationTrail, isConversationPrompt } from '@kona/shared/conversation-trail'
import { mergeCurrentOutput } from '@kona/shared/conversation-progress'
import { captureConversationScroll, restoreConversationScroll, type ConversationScrollPosition } from './conversation-scroll'

interface ReadingPosition { position: ConversationScrollPosition; follow: boolean }
export interface ConversationReadingSnapshot extends ReadingPosition {
  sessionId: string
  source: NativeTranscriptState['source']
  search: { open: boolean; query: string; index: number; origin: ReadingPosition | null }
  nativeView: NativeTranscriptView | null
}
interface ReadingOptions {
  activeId: Readonly<Ref<string>>
  detail: Readonly<Ref<SessionDetail | null>>
  transcript: NativeTranscriptState
  native: {
    captureNativeView(): NativeTranscriptView | null
    restoreNativeView(view: NativeTranscriptView | null): boolean
    showNative(): Promise<void>
    showRuntime(): void
    earlierNative(): Promise<void>
  }
  visible(): boolean
  revealConversation(): void
  missingRequest(): void
}

/** Owns transient reading state; history loading and identity checks stay in NativeTranscript. */
export function useConversationReading(options: ReadingOptions) {
  const { activeId, detail, transcript, native } = options
  const scroll = shallowRef<{ viewport?: HTMLElement; scrollTo(options: ScrollToOptions): void }>()
  const content = shallowRef<HTMLElement>()
  const timeline = shallowRef<{
    retainSelection?(): void
    captureAnchor?(): ConversationScrollPosition | undefined
    restoreAnchor?(position: ConversationScrollPosition): boolean
    reveal(id: string, isCurrent?: () => boolean, jump?: ScrollBehavior): Promise<void>
    showEarlier(count: number, isCurrent?: () => boolean): Promise<void>
    hasHidden?(): boolean
    promptAt(viewport: HTMLElement): string | undefined
  }>()
  const followOutput = ref(true), awayFromBottom = ref(false), messageSearchOpen = ref(false), messageQuery = ref(''), searchIndex = ref(0)
  function syncAwayFromBottom(viewport?: HTMLElement | null) {
    awayFromBottom.value = !!viewport && !followOutput.value && (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight >= 120)
  }
  const displayedItems = computed(() => {
    if (transcript.source !== 'native') return conversationQuestions([...transcript.runtimePrefix, ...(detail.value?.items ?? [])], null)
    const items = mergeCurrentOutput(transcript.items, transcript.currentWork)
    const control = detail.value?.nativeTurnControl
    if (!control) return conversationQuestions(items, transcript.currentWork)
    const merged = new Map(items.map(item => [item.id, item]))
    for (const item of control.items) {
      const saved = merged.get(item.id)
      merged.set(item.id, saved ? { ...saved, ...item, createdAt: saved.createdAt } : item)
    }
    return conversationQuestions([...merged.values()], null)
  })
  const loadedStops = computed(() => conversationTrail(displayedItems.value))
  const earlierStops = computed(() => {
    const summary = transcript.source === 'native' && transcript.cursor ? transcript.thread?.promptTrail : undefined
    if (!summary?.length) return []
    const loadedIds = new Set(loadedStops.value.map(stop => stop.id))
    const overlap = summary.findIndex(stop => loadedIds.has(stop.id))
    return overlap < 0 ? summary : summary.slice(0, overlap)
  })
  const trail = computed(() => [...earlierStops.value, ...loadedStops.value])
  const showTrail = computed(() => trail.value.length >= 4 && !messageSearchOpen.value)
  const currentPrompt = ref(''), locatingPrompt = ref('')
  let trailFrame = 0
  function updateTrailPosition() {
    if (trailFrame || !showTrail.value || !timeline.value) return
    trailFrame = requestAnimationFrame(() => {
      trailFrame = 0
      const viewport = scroll.value?.viewport
      if (!viewport?.clientHeight || !options.visible()) return
      const bottom = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 2
      const visible = bottom ? trail.value.at(-1)?.id : timeline.value?.promptAt(viewport)
      currentPrompt.value = visible || earlierStops.value.at(-1)?.id || trail.value[0]?.id || ''
    })
  }
  watch([trail, timeline, messageSearchOpen], updateTrailPosition, { flush: 'post' })
  const filteredItems = computed(() => {
    const query = messageQuery.value.trim().toLowerCase()
    return messageSearchOpen.value && query ? displayedItems.value.filter(item => conversationSearchText(item).toLowerCase().includes(query)) : displayedItems.value
  })
  const searchCurrent = computed(() => messageSearchOpen.value && messageQuery.value.trim() ? filteredItems.value[searchIndex.value]?.id ?? '' : '')
  const sourceScroll = new Map<string, ReadingPosition>()
  let generation = 0, scrollRevision = 0, scrollSession = activeId.value, scrollSource = transcript.source
  let searchOrigin: ReadingPosition | null = null, restoring = false, changingSearch = false, disposed = false
  const searchReturn = shallowRef<{ saved: ReadingPosition; revision: number } | null>(null)

  function position(): ReadingPosition {
    const viewport = scroll.value?.viewport
    return { position: viewport ? timeline.value?.captureAnchor?.() ?? captureConversationScroll(viewport) : { top: 0 }, follow: followOutput.value }
  }
  let jumpingToBottom = false
  let jumpTimer: ReturnType<typeof setTimeout> | undefined
  function endJumpToBottom() {
    jumpingToBottom = false
    if (jumpTimer !== undefined) { clearTimeout(jumpTimer); jumpTimer = undefined }
  }
  function invalidate() { endJumpToBottom(); generation++; scrollRevision++; restoring = false; locatingPrompt.value = '' }
  function current(revision: number) { return !disposed && revision === generation }
  function clearSearch() {
    invalidate()
    changingSearch = true
    searchOrigin = null
    messageSearchOpen.value = false
    messageQuery.value = ''
    searchIndex.value = 0
    changingSearch = false
  }
  function selectSession(id: string, follow: boolean) {
    // Clear before select mutates activeId, so an old search cannot restore into the next chat.
    if (id !== activeId.value) clearSearch()
    else invalidate()
    followOutput.value = follow
    if (follow) awayFromBottom.value = false
  }
  watch(activeId, () => { restoring = false; clearSearch() }, { flush: 'sync' })
  watch(messageSearchOpen, open => {
    if (changingSearch) return
    invalidate()
    if (open) {
      searchOrigin = position()
      followOutput.value = false
      return
    }
    searchReturn.value = searchOrigin ? { saved: searchOrigin, revision: generation } : null
    searchOrigin = null
  }, { flush: 'sync' })
  // Capture before the search layout changes, but restore only after the full timeline returns.
  watch(searchReturn, returning => {
    searchReturn.value = null
    if (messageSearchOpen.value || !returning || !current(returning.revision) || !options.visible()) return
    if (scroll.value?.viewport) restoreConversationScroll(scroll.value.viewport, returning.saved.position, timeline.value)
    followOutput.value = returning.saved.follow
  }, { flush: 'post' })
  watch(messageQuery, () => { searchIndex.value = 0 }, { flush: 'sync' })
  watch(() => filteredItems.value.length, length => { searchIndex.value = Math.min(searchIndex.value, Math.max(0, length - 1)) })
  watch(searchCurrent, async (id, _old, onCleanup) => {
    if (!id || restoring) return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    const revision = generation
    await nextTick()
    if (!cancelled && current(revision) && options.visible()) await timeline.value?.reveal(id, () => !cancelled && current(revision) && options.visible())
  })
  function moveSearch(direction: number) {
    if (filteredItems.value.length) searchIndex.value = (searchIndex.value + direction + filteredItems.value.length) % filteredItems.value.length
  }

  async function jumpToPrompt(id: string, scrubbing = false) {
    const find = () => displayedItems.value.find(item => isConversationPrompt(item) && conversationIdentity(item) === id)
    let item = find()
    if (!item && scrubbing) return
    invalidate()
    const revision = generation, source = transcript.source
    const valid = () => current(revision) && source === transcript.source && options.visible() && !messageSearchOpen.value
    followOutput.value = false
    if (!item) locatingPrompt.value = id
    try {
      // Reuse the history reader's validated cursors. A new jump or session change cancels this one.
      while (!item && valid() && source === 'native' && transcript.cursor) {
        const cursor = transcript.cursor
        await native.earlierNative()
        if (!valid()) return
        item = find()
        if (transcript.cursor === cursor) break
      }
      if (!item || !valid()) return
      await nextTick()
      if (!valid()) return
      scrollRevision++
      followOutput.value = false
      const instant = scrubbing || matchMedia('(prefers-reduced-motion: reduce)').matches
      await timeline.value?.reveal(item.id, valid, instant ? 'instant' : 'smooth')
      updateTrailPosition()
    } finally {
      if (current(revision)) locatingPrompt.value = ''
    }
  }

  watch([displayedItems, () => transcript.source], async () => {
    const sameSession = scrollSession === activeId.value, changedSource = sameSession && scrollSource !== transcript.source
    const previous = sameSession && (changedSource || !followOutput.value) ? position() : undefined
    if (changedSource && !restoring) {
      sourceScroll.set(`${scrollSession}:${scrollSource}`, searchOrigin ?? previous!)
      const follow = searchOrigin?.follow
      clearSearch()
      if (follow !== undefined) followOutput.value = follow
    }
    const saved = changedSource ? sourceScroll.get(`${activeId.value}:${transcript.source}`) : undefined
    scrollSession = activeId.value
    scrollSource = transcript.source
    if (sourceScroll.size > 100) sourceScroll.delete(sourceScroll.keys().next().value!)
    if (restoring || locatingPrompt.value) return
    const revision = ++scrollRevision, context = generation
    const follow = saved?.follow ?? followOutput.value
    await nextTick()
    const viewport = scroll.value?.viewport
    if (!current(context) || revision !== scrollRevision || !viewport || !options.visible()) return
    if (follow) scrollToBottomNow(viewport)
    else if (saved || previous) restoreConversationScroll(viewport, (saved ?? previous)!.position, timeline.value)
    followOutput.value = follow
    syncAwayFromBottom(viewport)
  })
  let contentObserver: ResizeObserver | undefined, previousHeight = 0, previousTop = 0
  function scrollToBottomNow(viewport: HTMLElement) {
    scroll.value?.scrollTo({ top: viewport.scrollHeight })
    previousHeight = viewport.scrollHeight
    previousTop = viewport.scrollTop
    awayFromBottom.value = false
    updateTrailPosition()
  }
  function jumpToBottom() {
    if (activeId.value) {
      sourceScroll.delete(`${activeId.value}:native`)
      sourceScroll.delete(`${activeId.value}:runtime`)
    }
    endJumpToBottom()
    followOutput.value = true
    awayFromBottom.value = false
    const viewport = scroll.value?.viewport
    if (viewport && options.visible()) {
      const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
      if (!reduced && gap >= 120) {
        jumpingToBottom = true
        jumpTimer = setTimeout(endJumpToBottom, 1200)
      }
      scroll.value?.scrollTo({ top: viewport.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
      previousHeight = viewport.scrollHeight
      previousTop = viewport.scrollTop
      updateTrailPosition()
    }
  }
  function followToBottom() {
    clearSearch()
    if (activeId.value) {
      sourceScroll.delete(`${activeId.value}:native`)
      sourceScroll.delete(`${activeId.value}:runtime`)
    }
    followOutput.value = true
    const revision = ++scrollRevision, context = generation
    const viewport = scroll.value?.viewport
    if (viewport && options.visible()) scrollToBottomNow(viewport)
    void nextTick(() => {
      const nextViewport = scroll.value?.viewport
      if (!current(context) || revision !== scrollRevision || !followOutput.value || !nextViewport || !options.visible()) return
      scrollToBottomNow(nextViewport)
    })
  }
  function contentResized() {
    updateTrailPosition()
    const viewport = scroll.value?.viewport
    if (!viewport || !options.visible() || messageSearchOpen.value || restoring) return
    if (!followOutput.value) { syncAwayFromBottom(viewport); return }
    scrollToBottomNow(viewport)
  }
  watch([content, () => scroll.value?.viewport], ([element, viewport]) => {
    contentObserver?.disconnect()
    if (typeof ResizeObserver === 'undefined') return
    const scrollContent = typeof viewport?.querySelector === 'function'
      ? viewport.querySelector<HTMLElement>(':scope > .au-scroll-area-content')
      : null
    if (!element && !scrollContent) return
    contentObserver = new ResizeObserver(contentResized)
    if (element) contentObserver.observe(element)
    if (scrollContent && scrollContent !== element) contentObserver.observe(scrollContent)
    if (viewport) contentObserver.observe(viewport)
  }, { flush: 'post' })
  let loadingEarlierToken = -1, scrollMovement = 0
  function maybeLoadEarlier(viewport: HTMLElement, movedUp: boolean) {
    if (restoring || loadingEarlierToken === generation || followOutput.value || messageSearchOpen.value || !options.visible()) return
    if (viewport.scrollHeight <= viewport.clientHeight + 40) return
    if (!(viewport.scrollTop < 240 && (movedUp || viewport.scrollTop <= 120))) return
    if (timeline.value?.hasHidden?.()) {
      const revision = generation
      loadingEarlierToken = revision
      void timeline.value.showEarlier(60, () => current(revision) && options.visible()).finally(() => {
        if (loadingEarlierToken === revision) loadingEarlierToken = -1
      })
      return
    }
    if (transcript.source === 'native' && transcript.cursor && !transcript.loading && !transcript.error) {
      void earlierNative()
    }
  }
  function onScroll() {
    updateTrailPosition()
    const viewport = scroll.value?.viewport
    if (!viewport) return
    if (viewport.scrollTop !== previousTop) scrollMovement++
    // Image decoding can grow the document and trigger scroll anchoring without a user gesture.
    const grew = viewport.scrollHeight > previousHeight, movedUp = viewport.scrollTop < previousTop
    const gap = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight
    if (jumpingToBottom) {
      if (movedUp) {
        endJumpToBottom()
      } else {
        if (gap < 120) endJumpToBottom()
        previousHeight = viewport.scrollHeight
        previousTop = viewport.scrollTop
        followOutput.value = !messageSearchOpen.value
        awayFromBottom.value = false
        return
      }
    }
    if (!previousHeight || !grew || movedUp || !followOutput.value || messageSearchOpen.value) {
      followOutput.value = !messageSearchOpen.value && gap < 120
    }
    previousHeight = viewport.scrollHeight
    previousTop = viewport.scrollTop
    syncAwayFromBottom(viewport)
    maybeLoadEarlier(viewport, movedUp)
  }
  async function toggleSource() {
    if (transcript.source === 'native') native.showRuntime()
    else await native.showNative()
  }
  async function earlierNative() {
    if (loadingEarlierToken === generation) return
    const saved = position(), revision = generation, source = transcript.source, movement = scrollMovement
    const valid = () => current(revision) && transcript.source === source && options.visible() && !followOutput.value
    followOutput.value = false
    loadingEarlierToken = revision
    try {
      await native.earlierNative()
      await nextTick()
      if (!valid()) return
      await timeline.value?.showEarlier(50, valid)
      // After a scroll, the items watcher and showEarlier already preserve the newer anchor.
      if (valid() && movement === scrollMovement && scroll.value?.viewport) restoreConversationScroll(scroll.value.viewport, saved.position, timeline.value)
    } finally {
      if (loadingEarlierToken === revision) loadingEarlierToken = -1
    }
  }
  async function focusRequest(request?: PendingRequest | null) {
    options.revealConversation()
    clearSearch()
    followOutput.value = false
    const revision = generation
    await nextTick()
    if (!current(revision) || !options.visible()) return
    const cards = [...(scroll.value?.viewport?.querySelectorAll<HTMLElement>('[data-pending-item]') ?? [])]
    const card = request ? cards.find(card => card.dataset.pendingItem === request.itemId && card.dataset.requestId === request.requestId) : cards[0]
    if (!card) { if (request) options.missingRequest(); return }
    card.scrollIntoView({ block: 'start', inline: 'nearest' })
    card.focus({ preventScroll: true })
    followOutput.value = false
  }
  function capture(): ConversationReadingSnapshot {
    return {
      ...position(), sessionId: activeId.value, source: transcript.source,
      search: { open: messageSearchOpen.value, query: messageQuery.value, index: searchIndex.value, origin: searchOrigin },
      nativeView: native.captureNativeView(),
    }
  }
  async function restore(saved: ConversationReadingSnapshot, isCurrent: () => boolean): Promise<boolean> {
    if (saved.sessionId !== activeId.value || !isCurrent()) return false
    clearSearch()
    const revision = generation
    const valid = () => current(revision) && isCurrent() && saved.sessionId === activeId.value
    restoring = true
    try {
      if (saved.source === 'native') {
        if (!native.restoreNativeView(saved.nativeView)) await native.showNative()
      } else native.showRuntime()
      await nextTick()
      if (!valid()) return false
      changingSearch = true
      messageSearchOpen.value = saved.search.open
      messageQuery.value = saved.search.query
      searchIndex.value = saved.search.index
      searchOrigin = saved.search.origin
      changingSearch = false
      await nextTick()
      if (!valid()) return false
      if (scroll.value?.viewport) restoreConversationScroll(scroll.value.viewport, saved.position, timeline.value)
      followOutput.value = saved.follow
      syncAwayFromBottom(scroll.value?.viewport)
      return true
    } finally {
      if (current(revision)) restoring = false
    }
  }
  onScopeDispose(() => { disposed = true; invalidate(); if (trailFrame) cancelAnimationFrame(trailFrame); sourceScroll.clear(); contentObserver?.disconnect() })
  return { scroll, content, timeline, followOutput, awayFromBottom, contentResized, followToBottom, jumpToBottom, messageSearchOpen, messageQuery, searchIndex, searchCurrent, displayedItems, filteredItems, trail, showTrail, currentPrompt, locatingPrompt, jumpToPrompt,
    moveSearch, onScroll, toggleSource, earlierNative, focusRequest, selectSession, clearSearch, capture, restore }
}
