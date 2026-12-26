<script lang="ts">
// All mounts in this renderer share an ordered viewport stream, including HMR/remounts.
let viewportSequence = 0
</script>
<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BTextField } from '@buddy-ui/vue'
import { ArrowLeft, ArrowRight, ArrowUpRight, Bug, Camera, Crosshair, Globe, Link, RotateCw, X } from '@lucide/vue'
import { isFileBrowserURL, type BrowserAction, type BrowserCapture, type BrowserDesignElement, type BrowserState } from '@kona/shared/browser'

const props = defineProps<{ active: boolean; tabId: string | null }>()
const emit = defineEmits<{ reference: [text: string]; capture: [image: BrowserCapture] }>()
const state = ref<BrowserState>({ tabs: [], activeId: null, revision: -1 })
const tab = computed(() => state.value.tabs.find(tab => tab.id === props.tabId))
const address = ref(''), error = ref(''), working = ref(false)
const frozenSrc = ref('')
const addressPlaceholder = computed(() => t('输入网址、localhost:端口 或 file:// 本地文件'))
const field = ref<InstanceType<typeof BTextField>>(), host = ref<HTMLElement>()
let stop: (() => void) | undefined, stopDesign: (() => void) | undefined, animation = 0, disposed = false, lastSent = '', sentAt = 0
let viewVisible = false, obscureGeneration = 0, freezing = false
let heartbeat: ReturnType<typeof setInterval> | undefined
let resizeObserver: ResizeObserver | undefined
let overlayObserver: MutationObserver | undefined
let listeningLayout = false
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中使用浏览器。')); return window.desktop }
function accept(next: BrowserState) { if (!disposed && next.revision >= state.value.revision) state.value = next }
watch(() => [tab.value?.id, tab.value?.url], () => { address.value = tab.value?.url ?? '' })
async function run(action: () => Promise<BrowserState>) {
  error.value = ''; working.value = true
  try { accept(await action()) }
  catch (cause) { error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('浏览器操作失败。') }
  finally { working.value = false }
}
async function navigate() {
  if (!address.value.trim()) return
  const url = address.value
  await run(() => tab.value ? api().browserNavigate(tab.value.id, url) : api().browserOpen(url))
}
function action(value: BrowserAction) { if (tab.value) void run(() => api().browserAction(tab.value!.id, value)) }
function reference() { if (tab.value?.url) emit('reference', t('关于网页：{0}\n{1}\n', { 0: tab.value.title, 1: tab.value.url })) }
async function referenceDiagnostics() {
  if (!tab.value?.url) return
  error.value = ''
  try {
    const diag = await api().browserDiagnostics(tab.value.id)
    const parts: string[] = [t('网页调试信息（{0} · {1}）：', { 0: tab.value.title, 1: tab.value.url })]
    if (diag.console.length) {
      parts.push(t('控制台错误/警告：\n') + diag.console.slice(-15).map(e => `- [${e.level}] ${e.message}${e.source ? ` (${e.source}:${e.line})` : ''}`).join('\n'))
    }
    if (diag.network.length) {
      parts.push(t('失败的网络请求：\n') + diag.network.slice(-15).map(n => `- ${n.method} ${n.url} → ${n.error}`).join('\n'))
    }
    if (!diag.console.length && !diag.network.length) {
      parts.push(t('当前页面未捕获到控制台错误或失败的网络请求。'))
    }
    emit('reference', parts.join('\n\n') + '\n')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('无法读取页面调试信息。')
  }
}
async function capturePage() {
  if (!tab.value?.url) return
  error.value = ''
  try {
    const shot = await api().browserCapture(tab.value.id)
    emit('capture', shot)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('页面截图失败。')
  }
}
async function toggleDesignMode() {
  if (!tab.value?.url) return
  await run(() => api().browserSetDesignMode(tab.value!.id, !tab.value!.designMode))
}
function handleDesignPick(tabId: string, el: BrowserDesignElement) {
  if (tabId !== props.tabId) return
  const styleLines = Object.entries(el.styles).map(([k, v]) => `  ${k}: ${v};`).join('\n')
  const parts = [
    t('网页元素引用（Design Mode · {0}）：', { 0: el.title || el.url }),
    t('- 页面：{0}', { 0: el.url }),
    t('- 选择器：`{0}`（{1}×{2}px）', { 0: el.selector, 1: el.rect.width, 2: el.rect.height }),
    ...(el.text ? [t('- 文本内容：{0}', { 0: el.text })] : []),
    ...(styleLines ? [t('- 关键计算样式：\n```css\n{0}\n```', { 0: styleLines })] : []),
    t('- HTML 片段：\n```html\n{0}\n```', { 0: el.html }),
  ]
  emit('reference', parts.join('\n') + '\n')
}
async function external() { try { if (tab.value?.url) await api().openExternal(tab.value.url) } catch { error.value = t('无法打开系统浏览器。') } }
const OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-state="open"][data-reka-popper-content-wrapper]',
  '.au-overlay',
  '.au-tour-overlay',
  '.au-sidebar-overlay',
  '.floating-workspace',
].join(', ')

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  return a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0
    && !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
}

