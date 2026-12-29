<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { isSvgText } from '@kona/shared/image-actions'
import { getCachedViewerImage, imageSource, linkedImageCacheKey, loadCachedViewerImage, svgPreviewFile, workspaceImageCacheKey, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import ImageThumbnailSkeleton from './ImageThumbnailSkeleton.vue'

export interface MarkdownStripImage {
  key: string
  alt: string
  path?: string
  link?: { itemId: string; href: string }
}

const props = defineProps<{
  sessionId: string
  cwd?: string
  items: readonly MarkdownStripImage[]
}>()

const host = ref<HTMLElement>()
const loaded = ref<Record<string, { image?: ViewerImage; error?: string; loading?: boolean }>>({})
const pending = new Set<string>()
let generation = 0
let observer: IntersectionObserver | undefined
let visible = false

function formatError(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('图片暂时无法读取。')
}

function itemPath(item: MarkdownStripImage): string | undefined {
  return item.link?.href ?? item.path
}

function cacheKey(item: MarkdownStripImage): string | null {
  if (!props.sessionId) return null
  if (item.link) return linkedImageCacheKey(props.sessionId, item.link.itemId, item.link.href)
  if (item.path) return workspaceImageCacheKey(props.sessionId, item.path)
  return null
}

function hydrateCached() {
  const next: Record<string, { image?: ViewerImage; error?: string; loading?: boolean }> = {}
  for (const item of props.items) {
    const key = cacheKey(item)
    const cached = key ? getCachedViewerImage(key) : undefined
    if (cached) next[item.key] = { image: { ...cached, id: item.key, alt: item.alt } }
  }
  loaded.value = next
}

async function load(item: MarkdownStripImage, force = false) {
  const key = cacheKey(item)
  if (pending.has(item.key) || (!force && loaded.value[item.key]?.image)) return
  if (!window.desktop || !key || !props.sessionId || (!item.path && !item.link)) {
    loaded.value[item.key] = { error: t('请在桌面应用中查看图片。') }
    return
  }
  const seq = generation
  pending.add(item.key)
  loaded.value[item.key] = { loading: true }
  try {
    const image = await loadCachedViewerImage(key, async () => {
      const result = item.link
        ? await window.desktop!.readLinkedImage(props.sessionId, item.link.itemId, item.link.href)
        : await window.desktop!.readWorkspaceFile(props.sessionId, item.path!)
      const file = result.kind === 'image'
        ? result
        : result.kind === 'text' && /\.svg$/i.test(result.path) && isSvgText(result.text)
          ? svgPreviewFile(result.path, result.text, result.revision)
          : null
      if (!file) throw new Error(result.kind === 'unsupported' ? result.reason : t('图片暂时无法预览。'))
      return {
        id: item.key,
        alt: item.alt,
        file,
        location: item.link
          ? { kind: 'linked', sessionId: props.sessionId, itemId: item.link.itemId, href: item.link.href, revision: file.revision }
          : { kind: 'workspace', sessionId: props.sessionId, path: item.path!, revision: file.revision },
      }
    }, force)
    if (seq !== generation) return
    if (image) loaded.value[item.key] = { image: { ...image, id: item.key, alt: item.alt } }
  } catch (cause) {
    if (seq === generation) loaded.value[item.key] = { error: formatError(cause) }
  } finally {
    if (seq === generation) pending.delete(item.key)
  }
}

function loadAll() {
  if (!visible) return
  for (const item of props.items) {
    if (!loaded.value[item.key]?.image && !loaded.value[item.key]?.error && !pending.has(item.key)) {
      void load(item)
    }
  }
}

const viewerImages = computed<ViewerImage[]>(() =>
  props.items.flatMap(item => {
    const image = loaded.value[item.key]?.image
    return image ? [image] : []
  }),
)

const itemsKey = computed(() => props.items.map(item => item.key).join('\n'))

hydrateCached()

watch([() => props.sessionId, itemsKey], () => {
  generation++
  pending.clear()
  hydrateCached()
  if (visible) loadAll()
})

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    visible = true
    loadAll()
    return
  }
  observer = new IntersectionObserver(entries => {
    if (entries[0]?.isIntersecting) {
      visible = true
      loadAll()
    }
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
    <div ref="host" class="markdown-linked-image-strip">
      <span v-for="item in items" :key="item.key" class="markdown-thumbnail-image-wrap">
        <ImageContextMenu
          v-if="loaded[item.key]?.image"
          :image="loaded[item.key]!.image!"
          :path="itemPath(item)"
          :cwd="cwd"
          @open="open(loaded[item.key]!.image!.id)"
        >
          <button
            type="button"
            class="image-viewer-trigger markdown-thumbnail-image-trigger"
            aria-haspopup="dialog"
            :aria-label="t('查看图片 {0}', { 0: item.alt })"
            :aria-description="itemPath(item) || item.alt"
            @click.stop="open(loaded[item.key]!.image!.id, $event)"
          >
            <img
              class="markdown-thumbnail-image"
              :src="imageSource(loaded[item.key]!.image!.file)"
              :alt="item.alt"
              draggable="false"
            />
          </button>
        </ImageContextMenu>
        <span v-else-if="loaded[item.key]?.error" class="markdown-thumbnail-error" role="status">
          <ImageContextMenu inline :path="itemPath(item)" :cwd="cwd" @open="load(item, true)">
            <span>{{ loaded[item.key]!.error }}</span>
          </ImageContextMenu>
          <BButton size="sm" variant="ghost" @click="load(item, true)">{{ t('重试') }}</BButton>
        </span>
        <ImageThumbnailSkeleton v-else :title="itemPath(item)" />
      </span>
    </div>
  </ImageViewer>
</template>
