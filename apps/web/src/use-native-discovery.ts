import { t } from './i18n'
import { onMounted, onUnmounted, reactive, watch, type Ref } from 'vue'
import type { Snapshot } from '@kona/shared/protocol'
import { NativeDiscovery, type NativeDiscoveryState } from './native-discovery'

export const CODEX_ACTIVITY_POLL_MS = 30_000

export function useNativeDiscovery(snapshot: Ref<Snapshot>, available: Ref<boolean>, activeProjectId?: Ref<string>) {
  const state = reactive<NativeDiscoveryState>({})
  const discovery = new NativeDiscovery(state, input => {
    if (!window.desktop) return Promise.reject(new Error(t('请在桌面应用中读取会话。')))
    return window.desktop.nativeSessions(input)
  })
  watch([snapshot, available], ([value, ready]) => discovery.sync(value, ready), { immediate: true })
  const refreshStale = () => { if (document.visibilityState === 'visible') discovery.refresh(undefined, undefined, true) }
  let visible = true, visibilityRevision = 0, timer: ReturnType<typeof setInterval> | undefined, stopVisibility: (() => void) | undefined
  const refreshActivity = () => {
    if (!visible || !available.value || !document.hasFocus()) return
    if (!activeProjectId) {
      discovery.refresh(undefined, 'codex')
      return
    }
    const targets = new Set<string>()
    if (activeProjectId.value) targets.add(activeProjectId.value)
    for (const group of Object.values(state)) {
      if (group.agentId === 'codex' && group.threads.some(thread => thread.active)) targets.add(group.projectId)
    }
    for (const projectId of targets) discovery.refresh(projectId, 'codex')
  }
  onMounted(() => {
    window.addEventListener('focus', refreshStale); document.addEventListener('visibilitychange', refreshStale)
    timer = setInterval(refreshActivity, CODEX_ACTIVITY_POLL_MS)
    if (window.desktop?.onWindowVisibility) {
      stopVisibility = window.desktop.onWindowVisibility(value => { visibilityRevision++; visible = value; if (value && document.hasFocus()) refreshActivity() })
      const revision = visibilityRevision
      void window.desktop.windowVisible().then(value => { if (revision === visibilityRevision) visible = value }).catch(() => {})
    }
  })
  onUnmounted(() => { visibilityRevision++; clearInterval(timer); stopVisibility?.(); discovery.dispose(); window.removeEventListener('focus', refreshStale); document.removeEventListener('visibilitychange', refreshStale) })
  return { state, refresh: discovery.refresh.bind(discovery), more: discovery.more.bind(discovery) }
}
