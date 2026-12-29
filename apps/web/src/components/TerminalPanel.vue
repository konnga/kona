<script setup lang="ts">
import { t } from '../i18n'
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { CaseSensitive, Check, ChevronDown, ChevronUp, Copy, Quote, Search, X } from '@lucide/vue'
import { openBrowserKey } from '../browser-context'
import { BButton, BScrollArea, BSpinner, type BScrollAreaExpose } from '@buddy-ui/vue'
import ActionButton from './ActionButton.vue'
import { Terminal, type IDisposable } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { AppearanceMode } from '../appearance'
import { resolveTerminalTheme, terminalThemePreview } from '../terminal-themes'
import { registerTerminalLinks, type TerminalFileLink } from '../terminal-links'
import { revealTerminalMatch, searchTerminalBuffer, type TerminalSearchMatch } from '../terminal-search'
import { terminalThemeForMode, workbenchPreferences } from '../workbench-preferences'
const openBrowser = inject(openBrowserKey, undefined)
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { TerminalInfo, TerminalStreamEvent } from '@kona/shared/terminal'
const props = withDefaults(defineProps<{ session: WorkspaceContext; available: boolean; canCreate?: boolean; active?: boolean; autoFocus?: boolean; embedded?: boolean; hideHeader?: boolean; effectiveTheme?: AppearanceMode; terminalId?: string; opening?: boolean; closing?: boolean; connectionError?: string; quoteSessionId?: string | null | undefined }>(), { active: true, autoFocus: true, canCreate: true, hideHeader: false })
const emit = defineEmits<{ retry: []; quote: [value: { sessionId: string; text: string }]; state: [terminal: TerminalInfo]; openFile: [target: TerminalFileLink] }>()
const quoteTargetId = computed(() => props.quoteSessionId !== undefined ? props.quoteSessionId : (props.session.archived ? null : props.session.id))
const selected = computed(() => props.terminalId ?? ''), current = ref<TerminalInfo>(), error = ref(''), inputFailed = ref(false), selectionText = ref('')
const terminalBackground = ref('')
const copiedPath = ref(false)
const searchOpen = ref(false)
const searchQuery = ref('')
const searchCaseSensitive = ref(false)
const searchMatches = ref<TerminalSearchMatch[]>([])
const searchIndex = ref(-1)
const searchInput = ref<HTMLInputElement>()
let copiedTimer: ReturnType<typeof setTimeout> | undefined
const mount = ref<HTMLElement>()
const scroll = ref<BScrollAreaExpose>()
const scrollViewport = ref<HTMLElement>()
const scrollContent = ref<HTMLElement>()
let terminal: Terminal | undefined, fit: FitAddon | undefined, observer: ResizeObserver | undefined, themeObserver: MutationObserver | undefined
let linkDisposable: IDisposable | undefined, unsubscribeStream: (() => void) | undefined
let generation = 0, after: number | undefined, timer: ReturnType<typeof setTimeout> | undefined
let disposed = false, polling = false, missingTerminal = false, input = '', writing = false, resizing = false
let pendingStream = '', streamFrame: number | undefined, lastBaseY = -1
let scrollFrame: number | undefined, syncedScrollTop = 0
const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
const media = matchMedia('(prefers-color-scheme: dark)')
function api() { if (!window.desktop) throw new Error(t('请在桌面应用中使用终端。')); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('终端操作失败。') }
const isMissingTerminal = (message: string) => message === t('终端已不存在，请刷新列表后新建终端。')
function theme() {
  if (!terminal || !mount.value) return
  const tokenSource = mount.value.closest('.workspace') ?? document.documentElement
  const style = getComputedStyle(tokenSource), token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const dark = props.effectiveTheme
    ? props.effectiveTheme === 'dark'
    : (mount.value.closest('[data-theme]')?.getAttribute('data-theme') === 'dark' || media.matches && mount.value.closest('[data-theme]')?.getAttribute('data-theme') !== 'light')
  const mode: AppearanceMode = dark ? 'dark' : 'light'
  const activeId = terminalThemePreview.value ?? terminalThemeForMode(mode)
  const resolved = resolveTerminalTheme(activeId, style, dark)
  const nextFontFamily = token('--au-font-mono', "'SF Mono', Menlo, Monaco, monospace")
  const codeSize = Number.parseFloat(token('--kona-code-font-size', '13px')) || 13
  const nextFontSize = Math.max(13, codeSize)
  const nextLineHeight = 1.4
  const metricsChanged =
    terminal.options.fontFamily !== nextFontFamily
    || terminal.options.fontSize !== nextFontSize
    || terminal.options.lineHeight !== nextLineHeight
  terminal.options.theme = resolved.theme
  terminalBackground.value = resolved.background
  terminal.options.fontFamily = nextFontFamily
  terminal.options.fontSize = nextFontSize
  terminal.options.lineHeight = nextLineHeight
  terminal.options.fontWeight = 450
  terminal.options.fontWeightBold = 600
  terminal.options.drawBoldTextInBrightColors = true
  terminal.options.rescaleOverlappingGlyphs = true
  terminal.options.minimumContrastRatio = 4.5
  terminal.options.cursorStyle = workbenchPreferences.terminalCursorStyle
  terminal.options.cursorBlink = !workbenchPreferences.reducedMotion
  terminal.options.cursorInactiveStyle = 'outline'
  terminal.options.scrollback = workbenchPreferences.terminalScrollback
  if (metricsChanged) {
    void resize()
    scheduleScrollSync()
  }
}
function quoteSelection() {
  const text = selectionText.value.trim()
  const target = quoteTargetId.value
  if (!text || !target) return
  emit('quote', { sessionId: target, text: t('以下为终端输出片段：\n```\n{0}\n```', { 0: text.slice(0, 8000) }) })
  terminal?.clearSelection()
  selectionText.value = ''
}
async function copyPath() {
  const path = current.value?.cwd
  if (!path) return
  try {
    await navigator.clipboard.writeText(path)
    copiedPath.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copiedPath.value = false }, 1500)
  } catch {}
}
function runSearch(preserveIndex = false) {
  if (!terminal || !searchQuery.value) {
    searchMatches.value = []
    searchIndex.value = -1
    if (searchOpen.value) terminal?.clearSelection()
    return
  }
  const matches = searchTerminalBuffer(terminal, searchQuery.value, { caseSensitive: searchCaseSensitive.value })
  searchMatches.value = matches
  if (!matches.length) {
    searchIndex.value = -1
    terminal.clearSelection()
    return
  }
  if (preserveIndex && searchIndex.value >= 0 && searchIndex.value < matches.length) {
    revealTerminalMatch(terminal, matches[searchIndex.value])
  } else {
    searchIndex.value = matches.length - 1
    revealTerminalMatch(terminal, matches[searchIndex.value])
  }
}
function stepSearch(delta: number) {
  if (!terminal) return
  if (!searchMatches.value.length && searchQuery.value) {
    runSearch(false)
    return
  }
  const count = searchMatches.value.length
  if (!count) return
  searchIndex.value = (searchIndex.value + delta + count) % count
  revealTerminalMatch(terminal, searchMatches.value[searchIndex.value])
}
function openSearch() {
  const picked = selectionText.value
  if (picked && !picked.includes('\n') && picked.length <= 120) searchQuery.value = picked
  searchOpen.value = true
  void nextTick(() => {
    searchInput.value?.focus()
    searchInput.value?.select()
    if (searchQuery.value) runSearch(false)
  })
}
function closeSearch() {
  searchOpen.value = false
  searchMatches.value = []
  searchIndex.value = -1
  terminal?.clearSelection()
  terminal?.focus()
}
function toggleCaseSensitive() {
  searchCaseSensitive.value = !searchCaseSensitive.value
  runSearch(false)
  searchInput.value?.focus()
}
function clearTerminal() {
  if (!terminal) return
  terminal.clear()
  if (searchOpen.value) runSearch(false)
  scheduleScrollSync()
  terminal.focus()
}
function syncScroll() {
  const viewport = scrollViewport.value
  const content = scrollContent.value
  if (!terminal || !viewport || !content || !props.active || !viewport.clientHeight) return

  const height = viewport.clientHeight
  const { baseY, viewportY } = terminal.buffer.active
  const range = Math.round(baseY * height / terminal.rows)
  const extent = `${height + range}px`
  if (content.style.height !== extent || baseY !== lastBaseY) {
    content.style.height = extent
    lastBaseY = baseY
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
  if (!terminal || !viewport || !props.active || !viewport.clientHeight || Math.abs(viewport.scrollTop - syncedScrollTop) < 1) return

  const range = viewport.scrollHeight - viewport.clientHeight
  if (range > 0) terminal.scrollToLine(Math.round(viewport.scrollTop / range * terminal.buffer.active.baseY))
  scheduleScrollSync()
}
async function resize() {
  if (props.closing || !props.active || !terminal || !fit || !selected.value || current.value?.state !== 'running' || !props.available || resizing || !mount.value?.clientWidth || !mount.value?.clientHeight) return
  const size = fit.proposeDimensions(); if (!size || size.cols < 2 || size.rows < 2) return
  const cols = Math.min(300, Math.max(20, size.cols)), rows = Math.min(120, Math.max(5, size.rows))
  if (current.value.cols === cols && current.value.rows === rows && terminal.cols === cols && terminal.rows === rows) return
  const id = props.session.id, target = selected.value, seq = generation; resizing = true
  try {
    await api().resizeTerminal(id, target, cols, rows)
    if (seq === generation) {
      terminal.resize(cols, rows)
      if (current.value) current.value = { ...current.value, cols, rows }
      after = undefined
      scheduleScrollSync()
      void poll()
    }
  }
  catch (value) { if (seq === generation) error.value = failure(value) }
  finally { resizing = false }
}
function flushStreamData() {
  if (streamFrame !== undefined) {
    cancelAnimationFrame(streamFrame)
    streamFrame = undefined
  }
  if (!pendingStream || !terminal || disposed) {
    pendingStream = ''
    return
  }
  const chunk = pendingStream
  pendingStream = ''
  terminal.write(chunk)
}
function schedulePoll(delay: number) {
  if (disposed) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    void poll()
  }, delay)
}
function applyTerminalInfo(info: TerminalInfo) {
  const previous = current.value
  current.value = info
  if (!previous || previous.state !== info.state || previous.cwd !== info.cwd || previous.exitCode !== info.exitCode) {
    emit('state', info)
  }
  if (terminal) {
    terminal.options.disableStdin = !!props.closing || !props.available || info.state !== 'running' || inputFailed.value
  }
}
function handleStream(event: TerminalStreamEvent) {
  if (disposed || !terminal || !selected.value) return
  if (event.sessionId !== props.session.id || event.terminalId !== selected.value) return
  if (event.terminal) applyTerminalInfo(event.terminal)
  if (!event.data) return
  if (!props.active || document.hidden) {
    after = undefined
    pendingStream = ''
    if (streamFrame !== undefined) { cancelAnimationFrame(streamFrame); streamFrame = undefined }
    return
  }
  if (after === undefined) {
    if (!polling) void poll()
    return
  }
  if (event.sequence <= after) return
  if (event.sequence === after + 1) {
    after = event.sequence
    pendingStream += event.data
    if (pendingStream.length < 512 && streamFrame === undefined) {
      flushStreamData()
    } else if (streamFrame === undefined) {
      streamFrame = requestAnimationFrame(flushStreamData)
    }
  } else {
    if (!polling) void poll()
  }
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
      const firstFrame = !current.value
      applyTerminalInfo(frame.terminal)
      if (frame.reset) {
        pendingStream = ''
        if (streamFrame !== undefined) { cancelAnimationFrame(streamFrame); streamFrame = undefined }
        terminal.reset()
        terminal.resize(frame.terminal.cols, frame.terminal.rows)
      }
      await new Promise<void>(resolve => { if (frame.data) terminal!.write(frame.data, resolve); else resolve() })
      if (firstFrame && props.active && !props.closing) {
        await nextTick()
        if (props.autoFocus) terminal?.focus()
      }
      if (seq === generation) {
        after = frame.sequence
        terminal.options.disableStdin = !!props.closing || !props.available || frame.terminal.state !== 'running' || inputFailed.value
        await resize()
      }
    }
  } catch (value) { if (seq === generation) { const message = failure(value); error.value = message; inputFailed.value = true; missingTerminal = isMissingTerminal(message); if (terminal) terminal.options.disableStdin = true } }
  finally {
    polling = false
    if (props.active && !document.hidden && !props.closing && !missingTerminal) {
      const hasStream = typeof window.desktop?.onTerminalData === 'function'
      schedulePoll(error.value ? 1000 : hasStream ? 2000 : 125)
    } else if (timer) {
      clearTimeout(timer); timer = undefined
    }
  }
}
async function flush() {
  if (props.closing || writing || !input || !selected.value || current.value?.state !== 'running' || !props.available || inputFailed.value) return
  writing = true
  const data = input.slice(0, 16384), id = props.session.id, target = selected.value, seq = generation; input = input.slice(data.length)
  try { await api().writeTerminal(id, target, crypto.randomUUID(), data) }
  catch (value) { if (seq === generation) { const message = failure(value); error.value = message; inputFailed.value = true; missingTerminal = isMissingTerminal(message); input = ''; if (terminal) terminal.options.disableStdin = true; if (missingTerminal && timer) { clearTimeout(timer); timer = undefined } } }
  finally { writing = false; if (!disposed && input && !inputFailed.value) void flush() }
}
function reconnect() {
  input = ''; inputFailed.value = false; error.value = ''; missingTerminal = false; after = undefined
  if (timer) { clearTimeout(timer); timer = undefined }
  emit('retry')
}
function resume() {
  input = ''; inputFailed.value = false; error.value = ''; missingTerminal = false; after = undefined
  if (timer) { clearTimeout(timer); timer = undefined }
  void poll()
  if (props.active && props.autoFocus) terminal?.focus()
}
watch(selected, () => {
  generation++; after = undefined; input = ''; pendingStream = ''; error.value = ''; inputFailed.value = false; missingTerminal = false
  if (timer) { clearTimeout(timer); timer = undefined }
  current.value = undefined; copiedPath.value = false; searchMatches.value = []; searchIndex.value = -1
  if (copiedTimer) { clearTimeout(copiedTimer); copiedTimer = undefined }
  if (streamFrame !== undefined) { cancelAnimationFrame(streamFrame); streamFrame = undefined }
  terminal?.reset()
  void poll()
  if (props.active && props.autoFocus) terminal?.focus()
})
watch([() => props.available, () => props.closing, () => current.value?.state], () => { if (terminal) terminal.options.disableStdin = !props.available || !!props.closing || current.value?.state !== 'running' || inputFailed.value; if (props.closing) input = '' })
watch(() => props.active, async active => {
  if (active) {
    await nextTick(); scheduleScrollSync(); if (!missingTerminal) void poll(); await resize(); if (props.autoFocus) terminal?.focus()
  } else {
    if (timer) { clearTimeout(timer); timer = undefined }
    pendingStream = ''
    if (streamFrame !== undefined) { cancelAnimationFrame(streamFrame); streamFrame = undefined }
  }
})
function onDocumentVisibility() {
  if (!document.hidden && props.active) void poll()
  else if (document.hidden && timer) { clearTimeout(timer); timer = undefined }
}
watch(searchQuery, () => { if (searchOpen.value) runSearch(false) })
watch([
  () => props.effectiveTheme,
  () => workbenchPreferences.terminalThemeLight,
  () => workbenchPreferences.terminalThemeDark,
  () => terminalThemePreview.value,
  () => workbenchPreferences.terminalCursorStyle,
  () => workbenchPreferences.terminalScrollback,
  () => workbenchPreferences.reducedMotion,
], () => { theme() })
onMounted(async () => {
  await nextTick(); if (!mount.value) return
  terminal = new Terminal({ cols: 80, rows: 24, scrollback: 1000, fontSize: 13, lineHeight: 1.4, fontWeight: 450, fontWeightBold: 600, drawBoldTextInBrightColors: true, rescaleOverlappingGlyphs: true, minimumContrastRatio: 4.5, cursorBlink: !workbenchPreferences.reducedMotion, cursorInactiveStyle: 'outline', fontFamily: "'SF Mono', Menlo, Monaco, monospace", allowProposedApi: true, screenReaderMode: false, disableStdin: true, linkHandler: { activate: (_event, text) => { try { const url = new URL(text); if (['https:', 'http:'].includes(url.protocol)) void (openBrowser ? openBrowser(url.href) : api().openExternal(url.href)) } catch {} } } })
  fit = new FitAddon(); terminal.loadAddon(fit)
  // Headless backend answers terminal queries. The display must not echo these
  // replies a second time or allow output to change the system clipboard.
  for (const prefix of ['', '?', '>']) for (const final of ['c', 'n', 't']) terminal.parser.registerCsiHandler({ prefix, final }, () => true)
  terminal.parser.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, () => true)
  terminal.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, () => true)
  terminal.parser.registerOscHandler(7, () => true)
  terminal.parser.registerOscHandler(52, () => true)
  terminal.open(mount.value); theme()
  terminal.attachCustomKeyEventHandler(event => {
    if (event.type !== 'keydown') return true
    const key = event.key.toLowerCase()
    const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && event.shiftKey && !event.metaKey
    if (mod && !event.altKey && key === 'k') {
      event.preventDefault()
      clearTerminal()
      return false
    }
    if (mod && !event.altKey && key === 'f') {
      event.preventDefault()
      openSearch()
      return false
    }
    if (mod && !event.altKey && key === 'd') {
      return false
    }
    if (event.key === 'Escape' && searchOpen.value) {
      event.preventDefault()
      closeSearch()
      return false
    }
    return true
  })
  linkDisposable = registerTerminalLinks(terminal, {
    cwd: () => current.value?.cwd || props.session.cwd,
    openUrl: url => {
      try {
        const parsed = new URL(url)
        if (['https:', 'http:'].includes(parsed.protocol)) void (openBrowser ? openBrowser(parsed.href) : api().openExternal(parsed.href))
      } catch {}
    },
    openFile: target => emit('openFile', target),
  })
  terminal.onScroll(scheduleScrollSync)
  terminal.onResize(scheduleScrollSync)
  terminal.onWriteParsed(scheduleScrollSync)
  terminal.buffer.onBufferChange(scheduleScrollSync)
  terminal.onData(data => {
    if (props.closing || !props.available || inputFailed.value || current.value?.state !== 'running') return
    if (input.length + data.length > 65536) { error.value = t('输入过长，请分批粘贴。'); return }
    input += data
    if (!writing) void flush()
  })
  terminal.onSelectionChange(() => {
    selectionText.value = terminal?.getSelection().trim() ?? ''
  })
  unsubscribeStream = window.desktop?.onTerminalData?.(handleStream)
  observer = new ResizeObserver(() => { theme(); void resize(); scheduleScrollSync() }); observer.observe(mount.value)
  themeObserver = new MutationObserver(theme)
  const workspace = mount.value.closest('.workspace')
  if (workspace) themeObserver.observe(workspace, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  media.addEventListener('change', theme)
  document.addEventListener('visibilitychange', onDocumentVisibility)
  if (props.active) { void poll(); if (props.autoFocus) terminal.focus() }
})
onUnmounted(() => {
  disposed = true; generation++
  if (timer) clearTimeout(timer)
  if (copiedTimer) clearTimeout(copiedTimer)
  if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
  if (streamFrame !== undefined) cancelAnimationFrame(streamFrame)
  unsubscribeStream?.()
  linkDisposable?.dispose()
  observer?.disconnect(); themeObserver?.disconnect(); media.removeEventListener('change', theme); document.removeEventListener('visibilitychange', onDocumentVisibility); terminal?.dispose()
})
defineExpose({ openSearch, clearTerminal, resume, focus: () => terminal?.focus() })
</script>
<template>
  <section class="terminal-panel" :class="{ 'terminal-panel-embedded': embedded }" :data-closing="closing || undefined" :style="terminalBackground ? { '--kona-terminal-bg': terminalBackground } : undefined" :data-terminal-id="terminalId || undefined" :aria-label="t('终端工作区')">
    <p v-if="error || connectionError" role="alert" class="inspection-error">{{ error || connectionError }} <BButton size="sm" :disabled="opening || closing" @click="reconnect">{{ t('重新连接') }}</BButton></p>
    <div v-if="!hideHeader && (current || selectionText)" class="terminal-header-bar">
      <div v-if="current" class="terminal-location-group">
        <code class="terminal-location">{{ current.cwd }}</code>
        <ActionButton
          class="terminal-copy-path"
          size="sm"
          variant="ghost"
          icon-only
          :label="copiedPath ? t('已复制路径') : t('复制路径')"
          side="bottom"
          @mousedown.prevent
          @click="copyPath"
        >
          <Check v-if="copiedPath" aria-hidden="true" />
          <Copy v-else aria-hidden="true" />
        </ActionButton>
      </div>
      <div v-if="selectionText && quoteTargetId" class="terminal-header-actions">
        <BButton size="sm" variant="ghost" @mousedown.prevent @click="quoteSelection"><Quote aria-hidden="true" />{{ t('引用选中输出') }}</BButton>
      </div>
    </div>
    <div
      v-if="searchOpen"
      class="terminal-search-bar"
      role="search"
      :aria-label="t('搜索终端输出')"
      @keydown.esc.prevent.stop="closeSearch"
    >
      <Search class="terminal-search-icon" aria-hidden="true" />
      <input
        ref="searchInput"
        v-model="searchQuery"
        type="text"
        class="terminal-search-input"
        :placeholder="t('搜索终端历史…')"
        :aria-label="t('搜索终端历史')"
        spellcheck="false"
        @keydown.enter.prevent="stepSearch($event.shiftKey ? -1 : 1)"
      >
      <span class="terminal-search-count" aria-live="polite">
        <template v-if="searchQuery">{{ searchMatches.length ? `${searchIndex + 1} / ${searchMatches.length}` : '0 / 0' }}</template>
      </span>
      <ActionButton
        class="terminal-search-btn"
        size="sm"
        variant="ghost"
        icon-only
        :data-active="searchCaseSensitive || undefined"
        :aria-pressed="searchCaseSensitive"
        :label="t('区分大小写')"
        side="bottom"
        @mousedown.prevent
        @click="toggleCaseSensitive"
      >
        <CaseSensitive aria-hidden="true" />
      </ActionButton>
      <ActionButton
        class="terminal-search-btn"
        size="sm"
        variant="ghost"
        icon-only
        :disabled="!searchMatches.length"
        :label="t('上一个匹配')"
        side="bottom"
        @mousedown.prevent
        @click="stepSearch(-1)"
      >
        <ChevronUp aria-hidden="true" />
      </ActionButton>
      <ActionButton
        class="terminal-search-btn"
        size="sm"
        variant="ghost"
        icon-only
        :disabled="!searchMatches.length"
        :label="t('下一个匹配')"
        side="bottom"
        @mousedown.prevent
        @click="stepSearch(1)"
      >
        <ChevronDown aria-hidden="true" />
      </ActionButton>
      <ActionButton
        class="terminal-search-btn"
        size="sm"
        variant="ghost"
        icon-only
        :label="t('关闭搜索')"
        side="bottom"
        @mousedown.prevent
        @click="closeSearch"
      >
        <X aria-hidden="true" />
      </ActionButton>
    </div>
    <button
      v-if="hideHeader && selectionText && quoteTargetId && !searchOpen"
      type="button"
      class="selection-quote-pill terminal-quote-pill"
      @mousedown.prevent
      @click="quoteSelection"
    >
      <Quote aria-hidden="true" />{{ t('引用选中输出') }}
    </button>
    <p v-if="!current && !opening && !closing && !error && !connectionError && !available" class="muted terminal-empty">{{ t('等待后台就绪。') }}</p>
    <p v-else-if="!current && !opening && !closing && !error && !connectionError && session.archived" class="muted terminal-empty">{{ t('先恢复会话，再打开终端。') }}</p>
    <p v-else-if="!current && !opening && !closing && !error && !connectionError && !selected && !canCreate" class="muted terminal-empty">{{ t('后台正在等待版本切换，暂无法新建终端；关闭已有终端并等待后台更新后会自动连接。') }}</p>
    <div v-if="opening && !current" class="terminal-loading">
      <BSpinner :label="t('正在连接终端')" size="sm" />
    </div>
    <BScrollArea
      ref="scroll"
      class="terminal-screen"
      :class="{ 'terminal-screen-empty': !current }"
      :label="t('终端历史')"
      :scroll-target="scrollViewport ?? null"
      @scroll="scrollTerminal"
    >
      <div ref="mount" class="terminal-emulator" :aria-label="t('终端输入与输出')" />
      <div ref="scrollViewport" class="terminal-scroll-viewport" inert aria-hidden="true">
        <div ref="scrollContent" />
      </div>
    </BScrollArea>
    <p v-if="current?.state === 'exited'" role="status" class="muted">{{ t('终端已结束') }}{{ current.exitCode === null ? '' : t('，退出码 {0}', { 0: current.exitCode }) }}。</p>
  </section>
</template>
