<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import type { ImageFilePreview } from '../../../shared/files'
import { isSvgText } from '../../../shared/image-actions'
import { imageSource, svgPreviewFile, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'

const props = defineProps<{
  sessionId: string
  path: string
  alt: string
  width?: string
  height?: string
  title?: string
}>()

const file = ref<ImageFilePreview | null>(null)
const failed = ref(false)
let generation = 0

async function load() {
  const request = ++generation
  file.value = null
  failed.value = false
  if (!window.desktop || !props.sessionId || !props.path) {
    failed.value = true
    return
  }
  try {
    const result = await window.desktop.readWorkspaceFile(props.sessionId, props.path)
    if (request !== generation) return
    if (result.kind === 'image') {
      file.value = result
    } else if (result.kind === 'text' && /\.svg$/i.test(result.path) && isSvgText(result.text)) {
      file.value = svgPreviewFile(result.path, result.text, result.revision)
    } else {
      failed.value = true
    }
  } catch {
    if (request === generation) failed.value = true
  }
}

watch(() => [props.sessionId, props.path], () => { void load() }, { immediate: true })

const viewerImage = computed<ViewerImage | null>(() => {
  if (!file.value) return null
  return {
    id: props.path,
    alt: props.alt,
    file: file.value,
    location: { kind: 'workspace', sessionId: props.sessionId, path: props.path, revision: file.value.revision },
  }
})

const imageStyle = computed(() => {
  const style: Record<string, string> = {}
  if (props.width) style.width = props.width
  if (props.height) style.height = props.height
  return style
})
</script>

<template>
  <ImageViewer v-if="viewerImage" :images="[viewerImage]" v-slot="{ open }">
    <button
      type="button"
      class="image-viewer-trigger markdown-inline-image-trigger"
      aria-haspopup="dialog"
      :aria-label="t('查看图片 {0}', { 0: alt })"
      :title="title || alt"
      @click.stop="open(viewerImage.id, $event)"
    >
      <img
        class="markdown-inline-image"
        :src="imageSource(viewerImage.file)"
        :alt="alt"
        :style="imageStyle"
        draggable="false"
      />
    </button>
  </ImageViewer>
  <span v-else-if="failed" class="markdown-image-label">{{ alt }}</span>
</template>
