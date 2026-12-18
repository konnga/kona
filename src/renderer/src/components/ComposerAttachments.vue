<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BScrollArea, BSheet } from '@buddy-ui/vue'
import { Check, Copy, File, FileText, Film, Image, Music, X } from '@lucide/vue'
import type { Attachment } from '../../../shared/protocol'
import {
  attachmentExtensionLabel,
  detectAttachmentMediaKind,
  formatAttachmentSize,
  getAttachmentPreview,
  type AttachmentMediaKind,
  type PastedTextPreview,
} from '../composer-attachments'
import type { ViewerImage } from '../image-viewer'
import ImageViewer from './ImageViewer.vue'

const props = defineProps<{
  attachments: readonly Attachment[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  remove: [id: string]
  insertText: [payload: { id: string; text: string }]
}>()

const items = computed(() =>
  props.attachments.map(file => {
    const preview = getAttachmentPreview(file.id)
    const pastedText = preview?.pastedText
    const kind = preview?.kind ?? detectAttachmentMediaKind(file.name)
    const ext = attachmentExtensionLabel(file.name, preview?.mime)
    const sizeLabel = formatAttachmentSize(file.size)
    return {
      file,
      kind,
      pastedText,
      previewUrl: preview?.previewUrl,
      imageFile: preview?.imageFile,
      meta: pastedText ? t('{0} 行 · {1}', { 0: pastedText.lines, 1: sizeLabel }) : ext ? `${ext} · ${sizeLabel}` : sizeLabel,
      firstLine: pastedText ? pastedText.text.trim().split(/\r?\n/, 1)[0]?.slice(0, 80) ?? '' : '',
    }
  }),
)

const previewId = ref('')
const activePasted = computed<{ file: Attachment; pastedText: PastedTextPreview; meta: string } | null>(() => {
  if (!previewId.value) return null
  const found = items.value.find(item => item.file.id === previewId.value)
  return found?.pastedText ? { file: found.file, pastedText: found.pastedText, meta: found.meta } : null
})
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

watch(activePasted, value => {
  if (!value) {
    previewId.value = ''
    copied.value = false
  }
})
onBeforeUnmount(() => clearTimeout(copyTimer))

async function copyPasted() {
  if (!activePasted.value) return
  try {
    await navigator.clipboard.writeText(activePasted.value.pastedText.text)
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copied.value = false }, 1500)
  } catch { /* ignore clipboard failure */ }
}

function insertAsText() {
  if (!activePasted.value || props.disabled) return
  const { file, pastedText } = activePasted.value
  previewId.value = ''
  emit('insertText', { id: file.id, text: pastedText.text })
}

const viewerImages = computed<ViewerImage[]>(() =>
  items.value.flatMap(item =>
    item.imageFile
      ? [{ id: item.file.id, alt: item.file.name, file: item.imageFile }]
      : [],
  ),
)

function iconFor(kind: AttachmentMediaKind) {
  switch (kind) {
    case 'image': return Image
    case 'video': return Film
    case 'audio': return Music
    case 'pdf': return FileText
    default: return File
  }
}
</script>

<template>
  <ImageViewer :images="viewerImages" v-slot="{ open }">
    <div class="composer-attachment-list">
      <div
        v-for="item in items"
        :key="item.file.id"
        class="au-attachment composer-attachment-card"
        :data-kind="item.previewUrl ? 'image' : item.pastedText ? 'pasted-text' : item.kind"
      >
        <template v-if="item.previewUrl">
          <button
            v-if="item.imageFile"
            type="button"
            class="composer-attachment-thumb-trigger image-viewer-trigger"
            aria-haspopup="dialog"
            :aria-label="t('查看图片 {0}', { 0: item.file.name })"
            @click.stop="open(item.file.id, $event)"
          >
            <img :src="item.previewUrl" :alt="item.file.name" draggable="false" />
          </button>
          <div v-else class="composer-attachment-thumb-static" :title="`${item.file.name} · ${item.meta}`">
            <img :src="item.previewUrl" :alt="item.file.name" draggable="false" />
          </div>
          <button
            type="button"
            class="composer-attachment-remove composer-attachment-remove-overlay"
            :aria-label="t('移除 {0}', { 0: item.file.name })"
            :disabled="disabled"
            @click="emit('remove', item.file.id)"
          >
            <X aria-hidden="true" />
          </button>
        </template>

        <template v-else-if="item.pastedText">
          <button
            type="button"
            class="composer-attachment-pasted-trigger"
            aria-haspopup="dialog"
            :aria-label="t('查看粘贴的文本（{0}）', { 0: item.meta })"
            :title="[item.firstLine, item.meta].filter(Boolean).join('\n')"
            @click="previewId = item.file.id"
          >
            <span class="composer-attachment-icon" data-media-kind="pasted-text" aria-hidden="true">
              <FileText />
            </span>
            <span class="composer-attachment-info">
              <span class="composer-attachment-name">{{ t('粘贴的文本') }}</span>
              <span class="composer-attachment-meta">{{ item.meta }}</span>
            </span>
          </button>
          <button
            type="button"
            class="composer-attachment-remove"
            :aria-label="t('移除粘贴的文本 {0}', { 0: item.file.name })"
            :disabled="disabled"
            @click="emit('remove', item.file.id)"
          >
            <X aria-hidden="true" />
          </button>
        </template>

        <template v-else>
          <span class="composer-attachment-icon" :data-media-kind="item.kind" aria-hidden="true">
            <component :is="iconFor(item.kind)" />
          </span>
          <div class="composer-attachment-info" :title="`${item.file.name} · ${item.meta}`">
            <span class="composer-attachment-name">{{ item.file.name }}</span>
            <span class="composer-attachment-meta">{{ item.meta }}</span>
          </div>
          <button
            type="button"
            class="composer-attachment-remove"
            :aria-label="t('移除 {0}', { 0: item.file.name })"
            :disabled="disabled"
            @click="emit('remove', item.file.id)"
          >
            <X aria-hidden="true" />
          </button>
        </template>
      </div>
    </div>
  </ImageViewer>
  <BSheet
    :open="!!activePasted"
    :title="t('粘贴的文本')"
    description=""
    class="pasted-text-sheet"
    @update:open="!$event && (previewId = '')"
  >
    <template v-if="activePasted">
      <div class="pasted-text-sheet-meta">
        <span>{{ activePasted.meta }}</span>
        <span class="pasted-text-sheet-file">{{ activePasted.file.name }}</span>
      </div>
      <BScrollArea :label="t('粘贴的文本内容')" class="pasted-text-sheet-scroll">
        <pre class="pasted-text-sheet-body">{{ activePasted.pastedText.text }}</pre>
      </BScrollArea>
    </template>
    <template #footer>
      <BButton variant="ghost" size="sm" @click="copyPasted">
        <Check v-if="copied" aria-hidden="true" />
        <Copy v-else aria-hidden="true" />
        {{ copied ? t('已复制') : t('复制') }}
      </BButton>
      <BButton variant="primary" size="sm" :disabled="disabled" @click="insertAsText">{{ t('转为正文') }}</BButton>
    </template>
  </BSheet>
