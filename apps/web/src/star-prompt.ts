import { onMounted, onUnmounted, watch, type Ref } from 'vue'
import type { Snapshot } from '@kona/shared/protocol'
import { KONA_REPOSITORY_URL, type StarPromptDecision, type StarPromptMode } from '@kona/shared/star-prompt'
import { sessionActive } from '@kona/shared/tasks'
import { t } from './i18n'
import type { provideAppMessage } from './message'
import { completedSince } from './session-completions'

const MESSAGE_ID = 'star-prompt'
// Leave a quiet window after completion so the prompt cannot interrupt follow-up typing or status churn.
const QUIET_WINDOW_MS = 1200
const CHECK_INTERVAL_MS = 1000
const NON_TYPING_KEYS = new Set(['Alt', 'Control', 'Meta', 'Shift'])
const BLOCKING_OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** Ask only when nothing runs, no dialog or menu covers the window and the user stopped typing. */
export function starPromptQuiet(snapshot: Pick<Snapshot, 'sessions'>, lastActivityAt: number, now: number, overlayOpen: boolean): boolean {
  return !snapshot.sessions.some(session => !session.archived && sessionActive(session.state))
    && !overlayOpen
    && now - lastActivityAt >= QUIET_WINDOW_MS
}

/** Asks for a GitHub star after completed work. The main process owns counting, cooldowns and gh; the renderer only picks the moment. */
export function useStarPrompt(snapshot: Ref<Snapshot>, message: ReturnType<typeof provideAppMessage>): void {
  const bridge = window.desktop
  if (!bridge?.starPromptRunCompleted) return
  const trackingSince = Date.now()
  let pending: StarPromptMode | null = null
  let lastActivityAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let unsubscribeResolved: (() => void) | undefined

  const visible = () => message.items.value.some(item => item.id === MESSAGE_ID)
  const defer = () => { void bridge.starPromptDismiss().catch(() => {}) }

  const act = async (mode: StarPromptMode) => {
    if (mode === 'web') {
      message.loading(t('正在打开…'), { id: MESSAGE_ID })
      try { await bridge.openExternal(KONA_REPOSITORY_URL) } catch { openPrompt(mode); return }
      message.dismiss(MESSAGE_ID)
      // A browser handoff is not a verified star: cool down without marking it done.
      defer()
      return
    }
    message.loading(t('正在 Star…'), { id: MESSAGE_ID })
    let starred = false
    try { starred = await bridge.starPromptStar() } catch { starred = false }
    if (starred) { message.success(t('已 Star，感谢支持！'), { id: MESSAGE_ID, duration: 4000 }); return }
    openPrompt('web')
  }

  function openPrompt(mode: StarPromptMode) {
    message.open({
      id: MESSAGE_ID,
      content: t('Kona 是开源项目，如果它帮到了你，欢迎在 GitHub 点个 Star，让更多开发者发现它。'),
      tone: 'info',
      duration: 0,
      closable: true,
      action: { label: mode === 'gh' ? t('在 GitHub 上点 Star') : t('打开 GitHub') },
      onAction: () => void act(mode),
      onDismiss: defer,
    })
  }

  function quiet(): boolean {
    const overlayOpen = Array.from(document.querySelectorAll(BLOCKING_OVERLAYS)).some(element => element.getClientRects().length > 0)
    return starPromptQuiet(snapshot.value, lastActivityAt, Date.now(), overlayOpen)
  }

  function attempt() {
    if (pending === null) return
    if (visible()) { pending = null; return }
    if (!quiet()) { schedule(); return }
    const mode = pending
    pending = null
    openPrompt(mode)
  }

  function schedule() {
    if (timer || pending === null || visible()) return
    timer = setTimeout(() => { timer = undefined; attempt() }, Math.max(CHECK_INTERVAL_MS, QUIET_WINDOW_MS - (Date.now() - lastActivityAt)))
  }

  const report = async (count: number, runIds?: string[]) => {
    let decision: StarPromptDecision
    try { decision = await bridge.starPromptRunCompleted(count, runIds?.length ? runIds : undefined) } catch { return }
    // The gh probe is slow and the window may have turned busy meanwhile; attempt() rechecks before showing.
    if (decision.prompt && !visible()) { pending = decision.mode; schedule() }
  }

  watch(snapshot, (current, previous) => {
    const completed = completedSince(previous, current, trackingSince)
    if (completed.size) {
      const runIds = (current.latestRuns ?? [])
        .filter(run => completed.has(run.sessionId) && run.status === 'completed' && run.id)
        .map(run => run.id)
      void report(completed.size, runIds)
    }
    if (pending !== null) schedule()
  })

  const markTyping = (event: Event) => {
    if (event instanceof KeyboardEvent && NON_TYPING_KEYS.has(event.key)) return
    lastActivityAt = Date.now()
  }
  onMounted(() => {
    window.addEventListener('keydown', markTyping, true)
    window.addEventListener('input', markTyping, true)
    unsubscribeResolved = bridge.onStarPromptResolved?.(() => {
      pending = null
      if (timer) { clearTimeout(timer); timer = undefined }
      if (visible()) message.dismiss(MESSAGE_ID)
    })
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', markTyping, true)
    window.removeEventListener('input', markTyping, true)
    unsubscribeResolved?.()
    if (timer) clearTimeout(timer)
  })
}
