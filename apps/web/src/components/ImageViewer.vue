<script setup lang="ts">
import { t } from '../i18n'
import { computed, inject, onUnmounted, ref, watch, type VNodeChild } from 'vue'
import { BButton, BContextMenu, BMenu, BScrollArea, BSheet } from '@buddy-ui/vue'
import { ChevronLeft, ChevronRight, Copy, Download, Ellipsis, ExternalLink, FolderOpen, Maximize2, MessageSquarePlus, RotateCw, Scan, SquareArrowOutUpRight, X, ZoomIn, ZoomOut } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
import { copyImage, imageName, imagePaths, imageSource, imageViewerActionsKey, isChatAttachableImage, type ViewerImage } from '../image-viewer'
import { conversationWorkspaceKey } from '../conversation-workspace'

type ImageId = ViewerImage['id']
type ImageSize = { width: number; height: number }

const props = defineProps<{ images: readonly ViewerImage[] }>()
defineSlots<{ default(props: { open: (id: ImageId, event?: MouseEvent) => void }): VNodeChild }>()
const actions = inject(imageViewerActionsKey, undefined)
const workspace = inject(conversationWorkspaceKey, undefined)

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]

const selected = ref<ImageId | null>(null)
const index = computed(() => props.images.findIndex(image => image.id === selected.value))
const current = computed(() => props.images[index.value])
const source = computed(() => current.value ? imageSource(current.value.file) : '')
const frame = ref<HTMLElement>()
const scroll = ref<InstanceType<typeof BScrollArea>>()
const frameSize = ref<ImageSize>()
const naturalSize = ref<ImageSize>()
const zoom = ref<number>()
const rotation = ref(0)
const failed = ref(false)
const acting = ref(false)
const actionStatus = ref<{ text: string; error?: boolean }>()
const canCopy = computed(() => typeof navigator !== 'undefined' && !!navigator.clipboard && typeof ClipboardItem !== 'undefined')
const canOpenSystem = computed(() => !!current.value?.location && !!window.desktop?.openImage)
const canReveal = computed(() => !!current.value?.location && !!window.desktop?.revealImage)
const canSave = computed(() => !!window.desktop?.saveImageCopy)
const canAttach = computed(() => !!actions?.canAddToChat.value && !!current.value && isChatAttachableImage(current.value.file.mime))
const revealLabel = computed(() => window.desktop?.isMac ? t('在 Finder 中显示') : t('在文件管理器中显示'))
const currentPaths = computed(() => {
  const location = current.value?.location
  const raw = location?.kind === 'workspace' ? location.path : location?.kind === 'linked' ? location.href : undefined
  return imagePaths(workspace?.value?.cwd, raw)
})
const imageMenu = computed(() => {
  const items = [
    { id: 'tab', label: t('在新标签页中打开图像'), disabled: !actions },
    ...(window.desktop?.openImage ? [{ id: 'open-system', label: t('用系统默认应用打开'), disabled: !canOpenSystem.value }] : []),
    { id: 'attach', label: t('添加到聊天'), separatorBefore: true, disabled: !canAttach.value },
    { id: 'copy', label: t('复制图像'), disabled: !canCopy.value },
    { id: 'reveal', label: revealLabel.value, separatorBefore: true, disabled: !canReveal.value },
    { id: 'save', label: t('另存为...'), disabled: !canSave.value },
  ]
  if (currentPaths.value) {
    items.push(
      { id: 'copy-abs-path', label: t('复制绝对路径'), separatorBefore: true, disabled: false },
      { id: 'copy-rel-path', label: t('复制相对路径'), disabled: false },
    )
  }
  return items
})
const imageMenuIcons: Record<string, unknown> = {
  tab: ExternalLink,
  'open-system': SquareArrowOutUpRight,
  attach: MessageSquarePlus,
  copy: Copy,
  reveal: FolderOpen,
  save: Download,
  'copy-abs-path': Copy,
  'copy-rel-path': Copy,
}
let opener: HTMLElement | undefined
let destinationFocus: (() => void) | undefined
let imageRevision = 0
let statusTimer: ReturnType<typeof setTimeout> | undefined

function clearStatusTimer() {
  if (statusTimer) { clearTimeout(statusTimer); statusTimer = undefined }
}
function showStatus(text: string, error = false) {
  clearStatusTimer()
  actionStatus.value = { text, ...(error ? { error } : {}) }
  if (!error) {
    statusTimer = setTimeout(() => {
      statusTimer = undefined
      actionStatus.value = undefined
    }, 2400)
  }
}

