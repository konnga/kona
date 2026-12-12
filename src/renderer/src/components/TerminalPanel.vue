<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Palette, Quote } from '@lucide/vue'
import { openBrowserKey } from '../browser-context'
import { BButton, BMenu, BScrollArea, BSpinner, type BScrollAreaExpose } from '@buddy-ui/vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { TERMINAL_THEMES, isTerminalThemeId, resolveTerminalTheme } from '../terminal-themes'
import { workbenchPreferences } from '../workbench-preferences'
const openBrowser = inject(openBrowserKey, undefined)
import type { WorkspaceContext } from '../../../shared/workspace'
import type { TerminalInfo } from '../../../shared/terminal'
const props = withDefaults(defineProps<{ session: WorkspaceContext; available: boolean; canCreate?: boolean; active?: boolean; embedded?: boolean; terminalId?: string; opening?: boolean; closing?: boolean; connectionError?: string; quoteSessionId?: string | null | undefined }>(), { active: true, canCreate: true })
const emit = defineEmits<{ retry: []; quote: [value: { sessionId: string; text: string }]; state: [terminal: TerminalInfo] }>()
const quoteTargetId = computed(() => props.quoteSessionId !== undefined ? props.quoteSessionId : (props.session.archived ? null : props.session.id))
const selected = computed(() => props.terminalId ?? ''), current = ref<TerminalInfo>(), error = ref(''), inputFailed = ref(false), selectionText = ref('')
const terminalBackground = ref('')
const terminalThemeItems = computed(() => TERMINAL_THEMES.map(item => ({
  id: item.id,
  label: item.label,
  checked: item.id === workbenchPreferences.terminalTheme,
})))
function selectTerminalTheme(id: string) {
  if (isTerminalThemeId(id)) workbenchPreferences.terminalTheme = id
}
const mount = ref<HTMLElement>()
const scroll = ref<BScrollAreaExpose>()
const scrollViewport = ref<HTMLElement>()
const scrollContent = ref<HTMLElement>()
let terminal: Terminal | undefined, fit: FitAddon | undefined, observer: ResizeObserver | undefined, themeObserver: MutationObserver | undefined
let generation = 0, after: number | undefined, timer: ReturnType<typeof setTimeout> | undefined, inputTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false, polling = false, input = '', writing = false, resizing = false
let scrollFrame: number | undefined, syncedScrollTop = 0
const media = matchMedia('(prefers-color-scheme: dark)')
function api() { if (!window.desktop) throw new Error('请在桌面应用中使用终端。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '终端操作失败。' }
function theme() {
  if (!terminal || !mount.value) return
  const style = getComputedStyle(mount.value), token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const dark = mount.value.closest('[data-theme]')?.getAttribute('data-theme') === 'dark' || media.matches && mount.value.closest('[data-theme]')?.getAttribute('data-theme') !== 'light'
  const resolved = resolveTerminalTheme(workbenchPreferences.terminalTheme, style, dark)
  terminal.options.theme = resolved.theme
  terminalBackground.value = resolved.background
  terminal.options.fontFamily = token('--au-font-mono', 'Menlo, Monaco, monospace')
  terminal.options.fontSize = Number.parseFloat(token('--kona-code-font-size', '12px')) || 12
  terminal.options.cursorStyle = workbenchPreferences.terminalCursorStyle
  terminal.options.scrollback = workbenchPreferences.terminalScrollback
}
function quoteSelection() {
  const text = selectionText.value.trim()
  const target = quoteTargetId.value
  if (!text || !target) return
  emit('quote', { sessionId: target, text: `以下为终端输出片段：\n\`\`\`\n${text.slice(0, 8000)}\n\`\`\`` })
  terminal?.clearSelection()
  selectionText.value = ''
}
function syncScroll() {
  const viewport = scrollViewport.value
  const content = scrollContent.value
  if (!terminal || !viewport || !content || !props.active || !viewport.clientHeight) return

  const height = viewport.clientHeight
  const { baseY, viewportY } = terminal.buffer.active
  const range = Math.round(baseY * height / terminal.rows)
  const extent = `${height + range}px`
  if (content.style.height !== extent) {
    content.style.height = extent
    scroll.value?.refresh()
  }
  viewport.scrollTop = baseY ? viewportY * range / baseY : 0
  syncedScrollTop = viewport.scrollTop
}
function scheduleScrollSync() {
  if (disposed || scrollFrame !== undefined) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = undefined
    syncScroll()
  })
}
function scrollTerminal() {
  const viewport = scrollViewport.value
  if (!terminal || !viewport || !props.active || !viewport.clientHeight || viewport.scrollTop === syncedScrollTop) return

  const range = viewport.scrollHeight - viewport.clientHeight
  if (range > 0) terminal.scrollToLine(Math.round(viewport.scrollTop / range * terminal.buffer.active.baseY))
  scheduleScrollSync()
}
async function resize() {
  if (props.closing || !props.active || !terminal || !fit || !selected.value || current.value?.state !== 'running' || !props.available || resizing || !mount.value?.clientWidth) return
  const size = fit.proposeDimensions(); if (!size || size.cols < 2 || size.rows < 2) return
  const cols = Math.min(300, Math.max(20, size.cols)), rows = Math.min(120, Math.max(5, size.rows))
  if (current.value.cols === cols && current.value.rows === rows) return
  const id = props.session.id, target = selected.value, seq = generation; resizing = true
  try { await api().resizeTerminal(id, target, cols, rows); if (seq === generation) { terminal.resize(cols, rows); after = undefined } }
  catch (value) { if (seq === generation) error.value = failure(value) }
  finally { resizing = false }
}
async function poll() {
  if (disposed) return
  if (polling) return
  polling = true
  const id = props.session.id, target = selected.value, seq = generation
  try {
    if (target && props.active && !props.closing && !document.hidden) {
      const frame = await api().readTerminal(id, target, after)
      if (seq !== generation || selected.value !== target || !terminal) return
      const previous = current.value
      const firstFrame = !previous
      current.value = frame.terminal
      if (!previous || previous.state !== frame.terminal.state || previous.cwd !== frame.terminal.cwd || previous.exitCode !== frame.terminal.exitCode) emit('state', frame.terminal)
      if (frame.reset) { terminal.reset(); terminal.resize(frame.terminal.cols, frame.terminal.rows) }
      await new Promise<void>(resolve => { if (frame.data) terminal!.write(frame.data, resolve); else resolve() })
      if (firstFrame && props.active && !props.closing) { await nextTick(); terminal?.focus() }
      if (seq === generation) { after = frame.sequence; terminal.options.disableStdin = !!props.closing || !props.available || frame.terminal.state !== 'running' || inputFailed.value; await resize() }
    }
  } catch (value) { if (seq === generation) { error.value = failure(value); inputFailed.value = true; if (terminal) terminal.options.disableStdin = true } }
  finally { polling = false; if (!disposed) timer = setTimeout(() => void poll(), error.value ? 1000 : 125) }
}
async function flush() {
  if (props.closing || writing || !input || !selected.value || current.value?.state !== 'running' || !props.available || inputFailed.value) return
  writing = true
  const data = input.slice(0, 16384), id = props.session.id, target = selected.value, seq = generation; input = input.slice(data.length)
  try { await api().writeTerminal(id, target, crypto.randomUUID(), data) }
  catch (value) { if (seq === generation) { error.value = failure(value); inputFailed.value = true; input = ''; if (terminal) terminal.options.disableStdin = true } }
  finally { writing = false; if (!disposed && input && !inputFailed.value) void flush() }
}
function reconnect() { input = ''; inputFailed.value = false; error.value = ''; after = undefined; if (!selected.value) emit('retry'); else if (props.active) terminal?.focus() }
watch(selected, () => { generation++; after = undefined; input = ''; error.value = ''; inputFailed.value = false; current.value = undefined; terminal?.reset(); if (props.active) terminal?.focus() })
watch([() => props.available, () => props.closing, () => current.value?.state], () => { if (terminal) terminal.options.disableStdin = !props.available || !!props.closing || current.value?.state !== 'running' || inputFailed.value; if (props.closing) input = '' })
watch(() => props.active, async active => { if (active) { await nextTick(); scheduleScrollSync(); await resize(); terminal?.focus() } })
watch([() => workbenchPreferences.terminalTheme, () => workbenchPreferences.terminalCursorStyle, () => workbenchPreferences.terminalScrollback], () => { theme() })
onMounted(async () => {
  await nextTick(); if (!mount.value) return
  terminal = new Terminal({ cols: 80, rows: 24, scrollback: 1000, fontSize: 12, fontFamily: 'Menlo, Monaco, monospace', allowProposedApi: true, screenReaderMode: true, disableStdin: true, linkHandler: { activate: (_event, text) => { try { const url = new URL(text); if (['https:', 'http:'].includes(url.protocol)) void (openBrowser ? openBrowser(url.href) : api().openExternal(url.href)) } catch {} } } })
  fit = new FitAddon(); terminal.loadAddon(fit)
  // Headless backend answers terminal queries. The display must not echo these
  // replies a second time or allow output to change the system clipboard.
  for (const prefix of ['', '?', '>']) for (const final of ['c', 'n', 't']) terminal.parser.registerCsiHandler({ prefix, final }, () => true)
  terminal.parser.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, () => true)
  terminal.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, () => true)
  terminal.parser.registerOscHandler(52, () => true)
  terminal.open(mount.value); theme()
  terminal.onScroll(scheduleScrollSync)
  terminal.onResize(scheduleScrollSync)
  terminal.onWriteParsed(scheduleScrollSync)
  terminal.buffer.onBufferChange(scheduleScrollSync)
  terminal.onData(data => {
    if (props.closing || !props.available || inputFailed.value || current.value?.state !== 'running') return
    if (input.length + data.length > 65536) { error.value = '输入过长，请分批粘贴。'; return }
    input += data
    inputTimer ??= setTimeout(() => { inputTimer = undefined; void flush() }, 8)
  })
  terminal.onSelectionChange(() => {
    selectionText.value = terminal?.getSelection().trim() ?? ''
  })
  observer = new ResizeObserver(() => { void resize(); theme(); scheduleScrollSync() }); observer.observe(mount.value)
  themeObserver = new MutationObserver(theme); let element: HTMLElement | null = mount.value
  while (element) { themeObserver.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] }); element = element.parentElement }
  media.addEventListener('change', theme)
  void poll(); if (props.active) terminal.focus()
})
onUnmounted(() => { disposed = true; generation++; if (timer) clearTimeout(timer); if (inputTimer) clearTimeout(inputTimer); if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame); observer?.disconnect(); themeObserver?.disconnect(); media.removeEventListener('change', theme); terminal?.dispose() })
</script>
<template>
  <section class="terminal-panel" :class="{ 'terminal-panel-embedded': embedded }" :style="terminalBackground ? { '--kona-terminal-bg': terminalBackground } : undefined" :data-terminal-id="terminalId || undefined" aria-label="终端工作区">
    <p v-if="error || connectionError" role="alert" class="inspection-error">{{ error || connectionError }} <BButton size="sm" :disabled="opening || closing" @click="reconnect">重新连接</BButton></p>
    <div v-if="current || selectionText" class="terminal-header-bar">
      <code v-if="current" class="terminal-location">{{ current.cwd }}</code>
      <div class="terminal-header-actions">
        <BButton v-if="selectionText && quoteTargetId" size="sm" variant="ghost" @mousedown.prevent @click="quoteSelection"><Quote aria-hidden="true" />引用选中输出</BButton>
        <BMenu :items="terminalThemeItems" @check="selectTerminalTheme">
          <BButton size="sm" variant="ghost" icon-only aria-label="终端主题色" title="终端主题色"><Palette aria-hidden="true" /></BButton>
        </BMenu>
      </div>
    </div>
    <p v-if="!current && !opening && !closing && !error && !connectionError && !available" class="muted terminal-empty">等待后台就绪。</p>
    <p v-else-if="!current && !opening && !closing && !error && !connectionError && session.archived" class="muted terminal-empty">先恢复会话，再打开终端。</p>
    <p v-else-if="!current && !opening && !closing && !error && !connectionError && !selected && !canCreate" class="muted terminal-empty">后台正在等待版本切换，暂无法新建终端；关闭已有终端并等待后台更新后会自动连接。</p>
    <BSpinner v-if="opening || closing" :label="closing ? '正在关闭终端' : '正在连接终端'" size="sm" />
    <BScrollArea
      ref="scroll"
      class="terminal-screen"
      :class="{ 'terminal-screen-empty': !current }"
      label="终端历史"
      :scroll-target="scrollViewport ?? null"
      @scroll="scrollTerminal"
    >
      <div ref="mount" class="terminal-emulator" aria-label="终端输入与输出" />
      <div ref="scrollViewport" class="terminal-scroll-viewport" inert aria-hidden="true">
        <div ref="scrollContent" />
      </div>
    </BScrollArea>
    <p v-if="current?.state === 'exited'" role="status" class="muted">终端已结束{{ current.exitCode === null ? '' : `，退出码 ${current.exitCode}` }}。</p>
  </section>
</template>