function hasObscuringOverlay(rect: DOMRect): boolean {
  const nodes = document.querySelectorAll(OVERLAY_SELECTOR)
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as HTMLElement | undefined
    if (!node || !node.getClientRects().length) continue
    if (host.value?.contains(node)) continue
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    if (rectsOverlap(node.getBoundingClientRect(), rect)) return true
  }
  return false
}
function shouldPoll() {
  return !disposed && props.active && !document.hidden && Boolean(tab.value?.url) && !tab.value?.error
}
function sendViewport(bounds: { x: number; y: number; width: number; height: number } | null): Promise<void> {
  if (!window.desktop) return Promise.resolve()
  viewVisible = bounds !== null
  const value = { tabId: props.tabId, bounds }
  const key = bounds
    ? `${props.tabId ?? ''}:${Math.round(bounds.x)},${Math.round(bounds.y)},${Math.round(bounds.width)},${Math.round(bounds.height)}`
    : `${props.tabId ?? ''}:null`
  const now = performance.now()
  if (key === lastSent && (bounds === null || now - sentAt < 500)) return Promise.resolve()
  lastSent = key; sentAt = now
  return window.desktop.browserViewport({ ...value, sequence: ++viewportSequence }).catch(() => {})
}
async function freezeAndHide(tabId: string) {
  const gen = ++obscureGeneration
  freezing = true
  try {
    const capture = window.desktop?.browserCapture
    const shot = capture
      ? await Promise.race([
          capture(tabId).catch(() => null),
          new Promise<null>(resolve => setTimeout(() => resolve(null), 150)),
        ])
      : null
    if (disposed || gen !== obscureGeneration) return
    if (shot?.data) {
      const src = `data:image/png;base64,${shot.data}`
      const img = new Image()
      img.src = src
      await Promise.race([
        img.decode().catch(() => {}),
        new Promise<void>(resolve => setTimeout(resolve, 60)),
      ])
      if (disposed || gen !== obscureGeneration) return
      frozenSrc.value = src
      await nextTick()
      if (disposed || gen !== obscureGeneration) return
    }
  } finally {
    if (gen === obscureGeneration) {
      freezing = false
      if (!disposed) void sendViewport(null)
    }
  }
}
function frame(forceHide = false) {
  if (!window.desktop) return
  const canShow = !forceHide && props.active && !document.hidden && !!tab.value?.url && !tab.value.error
  if (!canShow) {
    obscureGeneration++
    freezing = false
    frozenSrc.value = ''
    void sendViewport(null)
    return
  }
  const element = host.value
  if (!element || element.getClientRects().length === 0) {
    obscureGeneration++
    freezing = false
    frozenSrc.value = ''
    void sendViewport(null)
    return
  }
  const rect = element.getBoundingClientRect()
  if (hasObscuringOverlay(rect)) {
    if (viewVisible && !freezing && tab.value) {
      void freezeAndHide(tab.value.id)
    } else if (!freezing) {
      void sendViewport(null)
    }
    return
  }
  obscureGeneration++
  freezing = false
  const left = Math.max(0, rect.left), top = Math.max(0, rect.top)
  const right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom)
  const bounds = right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null
  if (!bounds) {
    frozenSrc.value = ''
    void sendViewport(null)
    return
  }
  const gen = obscureGeneration
  const pending = sendViewport(bounds)
  if (frozenSrc.value) {
    void pending.finally(() => {
      if (!disposed && gen === obscureGeneration && viewVisible) frozenSrc.value = ''
    })
  }
}
function scheduleFrame() {
  if (!shouldPoll() || animation) return
  animation = requestAnimationFrame(() => {
    animation = 0
    frame()
  })
}
function stopTick() {
  if (animation) { cancelAnimationFrame(animation); animation = 0 }
  if (heartbeat !== undefined) { clearInterval(heartbeat); heartbeat = undefined }
  resizeObserver?.disconnect(); resizeObserver = undefined
  overlayObserver?.disconnect(); overlayObserver = undefined
  if (listeningLayout) {
    window.removeEventListener('resize', scheduleFrame)
    window.removeEventListener('scroll', scheduleFrame, true)
    listeningLayout = false
  }
}
function syncTick() {
  if (!shouldPoll()) { stopTick(); frame(true); return }
  scheduleFrame()
  if (!resizeObserver) {
    resizeObserver = new ResizeObserver(scheduleFrame)
    if (host.value) resizeObserver.observe(host.value)
    resizeObserver.observe(document.documentElement)
  }
  if (!overlayObserver) {
    overlayObserver = new MutationObserver(scheduleFrame)
    overlayObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'data-state', 'hidden', 'aria-hidden'],
    })
  }
  if (!listeningLayout) {
    window.addEventListener('resize', scheduleFrame, { passive: true })
    window.addEventListener('scroll', scheduleFrame, { capture: true, passive: true })
    listeningLayout = true
  }
  if (heartbeat === undefined) {
    heartbeat = setInterval(() => {
      if (shouldPoll()) frame()
      else stopTick()
    }, 1000)
  }
}
watch(() => [props.active, props.tabId] as const, async ([active]) => {
  if (!active) { stopTick(); frame(true) }
  else { obscureGeneration++; freezing = false; frozenSrc.value = ''; if (props.tabId) await run(() => api().browserSelect(props.tabId!)); await nextTick(); frame(); syncTick(); if (!tab.value?.url) field.value?.focus() }
})
watch(() => [tab.value?.url ?? '', tab.value?.error ?? ''] as const, () => syncTick())
function visibility() { if (document.hidden) { stopTick(); frame(true) } else syncTick() }
function unload() { stopTick(); frame(true) }
onMounted(async () => {
  try {
    stop = api().onBrowserChange(accept)
    stopDesign = api().onBrowserDesignPick?.(handleDesignPick)
    accept(await api().browserState())
  } catch (cause) { error.value = String(cause) }
  if (disposed) { stop?.(); stopDesign?.(); return }
  syncTick()
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('beforeunload', unload)
})
onUnmounted(() => { stopTick(); frame(true); disposed = true; stop?.(); stopDesign?.(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('beforeunload', unload) })
</script>
<template>
  <aside class="browser-panel" :aria-label="t('内置浏览器')">
    <form class="browser-toolbar" @submit.prevent="navigate">
      <ActionButton variant="ghost" size="sm" icon-only :label="t('网页后退')" :hint="t('后退')" :disabled="!tab?.canGoBack" @click="action('back')"><ArrowLeft aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('网页前进')" :hint="t('前进')" :disabled="!tab?.canGoForward" @click="action('forward')"><ArrowRight aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="tab?.loading ? t('停止加载网页') : t('刷新网页')" :hint="tab?.loading ? t('停止') : t('刷新')" :disabled="!tab?.url" @click="action(tab?.loading ? 'stop' : 'reload')"><X v-if="tab?.loading" aria-hidden="true" /><RotateCw v-else aria-hidden="true" /></ActionButton>
      <BTextField ref="field" v-model="address" :label="t('网址')" hidden-label clearable :placeholder="addressPlaceholder" :maxlength="8192" autocomplete="off" spellcheck="false" @keydown.esc="address = tab?.url ?? ''" />
      <ActionButton variant="ghost" size="sm" icon-only type="submit" :label="t('打开网址')" :hint="t('打开')" :disabled="!address.trim() || working"><ArrowRight aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('引用网页链接')" :disabled="!tab?.url" @click="reference"><Link aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :aria-pressed="Boolean(tab?.designMode)" :label="tab?.designMode ? t('退出元素拾取（Esc）') : t('Design Mode：点击页面元素引用 HTML 与样式')" :disabled="!tab?.url" @click="toggleDesignMode"><Crosshair aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only class="browser-diag-btn" :label="tab?.issueCount ? t('引用页面错误（{0}）', { 0: tab.issueCount }) : t('引用控制台与网络错误')" :disabled="!tab?.url" @click="referenceDiagnostics"><Bug aria-hidden="true" /><span v-if="tab?.issueCount" class="browser-issue-dot">{{ tab.issueCount > 9 ? '9+' : tab.issueCount }}</span></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('截图引用到对话')" :disabled="!tab?.url" @click="capturePage"><Camera aria-hidden="true" /></ActionButton>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('在系统浏览器打开')" :disabled="!tab?.url || isFileBrowserURL(tab.url)" @click="external"><ArrowUpRight aria-hidden="true" /></ActionButton>
    </form>
    <p v-if="error" role="alert" class="browser-error">{{ error }}</p>
    <div ref="host" class="browser-surface" :data-browser-tab="tab?.id" :aria-label="tab?.title || t('网页内容')">
      <img v-if="frozenSrc && tab?.url && !tab?.error" class="browser-snapshot" :src="frozenSrc" alt="" aria-hidden="true" draggable="false" />
      <div v-if="tab?.error" class="browser-empty" role="alert"><Globe aria-hidden="true" /><p>{{ tab.error }}</p><BButton size="sm" @click="action('reload')">{{ t('重新加载') }}</BButton></div>
      <div v-else-if="!tab?.url" class="browser-empty"><Globe aria-hidden="true" /><p>{{ t('打开网页或预览本地项目') }}</p></div>
    </div>
  </aside>
</template>
<style>
.browser-panel { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.browser-toolbar { display: flex; align-items: center; gap: 2px; padding: 8px; flex-shrink: 0; border-bottom: 1px solid var(--au-line); }
.browser-toolbar > .au-field { flex: 1; min-width: 0; }
.browser-toolbar .au-field-input { font-size: 12px; }
.browser-toolbar > button { padding: 5px; min-width: 28px; }
.browser-surface { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.browser-snapshot { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: top left; pointer-events: none; user-select: none; }
.browser-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; color: var(--au-text-secondary); text-align: center; }
.browser-empty > .lucide { width: 32px; height: 32px; stroke-width: 1.25; }
.browser-empty p { margin: 0; font-size: 13px; line-height: 1.6; }
.browser-error { color: var(--au-danger); font-size: 12px; margin: 0; padding: 8px 12px; overflow-wrap: anywhere; }
</style>