const quarterTurn = computed(() => Math.abs(rotation.value) % 180 === 90)
const scale = computed(() => {
  if (zoom.value !== undefined) return zoom.value
  const bounds = frameSize.value, image = naturalSize.value
  if (!bounds || !image) return 1
  const boxWidth = quarterTurn.value ? image.height : image.width
  const boxHeight = quarterTurn.value ? image.width : image.height
  return Math.min(1, bounds.width / boxWidth, bounds.height / boxHeight)
})
const size = computed(() => naturalSize.value && {
  width: naturalSize.value.width * scale.value,
  height: naturalSize.value.height * scale.value,
})
const boxSize = computed(() => size.value && {
  width: quarterTurn.value ? size.value.height : size.value.width,
  height: quarterTurn.value ? size.value.width : size.value.height,
})
const zoomLabel = computed(() => `${Math.round(scale.value * 100)}%`)
const isFitted = computed(() => zoom.value === undefined)
const canZoomOut = computed(() => !!size.value && scale.value > MIN_ZOOM + 0.005)
const canZoomIn = computed(() => !!size.value && scale.value < MAX_ZOOM - 0.005)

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
  clearStatusTimer()
  zoom.value = undefined
  rotation.value = 0
  naturalSize.value = undefined
  failed.value = false
  actionStatus.value = undefined
  if (!current.value) close()
})
watch(boxSize, () => {
  const viewport = scroll.value?.viewport
  if (!viewport) return
  scroll.value?.scrollTo({
    left: (viewport.scrollWidth - viewport.clientWidth) / 2,
    top: (viewport.scrollHeight - viewport.clientHeight) / 2,
  })
}, { flush: 'post' })
onUnmounted(clearStatusTimer)

function open(id: ImageId, event?: MouseEvent) {
  opener = event?.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
  selected.value = id
}
defineExpose({ open })
function close() { clearStatusTimer(); selected.value = null }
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
  clearStatusTimer()
  actionStatus.value = undefined
  try {
    let focus: (() => void) | undefined
    let message: string | undefined
    switch (id) {
      case 'tab': focus = actions?.openTab(image); break
      case 'open-system':
        if (image.location) await window.desktop?.openImage?.({ ...image.location })
        break
      case 'attach': focus = await actions?.addToChat(image); break
      case 'copy':
        await copyImage(image.file)
        message = t('已复制图像')
        break
      case 'reveal':
        if (image.location) await window.desktop?.revealImage({ ...image.location })
        break
      case 'save':
        if (await window.desktop?.saveImageCopy({ name: imageName(image.file), mime: image.file.mime, data: image.file.data })) {
          message = t('已保存图片副本')
        }
        break
      case 'copy-abs-path':
        if (currentPaths.value) {
          await navigator.clipboard.writeText(currentPaths.value.absolute)
          message = t('已复制绝对路径')
        }
        break
      case 'copy-rel-path':
        if (currentPaths.value) {
          await navigator.clipboard.writeText(currentPaths.value.relative)
          message = t('已复制相对路径')
        }
        break
    }
    if (revision !== imageRevision) return
    if (message) showStatus(message)
    if (focus) { destinationFocus = focus; close() }
  } catch (cause) {
    if (revision === imageRevision) showStatus(
      cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('暂时无法完成图片操作。'),
      true,
    )
  } finally { acting.value = false }
}
function imageLoaded(event: Event) {
  if (event.currentTarget instanceof HTMLImageElement) {
    const width = event.currentTarget.naturalWidth || 320
    const height = event.currentTarget.naturalHeight || 320
    naturalSize.value = { width, height }
  }
}
function stepZoom(direction: 1 | -1) {
  if (!size.value) return
  const currentScale = scale.value
  if (direction > 0) {
    const next = ZOOM_STEPS.find(step => step > currentScale + 0.02)
    zoom.value = Math.min(MAX_ZOOM, next ?? Math.round((currentScale + 0.25) * 100) / 100)
  } else {
    const prev = [...ZOOM_STEPS].reverse().find(step => step < currentScale - 0.02)
    zoom.value = Math.max(MIN_ZOOM, prev ?? Math.round((currentScale - 0.25) * 100) / 100)
  }
}
function toggleFitOrActual() {
  if (!size.value) return
  zoom.value = isFitted.value ? 1 : undefined
}
function rotateClockwise() {
  if (!size.value) return
  rotation.value = (rotation.value + 90) % 360
}
function onWheel(event: WheelEvent) {
  if (!size.value || !(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  stepZoom(event.deltaY < 0 ? 1 : -1)
}
function move(offset: number) {
  const image = props.images[index.value + offset]
  if (image) selected.value = image.id
}
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey) return
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey) {
    if (event.key.toLowerCase() === 'c' && canCopy.value && size.value) {
      event.preventDefault()
      void runImageAction('copy')
      return
    }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); stepZoom(1); return }
    if (event.key === '-') { event.preventDefault(); stepZoom(-1); return }
    if (event.key === '0') { event.preventDefault(); zoom.value = undefined; return }
    return
  }
  if (event.shiftKey) return
  if (event.key === '+' || event.key === '=') { event.preventDefault(); stepZoom(1); return }
  if (event.key === '-') { event.preventDefault(); stepZoom(-1); return }
  if (event.key === '0') { event.preventDefault(); zoom.value = undefined; return }
  if (event.key === '1') { event.preventDefault(); zoom.value = 1; return }
  if (event.key.toLowerCase() === 'r') { event.preventDefault(); rotateClockwise(); return }
  if (props.images.length < 2) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  const viewport = scroll.value?.viewport
  if (viewport && event.target === viewport && viewport.scrollWidth > viewport.clientWidth) return
  event.preventDefault()
  move(event.key === 'ArrowLeft' ? -1 : 1)
}
</script>

