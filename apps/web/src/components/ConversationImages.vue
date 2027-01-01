<script setup lang="ts">
import { t } from '../i18n'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { ChatItem } from '@kona/shared/protocol'
import { nativeImageContextKey } from '../native-image-context'
import { getCachedViewerImage, imageSource, loadCachedViewerImage, nativeImageCacheKey, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import ImageThumbnailSkeleton from './ImageThumbnailSkeleton.vue'

const props = defineProps<{ item: ChatItem }>()
const context = inject(nativeImageContextKey, undefined)
const host = ref<HTMLElement>()
const images = ref<Record<number, { image?: ViewerImage; error?: string }>>({})
const viewerImages = computed(() => (props.item.images ?? []).flatMap(({ index }) => {
  const image = images.value[index]?.image
  return image ? [image] : []
}))
const pending = new Set<number>()
let generation = 0, observer: IntersectionObserver | undefined, visible = false

function cacheKey(index: number): string | null {
  const input = context?.value
  if (!input || !props.item.turnId || !props.item.nativeItemId) return null
  return nativeImageCacheKey(input.projectId, input.agentId, input.nativeId, props.item.turnId, props.item.nativeItemId, index)
}

function hydrateCached() {
  const next: Record<number, { image?: ViewerImage; error?: string }> = {}
  for (const image of props.item.images ?? []) {
    const key = cacheKey(image.index)
    const cached = key ? getCachedViewerImage(key) : undefined
    if (cached) next[image.index] = { image: { ...cached, id: image.index, alt: image.name } }
  }
  images.value = next
}

async function load(index: number, force = false) {
  const input = context?.value
  const key = cacheKey(index)
  if (!input || !key || !props.item.turnId || !props.item.nativeItemId || pending.has(index)) return
  if (!window.desktop?.nativeImage) { images.value[index] = { error: t('需重启桌面应用以查看原生图片。') }; return }
  const seq = generation
  pending.add(index)
  if (force) delete images.value[index]
  try {
    const request = { ...input, turnId: props.item.turnId, itemId: props.item.nativeItemId, index }
    const alt = props.item.images?.find(image => image.index === index)?.name ?? ''
    const loaded = await loadCachedViewerImage(key, async () => {
      const file = await window.desktop!.nativeImage!(request)
      if (file.kind !== 'image') throw new Error(t('图片暂时无法预览。'))
      return {
        id: index,
        alt: alt || file.path,
        file,
        ...(file.fileBacked ? { location: { kind: 'native', ...request, revision: file.revision } } : {}),
      }
    }, force)
    if (seq !== generation) return
    if (loaded) images.value[index] = { image: { ...loaded, id: index, alt: alt || loaded.alt } }
  } catch (cause) {
    if (seq === generation) images.value[index] = { error: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('图片暂时无法读取。') }
  } finally { if (seq === generation) pending.delete(index) }
}

async function loadAll() {
  for (const image of props.item.images ?? []) {
    if (!visible) break
    if (!images.value[image.index]?.image && !images.value[image.index]?.error) await load(image.index)
  }
}

hydrateCached()

watch([() => props.item.id, () => context?.value?.sessionId, () => context?.value?.nativeId, () => context?.value?.projectId, () => context?.value?.agentId], () => {
  generation++; pending.clear(); hydrateCached()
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
  <ImageViewer :images="viewerImages" v-slot="{ open }">
    <div ref="host" class="conversation-images" :data-align="item.kind === 'user' ? 'end' : 'start'">
      <figure v-for="image in item.images" :key="image.index" class="conversation-image" :aria-label="image.name">
        <ImageContextMenu v-if="images[image.index]?.image" :image="images[image.index]!.image!" @open="open(image.index)">
          <button type="button" class="image-viewer-trigger" aria-haspopup="dialog"
            :aria-label="t('查看图片 {0}', { 0: image.name })" @click.stop="open(image.index, $event)">
            <img :src="imageSource(images[image.index]!.image!.file)" :alt="image.name" draggable="false" />
          </button>
        </ImageContextMenu>
        <div v-else-if="images[image.index]?.error" class="conversation-image-error" role="status">
          <span>{{ images[image.index]!.error }}</span><BButton size="sm" variant="ghost" @click="load(image.index, true)">{{ t('重试') }}</BButton>
        </div>
        <ImageThumbnailSkeleton v-else-if="context" :title="image.name" />
        <span v-else class="conversation-image-placeholder">{{ t('请在关联会话中查看图片') }}</span>
      </figure>
    </div>
  </ImageViewer>
</template>
<style scoped>
.conversation-images { display: flex; flex-wrap: wrap; justify-content: flex-start; gap: 8px; margin: 6px 0; min-width: 0; }
.conversation-images[data-align='end'] { justify-content: flex-end; margin: 0 0 8px; }
.conversation-image { margin: 0; flex: none; max-width: min(100%, 168px); }
.image-viewer-trigger {
  display: block; padding: 0; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px);
  overflow: hidden; background: var(--au-surface-muted); cursor: zoom-in;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.image-viewer-trigger:hover { border-color: var(--au-text-tertiary); box-shadow: 0 2px 8px color-mix(in srgb, #000000 10%, transparent); }
.image-viewer-trigger:focus-visible { outline: 2px solid var(--au-accent); outline-offset: 2px; }
.conversation-image img { display: block; width: auto; height: auto; max-width: 100%; max-height: 108px; object-fit: contain; }
.conversation-image-placeholder, .conversation-image-error { display: flex; align-items: center; gap: 8px; min-height: 76px; max-width: 220px; padding: 10px 12px; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px); color: var(--au-text-secondary); font-size: 12px; overflow-wrap: anywhere; }
</style>
