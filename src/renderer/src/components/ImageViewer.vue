<script setup lang="ts">
import { computed, inject, ref, watch, type VNodeChild } from 'vue'
import { BButton, BContextMenu, BMenu, BScrollArea, BSheet } from '@buddy-ui/vue'
import { ChevronDown, ChevronLeft, ChevronRight, Ellipsis } from '@lucide/vue'
import { copyImage, imageName, imageSource, imageViewerActionsKey, type ViewerImage } from '../image-viewer'

type ImageId = ViewerImage['id']
type ImageSize = { width: number; height: number }

const props = defineProps<{ images: readonly ViewerImage[] }>()
defineSlots<{ default(props: { open: (id: ImageId, event: MouseEvent) => void }): VNodeChild }>()
const actions = inject(imageViewerActionsKey, undefined)

const selected = ref<ImageId | null>(null)
const index = computed(() => props.images.findIndex(image => image.id === selected.value))
const current = computed(() => props.images[index.value])
const source = computed(() => current.value ? imageSource(current.value.file) : '')
const frame = ref<HTMLElement>()
const scroll = ref<InstanceType<typeof BScrollArea>>()
const frameSize = ref<ImageSize>()
const naturalSize = ref<ImageSize>()
const zoom = ref<number>()
const failed = ref(false)
const acting = ref(false)
const actionStatus = ref<{ text: string; error?: boolean }>()
const imageMenu = computed(() => [
  { id: 'tab', label: '在新标签页中打开图像', disabled: !actions },
  { id: 'attach', label: '添加到聊天', disabled: !actions?.canAddToChat.value },
  { id: 'copy', label: '复制图像', disabled: !navigator.clipboard || typeof ClipboardItem === 'undefined' },
  { id: 'reveal', label: window.desktop?.isMac ? '在 Finder 中显示' : '在文件管理器中显示',
    disabled: !current.value?.location || !window.desktop?.revealImage },
  { id: 'save', label: '下载副本', disabled: !window.desktop?.saveImageCopy },
])
const zoomOptions = [
  { id: 'fit', label: '适合窗口' },
  ...[50, 100, 150, 200, 300].map(percent => ({ id: String(percent), label: `${percent}%` })),
]
let opener: HTMLElement | undefined
let destinationFocus: (() => void) | undefined
let imageRevision = 0

const scale = computed(() => {
  if (zoom.value !== undefined) return zoom.value
  const bounds = frameSize.value, image = naturalSize.value
  return bounds && image ? Math.min(1, bounds.width / image.width, bounds.height / image.height) : 1
})
const size = computed(() => naturalSize.value && {
  width: naturalSize.value.width * scale.value,
  height: naturalSize.value.height * scale.value,
})
const zoomLabel = computed(() => `${Math.round(scale.value * 100)}%`)

watch(frame, (element, _, onCleanup) => {
  if (!element) return
  const measure = () => {
    const { clientWidth: width, clientHeight: height } = element
    if (width && height) frameSize.value = { width, height }
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(element)
  onCleanup(() => observer.disconnect())
})
watch([() => current.value?.id, () => current.value?.file.revision], () => {
  imageRevision++
  zoom.value = undefined
  naturalSize.value = undefined
  failed.value = false
  actionStatus.value = undefined
  if (!current.value) close()
})
watch(size, () => {
  const viewport = scroll.value?.viewport
  if (!viewport) return
  scroll.value?.scrollTo({
    left: (viewport.scrollWidth - viewport.clientWidth) / 2,
    top: (viewport.scrollHeight - viewport.clientHeight) / 2,
  })
}, { flush: 'post' })

function open(id: ImageId, event: MouseEvent) {
  opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
  selected.value = id
}
function close() { selected.value = null }
function restoreFocus(event: Event) {
  event.preventDefault()
  if (destinationFocus) destinationFocus()
  else opener?.focus({ preventScroll: true })
  opener = undefined
  destinationFocus = undefined
}
async function runImageAction(id: string) {
  const image = current.value
  if (!image || acting.value) return
  const revision = imageRevision
  acting.value = true
  actionStatus.value = undefined
  try {
    let focus: (() => void) | undefined
    let message: string | undefined
    switch (id) {
      case 'tab': focus = actions?.openTab(image); break
      case 'attach': focus = await actions?.addToChat(image); break
      case 'copy':
        await copyImage(image.file)
        message = '已复制图像'
        break
      case 'reveal':
        if (image.location) await window.desktop?.revealImage({ ...image.location })
        break
      case 'save':
        if (await window.desktop?.saveImageCopy({ name: imageName(image.file), mime: image.file.mime, data: image.file.data })) {
          message = '已保存图片副本'
        }
        break
    }
    if (revision !== imageRevision) return
    if (message) actionStatus.value = { text: message }
    if (focus) { destinationFocus = focus; close() }
  } catch (cause) {
    if (revision === imageRevision) actionStatus.value = {
      text: cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '暂时无法完成图片操作。',
      error: true,
    }
  } finally { acting.value = false }
}
function imageLoaded(event: Event) {
  if (event.currentTarget instanceof HTMLImageElement) {
    naturalSize.value = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }
  }
}
function selectZoom(id: string) { zoom.value = id === 'fit' ? undefined : Number(id) / 100 }
function move(offset: number) {
  const image = props.images[index.value + offset]
  if (image) selected.value = image.id
}
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || props.images.length < 2) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  const viewport = scroll.value?.viewport
  if (viewport && event.target === viewport && viewport.scrollWidth > viewport.clientWidth) return
  event.preventDefault()
  move(event.key === 'ArrowLeft' ? -1 : 1)
}
</script>

