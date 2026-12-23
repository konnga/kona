import { t } from './i18n'
import { computed, inject, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { ChatItem } from '@kona/shared/protocol'
import { nativeImageContextKey } from './native-image-context'

export function useNativeItem(original: () => ChatItem, expanded: Ref<boolean>) {
  const context = inject(nativeImageContextKey, undefined)
  const loaded = ref<ChatItem | null>(null), loading = ref(false), error = ref('')
  let generation = 0
  const item = computed(() => loaded.value ? { ...original(), ...loaded.value } : original())
  async function load() {
    const source = original(), input = context?.value
    if (loading.value || !source.tool?.outputDeferred || !input || !source.nativeItemId || !source.turnId) return
    const request = ++generation
    loading.value = true; error.value = ''
    try {
      if (!window.desktop?.nativeItem) throw new Error(t('需重新载入桌面应用以读取完整工具结果。'))
      const value = await window.desktop.nativeItem({ ...input, turnId: source.turnId, itemId: source.nativeItemId })
      if (request !== generation) return
      if (value.nativeItemId !== source.nativeItemId || value.turnId !== source.turnId) throw new Error(t('原生工具结果身份不一致。'))
      loaded.value = value
    } catch (cause) { if (request === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('读取工具结果失败。') }
    finally { if (request === generation) loading.value = false }
  }
  watch([() => original().id, () => original().state, () => original().timing?.completedAt, () => original().tool?.output, () => original().tool?.outputDeferred, () => context?.value?.sessionId, () => context?.value?.nativeId], () => {
    generation++; loaded.value = null; loading.value = false; error.value = ''
    if (expanded.value) void load()
  })
  watch(expanded, value => { if (value && !loaded.value) void load() }, { immediate: true })
  onBeforeUnmount(() => { generation++ })
  return { item, loading, error, load }
}
