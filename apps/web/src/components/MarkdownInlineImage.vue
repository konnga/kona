<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { isSvgText } from '@kona/shared/image-actions'
import { getCachedViewerImage, imageSource, linkedImageCacheKey, loadCachedViewerImage, svgPreviewFile, workspaceImageCacheKey, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import ImageThumbnailSkeleton from './ImageThumbnailSkeleton.vue'

const props = withDefaults(defineProps<{
  sessionId: string
  path?: string
  link?: { itemId: string; href: string }
  alt: string
  width?: string
  height?: string
  title?: string
  thumbnail?: boolean
  cwd?: string
}>(), {
  thumbnail: false,
})

const host = ref<HTMLElement>()
const loadedImage = ref<ViewerImage | null>(null)
const error = ref('')
const loading = ref(false)
let generation = 0
let observer: IntersectionObserver | undefined
let visible = !props.thumbnail

function cacheKey(): string | null {
  if (!props.sessionId) return null
  if (props.link) return linkedImageCacheKey(props.sessionId, props.link.itemId, props.link.href)
  if (props.path) return workspaceImageCacheKey(props.sessionId, props.path)
  return null
}

function hydrateCached(): boolean {
  const key = cacheKey()
  const cached = key ? getCachedViewerImage(key) : undefined
  if (cached) {
    loadedImage.value = { ...cached, id: rawPath.value ?? cached.id, alt: props.alt }
    error.value = ''
    loading.value = false
    return true
  }
  loadedImage.value = null
  return false
}

function formatError(cause: unknown): string {
  return cause instanceof Error
    ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : t('图片暂时无法读取。')
}

async function load(force = false) {
  const key = cacheKey()
  if (!force && hydrateCached()) return
  const request = ++generation
  error.value = ''
  if (!window.desktop || !key || !props.sessionId || (!props.path && !props.link)) {
    error.value = t('请在桌面应用中查看图片。')
    loading.value = false
    return
  }
  if (force) loadedImage.value = null
  loading.value = true
  try {
    const image = await loadCachedViewerImage(key, async () => {
      const result = props.link
        ? await window.desktop!.readLinkedImage(props.sessionId, props.link.itemId, props.link.href)
        : await window.desktop!.readWorkspaceFile(props.sessionId, props.path!)
      const file = result.kind === 'image'
        ? result
        : result.kind === 'text' && /\.svg$/i.test(result.path) && isSvgText(result.text)
          ? svgPreviewFile(result.path, result.text, result.revision)
          : null
      if (!file) throw new Error(result.kind === 'unsupported' ? result.reason : t('图片暂时无法预览。'))
      return {
        id: (props.link?.href ?? props.path) ?? file.path,
        alt: props.alt,
        file,
        location: props.link
          ? { kind: 'linked', sessionId: props.sessionId, itemId: props.link.itemId, href: props.link.href, revision: file.revision }
          : { kind: 'workspace', sessionId: props.sessionId, path: props.path!, revision: file.revision },
      }
    }, force)
    if (request !== generation) return
    if (image) loadedImage.value = { ...image, id: rawPath.value ?? image.id, alt: props.alt }
  } catch (cause) {
    if (request === generation) error.value = formatError(cause)
  } finally {
    if (request === generation) loading.value = false
  }
}

const rawPath = computed(() => props.link?.href ?? props.path)
const viewerImage = computed<ViewerImage | null>(() => loadedImage.value)

hydrateCached()

watch(
  () => [props.sessionId, props.path, props.link?.itemId, props.link?.href, props.thumbnail],
  () => {
    generation++
    error.value = ''
    loading.value = false
    const hit = hydrateCached()
    if (hit) return
    if (!props.thumbnail) {
      visible = true
      void load()
    } else if (visible) {
      void load()
    }
  },
)

onMounted(() => {
  if (!props.thumbnail) {
    if (!loadedImage.value) void load()
    return
  }
  if (typeof IntersectionObserver === 'undefined') {
    visible = true
    if (!loadedImage.value) void load()
    return
  }
  observer = new IntersectionObserver(entries => {
    if (entries[0]?.isIntersecting) {
      visible = true
      if (!loadedImage.value && !loading.value && !error.value) void load()
    }
  }, { rootMargin: '160px' })
  if (host.value) observer.observe(host.value)
})

onBeforeUnmount(() => {
  generation++
  visible = false
  observer?.disconnect()
})

const imageStyle = computed(() => {
  if (props.thumbnail) return undefined
  const style: Record<string, string> = {}
  if (props.width) style.width = props.width
  if (props.height) style.height = props.height
  return style
})
</script>

<template>
  <span ref="host" :class="thumbnail ? 'markdown-thumbnail-image-wrap' : 'markdown-inline-image-wrap'">
    <ImageViewer v-if="viewerImage" :images="[viewerImage]" v-slot="{ open }">
      <ImageContextMenu :image="viewerImage" :path="rawPath" :cwd="cwd" @open="open(viewerImage.id)">
        <button
          type="button"
          :class="thumbnail ? 'image-viewer-trigger markdown-thumbnail-image-trigger' : 'image-viewer-trigger markdown-inline-image-trigger'"
          aria-haspopup="dialog"
          :aria-label="t('查看图片 {0}', { 0: alt || viewerImage.file.path || '' })"
          :aria-description="title || rawPath || alt"
          @click.stop="open(viewerImage.id, $event)"
        >
          <img
            :class="thumbnail ? 'markdown-thumbnail-image' : 'markdown-inline-image'"
            :src="imageSource(viewerImage.file)"
            :alt="alt"
            :style="imageStyle"
            draggable="false"
          />
        </button>
      </ImageContextMenu>
    </ImageViewer>
    <span v-else-if="thumbnail && error" class="markdown-thumbnail-error" role="status">
      <ImageContextMenu inline :path="rawPath" :cwd="cwd" @open="load(true)">
        <span>{{ error }}</span>
      </ImageContextMenu>
      <BButton size="sm" variant="ghost" @click="load(true)">{{ t('重试') }}</BButton>
    </span>
    <ImageThumbnailSkeleton v-else-if="thumbnail" :title="rawPath" />
    <span v-else-if="error" class="markdown-image-label">{{ alt }}</span>
  </span>
</template>
