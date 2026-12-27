<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import type { Attachment } from '@kona/shared/protocol'
import { getAttachmentPreview } from '../composer-attachments'
import { attachmentImageCacheKey, getCachedViewerImage, imageSource, loadCachedViewerImage, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import ImageThumbnailSkeleton from './ImageThumbnailSkeleton.vue'

const props = withDefaults(defineProps<{
  sessionId: string
  attachments: readonly Attachment[]
  align?: 'start' | 'end'
}>(), {
  align: 'start',
})

const host = ref<HTMLElement>()
const loaded = ref<Record<string, { image?: ViewerImage; error?: string }>>({})
const pending = new Set<string>()
let generation = 0
let observer: IntersectionObserver | undefined
let visible = false

function hydrateCached() {
  const next: Record<string, { image?: ViewerImage; error?: string }> = {}
  for (const file of props.attachments) {
    const cached = getCachedViewerImage(attachmentImageCacheKey(props.sessionId, file.id))
    if (cached) next[file.id] = { image: { ...cached, id: file.id, alt: file.name } }
  }
  loaded.value = next
}

function resolvedEntry(file: Attachment): { previewUrl?: string; image?: ViewerImage; error?: string } {
  const remote = loaded.value[file.id]
  if (remote?.image) {
    return { previewUrl: imageSource(remote.image.file), image: remote.image }
  }
  const cached = getAttachmentPreview(file.id)
  if (cached?.previewUrl) {
    const image = cached.imageFile
      ? { id: file.id, alt: file.name, file: cached.imageFile }
      : undefined
    return { previewUrl: cached.previewUrl, ...(image ? { image } : {}) }
  }
  if (remote?.error) return { error: remote.error }
  return {}
}

const entries = computed(() =>
  props.attachments.map(file => ({ file, ...resolvedEntry(file) })),
)

const viewerImages = computed<ViewerImage[]>(() =>
  entries.value.flatMap(entry => (entry.image ? [entry.image] : [])),
)

async function load(file: Attachment, force = false) {
  if (pending.has(file.id) || (!force && loaded.value[file.id]?.image)) return
  if (!window.desktop?.readAttachment) {
    if (!getAttachmentPreview(file.id)?.previewUrl) {
      loaded.value[file.id] = { error: t('请在桌面应用中查看图片。') }
    }
    return
  }
  const key = attachmentImageCacheKey(props.sessionId, file.id)
  const seq = generation
  pending.add(file.id)
  if (force) delete loaded.value[file.id]
  try {
    const image = await loadCachedViewerImage(key, async () => {
      const result = await window.desktop!.readAttachment(props.sessionId, file.id)
      if (result.kind !== 'image') {
        throw new Error(result.kind === 'unsupported' ? result.reason : t('图片暂时无法预览。'))
      }
      return {
        id: file.id,
        alt: file.name,
        file: result,
        location: { kind: 'attachment', sessionId: props.sessionId, attachmentId: file.id, revision: result.revision },
      }
    }, force)
    if (seq !== generation) return
    if (image) loaded.value[file.id] = { image: { ...image, id: file.id, alt: file.name } }
  } catch (cause) {
    if (seq === generation && !getAttachmentPreview(file.id)?.previewUrl) {
      loaded.value[file.id] = {
        error: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('图片暂时无法读取。'),
      }
    }
  } finally {
    if (seq === generation) pending.delete(file.id)
  }
}

async function loadAll() {
  for (const file of props.attachments) {
    if (!visible) break
    if (!loaded.value[file.id]?.image && !loaded.value[file.id]?.error) {
      await load(file)
    }
  }
}

hydrateCached()

watch(
  () => [props.sessionId, props.attachments.map(file => file.id).join(',')],
  () => {
    generation++
    pending.clear()
    hydrateCached()
    if (visible) void loadAll()
  },
)

onMounted(() => {
  observer = new IntersectionObserver(entries => {
    visible = !!entries[0]?.isIntersecting
    if (visible) void loadAll()
  }, { rootMargin: '160px' })
  if (host.value) observer.observe(host.value)
})

onBeforeUnmount(() => {
  generation++
  visible = false
  observer?.disconnect()
})
</script>

<template>
  <ImageViewer :images="viewerImages" v-slot="{ open }">
    <div ref="host" class="conversation-images" :data-align="align">
      <figure v-for="entry in entries" :key="entry.file.id" class="conversation-image" :aria-label="entry.file.name">
        <ImageContextMenu v-if="entry.previewUrl && entry.image" :image="entry.image" @open="open(entry.file.id)">
          <button
            type="button"
            class="image-viewer-trigger"
            aria-haspopup="dialog"
            :aria-label="t('查看图片 {0}', { 0: entry.file.name })"
            @click.stop="open(entry.file.id, $event)"
          >
            <img :src="entry.previewUrl" :alt="entry.file.name" draggable="false" />
          </button>
        </ImageContextMenu>
        <div v-else-if="entry.previewUrl" class="conversation-image-static" :title="entry.file.name">
          <img :src="entry.previewUrl" :alt="entry.file.name" draggable="false" />
        </div>
        <div v-else-if="entry.error" class="conversation-image-error" role="status">
          <span>{{ entry.error }}</span>
          <BButton size="sm" variant="ghost" @click="load(entry.file, true)">{{ t('重试') }}</BButton>
        </div>
        <ImageThumbnailSkeleton v-else :title="entry.file.name" />
      </figure>
    </div>
  </ImageViewer>
</template>

<style scoped>
.conversation-images { display: flex; flex-wrap: wrap; justify-content: flex-start; gap: 8px; margin: 6px 0; min-width: 0; }
.conversation-images[data-align='end'] { justify-content: flex-end; margin: 0 0 8px; }
.conversation-image { margin: 0; flex: none; max-width: 100%; }
.image-viewer-trigger,
.conversation-image-static {
  display: block; padding: 0; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px);
  overflow: hidden; background: var(--au-surface-muted);
}
.image-viewer-trigger {
  cursor: zoom-in;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.image-viewer-trigger:hover { border-color: var(--au-text-tertiary); box-shadow: 0 2px 8px color-mix(in srgb, #000000 10%, transparent); }
.image-viewer-trigger:focus-visible { outline: 2px solid var(--au-accent); outline-offset: 2px; }
.conversation-image img { display: block; height: 108px; min-width: 76px; max-width: min(100%, 168px); width: auto; object-fit: cover; }
.conversation-image-placeholder, .conversation-image-error { display: flex; align-items: center; gap: 8px; min-height: 76px; max-width: 220px; padding: 10px 12px; border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px); color: var(--au-text-secondary); font-size: 12px; overflow-wrap: anywhere; }
</style>
