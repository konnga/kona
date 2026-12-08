import { onMounted, onUnmounted, reactive, watch, type Ref } from 'vue'
import type { Snapshot } from '../../shared/protocol'
import { NativeDiscovery, type NativeDiscoveryState } from './native-discovery'

export function useNativeDiscovery(snapshot: Ref<Snapshot>, available: Ref<boolean>) {
  const state = reactive<NativeDiscoveryState>({})
  const discovery = new NativeDiscovery(state, input => {
    if (!window.desktop) return Promise.reject(new Error('请在桌面应用中读取会话。'))
    return window.desktop.nativeSessions(input)
  })
  watch([snapshot, available], ([value, ready]) => discovery.sync(value, ready), { immediate: true })
  const refreshStale = () => { if (document.visibilityState === 'visible') discovery.refresh(undefined, undefined, true) }
  onMounted(() => { window.addEventListener('focus', refreshStale); document.addEventListener('visibilitychange', refreshStale) })
  onUnmounted(() => { discovery.dispose(); window.removeEventListener('focus', refreshStale); document.removeEventListener('visibilitychange', refreshStale) })
  return { state, refresh: discovery.refresh.bind(discovery), more: discovery.more.bind(discovery) }
}
