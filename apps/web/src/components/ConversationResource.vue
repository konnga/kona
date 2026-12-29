<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BSpinner, BScrollArea } from '@buddy-ui/vue'
import { File, FileText, Film, Image, Music } from '@lucide/vue'
import type { FilePreview } from '@kona/shared/files'
import { detectAttachmentMediaKind } from '../composer-attachments'
import { imageSource, type ViewerImage } from '../image-viewer'
import { useAppMessage } from '../message'
import ImageViewer from './ImageViewer.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import FileEntryIcon from './FileEntryIcon.vue'
// `link` is an image a message links outside the workspace; the backend re-checks the record before reading it.
const props = defineProps<{ sessionId: string; name: string; attachmentId?: string; path?: string; cwd?: string; link?: { itemId: string; href: string }; directLightbox?: boolean }>()
const message = useAppMessage()
const isImageResource = computed(() => !!props.link || !!props.path || detectAttachmentMediaKind(props.name) === 'image')
const rawPath = computed(() => props.link?.href ?? props.path)
const resourceIcon = computed(() => {
  if (props.attachmentId) switch (detectAttachmentMediaKind(props.name)) {
    case 'image': return Image
    case 'video': return Film
    case 'audio': return Music
    case 'pdf': return FileText
    default: return File
  }
  return Image
})
const preview = ref<FilePreview>(), error = ref(''), loading = ref(false), expanded = ref(false)
const viewer = ref<InstanceType<typeof ImageViewer>>()
const previewImage = computed<ViewerImage | undefined>(() => {
  const file = preview.value
  if (file?.kind !== 'image') return undefined
  const { attachmentId, sessionId, link } = props
  const revision = file.revision
  return { id: file.path, alt: props.name, file, location: attachmentId
    ? { kind: 'attachment', sessionId, attachmentId, revision }
    : link ? { kind: 'linked', sessionId, itemId: link.itemId, href: link.href, revision }
    : { kind: 'workspace', sessionId, path: file.path, revision } }
})
let generation = 0
let inFlight: Promise<ViewerImage | null> | null = null
watch(() => [props.sessionId, props.attachmentId, props.path, props.link?.itemId, props.link?.href], () => {
  generation++; inFlight = null; preview.value = undefined; error.value = ''; loading.value = false; expanded.value = false
})
async function fetchPreview(): Promise<FilePreview | undefined> {
  if (preview.value) return preview.value
  const request = ++generation; loading.value = true; error.value = ''
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中查看附件。'))
    const result = props.attachmentId ? await window.desktop.readAttachment(props.sessionId, props.attachmentId)
      : props.link ? await window.desktop.readLinkedImage(props.sessionId, props.link.itemId, props.link.href)
      : await window.desktop.readWorkspaceFile(props.sessionId, props.path!)
    if (request === generation) { preview.value = result; return result }
  } catch (cause) {
    if (request === generation) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法读取附件。')
  } finally {
    if (request === generation) loading.value = false
  }
  return undefined
}
async function ensureLoaded(): Promise<ViewerImage | null> {
  if (previewImage.value) return previewImage.value
  if (inFlight) return inFlight
  const task = (async () => {
    await fetchPreview()
    return previewImage.value ?? null
  })()
  inFlight = task
  try { return await task } finally { if (inFlight === task) inFlight = null }
}
async function show() {
  if (props.directLightbox) {
    const image = await ensureLoaded()
    if (image) viewer.value?.open(image.id)
    else message.error(error.value || t('无法读取图片。'))
    return
  }
  expanded.value = !expanded.value
  if (!expanded.value || preview.value || loading.value) return
  await fetchPreview()
}
async function openFromMenu() {
  const image = await ensureLoaded()
  if (image) viewer.value?.open(image.id)
  else if (!expanded.value) expanded.value = true
}
</script>
<template>
  <span class="conversation-resource">
    <ImageViewer ref="viewer" :images="previewImage ? [previewImage] : []" v-slot="{ open }">
      <ImageContextMenu
        v-if="isImageResource"
        inline
        :image="previewImage ?? null"
        :load="ensureLoaded"
        :path="rawPath"
        :cwd="cwd"
        @open="openFromMenu"
      >
        <BButton class="conversation-resource-trigger" size="sm" variant="ghost" :aria-expanded="directLightbox ? undefined : expanded" :aria-label="t('预览{0} {1}', { 0: attachmentId ? t('附件') : t('图片'), 1: name })" :aria-description="link?.href" @click="show"><FileEntryIcon v-if="link" :path="link.href" /><component :is="resourceIcon" v-else aria-hidden="true" /><slot>{{ name }}</slot></BButton>
      </ImageContextMenu>
      <BButton v-else class="conversation-resource-trigger" size="sm" variant="ghost" :aria-expanded="directLightbox ? undefined : expanded" :aria-label="t('预览{0} {1}', { 0: attachmentId ? t('附件') : t('图片'), 1: name })" :aria-description="link?.href" @click="show"><FileEntryIcon v-if="link" :path="link.href" /><component :is="resourceIcon" v-else aria-hidden="true" /><slot>{{ name }}</slot></BButton>
      <span v-if="expanded" class="conversation-resource-preview">
        <BSpinner v-if="loading" :label="t('正在读取附件')" size="sm" />
        <span v-else-if="error" role="alert">{{ error }}</span>
        <ImageContextMenu v-else-if="previewImage" :image="previewImage" :path="rawPath" :cwd="cwd" @open="open(previewImage.id)">
          <button type="button" class="image-viewer-trigger" aria-haspopup="dialog" :aria-label="t('查看图片 {0}', { 0: name })" @click.stop="open(previewImage.id, $event)">
            <img :src="imageSource(previewImage.file)" :alt="name" draggable="false" />
          </button>
        </ImageContextMenu>
        <BScrollArea v-else-if="preview?.kind === 'text'" class="conversation-resource-text" :label="name"><pre>{{ preview.text }}</pre></BScrollArea>
        <span v-else-if="preview?.kind === 'unsupported'">{{ preview.reason }}</span>
      </span>
    </ImageViewer>
  </span>
</template>
