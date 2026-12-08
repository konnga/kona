<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { ChatItem } from '../../../shared/protocol'
import { nativeImageContextKey } from '../native-image-context'
const props = defineProps<{ item: ChatItem }>()
const context = inject(nativeImageContextKey, undefined)
const host = ref<HTMLElement>()
const images = ref<Record<number, { source?: string; error?: string }>>({})
const pending = new Set<number>()
let generation = 0, observer: IntersectionObserver | undefined, visible = false
async function load(index: number) {
  const input = context?.value
  if (!input || !props.item.turnId || !props.item.nativeItemId || pending.has(index)) return
  if (!window.desktop?.nativeImage) { images.value[index] = { error: '需重启桌面应用以查看原生图片。' }; return }
  const seq = generation
  pending.add(index)
  try {
    const value = await window.desktop.nativeImage({ ...input, turnId: props.item.turnId, itemId: props.item.nativeItemId, index })
    if (seq !== generation) return
    if (value.kind !== 'image') throw new Error('图片暂时无法预览。')
    images.value[index] = { source: `data:${value.mime};base64,${value.data}` }
  } catch (cause) {
    if (seq === generation) images.value[index] = { error: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '图片暂时无法读取。' }
  } finally { if (seq === generation) pending.delete(index) }
}
async function loadAll() {
  for (const image of props.item.images ?? []) {
    if (!visible) break
    if (!images.value[image.index]) await load(image.index)
  }
}
watch([() => props.item.id, () => context?.value?.sessionId, () => context?.value?.nativeId, () => context?.value?.projectId, () => context?.value?.agentId], () => {
  generation++; pending.clear(); images.value = {}
  if (visible) void loadAll()
})
onMounted(() => {
  observer = new IntersectionObserver(entries => {
    visible = !!entries[0]?.isIntersecting
    if (visible) void loadAll()
  }, { rootMargin: '160px' })
  if (host.value) observer.observe(host.value)
})
onBeforeUnmount(() => { generation++; visible = false; observer?.disconnect() })
</script>
<template>
  <div ref="host" class="conversation-images">
    <figure v-for="image in item.images" :key="image.index" class="conversation-image" :aria-label="image.name">
      <img v-if="images[image.index]?.source" :src="images[image.index]!.source" :alt="image.name" />
      <div v-else-if="images[image.index]?.error" class="conversation-image-error" role="status">
        <span>{{ images[image.index]!.error }}</span><BButton size="sm" variant="ghost" @click="load(image.index)">重试</BButton>
      </div>
      <span v-else class="conversation-image-placeholder">{{ context ? '正在读取图片…' : '请在关联会话中查看图片' }}</span>
    </figure>
  </div>
</template>
<style scoped>
.conversation-images { display: flex; flex-wrap: wrap; gap: 10px; min-width: 0; }
.conversation-image { margin: 8px 0; max-width: 100%; }
.conversation-image img { display: block; max-width: min(100%, 560px); max-height: 440px; width: auto; height: auto; object-fit: contain; border-radius: var(--au-radius-md, 10px); }
.conversation-image-placeholder, .conversation-image-error { display: flex; align-items: center; gap: 8px; min-height: 84px; padding: 12px; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px); color: var(--au-text-secondary); font-size: 12px; overflow-wrap: anywhere; }
</style>