<template>
  <slot :open="open" />
  <BSheet :open="!!current" :title="t('图片预览')" description="" class="image-viewer"
    @update:open="!$event && close()" @close-auto-focus="restoreFocus" @keydown="onKeydown">
    <div class="image-viewer-background" aria-hidden="true" @click="close" />
    <div ref="frame" class="image-viewer-frame" @wheel="onWheel">
      <BScrollArea ref="scroll" class="image-viewer-scroll" :label="t('图片内容')" orientation="both">
        <div class="image-viewer-stage" @click.self="close">
          <BContextMenu v-if="current && !failed" :key="current.id" :items="imageMenu" :label="t('图像操作')"
            :disabled="!size || acting" class="image-viewer-picture" aria-haspopup="menu" @select="runImageAction">
            <div
              class="image-viewer-rotator"
              :style="boxSize ? { width: `${boxSize.width}px`, height: `${boxSize.height}px` } : undefined"
            >
              <img :src="source" :alt="current.alt"
                :style="size ? { width: `${size.width}px`, height: `${size.height}px`, transform: rotation ? `rotate(${rotation}deg)` : undefined } : { visibility: 'hidden', width: 0, height: 0 }"
                draggable="false" @load="imageLoaded" @error="failed = true" />
            </div>
            <template #item="{ item }">
              <span class="file-tab-menu-item">
                <component :is="imageMenuIcons[item.id]" v-if="imageMenuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
                <span>{{ item.label }}</span>
              </span>
            </template>
          </BContextMenu>
          <p v-else-if="failed" role="status">{{ t('图片无法显示') }}</p>
        </div>
      </BScrollArea>
    </div>
    <p v-if="actionStatus" class="image-viewer-status" :role="actionStatus.error ? 'alert' : 'status'">{{ actionStatus.text }}</p>
    <div v-if="current" class="image-viewer-dock" role="toolbar" :aria-label="t('图片快捷操作')">
      <template v-if="!failed">
        <template v-if="images.length > 1">
          <ActionButton size="sm" variant="ghost" icon-only :label="t('上一张')" side="top" :disabled="index <= 0" @click="move(-1)"><ChevronLeft aria-hidden="true" /></ActionButton>
          <span class="image-viewer-counter" role="status">{{ index + 1 }} / {{ images.length }}</span>
          <ActionButton size="sm" variant="ghost" icon-only :label="t('下一张')" side="top" :disabled="index >= images.length - 1" @click="move(1)"><ChevronRight aria-hidden="true" /></ActionButton>
          <span class="image-viewer-divider" aria-hidden="true" />
        </template>
        <ActionButton size="sm" variant="ghost" icon-only :label="t('缩小 (-)')" side="top" :disabled="!canZoomOut" @click="stepZoom(-1)"><ZoomOut aria-hidden="true" /></ActionButton>
        <span class="image-viewer-zoom-readout" aria-live="polite">{{ zoomLabel }}</span>
        <ActionButton size="sm" variant="ghost" icon-only :label="t('放大 (+)')" side="top" :disabled="!canZoomIn" @click="stepZoom(1)"><ZoomIn aria-hidden="true" /></ActionButton>
        <ActionButton size="sm" variant="ghost" icon-only :label="isFitted ? t('实际大小 (1)') : t('适合窗口 (0)')" side="top" :disabled="!size" @click="toggleFitOrActual">
          <Scan v-if="isFitted" aria-hidden="true" />
          <Maximize2 v-else aria-hidden="true" />
        </ActionButton>
        <ActionButton size="sm" variant="ghost" icon-only :label="t('旋转 90° (R)')" side="top" :disabled="!size" @click="rotateClockwise"><RotateCw aria-hidden="true" /></ActionButton>
        <span class="image-viewer-divider" aria-hidden="true" />
        <ActionButton size="sm" variant="ghost" icon-only :label="t('复制图像')" side="top" :disabled="!size || acting || !canCopy" @click="runImageAction('copy')"><Copy aria-hidden="true" /></ActionButton>
        <ActionButton v-if="canSave" size="sm" variant="ghost" icon-only :label="t('下载副本')" side="top" :disabled="!size || acting" @click="runImageAction('save')"><Download aria-hidden="true" /></ActionButton>
        <ActionButton v-if="canReveal" size="sm" variant="ghost" icon-only :label="revealLabel" side="top" :disabled="!size || acting" @click="runImageAction('reveal')"><FolderOpen aria-hidden="true" /></ActionButton>
        <ActionButton v-if="canAttach" size="sm" variant="ghost" icon-only :label="t('添加到聊天')" side="top" :disabled="!size || acting" @click="runImageAction('attach')"><MessageSquarePlus aria-hidden="true" /></ActionButton>
        <BMenu :items="imageMenu" @select="runImageAction">
          <BButton size="sm" variant="ghost" icon-only :aria-label="t('更多图片操作')" :disabled="!size || acting">
            <Ellipsis aria-hidden="true" />
          </BButton>
          <template #item="{ item }">
            <span class="file-tab-menu-item">
              <component :is="imageMenuIcons[item.id]" v-if="imageMenuIcons[item.id]" class="file-tab-menu-icon" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </span>
          </template>
        </BMenu>
        <span class="image-viewer-divider" aria-hidden="true" />
      </template>
      <ActionButton size="sm" variant="ghost" icon-only :label="t('关闭 (Esc)')" side="top" @click="close"><X aria-hidden="true" /></ActionButton>
    </div>
  </BSheet>
