<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import { File, FileText, Film, Image, Music } from '@lucide/vue'
import type { FilePreview } from '../../../shared/files'
import { detectAttachmentMediaKind } from '../composer-attachments'
import { imageSource, type ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'
const props = defineProps<{ sessionId: string; name: string; attachmentId?: string; path?: string }>()
const resourceIcon = computed(() => {
  if (!props.attachmentId) return Image
  switch (detectAttachmentMediaKind(props.name)) {
    case 'image': return Image
    case 'video': return Film
    case 'audio': return Music
    case 'pdf': return FileText
    default: return File
  }
})
const preview = ref<FilePreview>(), error = ref(''), loading = ref(false), expanded = ref(false)
const previewImage = computed<ViewerImage | undefined>(() => {
  const file = preview.value
  if (file?.kind !== 'image') return undefined
  const { attachmentId, sessionId } = props
  const revision = file.revision
  return { id: file.path, alt: props.name, file, location: attachmentId
    ? { kind: 'attachment', sessionId, attachmentId, revision }
    : { kind: 'workspace', sessionId, path: file.path, revision } }
})
let generation = 0
watch(() => [props.sessionId, props.attachmentId, props.path], () => { generation++; preview.value = undefined; error.value = ''; loading.value = false; expanded.value = false })
async function show() {
  expanded.value = !expanded.value
  if (!expanded.value || preview.value || loading.value) return
  const request = ++generation; loading.value = true; error.value = ''
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中查看附件。'))
    const result = props.attachmentId ? await window.desktop.readAttachment(props.sessionId, props.attachmentId) : await window.desktop.readWorkspaceFile(props.sessionId, props.path!)
    if (request === generation) preview.value = result
  } catch (cause) { if (request === generation) error.value = cause instanceof Error ? cause.message : t('无法读取附件。') }
  finally { if (request === generation) loading.value = false }
}
</script>
<template>
  <span class="conversation-resource">
    <BButton size="sm" variant="ghost" :aria-expanded="expanded" :aria-label="t('预览{0} {1}', { 0: attachmentId ? t('附件') : t('图片'), 1: name })" @click="show"><component :is="resourceIcon" aria-hidden="true" />{{ name }}</BButton>
    <span v-if="expanded" class="conversation-resource-preview">
      <BSpinner v-if="loading" :label="t('正在读取附件')" size="sm" />
      <span v-else-if="error" role="alert">{{ error }}</span>
      <ImageViewer v-else-if="previewImage" :images="[previewImage]" v-slot="{ open }">
        <button type="button" class="image-viewer-trigger" aria-haspopup="dialog" :aria-label="t('查看图片 {0}', { 0: name })" @click.stop="open(previewImage.id, $event)">
          <img :src="imageSource(previewImage.file)" :alt="name" draggable="false" />
        </button>
      </ImageViewer>
      <BScrollArea v-else-if="preview?.kind === 'text'" class="conversation-resource-text" :label="name"><pre>{{ preview.text }}</pre></BScrollArea>
      <span v-else-if="preview?.kind === 'unsupported'">{{ preview.reason }}</span>
    </span>
  </span>
</template>
