<script setup lang="ts">
import { t, liveI18n } from '../i18n'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BSheet, BSpinner, BTextArea, BTextField, BScrollArea } from '@buddy-ui/vue'
import { DOUBAO_CALLBACK, type DoubaoMessage, type DoubaoSession, type DoubaoStatus } from '@kona/shared/doubao'

const open = defineModel<boolean>('open', { required: true })
const status = ref<DoubaoStatus | null>(null), clientId = ref(''), secret = ref(''), redirectUri = ref(DOUBAO_CALLBACK)
const busy = ref(false), refreshing = ref(false), error = ref(''), notice = ref(''), configOpen = ref(true), removing = ref(false)
const sessions = ref<DoubaoSession[]>([]), selected = ref<DoubaoSession | null>(null), messages = ref<DoubaoMessage[]>([])
const listCursor = ref<string | null>(null), messageCursor = ref<string | null>(null), draft = ref(''), name = ref('')
const creating = ref(false), visible = ref(!document.hidden), scroll = ref<InstanceType<typeof BScrollArea>>(), follow = ref(true)
const sessionPages = new Set<string>(), messagePages = new Set<string>()
let generation = 0, timer: ReturnType<typeof setTimeout> | undefined, polling: Promise<void> | null = null, failures = 0
function api() { if (!window.desktop) throw new Error(t('请在 Kona 桌面应用中连接豆包。')); return window.desktop }
const dirty = computed(() => clientId.value !== status.value?.clientId || redirectUri.value !== status.value?.redirectUri || !!secret.value)
const canPoll = computed(() => open.value && visible.value && !!status.value?.authorized && !status.value.authorizing && !!selected.value && !busy.value && !dirty.value)
const runningMessage = computed(() => [...messages.value].reverse().find(message => message.role === 'assistant' && message.status === 'in_progress'))
const waiting = computed(() => selected.value?.status === 'in_progress' || !!runningMessage.value)
const sessionLabels = liveI18n(() => ({ idle: t('就绪'), in_progress: t('正在回复'), failed: t('会话失败'), requires_action: t('需要在豆包中处理授权') }))
const messageLabels = liveI18n(() => ({ in_progress: t('正在回复'), completed: '', failed: t('回复失败'), cancelled: t('已停止') }))
function displayError(value: unknown): string { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('豆包操作失败。') }
function clearTimer(): void { if (timer) clearTimeout(timer); timer = undefined }
function invalidateView(): void { generation++; clearTimer(); busy.value = false; refreshing.value = false }
function schedule(): void { clearTimer(); if (canPoll.value && !polling) timer = setTimeout(() => { timer = undefined; void refreshMessages() }, Math.min(30000, 3000 * 2 ** Math.min(failures, 4))) }
watch(canPoll, value => { if (value) schedule(); else clearTimer() })
function visibility(): void { visible.value = !document.hidden }
document.addEventListener('visibilitychange', visibility)
watch(messages, async () => {
  if (!follow.value) return
  await nextTick()
  const view = scroll.value?.viewport
  if (view) view.scrollTop = view.scrollHeight
})
function onScroll(): void { const e = scroll.value?.viewport; if (e) follow.value = e.scrollHeight - e.scrollTop - e.clientHeight < 80 }
async function readStatus(): Promise<void> {
  const current = generation, value = await api().doubaoStatus()
  if (!open.value || current !== generation) return
  if (!value.authorized && status.value?.authorized) invalidateView()
  status.value = value
  if (!value.authorized) { selected.value = null; sessions.value = []; messages.value = []; draft.value = ''; listCursor.value = null; messageCursor.value = null; sessionPages.clear(); messagePages.clear(); clearTimer() }
}
async function action<T>(call: () => Promise<T>, apply: (result: T) => void): Promise<void> {
  if (busy.value) return
  const current = generation; busy.value = true; error.value = ''; notice.value = ''; clearTimer()
  try {
    await polling
    if (!open.value || generation !== current) return
    const result = await call()
    if (open.value && generation === current) apply(result)
  } catch (value) { if (open.value && generation === current) error.value = displayError(value) }
  finally { if (generation === current) { busy.value = false; schedule() } }
}
watch(open, value => {
  generation++; clearTimer(); status.value = null; selected.value = null; sessions.value = []; messages.value = []; secret.value = ''; draft.value = ''; busy.value = false; refreshing.value = false; removing.value = false; creating.value = false; error.value = ''; notice.value = ''; listCursor.value = null; messageCursor.value = null; failures = 0; sessionPages.clear(); messagePages.clear()
  if (!value) return
  void action(() => api().doubaoStatus(), result => { status.value = result; clientId.value = result.clientId; redirectUri.value = result.redirectUri; configOpen.value = !result.authorized })
}, { immediate: true })
const unsubscribe = window.desktop?.onDoubaoChange(() => { const current = generation; if (open.value) void readStatus().catch(value => { if (open.value && generation === current) error.value = displayError(value) }) })
onUnmounted(() => { generation++; clearTimer(); unsubscribe?.(); document.removeEventListener('visibilitychange', visibility) })
async function save(): Promise<void> {
  const input = { clientId: clientId.value.trim(), clientSecret: secret.value, redirectUri: redirectUri.value.trim() }; secret.value = ''
  await action(() => api().configureDoubao(input), result => { status.value = result; clientId.value = result.clientId; redirectUri.value = result.redirectUri; selected.value = null; sessions.value = []; messages.value = []; notice.value = t('应用配置已加密保存。') })
}
async function authorize(): Promise<void> {
  selected.value = null; sessions.value = []; messages.value = []; draft.value = ''; listCursor.value = null; messageCursor.value = null; sessionPages.clear(); messagePages.clear()
  await action(async () => { await api().authorizeDoubao(); return api().doubaoStatus() }, result => { status.value = result })
}
async function cancel(): Promise<void> { await action(async () => { await api().cancelDoubaoAuthorization(); return api().doubaoStatus() }, result => { status.value = result }) }
async function forget(): Promise<void> { await action(() => api().forgetDoubao(), result => { status.value = result; clientId.value = ''; redirectUri.value = DOUBAO_CALLBACK; removing.value = false; selected.value = null; sessions.value = []; messages.value = []; configOpen.value = true }) }
async function list(more = false): Promise<void> {
  if (busy.value || dirty.value) return
  const cursor = more ? listCursor.value : null
  await action(async () => { if (cursor && sessionPages.has(cursor)) throw new Error(t('豆包会话分页重复，请刷新。')); return api().doubaoSessions(cursor ?? undefined) }, result => {
    if (!more) sessionPages.clear(); if (cursor) sessionPages.add(cursor)
    sessions.value = [...new Map([...(more ? sessions.value : []), ...result.sessions].map(session => [session.id, session])).values()]
    listCursor.value = result.nextCursor; notice.value = sessions.value.length ? '' : t('暂无豆包会话。')
    if (sessions.value.length > 1000) { sessions.value = sessions.value.slice(0, 1000); listCursor.value = null; notice.value = t('当前只列出最近 1000 个会话。') }
  })
}
function mergeMessages(incoming: DoubaoMessage[]): void {
  const combined = new Map(messages.value.map(message => [message.id, message]))
  for (const message of incoming) {
    const old = combined.get(message.id)
    if (old && old.status !== 'in_progress' && message.status === 'in_progress') continue
    if (old && Date.parse(old.updatedAt) > Date.parse(message.updatedAt)) continue
    combined.set(message.id, message)
  }
  const ordered = [...combined.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  let bytes = ordered.reduce((n, message) => n + message.items.reduce((size, item) => size + item.text.length * 2, 0), 0), start = 0
  while (start < ordered.length && (ordered.length - start > 1000 || bytes > 8 * 1024 * 1024)) { bytes -= ordered[start]!.items.reduce((size, item) => size + item.text.length * 2, 0); start++ }
  if (start) { messages.value = ordered.slice(start); messageCursor.value = null; notice.value = t('历史超过显示上限，当前保留最近消息，更早记录可在豆包查看。') }
  else messages.value = ordered
}
async function select(session: DoubaoSession): Promise<void> {
  if (busy.value) return
  invalidateView(); selected.value = session; messages.value = []; messageCursor.value = null; messagePages.clear(); draft.value = ''; follow.value = true; error.value = ''; notice.value = ''; failures = 0
  await refreshMessages()
}
function back(): void { if (busy.value) return; invalidateView(); selected.value = null; messages.value = []; draft.value = ''; error.value = ''; notice.value = '' }
function refreshMessages(): Promise<void> {
  if (!canPoll.value || !selected.value) return Promise.resolve()
  const id = selected.value.id, current = generation
  if (polling) return polling.then(() => { if (generation === current && selected.value?.id === id) return refreshMessages() })
  clearTimer(); refreshing.value = true
  polling = Promise.resolve().then(async () => {
    try {
      // Wait for both reads before allowing configuration changes or another poll.
      const [sessionResult, pageResult] = await Promise.allSettled([api().doubaoSession(id), api().doubaoMessages(id)])
      if (sessionResult.status === 'rejected') throw sessionResult.reason
      if (pageResult.status === 'rejected') throw pageResult.reason
      if (generation !== current || !open.value || selected.value?.id !== id) return
      const page = pageResult.value; selected.value = sessionResult.value
      if (!messages.value.length) messageCursor.value = page.nextCursor
      mergeMessages(page.messages); failures = 0; error.value = ''
    } catch (value) { if (current === generation && open.value) { error.value = displayError(value); failures++ } }
    finally { polling = null; if (current === generation) refreshing.value = false; schedule() }
  })
  return polling
}
async function earlier(): Promise<void> {
  const id = selected.value?.id, cursor = messageCursor.value, element = scroll.value?.viewport, before = element?.scrollHeight ?? 0, top = element?.scrollTop ?? 0
  if (!id || !cursor) return
  follow.value = false
  await action(async () => { if (messagePages.has(cursor)) throw new Error(t('豆包历史分页重复，请重新打开会话。')); return api().doubaoMessages(id, cursor) }, page => { messagePages.add(cursor); messageCursor.value = page.nextCursor; mergeMessages(page.messages) })
  await nextTick(); if (element) element.scrollTop = top + element.scrollHeight - before
}
async function create(): Promise<void> {
  let result: DoubaoSession | undefined
  await action(() => api().createDoubaoSession(name.value.trim()), value => { result = value; sessions.value.unshift(value); creating.value = false; name.value = '' })
  if (result) await select(result)
}
async function send(): Promise<void> {
  const session = selected.value, text = draft.value
  if (!session || waiting.value || session.status !== 'idle' || !text.trim()) return
  await action(() => api().sendDoubao(session.id, text), result => {
    if (draft.value === text) draft.value = ''
    selected.value = { ...session, status: 'in_progress' }; follow.value = true; mergeMessages(result)
    void nextTick(() => { const view = scroll.value?.viewport; if (view) scroll.value?.scrollTo({ top: view.scrollHeight }) })
  })
  await refreshMessages()
}
async function interrupt(): Promise<void> {
  const session = selected.value, message = runningMessage.value
  if (!session || !message) return
  await action(() => api().interruptDoubao(session.id, message.id), mergeMessages)
  await refreshMessages()
}
</script>

<template>
  <BSheet v-model:open="open" :title="selected?.name ?? t('豆包')" description="" side="right">
    <div class="doubao-panel">
      <template v-if="!selected">
        <p class="muted" role="status">{{ status?.authorizing ? t('等待浏览器授权') : status?.authorized ? t('已授权') : status?.secretSet ? t('待授权') : t('待配置') }}</p>
        <BDisclosureGroup v-model:open="configOpen" :label="t('应用配置')"><form class="doubao-form" @submit.prevent="save">
          <BTextField v-model="clientId" :label="t('豆包 App ID')" :disabled="busy || !!status?.authorizing" autocomplete="off" />
          <BTextField v-model="secret" :label="t('豆包 App Secret')" type="password" :placeholder="status?.secretSet ? t('已保存；留空保留') : t('填写应用密钥')" :disabled="busy || !!status?.authorizing" autocomplete="new-password" />
          <BTextField v-model="redirectUri" :label="t('豆包 OAuth 回调地址')" :disabled="busy || !!status?.authorizing" autocomplete="off" />
          <p class="muted">{{ t('使用你的开放平台应用，登记相同回调地址。需开通会话、消息与事件权限；凭据在本机加密保存。') }}</p>
          <BButton type="submit" :disabled="busy || !!status?.authorizing || !clientId.trim() || (!secret && !status?.secretSet)">{{ t('保存配置') }}</BButton>
        </form></BDisclosureGroup>
        <div class="doubao-actions"><BButton v-if="status?.authorizing" :disabled="busy" @click="cancel">{{ t('取消授权') }}</BButton><BButton v-else :disabled="busy || dirty || !status?.secretSet" @click="authorize">{{ status?.authorized ? t('重新授权') : t('浏览器授权') }}</BButton><BButton v-if="status?.authorized" :disabled="busy || dirty" @click="list()">{{ t('读取豆包会话') }}</BButton></div>
        <template v-if="status?.authorized && !status.authorizing">
          <BButton :disabled="busy || dirty" @click="creating = !creating">{{ t('新建豆包会话') }}</BButton>
          <form v-if="creating" class="doubao-form" @submit.prevent="create"><BTextField v-model="name" :label="t('豆包会话名称')" :placeholder="t('可留空')" :disabled="busy" :maxlength="60" /><p class="muted">{{ t('会话和发送的消息会同步出现在你的豆包工作中。') }}</p><BButton type="submit" :disabled="busy">{{ t('创建会话') }}</BButton></form>
          <div class="native-thread-list"><BButton v-for="session in sessions" :key="session.id" class="native-thread" variant="ghost" :disabled="busy" @click="select(session)"><span>{{ session.name }}</span><span v-if="session.status !== 'idle'" class="muted">{{ sessionLabels[session.status] }}</span></BButton></div>
          <BButton v-if="listCursor" :disabled="busy" @click="list(true)">{{ t('更多豆包会话') }}</BButton>
        </template>
        <template v-if="status?.secretSet"><BButton v-if="!removing" variant="ghost" :disabled="busy || status.authorizing" @click="removing = true">{{ t('移除豆包配置') }}</BButton><div v-else class="doubao-form"><p class="muted">{{ t('移除本机凭据，不会删除豆包会话或停止任务。') }}</p><div class="doubao-actions"><BButton :disabled="busy" @click="removing = false">{{ t('取消') }}</BButton><BButton :disabled="busy" @click="forget">{{ t('确认移除') }}</BButton></div></div></template>
      </template>
      <template v-else>
        <div class="doubao-actions"><BButton size="sm" :disabled="busy" @click="back">{{ t('返回会话列表') }}</BButton><BButton size="sm" :disabled="busy || refreshing" @click="refreshMessages">{{ t('刷新消息') }}</BButton></div>
        <p class="muted" role="status">{{ sessionLabels[selected.status] }}</p>
        <p v-if="selected.status === 'requires_action'" class="muted">{{ t('请在豆包客户端处理授权，再刷新此会话。') }}</p>
        <BButton v-if="messageCursor" size="sm" :disabled="busy || refreshing" @click="earlier">{{ t('加载更早消息') }}</BButton>
        <BScrollArea ref="scroll" class="doubao-message-scroll" :label="t('豆包消息')" :viewport-attrs="{ role: 'log', class: 'doubao-messages' }" @scroll="onScroll">
          <article v-for="message in messages" :key="message.id" class="doubao-message" :data-role="message.role"><span class="muted">{{ message.role === 'user' ? t('你') : t('豆包') }}<template v-if="messageLabels[message.status]"> · {{ messageLabels[message.status] }}</template></span><template v-for="item in message.items" :key="item.id"><BDisclosureGroup v-if="item.kind === 'reasoning'" :label="t('思考摘要')"><p>{{ item.text }}</p></BDisclosureGroup><p v-else :class="item.kind === 'artifact' ? 'doubao-artifact' : ''">{{ item.text }}</p></template></article>
        </BScrollArea>
        <form class="doubao-form" @submit.prevent="send"><BTextArea v-model="draft" :label="t('发送给豆包')" :disabled="busy || selected.status !== 'idle'" /><div class="doubao-actions"><BButton v-if="runningMessage" :disabled="busy" @click="interrupt">{{ t('停止回复') }}</BButton><BButton type="submit" variant="primary" :disabled="busy || waiting || selected.status !== 'idle' || !draft.trim()">{{ t('发送') }}</BButton></div></form>
      </template>
      <BSpinner v-if="busy || refreshing" size="sm" :label="t('正在连接豆包')" />
      <p v-if="error || status?.error" class="inspection-error" role="alert">{{ error || status?.error }}</p>
      <p v-if="notice" class="muted" role="status">{{ notice }}</p>
    </div>
  </BSheet>
</template>