</template>

<style>
.image-viewer-trigger { display: block; max-width: 100%; padding: 0; border: 0; border-radius: var(--au-radius-control); background: none; cursor: zoom-in; }
.image-viewer-trigger:focus-visible { outline: 2px solid var(--au-focus); outline-offset: 2px; }
.au-overlay:has(+ .image-viewer) { background: color-mix(in srgb, var(--au-bg) 76%, transparent); }
.au-sheet.image-viewer[data-layout] {
  --image-viewer-edge: 12px;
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
.image-viewer > .au-sheet-header { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); padding: 0; pointer-events: none; }
.image-viewer > .au-sheet-header > button { display: none; }
.image-viewer-background { position: absolute; inset: 0; }
.image-viewer :is(.image-viewer-dock, .image-viewer-status) {
  min-height: var(--image-viewer-control);
  border: 1px solid var(--au-line);
  border-radius: 999px;
  background: var(--au-surface-raised);
  color: var(--au-text);
  box-shadow: var(--au-shadow-card);
}
.image-viewer-frame { position: absolute; inset: 24px clamp(12px, 4vw, 56px) 68px; container-type: size; }
.image-viewer-scroll { height: 100%; }
.image-viewer-stage { display: grid; place-items: center; width: max-content; min-width: 100cqw; min-height: 100cqh; }
.image-viewer-picture { border-radius: var(--au-radius-card); }
.image-viewer-rotator { display: grid; place-items: center; border-radius: inherit; }
.image-viewer-rotator > img { display: block; max-width: none; max-height: none; border-radius: inherit; box-shadow: var(--au-shadow-popover); user-select: none; transition: transform 140ms ease; }
.image-viewer-stage > p { color: var(--au-text-secondary); }
.image-viewer-dock {
  position: absolute;
  z-index: 2;
  bottom: var(--image-viewer-edge);
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: calc(100% - 24px);
  padding: 2px 6px;
  font-size: var(--au-type-caption);
  font-variant-numeric: tabular-nums;
}
.image-viewer-dock .au-button { width: 32px; min-width: 32px; height: 32px; min-height: 32px; border-radius: 999px; --au-icon-size: 15px; }
.image-viewer-counter, .image-viewer-zoom-readout { padding-inline: 4px; color: var(--au-text-secondary); white-space: nowrap; }
.image-viewer-zoom-readout { min-width: 38px; text-align: center; }
.image-viewer-divider { width: 1px; height: 16px; margin-inline: 4px; background: var(--au-line); flex: none; }
.image-viewer-status { position: absolute; z-index: 2; bottom: calc(var(--image-viewer-edge) + var(--image-viewer-control) + 8px); left: 50%; transform: translateX(-50%); display: grid; align-items: center; width: max-content; max-width: calc(100% - 24px); margin: 0; padding: 6px 14px; font-size: var(--au-type-caption); overflow-wrap: anywhere; }
@media (max-width: 767px) {
  .au-sheet.image-viewer[data-layout] { --image-viewer-control: 44px; }
  .image-viewer-dock { overflow-x: auto; scrollbar-width: none; }
  .image-viewer-dock::-webkit-scrollbar { display: none; }
}
</style>
