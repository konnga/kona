<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BSelectButton, BSpinner } from '@buddy-ui/vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import type { Session } from '../../../shared/protocol'
import type { TerminalInfo } from '../../../shared/terminal'
const props = defineProps<{ session: Session; available: boolean }>()
const emit = defineEmits<{ hide: [] }>()
const terminals = ref<TerminalInfo[]>([]), selected = ref(''), error = ref(''), busy = ref(false), inputFailed = ref(false)
const mount = ref<HTMLElement>(), current = computed(() => terminals.value.find(value => value.id === selected.value))
let terminal: Terminal | undefined, fit: FitAddon | undefined, observer: ResizeObserver | undefined, themeObserver: MutationObserver | undefined
let generation = 0, after: number | undefined, timer: ReturnType<typeof setTimeout> | undefined, inputTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false, polling = false, input = '', writing = false, resizing = false, requestId = crypto.randomUUID()
const media = matchMedia('(prefers-color-scheme: dark)')
function api() { if (!window.desktop) throw new Error('请在桌面应用中使用终端。'); return window.desktop }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '终端操作失败。' }
function theme() {
  if (!terminal || !mount.value) return
  const style = getComputedStyle(mount.value), token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  terminal.options.theme = { background: token('--au-surface', '#ffffff'), foreground: token('--au-text', '#202020'), cursor: token('--au-text', '#202020'), selectionBackground: '#709ee766' }
}
async function refresh() {
  const id = props.session.id, seq = generation
  try {
    const list = await api().terminals(id); if (seq !== generation || disposed) return
    terminals.value = list
    if (!list.some(item => item.id === selected.value)) selected.value = list.filter(item => item.state === 'running').at(-1)?.id ?? list.at(-1)?.id ?? ''
  } catch (value) { if (seq === generation) error.value = failure(value) }
}
async function resize() {
  if (!terminal || !fit || !selected.value || current.value?.state !== 'running' || !props.available || resizing || !mount.value?.clientWidth) return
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
    if (target && !document.hidden) {
      const frame = await api().readTerminal(id, target, after)
      if (seq !== generation || selected.value !== target || !terminal) return
      const found = terminals.value.findIndex(value => value.id === target)
      if (found >= 0) terminals.value[found] = frame.terminal
      if (frame.reset) { terminal.reset(); terminal.resize(frame.terminal.cols, frame.terminal.rows) }
      await new Promise<void>(resolve => { if (frame.data) terminal!.write(frame.data, resolve); else resolve() })
      if (seq === generation) { after = frame.sequence; terminal.options.disableStdin = !props.available || frame.terminal.state !== 'running' || inputFailed.value; await resize() }
    }
  } catch (value) { if (seq === generation) { error.value = failure(value); inputFailed.value = true; if (terminal) terminal.options.disableStdin = true } }
  finally { polling = false; if (!disposed) timer = setTimeout(() => void poll(), error.value ? 1000 : 125) }
}
async function flush() {
  if (writing || !input || !selected.value || current.value?.state !== 'running' || !props.available || inputFailed.value) return
  writing = true
  const data = input.slice(0, 16384), id = props.session.id, target = selected.value, seq = generation; input = input.slice(data.length)
  try { await api().writeTerminal(id, target, crypto.randomUUID(), data) }
  catch (value) { if (seq === generation) { error.value = failure(value); inputFailed.value = true; input = ''; if (terminal) terminal.options.disableStdin = true } }
  finally { writing = false; if (!disposed && input && !inputFailed.value) void flush() }
}
async function create() {
  if (busy.value || !props.available) return
  busy.value = true; error.value = ''; const id = props.session.id, seq = generation
  try {
    const value = await api().openTerminal(id, requestId, 80, 24)
    requestId = crypto.randomUUID()
    if (seq !== generation || disposed) return
    await refresh(); selected.value = value.id; inputFailed.value = false; terminal?.focus()
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) busy.value = false }
}
async function close() {
  if (!selected.value || busy.value) return
  busy.value = true; const seq = generation, id = props.session.id, target = selected.value
  try { await api().closeTerminal(id, target); if (seq === generation) { input = ''; await refresh() } }
  catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) busy.value = false }
}
function interrupt() { if (!props.available || inputFailed.value) return; input += '\x03'; void flush() }
function reconnect() { input = ''; inputFailed.value = false; error.value = ''; after = undefined; void refresh() }
watch(selected, () => { generation++; after = undefined; input = ''; error.value = ''; inputFailed.value = false; terminal?.reset(); terminal?.focus(); busy.value = false })
watch(() => props.available, value => { if (terminal) terminal.options.disableStdin = !value || current.value?.state !== 'running' || inputFailed.value })
watch(() => current.value?.state, state => { if (terminal) terminal.options.disableStdin = !props.available || state !== 'running' || inputFailed.value })
onMounted(async () => {
  await nextTick(); if (!mount.value) return
  terminal = new Terminal({ cols: 80, rows: 24, scrollback: 1000, fontSize: 12, fontFamily: 'Menlo, Monaco, monospace', allowProposedApi: true, screenReaderMode: true, disableStdin: true, linkHandler: { activate: (_event, text) => { try { const url = new URL(text); if (['https:', 'http:'].includes(url.protocol)) void api().openExternal(url.href) } catch {} } } })
  fit = new FitAddon(); terminal.loadAddon(fit)
  // Headless backend answers terminal queries. The display must not echo these
  // replies a second time or allow output to change the system clipboard.
  for (const prefix of ['', '?', '>']) for (const final of ['c', 'n', 't']) terminal.parser.registerCsiHandler({ prefix, final }, () => true)
  terminal.parser.registerCsiHandler({ prefix: '?', intermediates: '$', final: 'p' }, () => true)
  terminal.parser.registerDcsHandler({ intermediates: '$', final: 'q' }, () => true)
  terminal.parser.registerOscHandler(52, () => true)
  terminal.open(mount.value); theme()
  terminal.onData(data => {
    if (!props.available || inputFailed.value || current.value?.state !== 'running') return
    if (input.length + data.length > 65536) { error.value = '输入过长，请分批粘贴。'; return }
    input += data
    inputTimer ??= setTimeout(() => { inputTimer = undefined; void flush() }, 8)
  })
  observer = new ResizeObserver(() => { void resize(); theme() }); observer.observe(mount.value)
  themeObserver = new MutationObserver(theme); let element: HTMLElement | null = mount.value
  while (element) { themeObserver.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] }); element = element.parentElement }
  media.addEventListener('change', theme)
  await refresh(); void poll()
})
onUnmounted(() => { disposed = true; generation++; if (timer) clearTimeout(timer); if (inputTimer) clearTimeout(inputTimer); observer?.disconnect(); themeObserver?.disconnect(); media.removeEventListener('change', theme); terminal?.dispose() })
</script>
<template>
  <section class="terminal-panel" aria-label="终端工作区">
    <div class="terminal-toolbar"><BSelectButton v-if="terminals.length" v-model="selected" label="终端" :options="terminals.map((value, index) => ({ value: value.id, label: `${value.shell} ${index + 1}${value.state === 'exited' ? ` · 已结束 ${value.exitCode ?? ''}` : ''}` }))" /><strong v-else>终端</strong><BButton size="sm" :disabled="busy || !available || session.archived" @click="create">新建终端</BButton><BButton v-if="current?.state === 'running'" size="sm" :disabled="!available || inputFailed" @click="interrupt">中断</BButton><BButton v-if="current && current.state !== 'exited'" size="sm" :disabled="busy" @click="close">结束终端</BButton><BButton variant="ghost" size="sm" aria-label="收起终端" @click="emit('hide')">×</BButton></div>
    <p v-if="error" role="alert" class="inspection-error">{{ error }} <BButton size="sm" @click="reconnect">重新连接</BButton></p>
    <code v-if="current" class="terminal-location">{{ current.cwd }}</code>
    <p v-if="!current && !busy" class="muted terminal-empty">在当前工作目录新建终端。</p>
    <BSpinner v-if="busy" label="正在处理终端" size="sm" />
    <div ref="mount" class="terminal-screen" :class="{ 'terminal-screen-empty': !current }" aria-label="终端输入与输出" />
    <p v-if="current?.state === 'exited'" role="status" class="muted">终端已结束{{ current.exitCode === null ? '' : `，退出码 ${current.exitCode}` }}。</p>
  </section>
</template>