<template>
  <slot :open="open" />
  <BSheet :open="!!current" title="图片预览" description="" class="image-viewer"
    @update:open="!$event && close()" @close-auto-focus="restoreFocus" @keydown="onKeydown">
    <div class="image-viewer-background" aria-hidden="true" @click="close" />
    <div class="image-viewer-tools">
      <BMenu :items="zoomOptions" @select="selectZoom">
        <BButton size="sm" variant="ghost" class="image-viewer-zoom" :aria-label="`缩放 ${zoomLabel}`" :disabled="!size">
          {{ zoomLabel }}<ChevronDown aria-hidden="true" />
        </BButton>
      </BMenu>
      <BMenu :items="imageMenu" @select="runImageAction">
        <BButton size="sm" variant="ghost" icon-only class="image-viewer-more" aria-label="更多图片操作" :disabled="!size || acting">
          <Ellipsis aria-hidden="true" />
        </BButton>
      </BMenu>
    </div>
    <div ref="frame" class="image-viewer-frame">
      <BScrollArea ref="scroll" class="image-viewer-scroll" label="图片内容" orientation="both">
        <div class="image-viewer-stage" @click.self="close">
          <BContextMenu v-if="current && !failed" :key="current.id" :items="imageMenu" label="图像操作"
            :disabled="!size || acting" class="image-viewer-picture" aria-haspopup="menu" @select="runImageAction">
            <img :src="source" :alt="current.alt"
              :style="size ? { width: `${size.width}px`, height: `${size.height}px` } : { visibility: 'hidden', width: 0, height: 0 }"
              draggable="false" @load="imageLoaded" @error="failed = true" />
          </BContextMenu>
          <p v-else-if="failed" role="status">图片无法显示</p>
        </div>
      </BScrollArea>
    </div>
    <p v-if="actionStatus" class="image-viewer-status" :role="actionStatus.error ? 'alert' : 'status'">{{ actionStatus.text }}</p>
    <div v-if="images.length > 1" class="image-viewer-navigation">
      <BButton size="sm" variant="ghost" icon-only aria-label="上一张" :disabled="index <= 0" @click="move(-1)"><ChevronLeft aria-hidden="true" /></BButton>
      <span role="status">{{ index + 1 }} / {{ images.length }}</span>
      <BButton size="sm" variant="ghost" icon-only aria-label="下一张" :disabled="index >= images.length - 1" @click="move(1)"><ChevronRight aria-hidden="true" /></BButton>
    </div>
  </BSheet>
</template>

<style>
.image-viewer-trigger { display: block; max-width: 100%; padding: 0; border: 0; border-radius: var(--au-radius-control); background: none; cursor: zoom-in; }
.image-viewer-trigger:focus-visible { outline: 2px solid var(--au-focus); outline-offset: 2px; }
.au-overlay:has(+ .image-viewer) { background: color-mix(in srgb, var(--au-bg) 76%, transparent); }
.au-sheet.image-viewer[data-layout] {
  --image-viewer-edge: 10px;
  --image-viewer-control: 38px;
  inset: 0;
  width: 100%;
  height: 100%;
  max-height: none;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  backdrop-filter: none;
  box-shadow: none;
  transform: none;
  animation-name: au-fade-in;
}
.image-viewer > .au-sheet-grabber { display: none; }
.image-viewer > .au-sheet-header { position: absolute; z-index: 2; top: var(--image-viewer-edge); right: var(--image-viewer-edge); padding: 0; }
.image-viewer > .au-sheet-header > .au-sheet-title { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.image-viewer-background { position: absolute; inset: 0; }
.image-viewer-tools { position: absolute; z-index: 1; display: flex; gap: 6px; top: var(--image-viewer-edge); right: calc(var(--image-viewer-edge) + var(--image-viewer-control) + 6px); }
.image-viewer :is(.image-viewer-zoom, .image-viewer-more, .au-sheet-header > button, .image-viewer-navigation, .image-viewer-status) {
  min-height: var(--image-viewer-control);
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface-raised);
  color: var(--au-text);
  box-shadow: var(--au-shadow-card);
}
.image-viewer :is(.image-viewer-more, .au-sheet-header > button) { width: var(--image-viewer-control); }
.image-viewer .image-viewer-zoom { padding-inline: 12px; font-variant-numeric: tabular-nums; }
.image-viewer-frame { position: absolute; inset: 64px clamp(12px, 4vw, 56px); container-type: size; }
.image-viewer-scroll { height: 100%; }
.image-viewer-stage { display: grid; place-items: center; width: max-content; min-width: 100cqw; min-height: 100cqh; }
.image-viewer-picture { border-radius: var(--au-radius-card); }
.image-viewer-picture > img { display: block; max-width: none; max-height: none; border-radius: inherit; box-shadow: var(--au-shadow-popover); user-select: none; }
.image-viewer-stage > p { color: var(--au-text-secondary); }
.image-viewer-navigation {
  position: absolute;
  bottom: var(--image-viewer-edge);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding-inline: 4px;
  font-size: var(--au-type-caption);
  font-variant-numeric: tabular-nums;
}
.image-viewer-status { position: absolute; z-index: 2; bottom: calc(var(--image-viewer-edge) + var(--image-viewer-control) + 8px); left: 50%; transform: translateX(-50%); display: grid; align-items: center; width: max-content; max-width: calc(100% - 24px); margin: 0; padding: 6px 14px; font-size: var(--au-type-caption); overflow-wrap: anywhere; }
@media (max-width: 767px) { .au-sheet.image-viewer[data-layout] { --image-viewer-control: 44px; } }
</style>
