import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

export function useWorkspaceLayout() {
  const media = matchMedia('(max-width: 767px)')
  const compact = ref(media.matches)
  const desktopOpen = ref(localStorage.getItem('kona.layout.workspaceOpen') !== 'false')
  const narrowOpen = ref(false)
  const navigationCollapsed = ref(localStorage.getItem('kona.layout.navigationCollapsed') === 'true')
  const viewportWidth = ref(window.innerWidth)
  const navigationDesktop = computed(() => viewportWidth.value > 1050)
  const savedNavigationWidth = Number(localStorage.getItem('kona.layout.navigationWidth'))
  const navigationWidth = ref(Number.isFinite(savedNavigationWidth) && savedNavigationWidth >= 232 && savedNavigationWidth <= 420 ? savedNavigationWidth : 232)
  const navigationMax = computed(() => Math.max(232, Math.min(420, viewportWidth.value - 720)))
  const navigationDisplayWidth = computed({
    get: () => Math.min(navigationMax.value, Math.max(232, navigationWidth.value)),
    set: (value: number) => { if (Number.isFinite(value)) navigationWidth.value = Math.round(Math.max(232, Math.min(navigationMax.value, value))) },
  })
  watch(navigationWidth, value => { try { localStorage.setItem('kona.layout.navigationWidth', String(value)) } catch {} })
  const resizeNavigation = () => { viewportWidth.value = window.innerWidth }
  const workspaceOpen = computed({
    get: () => compact.value ? narrowOpen.value : desktopOpen.value,
    set: (value: boolean) => { if (compact.value) narrowOpen.value = value; else desktopOpen.value = value },
  })
  const root = ref<HTMLElement>(), width = ref(1000)
  const saved = Number(localStorage.getItem('kona.layout.split'))
  const preferredSplit = ref(Number.isFinite(saved) && saved >= 30 && saved <= 75 ? saved : 58)
  const splitMin = computed(() => Math.min(65, Math.max(30, 360 / Math.max(1, width.value) * 100)))
  const splitMax = computed(() => Math.max(splitMin.value, Math.min(75, 100 - 328 / Math.max(1, width.value) * 100)))
  const splitWidth = computed({
    get: () => Math.min(splitMax.value, Math.max(splitMin.value, preferredSplit.value)),
    set: (value: number) => { preferredSplit.value = value },
  })
  watch(desktopOpen, value => localStorage.setItem('kona.layout.workspaceOpen', String(value)))
  watch(navigationCollapsed, value => localStorage.setItem('kona.layout.navigationCollapsed', String(value)))
  watch(preferredSplit, value => localStorage.setItem('kona.layout.split', String(value)))
  let focusedColumn: 'conversation' | 'workspace' = 'conversation'
  const focus = (event: FocusEvent) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest('.session-workspace')) focusedColumn = 'workspace'
    else if (event.target.closest('.conversation-primary')) focusedColumn = 'conversation'
  }
  const resize = () => {
    // Keep the user's active column when narrowing; typing or approvals must stay visible.
    if (media.matches) narrowOpen.value = desktopOpen.value && focusedColumn === 'workspace'
    compact.value = media.matches
  }
  let observer: ResizeObserver | undefined
  onMounted(() => {
    window.addEventListener('resize', resizeNavigation)
    media.addEventListener('change', resize)
    root.value?.addEventListener('focusin', focus)
    observer = new ResizeObserver(entries => { const next = entries[0]?.contentRect.width; if (next) width.value = next })
    if (root.value) observer.observe(root.value)
  })
  onUnmounted(() => { window.removeEventListener('resize', resizeNavigation); media.removeEventListener('change', resize); root.value?.removeEventListener('focusin', focus); observer?.disconnect() })
  function revealConversation() { if (compact.value) narrowOpen.value = false }
  return { root, compact, navigationCollapsed, navigationWidth, navigationDisplayWidth, navigationMax, navigationDesktop, workspaceOpen, desktopOpen, preferredSplit, splitWidth, splitMin, splitMax, revealConversation }
}