</template>

<style scoped>
.composer-attachment-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}

.composer-attachment-card.au-attachment {
  position: relative;
  box-sizing: border-box;
  height: 56px;
  padding: 6px 6px 6px 8px;
  gap: 8px;
  border-radius: 10px;
  background: var(--au-surface-inset);
  border: 1px solid var(--au-line);
  max-width: min(100%, 224px);
  overflow: hidden;
}

.composer-attachment-card.au-attachment[data-kind='image'] {
  width: 56px;
  padding: 0;
  gap: 0;
  flex: none;
  background: var(--au-surface-muted);
}

.composer-attachment-thumb-trigger,
.composer-attachment-thumb-static {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  overflow: hidden;
}

.composer-attachment-thumb-trigger {
  cursor: zoom-in;
}

.composer-attachment-thumb-trigger:hover {
  background: transparent;
}

.composer-attachment-thumb-trigger img,
.composer-attachment-thumb-static img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 140ms ease;
}

.composer-attachment-thumb-trigger:hover img {
  transform: scale(1.04);
}

.composer-attachment-thumb-trigger:focus-visible {
  outline: 2px solid var(--au-accent);
  outline-offset: -2px;
}

.composer-attachment-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex: none;
  border-radius: 8px;
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
}

.composer-attachment-icon svg {
  width: 16px;
  height: 16px;
}

.composer-attachment-info {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.composer-attachment-name {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--au-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composer-attachment-meta {
  font-size: 11px;
  line-height: 1.25;
  color: var(--au-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composer-attachment-card.au-attachment .composer-attachment-remove {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  min-width: 22px;
  min-height: 22px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--au-text-secondary);
  cursor: pointer;
  flex: none;
  transition: background-color 120ms ease, color 120ms ease, opacity 120ms ease;
}

.composer-attachment-card.au-attachment .composer-attachment-remove svg {
  width: 12px;
  height: 12px;
}

.composer-attachment-card.au-attachment .composer-attachment-remove:hover:not(:disabled) {
  background: var(--au-menu-hover);
  color: var(--au-text);
}

.composer-attachment-card.au-attachment .composer-attachment-remove-overlay {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 20px;
  height: 20px;
  min-width: 20px;
  min-height: 20px;
  background: color-mix(in srgb, #000000 62%, transparent);
  color: #ffffff;
  backdrop-filter: blur(4px);
  opacity: 0.85;
}

.composer-attachment-card.au-attachment:hover .composer-attachment-remove-overlay,
.composer-attachment-card.au-attachment .composer-attachment-remove-overlay:focus-visible {
  opacity: 1;
}

.composer-attachment-card.au-attachment .composer-attachment-remove-overlay:hover:not(:disabled) {
  background: color-mix(in srgb, #000000 82%, transparent);
  color: #ffffff;
}

.composer-attachment-card.au-attachment .composer-attachment-pasted-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.composer-attachment-card.au-attachment .composer-attachment-pasted-trigger:hover {
  background: transparent;
}

.composer-attachment-card.au-attachment[data-kind='pasted-text']:hover {
  border-color: var(--au-control-hover-border, var(--au-line));
}

.composer-attachment-card.au-attachment .composer-attachment-pasted-trigger:focus-visible {
  outline: 2px solid var(--au-accent);
  outline-offset: -2px;
}
</style>

<style>
.pasted-text-sheet-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--au-text-secondary);
}

.pasted-text-sheet-file {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pasted-text-sheet-scroll {
  height: min(56vh, 420px);
  border: 1px solid var(--au-line);
  border-radius: var(--au-radius);
  background: var(--au-surface-inset);
}

.pasted-text-sheet-body {
  margin: 0;
  padding: 12px calc(var(--au-scrollbar-size) + 12px) 12px 14px;
  font-family: var(--au-font-mono);
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--au-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
